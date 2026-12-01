#!/usr/bin/env bash
# Run the app twice on one machine — a base ref and the current checkout —
# so a UI change can be compared against what came before it. The review's
# browser verification uses this instead of hand-building a worktree rig.
#
#   scripts/dev-ab.sh origin/main     # start both servers
#   scripts/dev-ab.sh --down          # stop both, remove the worktree
#
# The "before" server runs the base ref from a worktree; the "after" server
# runs this checkout as it is. Each gets its own copy of the database, so
# the before server can never read or write the after server's data.
#
# Ports (override with env): before DEV_AB_BEFORE_PORT (default 5174),
# after DEV_AB_AFTER_PORT (default 5173).
set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }

ROOT=$(git rev-parse --show-toplevel)
WORKTREE=${DEV_AB_DIR:-/tmp/dev-ab-before}
BEFORE_PORT=${DEV_AB_BEFORE_PORT:-5174}
AFTER_PORT=${DEV_AB_AFTER_PORT:-5173}
BEFORE_LOG=/tmp/dev-ab-before.log
AFTER_LOG=/tmp/dev-ab-after.log

responds() { curl -s -o /dev/null "http://localhost:$1/"; }

# Wait until the port answers HTTP at all (any status; `/` may 404). 60s.
wait_for() {
  for _ in $(seq 60); do
    if curl -s -o /dev/null "http://localhost:$1/"; then return 0; fi
    sleep 1
  done
  return 1
}

if [ "${1:-}" = "--down" ]; then
  for name in after before; do
    pidfile="/tmp/dev-ab-$name.pid"
    if [ -f "$pidfile" ]; then
      kill "$(cat "$pidfile")" 2>/dev/null || true
      rm -f "$pidfile"
    fi
    # The PID can miss vite's children; sweep the port as a fallback. By
    # port, never by process name — both servers run the same command.
    port=$([ "$name" = before ] && echo "$BEFORE_PORT" || echo "$AFTER_PORT")
    if responds "$port"; then
      if command -v lsof >/dev/null; then
        lsof -ti tcp:"$port" | xargs -r kill 2>/dev/null || true
      elif command -v fuser >/dev/null; then
        fuser -k "$port/tcp" 2>/dev/null || true
      fi
    fi
  done
  # Delete exactly what the up branch created — no --force on the worktree
  # removal: if anything else ended up in there, it survives and the
  # worktree stays, which is the safe outcome.
  if git -C "$ROOT" worktree list --porcelain | grep -q "^worktree $WORKTREE$"; then
    rm -f "$WORKTREE/node_modules" "$WORKTREE"/data.db "$WORKTREE"/data.db-wal \
      "$WORKTREE"/data.db-shm "$WORKTREE/.env"
    git -C "$ROOT" worktree remove "$WORKTREE" \
      || die "could not remove $WORKTREE — it has files this script did not create; inspect it"
  fi
  echo "stopped both servers; removed $WORKTREE"
  exit 0
fi

[ $# -eq 1 ] || die "usage: scripts/dev-ab.sh <base-ref> | scripts/dev-ab.sh --down"
BASE_REF=$1
git -C "$ROOT" rev-parse --verify "$BASE_REF^{commit}" >/dev/null 2>&1 \
  || die "not a commit: $BASE_REF"
[ ! -e "$WORKTREE" ] \
  || die "$WORKTREE already exists — run scripts/dev-ab.sh --down first"
responds "$BEFORE_PORT" && die "port $BEFORE_PORT already in use"
responds "$AFTER_PORT" && die "port $AFTER_PORT already in use"

# The base checkout, on this checkout's node_modules: reinstalling there
# would cost minutes, and the dev server only needs the binaries.
git -C "$ROOT" worktree add --detach "$WORKTREE" "$BASE_REF" >/dev/null
ln -s "$ROOT/node_modules" "$WORKTREE/node_modules"

# A database for the worktree, copied from this checkout's seeded one.
if [ ! -f "$ROOT/data.db" ]; then
  echo "no data.db in this checkout — migrating and seeding first..." >&2
  (cd "$ROOT" && npm run db:migrate >/dev/null && npm run db:seed >/dev/null)
fi
cp "$ROOT/data.db" "$WORKTREE/data.db"
for f in data.db-wal data.db-shm; do
  [ ! -f "$ROOT/$f" ] || cp "$ROOT/$f" "$WORKTREE/$f"
done
[ ! -f "$ROOT/.env" ] || cp "$ROOT/.env" "$WORKTREE/.env"

# Direct binaries, not `npm run dev`: one process each, so the recorded PID
# is the server.
"$ROOT/node_modules/.bin/react-router" dev --port "$AFTER_PORT" \
  >"$AFTER_LOG" 2>&1 &
echo $! > /tmp/dev-ab-after.pid
(cd "$WORKTREE" && node_modules/.bin/react-router dev --port "$BEFORE_PORT") \
  >"$BEFORE_LOG" 2>&1 &
echo $! > /tmp/dev-ab-before.pid

if ! wait_for "$AFTER_PORT"; then
  echo "the after server did not come up; last of $AFTER_LOG:" >&2
  tail -5 "$AFTER_LOG" >&2
  "$0" --down
  die "gave up on port $AFTER_PORT"
fi
if ! wait_for "$BEFORE_PORT"; then
  echo "the before server did not come up; last of $BEFORE_LOG:" >&2
  tail -5 "$BEFORE_LOG" >&2
  "$0" --down
  die "gave up on port $BEFORE_PORT"
fi

echo "after  (this checkout):  http://localhost:$AFTER_PORT"
echo "before ($BASE_REF):      http://localhost:$BEFORE_PORT"
echo "logs: $AFTER_LOG, $BEFORE_LOG"
echo "when done: scripts/dev-ab.sh --down"
