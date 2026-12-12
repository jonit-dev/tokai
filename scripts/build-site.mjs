#!/usr/bin/env node
// Assemble the GitHub Pages site into _site/: the page, the guide (site/docs/),
// What's new (site/whats-new/, filled with the releases' notes from GitHub)
// and the install scripts from site/, the README screenshots they show, and
// the app icon (which the Linux installer also downloads). Run by the Pages workflow; run it locally
// to preview: npm run site:demo && node scripts/build-site.mjs && npx serve _site

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { buildReleasePage } from "./release-page.mjs";

const out = "_site";
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/img`, { recursive: true });

cpSync("site", out, { recursive: true });
// The landing page and the guide (site/docs/) show these.
const shots = [
  ...["panel", "first-run", "analytics", "live", "subagents", "models", "limits"],
  ...["checkup", "autofix", "sources", "settings", "edit-layout"],
];
for (const shot of shots) {
  cpSync(`docs/screenshots/${shot}.png`, `${out}/img/${shot}.png`);
}
cpSync("src-tauri/icons/128x128@2x.png", `${out}/icon.png`);
// The live demos (site/demo.js) run the app's web build on sample data from
// demo/. The Pages workflow builds it from the latest release into _demo/;
// locally: npm run site:demo. Without it the page keeps its screenshots.
if (existsSync("_demo/index.html")) cpSync("_demo", `${out}/demo`, { recursive: true });
// What's new: every release's notes, read from GitHub now (scripts/release-page.mjs).
await buildReleasePage("site/whats-new/index.html", `${out}/whats-new/index.html`);
// Serve files as they are; no Jekyll processing.
writeFileSync(`${out}/.nojekyll`, "");

console.log(`Site assembled in ${out}/`);
