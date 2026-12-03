import { describe, it, expect } from "vitest";
import { getLandingLayout } from "../index";

/**
 * Issue #47: the landing page was center-aligned throughout and read as
 * half finished. These tests pin the layout the page must render: left-aligned
 * hero, stat cards and footer, with the page-column containers untouched.
 */
describe("getLandingLayout", () => {
  const layout = getLandingLayout();

  it("left-aligns the hero section, subtitle and CTA row", () => {
    expect(layout.hero.section).toBe("mx-auto max-w-6xl px-6 py-24");
    expect(layout.hero.subtitle).toBe(
      "mt-6 max-w-2xl text-lg text-muted-foreground"
    );
    expect(layout.hero.ctaRow).toBe("mt-10 flex items-center gap-4");
  });

  it("left-aligns the stat cards", () => {
    expect(layout.stats.card).toBe("");
    expect(layout.stats.icon).toBe(
      "mb-3 flex size-12 items-center justify-center rounded-lg bg-primary/10"
    );
  });

  it("left-aligns the footer", () => {
    expect(layout.footer).toBe(
      "mx-auto max-w-6xl px-6 text-sm text-muted-foreground"
    );
  });

  it("never centers text anywhere it governs", () => {
    const values = [
      layout.hero.section,
      layout.hero.subtitle,
      layout.hero.ctaRow,
      layout.stats.card,
      layout.stats.icon,
      layout.footer,
    ];
    for (const value of values) {
      expect(value).not.toContain("text-center");
    }
  });
});
