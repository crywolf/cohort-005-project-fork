/**
 * The alignment classes for the sections of the landing page the route
 * renders. Issue #47 asked for the page to be left-aligned: the centered
 * hero, stat cards and footer read as half finished. The route takes every
 * alignment for those sections from here, so the decision lives in one place
 * instead of five scattered className strings.
 *
 * The `mx-auto max-w-6xl` containers are page-column layout, not text
 * alignment; they stay. Centering inside the stat icon's own box (the icon
 * glyph within its 12x12 square) is icon placement, not text alignment; it
 * stays too.
 */
export type LandingLayout = {
  hero: {
    section: string;
    subtitle: string;
    ctaRow: string;
  };
  stats: {
    /** The stat card carries no alignment class on purpose: it is left-aligned. */
    card: string;
    icon: string;
  };
  footer: string;
};

export function getLandingLayout(): LandingLayout {
  return {
    hero: {
      section: "mx-auto max-w-6xl px-6 py-24",
      subtitle: "mt-6 max-w-2xl text-lg text-muted-foreground",
      ctaRow: "mt-10 flex items-center gap-4",
    },
    stats: {
      card: "",
      icon: "mb-3 flex size-12 items-center justify-center rounded-lg bg-primary/10",
    },
    footer: "mx-auto max-w-6xl px-6 text-sm text-muted-foreground",
  };
}
