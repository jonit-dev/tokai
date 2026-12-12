import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fillPage, releaseHtml, stableReleases } from "./release-page.mjs";

const body = `## What's new in 1.9.0

### Features
- **Updates from inside Tokai.** One click, then \`restart\`.

### Fixes
- **Tray <menu>.** Runs once (#46).

Thanks to @jonit-dev.

---

Install with one command.`;

const raw = [
  { tag_name: "v1.10.0-rc.1", prerelease: true, draft: false, body: "", html_url: "x", published_at: null },
  {
    tag_name: "v1.9.0",
    prerelease: false,
    draft: false,
    body,
    html_url: "https://github.com/rsaz/tokai/releases/tag/v1.9.0",
    published_at: "2026-12-12T10:00:00Z",
  },
  {
    tag_name: "v1.8.0",
    prerelease: false,
    draft: false,
    body: "Install text only",
    html_url: "https://github.com/rsaz/tokai/releases/tag/v1.8.0",
    published_at: null,
  },
];

test("only stable, published releases are listed", () => {
  assert.deepEqual(
    stableReleases(raw).map((r) => r.version),
    ["1.9.0", "1.8.0"],
  );
});

test("a release renders its notes, escaped, without the install text", () => {
  const html = releaseHtml(stableReleases(raw)[0], true);
  assert.match(html, /<section id="v1\.9\.0"/);
  assert.match(html, /Latest/);
  assert.match(html, /<strong>Updates from inside Tokai\.<\/strong> One click, then <code>restart<\/code>\./);
  assert.match(html, /Tray &lt;menu&gt;\./);
  assert.match(html, /href="https:\/\/github\.com\/rsaz\/tokai\/issues\/46"/);
  assert.match(html, /href="https:\/\/github\.com\/jonit-dev">@jonit-dev/);
  assert.match(html, /December 12, 2026/);
  assert.doesNotMatch(html, /Install with one command/);
});

test("a release without notes yet links to GitHub", () => {
  const html = releaseHtml(stableReleases(raw)[1], false);
  assert.match(html, /on their way/);
  assert.doesNotMatch(html, /Latest/);
});

test("the template gets the index and the releases; an empty list links to GitHub", () => {
  const template = readFileSync("site/whats-new/index.html", "utf8");
  const page = fillPage(template, stableReleases(raw));
  assert.match(page, /href="#v1\.9\.0">1\.9\.0 · latest/);
  assert.doesNotMatch(page, /<!-- RELEASES -->/);
  assert.match(fillPage(template, []), /could not be read just now/);
});
