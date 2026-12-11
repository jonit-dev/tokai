// The site's What's new page (site/whats-new/): every published release with
// its hand-written notes, read from GitHub when the Pages workflow builds the
// site. The notes are cut up by the same parser the app's What's new uses
// (src/lib/releaseNotes.ts, which has no imports so Node can load it).
//
//   import { buildReleasePage } from "./release-page.mjs";
//   await buildReleasePage("site/whats-new/index.html", "_site/whats-new/index.html");

import { readFileSync, writeFileSync } from "node:fs";
import { parseReleaseNotes } from "../src/lib/releaseNotes.ts";

const API = "https://api.github.com/repos/rsaz/tokai/releases?per_page=100";

const html = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Inline runs from the parser as HTML. */
export function inlineHtml(runs) {
  return runs
    .map((run) => {
      if (run.t === "bold") return `<strong>${html(run.v)}</strong>`;
      if (run.t === "code") return `<code>${html(run.v)}</code>`;
      if (run.href) return `<a href="${html(run.href)}">${html(run.v)}</a>`;
      return html(run.v);
    })
    .join("");
}

function itemHtml(item) {
  const lead = item.title ? `<strong>${inlineHtml(item.title)}</strong> ` : "";
  const runsOn = item.title && item.body.length && item.body[0].t === "bold";
  return `<li>${runsOn ? "" : lead}${inlineHtml(item.body)}</li>`;
}

const DATE = new Intl.DateTimeFormat("en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** One release as a section of the page. */
export function releaseHtml(release, latest) {
  const id = `v${release.version}`;
  const notes = parseReleaseNotes(release.body ?? "");
  const date = release.publishedAt ? DATE.format(new Date(release.publishedAt)) : "";
  const parts = [
    `<section id="${html(id)}" class="release" aria-labelledby="${html(id)}-title">`,
    `<h2 id="${html(id)}-title">${html(release.version)}${latest ? ' <span class="release__badge">Latest</span>' : ""}<a class="anchor" href="#${html(id)}" aria-label="Link to this release">#</a></h2>`,
    `<p class="release__meta">${date ? `<time datetime="${html(release.publishedAt)}">${date}</time> · ` : ""}<a href="${html(release.url)}">On GitHub</a></p>`,
  ];
  if (!notes) {
    parts.push(
      `<p class="release__pending">The notes for this release are on their way. <a href="${html(release.url)}">See what changed on GitHub</a>.</p>`,
    );
  } else {
    for (const para of notes.intro) parts.push(`<p>${inlineHtml(para)}</p>`);
    for (const section of notes.sections) {
      if (section.title)
        parts.push(`<h3 class="release__kind release__kind--${section.kind}">${html(section.title)}</h3>`);
      parts.push(`<ul>${section.items.map(itemHtml).join("")}</ul>`);
    }
    if (notes.thanks) parts.push(`<p class="release__thanks">${inlineHtml(notes.thanks)}</p>`);
  }
  parts.push("</section>");
  return parts.join("\n");
}

/** Published, stable releases newest first, as the app's get_release_notes returns them. */
export function stableReleases(raw) {
  return raw
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({
      version: r.tag_name.replace(/^v/, ""),
      body: r.body ?? "",
      publishedAt: r.published_at ?? null,
      url: r.html_url,
    }));
}

/** Fills the template's two markers: the contents column and the releases. */
export function fillPage(template, releases) {
  const index = releases
    .map(
      (r, i) => `          <li><a href="#v${html(r.version)}">${html(r.version)}${i === 0 ? " · latest" : ""}</a></li>`,
    )
    .join("\n");
  const body = releases.length
    ? releases.map((r, i) => releaseHtml(r, i === 0)).join("\n\n")
    : '<p class="release__pending">The release list could not be read just now. Every release is on <a href="https://github.com/rsaz/tokai/releases">GitHub</a>.</p>';
  return template.replace("<!-- RELEASE-INDEX -->", index).replace("<!-- RELEASES -->", body);
}

async function fetchReleases() {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "tokai-site" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const response = await fetch(API, { headers, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
    return stableReleases(await response.json());
  } catch (err) {
    // The page still builds: it links to GitHub instead.
    console.warn(`What's new: releases not read (${err.message}).`);
    return [];
  }
}

export async function buildReleasePage(templatePath, outPath) {
  const releases = await fetchReleases();
  writeFileSync(outPath, fillPage(readFileSync(templatePath, "utf8"), releases));
  console.log(`What's new: ${releases.length} releases.`);
}
