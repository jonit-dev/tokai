/**
 * Headless Playwright captures for the Analytics UI (browser preview mocks).
 * Usage: node scripts/capture-analytics-screenshots.mjs
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const outDir = join(root, "artifacts", "screenshots");
const port = 5198;
const base = `http://127.0.0.1:${port}`;

const shots = [
  { name: "01-analytics-default", url: `${base}/?view=analytics` },
  { name: "02-analytics-checkup", url: `${base}/?view=analytics&tab=checkup` },
  { name: "03-analytics-sources", url: `${base}/?view=analytics&tab=sources` },
  { name: "04-analytics-settings", url: `${base}/?view=analytics&tab=settings` },
];

async function run() {
  await mkdir(outDir, { recursive: true });
  const preview = spawn("npm", ["run", "serve", "--", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    shell: true,
    stdio: "ignore",
  });

  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    await waitForServer(`${base}/`);
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    for (const shot of shots) {
      await page.goto(shot.url, { waitUntil: "networkidle" });
      await page.waitForTimeout(600);
      await page.screenshot({ path: join(outDir, `${shot.name}.png`), fullPage: true });
      console.log(`wrote ${shot.name}.png`);
    }

    await page.goto(`${base}/?view=analytics`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Maximize", exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, "05-analytics-maximized-preview.png"), fullPage: false });
    console.log("wrote 05-analytics-maximized-preview.png");

    await page.keyboard.press("Control+=");
    await page.keyboard.press("Control+=");
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, "06-analytics-keyboard-zoom.png"), fullPage: false });
    console.log("wrote 06-analytics-keyboard-zoom.png");
  } finally {
    await browser.close();
    preview.kill("SIGTERM");
  }
}

function waitForServer(url, timeoutMs = 60_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) return resolve();
      } catch {
        // not ready
      }
      if (Date.now() - start > timeoutMs) return reject(new Error("preview server timeout"));
      setTimeout(tick, 400);
    };
    tick();
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});