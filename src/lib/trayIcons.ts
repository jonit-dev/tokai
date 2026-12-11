import { createSignal } from "solid-js";
import { LOGOS } from "../components/icons";
import { getThemeById } from "./theme";
import { type TrayRing, trayRings } from "./trayRings";
import { trayStatus } from "./trayStatus";
import type { UsageSnapshot } from "./types";
import { setTrayRings, setTrayStatus } from "./windowMode";

// ---- Settings → Tray ------------------------------------------------------

/** `rings`: one ring per tool in the tray; off: the single Tokai icon. `hidden`: tools left out. */
export type TrayPrefs = { rings: boolean; hidden: string[] };

const KEY = "tokai.tray.v1";
const DEFAULT: TrayPrefs = { rings: true, hidden: [] };

function readTrayPrefs(): TrayPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      rings: typeof raw?.rings === "boolean" ? raw.rings : DEFAULT.rings,
      hidden: Array.isArray(raw?.hidden) ? raw.hidden.filter((s: unknown) => typeof s === "string") : [],
    };
  } catch {
    return DEFAULT;
  }
}

const [prefs, setPrefs] = createSignal<TrayPrefs>(readTrayPrefs());

/** The tray settings, shared by Settings and the panel that applies them. */
export const trayPrefs = prefs;

export function storeTrayPrefs(next: TrayPrefs): void {
  setPrefs(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // ignore quota / private mode
  }
}

// ---- Drawing --------------------------------------------------------------

/** Icon edge in pixels: trays scale it down (22–32 px), so HiDPI stays sharp. */
const RING_SIZE = 64;

/** A tool's mark colors, read from the panel's `.brand-mark--<tool>` rule so tray and panel match. */
function brand(source: string): { ink: string; tint: string } {
  const probe = document.createElement("span");
  probe.className = `brand-mark brand-mark--${source}`;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const colors = { ink: style.color || "white", tint: style.backgroundColor };
  probe.remove();
  return colors;
}

/** Disc and track opacity: the taskbar shows through, as other tray icons do. */
const SEE_THROUGH = 0.55;

/**
 * A tool's tray icon: a see-through dark disc tinted in the tool's color, the usage arc clockwise from the top in the
 * theme color of its tone (the card's dot), a white dent where today's budget ends, the
 * tool's mark in its own color in the middle and, past the budget, a red "!" badge top-right.
 * Returns the canvas; `ringPixels` reads its RGBA for the tray.
 */
export function drawRing(ring: TrayRing, themeId: string): HTMLCanvasElement {
  const theme = getThemeById(themeId);
  const s = RING_SIZE;
  const c = s / 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = s;
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  const top = -Math.PI / 2;
  const at = (pct: number) => top + (Math.min(Math.max(pct, 0), 100) / 100) * 2 * Math.PI;
  const r = 25;
  const width = 9;

  const colors = brand(ring.source);
  g.globalAlpha = SEE_THROUGH;
  g.fillStyle = theme.bg;
  g.beginPath();
  g.arc(c, c, c, 0, 2 * Math.PI);
  g.fill();
  g.lineWidth = width;
  g.strokeStyle = theme.border;
  g.beginPath();
  g.arc(c, c, r, 0, 2 * Math.PI);
  g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = colors.tint;
  g.beginPath();
  g.arc(c, c, r - width / 2, 0, 2 * Math.PI);
  g.fill();
  if (ring.used > 0) {
    g.strokeStyle = theme[ring.tone];
    g.beginPath();
    g.arc(c, c, r, top, at(ring.used));
    g.stroke();
  }

  // The dent: a white notch across the ring, outlined so it reads on the arc.
  if (ring.budget !== null) {
    const a = at(ring.budget);
    const from = r - width / 2 - 2;
    const to = r + width / 2 + 1;
    for (const [color, lw] of [
      [theme.bg, 8],
      ["white", 4.5],
    ] as const) {
      g.strokeStyle = color;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from);
      g.lineTo(c + Math.cos(a) * to, c + Math.sin(a) * to);
      g.stroke();
    }
  }

  const logo = LOGOS[ring.source as keyof typeof LOGOS];
  if (logo) {
    const box = 32;
    g.save();
    g.translate(c - box / 2, c - box / 2);
    g.scale(box / logo.box, box / logo.box);
    g.fillStyle = colors.ink;
    g.fill(new Path2D(logo.d), logo.evenodd ? "evenodd" : "nonzero");
    g.restore();
  }

  if (ring.alert) {
    g.beginPath();
    g.moveTo(48, 1);
    g.lineTo(63, 28);
    g.lineTo(33, 28);
    g.closePath();
    g.lineJoin = "round";
    g.lineWidth = 5;
    g.strokeStyle = theme.bg;
    g.stroke();
    g.fillStyle = theme.bad;
    g.fill();
    g.fillStyle = "white";
    g.fillRect(46.25, 9, 3.5, 10);
    g.fillRect(46.25, 21.5, 3.5, 3.5);
  }
  return canvas;
}

/** The ring's RGBA pixels, row by row, as the tray takes them. */
function ringPixels(ring: TrayRing, themeId: string): number[] {
  const canvas = drawRing(ring, themeId);
  const data = canvas.getContext("2d")?.getImageData(0, 0, RING_SIZE, RING_SIZE).data;
  return data ? Array.from(data) : [];
}

/** The tray for a complete snapshot: the Tokai icon's tooltip, menu line and dot, then the rings. */
export function showTray(snapshot: UsageSnapshot, themeId: string): void {
  const { tooltip, menu, warn } = trayStatus(snapshot);
  void setTrayStatus(tooltip, menu, warn);
  showTrayRings(snapshot, themeId);
}

/** Settings → Tray applied: a ring per kept tool, or none (the Tokai icon). Reads `trayPrefs`, so effects follow it; colors come from the theme. */
function showTrayRings(snapshot: UsageSnapshot, themeId: string): void {
  const prefs = trayPrefs();
  const rings = prefs.rings ? trayRings(snapshot, prefs.hidden, Date.now() / 1000) : [];
  void setTrayRings(
    rings.map((ring) => ({
      id: ring.source,
      rgba: ringPixels(ring, themeId),
      size: RING_SIZE,
      lines: ring.lines,
      tip: ring.tip,
    })),
  );
}
