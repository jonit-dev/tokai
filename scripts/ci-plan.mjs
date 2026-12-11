#!/usr/bin/env node
// What a CI run must prove (.github/workflows/ci.yml, job "plan").
//
// The three platform jobs build, lint and test the app. Their steps are
// skipped (the jobs still run, so the required checks still report) only when
// the run would prove nothing new:
//   1. Nothing that goes into the app or its checks changed: docs, the site
//      (not its install scripts, which those jobs check), Markdown, LICENSE.
//   2. A push to main is a merge commit whose exact merge already passed on its
//      pull request: the same main and the same head make the same tree. The
//      PR run records that with an artifact named after the main it merged
//      onto (ci-verified-<sha>). A merge that changes Cargo.lock or a workflow
//      always builds: both change the Rust caches' keys, and only main's
//      caches are read by every pull request.
// The Monday run on main (schedule) and a run by hand always build: they
// refresh main's caches after a new stable Rust and catch its new lints.
// Anything else, or any doubt (no diff, an API error), builds.

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

/** Paths that never reach the app or its build. */
const DOCS = [/^docs\//, /\.md$/i, /^LICENSE$/, /^site\//];
/** Paths under DOCS that the platform jobs check all the same. */
const CHECKED = [/^site\/install\.(sh|ps1)$/];

/** True when the platform jobs have something to prove for these changed files. */
export function needsBuild(files) {
  if (files === null) return true;
  return files.some((file) => CHECKED.some((re) => re.test(file)) || !DOCS.some((re) => re.test(file)));
}

/** The artifact a passing pull request run leaves for the main it merged onto. */
export const verifiedName = (base) => `ci-verified-${base}`;

/**
 * The plan from what is known: the event, the changed files (null when no
 * diff could be made) and, for a merge pushed to main, the URL of the PR run
 * that already passed with the same tree (null if none).
 */
/** Changes that alter the Rust caches' keys: main has to build to save new ones. */
const CACHE_KEYS = [/^src-tauri\/Cargo\.lock$/, /^\.github\/workflows\//];

export function decide({ event, files, verifiedRun }) {
  if (event === "schedule" || event === "workflow_dispatch") {
    return { build: true, reason: "Scheduled or manual run of main: build, lint and test on every platform." };
  }
  if (files === null) return { build: true, reason: "No diff to judge by: build, lint and test on every platform." };
  if (!needsBuild(files)) {
    return { build: false, reason: "Only docs, the site or Markdown changed: nothing to build." };
  }
  const rekeys = files.some((file) => CACHE_KEYS.some((re) => re.test(file)));
  if (event === "push" && verifiedRun && !rekeys) {
    return { build: false, reason: `This exact merge already passed on its pull request: ${verifiedRun}` };
  }
  return { build: true, reason: "Build, lint and test on every platform." };
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function changedFiles(parents) {
  const before = process.env.BEFORE ?? "";
  try {
    // A merge (a pull request's test merge, or a merge pushed to main): what it adds to main.
    if (parents.length > 1)
      return git("diff", "--name-only", "--no-renames", parents[0], "HEAD").split("\n").filter(Boolean);
    if (before && !/^0+$/.test(before))
      return git("diff", "--name-only", "--no-renames", before, "HEAD").split("\n").filter(Boolean);
  } catch (err) {
    console.log(`No diff (${err.message.split("\n")[0]}); building.`);
  }
  return null;
}

/** A successful pull_request run of this workflow for `head` that left the artifact for `base`. */
async function verifiedRunFor(base, head) {
  const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token } = process.env;
  const api = async (path) => {
    const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "tokai-ci" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status} for ${path}`);
    return response.json();
  };
  try {
    const { workflow_runs: runs } = await api(
      `actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&status=success&per_page=20`,
    );
    for (const run of runs) {
      const { artifacts } = await api(`actions/runs/${run.id}/artifacts?name=${verifiedName(base)}`);
      if (artifacts.some((a) => !a.expired)) return run.html_url;
    }
  } catch (err) {
    console.log(`Could not look for the pull request's run (${err.message}); building.`);
  }
  return null;
}

async function main() {
  const event = process.env.GITHUB_EVENT_NAME;
  const parents = git("rev-list", "--parents", "-n", "1", "HEAD").split(" ").slice(1);
  const files = changedFiles(parents);
  const merge = event === "push" && parents.length === 2;
  const verifiedRun = merge && needsBuild(files) ? await verifiedRunFor(parents[0], parents[1]) : null;
  const plan = decide({ event, files, verifiedRun });
  const out = { build: String(plan.build), reason: plan.reason, base: parents[0] ?? "" };
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      Object.entries(out)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(""),
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const list = files ? files.map((f) => `- \`${f}\``).join("\n") : "_(no diff)_";
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${plan.reason}\n\nChanged files:\n${list}\n`);
  }
  console.log(plan.reason);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await main();
