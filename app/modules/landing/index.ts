import { getLandingLayout } from "./lib/landing-layout";

export type { LandingLayout } from "./lib/landing-layout";

/**
 * The landing module's entry point: the layout the landing page renders.
 * The route consumes it; the tests pin the alignment decision behind it.
 */
export { getLandingLayout };
