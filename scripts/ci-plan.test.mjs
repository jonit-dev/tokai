import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, needsBuild, verifiedName } from "./ci-plan.mjs";

test("docs, the site and Markdown alone need no build", () => {
  assert.equal(needsBuild(["docs/screenshots/panel.png", "README.md", "site/docs/index.html", "LICENSE"]), false);
  assert.equal(needsBuild([]), false);
});

test("code, config, workflows and the install scripts build", () => {
  for (const file of [
    "src/App.tsx",
    "src-tauri/src/lib.rs",
    "src-tauri/Cargo.lock",
    "package.json",
    ".github/workflows/ci.yml",
    "scripts/build-site.mjs",
    "site/install.sh",
    "site/install.ps1",
  ]) {
    assert.equal(needsBuild(["README.md", file]), true, file);
  }
});

test("no diff means build", () => {
  assert.equal(needsBuild(null), true);
  assert.equal(decide({ event: "push", files: null, verifiedRun: "https://x" }).build, true);
});

test("a merge to main that passed on its pull request is not built again", () => {
  const plan = decide({ event: "push", files: ["src/App.tsx"], verifiedRun: "https://github.com/run/1" });
  assert.equal(plan.build, false);
  assert.match(plan.reason, /already passed.*run\/1/);
});

test("unless it changes Cargo.lock or a workflow, so main saves caches under the new keys", () => {
  for (const file of ["src-tauri/Cargo.lock", ".github/workflows/ci.yml"]) {
    assert.equal(decide({ event: "push", files: [file], verifiedRun: "https://x" }).build, true, file);
  }
});

test("the weekly run and a run by hand always build, even with nothing changed", () => {
  for (const event of ["schedule", "workflow_dispatch"]) {
    assert.equal(decide({ event, files: ["README.md"], verifiedRun: "https://x" }).build, true, event);
  }
});

test("a pull request always builds code, verified or not", () => {
  assert.equal(decide({ event: "pull_request", files: ["src/App.tsx"], verifiedRun: "https://x" }).build, true);
  assert.equal(decide({ event: "push", files: ["src/App.tsx"], verifiedRun: null }).build, true);
});

test("the artifact is named after the main the PR merged onto", () => {
  assert.equal(verifiedName("abc123"), "ci-verified-abc123");
});
