# Contributing to Tokai

Thanks for wanting to help. Tokai is young, and there is plenty to do:

- **Your plan looks wrong?** Open an issue with what the provider's own dashboard shows next to what Tokai shows. Plans and pockets differ a lot between accounts, and real examples are the most useful thing you can give.
- **macOS and Windows testers.** Linux is the platform verified day to day. Reports from other systems, with screenshots, help a lot.
- **New providers.** Another coding tool with usage limits? Adapters live in `src-tauri/src/providers/`; [AGENTS.md](AGENTS.md) describes the shape.
- **Bugs, docs, themes.** Small pull requests are welcome.

## Opening an issue

Use the **Bug report** or **Feature request** form. For bugs, the Tokai version (beside the **tokai** name), your system and, on Linux, your desktop and `echo $GDK_BACKEND` save a round of questions. For ideas, start from the problem you hit: the fix that fits everyone may differ from the first idea. Questions go to [Discussions](https://github.com/rsaz/tokai/discussions/categories/q-a).

### How issues are triaged

Maintainers fill four things on every issue, so the list can be read at a glance:

| Field | Values | Means |
| --- | --- | --- |
| **Type** (label) | `bug` · `enhancement` · `new feature` | Broken · improves something that exists · a new capability |
| **Scope** | Community · Platform · Provider · Personal | Who it affects: everyone · one system or desktop · users of one tool · one person's setup |
| **Priority** | P0 Urgent · P1 High · P2 Medium · P3 Low | P0 ships in a patch now, P1 in the next release, P2 when it fits, P3 if someone picks it up |
| **Size** | XS · S · M · L · XL | Effort in **AI time**: how long an AI agent takes to build, test and check it. XS ≤ 15 min, S ≤ 1 h, M ≤ half a day, L ≤ 1 day, XL more, or blocked on research, hardware or human testing |

Pull requests carry the same type labels and a `size: XS…XL` label; release pull requests are labelled `release`.

Tokai aims to stay one coherent tool. A request is weighed against its scope and against the rules in [AGENTS.md](AGENTS.md) (read-only sign-ins, no invented figures, a compact panel); one that would reshape the app for a single setup may be declined, with the reasons, or kept open until more people need it.

## Set up

You need Node.js 20+, stable Rust and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) (on Linux also `libdbus-1-dev`).

```bash
npm install
npm run tauri:dev     # the app, with your real sign-ins
npm run dev           # the UI alone at http://localhost:5199, with sample data
```

## Before a pull request

```bash
npm run check   # typecheck, Biome, Knip, jscpd, architecture guard, unit checks, build
cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

`npm run lint -- --write` applies Biome's formatting and safe fixes. A file over its size cap must be split, not raised: `scripts/size-ratchet.json` only shrinks (`npm run check:arch -- --update` lowers an entry after a file gets smaller). Every Rust `#[allow]` needs `reason = "..."` and every `biome-ignore` a reason after `:`.

CI runs the Rust checks on Linux, macOS and Windows, and `npm run check` plus `cargo machete` in the `quality` job.

## Your pull request

- **Fill in the template:** what changes, `Closes #…`, how you checked it, and before/after screenshots for anything visible.
- **First pull request?** GitHub holds CI until a maintainer approves the run; that is routine.
- **Keep "Allow edits by maintainers" on.** If something small needs changing, a maintainer may push a commit on top of your branch rather than open a competing pull request. Your pull request stays the one that merges, so you are credited: in the release's *What's Changed* and *Contributors*, and by name in its *What's new*, which every running copy of Tokai shows after it updates.
- Merged branches are deleted automatically.

## Ground rules

- **Read-only.** Tokai never refreshes, rewrites or deletes another tool's sign-in. Rotating a token can sign that tool out. `read_only_tests` guards this.
- **Never call a model to measure usage.** Read what the tools already record or report.
- **Keep limits apart.** Different plans, pockets and wallets are never merged into one percentage.
- **No secrets in issues.** Redact tokens, emails and account ids from logs and screenshots.

The full set of conventions is in [AGENTS.md](AGENTS.md) and [DESIGN.md](DESIGN.md).

## Support the project

If Tokai saves you a surprise limit, you can [sponsor it on GitHub](https://github.com/sponsors/rsaz). It is entirely optional and appreciated.
