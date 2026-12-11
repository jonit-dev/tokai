import { invoke, isTauri } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import type { Checkup, RepairResult } from "./types";

const [pending, setPending] = createSignal(0);

/** Settings checks still failing at the last read: the dot on the Checkup tab. */
export const checkupPending = pending;

/** Claude Code and Codex settings judged against their targets. Reads only. */
export async function getCheckup(): Promise<Checkup> {
  const checkup = isTauri() ? await invoke<Checkup>("get_checkup") : (await import("../mocks/checkup")).sampleCheckup();
  setPending(checkup.checks.filter((c) => !c.ok).length);
  return checkup;
}

/** Auto Fix: backs up each changed file, then writes the ticked repairs. */
export async function applyRepairs(ids: string[]): Promise<RepairResult> {
  if (!isTauri()) {
    return { backups: ["~/.claude/settings.json.tokai-backup"], updated: ["~/.claude/settings.json"] };
  }
  return invoke<RepairResult>("apply_repairs", { ids });
}
