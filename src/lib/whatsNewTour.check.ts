/**
 * Self-check for whatsNewTour. Run: `node src/lib/whatsNewTour.check.ts` (Node 22.18+).
 */
import { buildTour, tourSummary } from "./whatsNewTour.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));

const rel = (version: string, body: string) => ({
  version,
  body,
  publishedAt: null,
  url: `https://github.com/rsaz/tokai/releases/tag/v${version}`,
});

const list = [
  rel(
    "1.10.0",
    "## What's new in 1.10.0\n\n### Features\n- **Updates.** One click.\n- **What's new.** A tour.\n\n### Fixes\n- **Codex.** Fixed.\n\nThanks to @jonit-dev.",
  ),
  rel("1.9.0", "## What's new in 1.9.0\n\n### Docs\n- A page.\n\nThanks to @alexbenfica and @jonit-dev."),
  rel("1.8.0", "## What's new in 1.8.0\n\n### Features\n- **Old.** Seen already."),
];

// One release: its features, its fixes, the finale.
{
  const tour = buildTour(list, "1.9.0", "1.10.0");
  assert(tour.slides.map((s) => s.kind).join() === "feature,feature,fixes,finale", "one release");
  assert(tour.features === 2 && tour.fixes === 1, "counts");
  const first = tour.slides[0];
  assert(first.kind === "feature" && first.n === 1 && first.of === 2 && first.seed === "Updates.", "numbering");
}

// Catching up: newest first, docs-only releases get a slide, contributors once each.
{
  const tour = buildTour(list, "1.8.0", "1.10.0");
  assert(tour.versions.join() === "1.10.0,1.9.0", `versions ${tour.versions}`);
  assert(tour.slides.map((s) => s.kind).join() === "feature,feature,fixes,fixes,finale", "catch-up slides");
  const finale = tour.slides[tour.slides.length - 1];
  assert(finale.kind === "finale" && finale.contributors.join() === "jonit-dev,alexbenfica", "contributors deduped");
}

// Notes not written yet, or the release not on the list: a link instead.
{
  const unwritten = buildTour([rel("1.10.0", "Install with one command")], "1.9.0", "1.10.0");
  assert(unwritten.slides.map((s) => s.kind).join() === "missing,finale", "unwritten notes");
  const offline = buildTour([], null, "1.10.0");
  const missing = offline.slides[0];
  assert(missing.kind === "missing" && missing.versions.join() === "1.10.0", "not on the list");
  assert(offline.versions.join() === "1.10.0", "the running version is always named");
}

// The intro's summary line.
assert(tourSummary(buildTour(list, "1.9.0", "1.10.0"), "1.9.0", false) === "2 new features · 1 fix", "summary");
assert(
  tourSummary(buildTour(list, "1.8.0", "1.10.0"), "1.8.0", false) === "2 releases since 1.8.0 · 2 new features · 1 fix",
  "catch-up summary",
);
assert(tourSummary(buildTour([], null, "1.10.0"), null, true) === "Reading the release notes…", "loading");

if (failures.length) throw new Error(`whatsNewTour checks failed:\n${failures.join("\n")}`);
console.log("whatsNewTour checks passed");
