/**
 * Self-check for readable translucency. Run: `node src/lib/readability.check.ts` (Node 22.18+).
 */
import tokyo from "../themes/tokyo-night.json";
import { ANY_BACKDROP, effectiveOpacity, HYSTERESIS, readableFloor, rgb, settleFloor } from "./readability.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));

// Tokyo Night, the default theme.
const inks = [
  { color: tokyo.fg, target: 4.5 },
  ...[tokyo.muted, tokyo.accent, tokyo.good, tokyo.warn, tokyo.bad].map((color) => ({ color, target: 3 })),
];
const layers = [tokyo.bg, tokyo.surface];
const MIN = 0.4;
const floor = (lo: number, hi: number, whole: boolean) => readableFloor(inks, layers, { lo, hi }, whole, MIN);

// Independent contrast math for the assertions below.
const lum = (c: number[]) =>
  c
    .map((v) => v / 255)
    .map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const blend = (hex: string, gray: number, alpha: number) => rgb(hex).map((c) => c * alpha + gray * 255 * (1 - alpha));

for (const whole of [true, false]) {
  const name = whole ? "whole window" : "see-through";
  const white = floor(1, 1, whole);
  // A bright desktop washes light text out: the floor rises above the slider minimum.
  assert(white > MIN && white < 1, `${name}: white backdrop floor ${white} should sit between ${MIN} and 1`);
  // At the floor, body text keeps 4.5:1 on both layers over white.
  for (const bg of layers) {
    const fg = whole ? blend(tokyo.fg, 1, white) : rgb(tokyo.fg);
    const c = ratio(fg, blend(bg, 1, white));
    assert(c >= 4.5 - 1e-6, `${name}: body text at floor ${white} on ${bg} over white is ${c.toFixed(2)}:1`);
  }
  // One step below the floor fails somewhere (the floor is the lowest safe value, not a guess).
  const below = white - 0.01;
  const anyFails = inks.some((ink) =>
    layers.some((bg) => {
      const fg = whole ? blend(ink.color, 1, below) : rgb(ink.color);
      return ratio(fg, blend(bg, 1, below)) < Math.min(ink.target, 0.85 * ratio(rgb(ink.color), rgb(bg)));
    }),
  );
  assert(anyFails, `${name}: ${below} should fail on white`);
  // Unknown backdrop (no reading possible) is at least as safe as any measured one.
  const fallback = readableFloor(inks, layers, ANY_BACKDROP, whole, MIN);
  for (const g of [0, 0.25, 0.5, 0.75, 1]) {
    const f = floor(g, g, whole);
    assert(fallback >= f, `${name}: fallback ${fallback} below measured ${f} at gray ${g}`);
  }
  // A busy backdrop (dark and bright parts) needs the stricter of its two ends.
  assert(
    floor(0, 1, whole) === Math.max(floor(0, 0, whole), floor(1, 1, whole)),
    `${name}: mixed backdrop must take the stricter end`,
  );
  // The floor never leaves the slider range.
  for (const g of [0, 0.5, 1]) {
    const f = floor(g, g, whole);
    assert(f >= MIN && f <= 1, `${name}: floor ${f} outside [${MIN}, 1]`);
  }
  // Out-of-range readings are clamped, not trusted.
  assert(floor(-3, 9, whole) === floor(0, 1, whole), `${name}: readings outside 0..1 must clamp`);
}

// Background-only translucency keeps text solid: a dark desktop needs no help.
assert(floor(0, 0, false) === MIN, `see-through over black should allow ${MIN}, got ${floor(0, 0, false)}`);
// Whole-window fading dims text over black too: the floor rises above the minimum there.
assert(floor(0, 0, true) > MIN, `whole window over black should rise above ${MIN}, got ${floor(0, 0, true)}`);
// A mid-gray desktop allows more translucency than the worst case.
assert(floor(0.35, 0.45, false) < floor(1, 1, false), "see-through: mid gray should allow a lower floor than white");

// A pair the opaque theme cannot reach only needs what the theme gives opaque (no forced 100%).
assert(
  readableFloor([{ color: tokyo.border, target: 4.5 }], [tokyo.surface], { lo: 0.5, hi: 0.5 }, true, MIN) < 1,
  "a low-contrast theme pair must not pin the floor at 1 on a matching backdrop",
);

// Hysteresis: up at once, down only past the band.
assert(settleFloor(null, 0.6) === 0.6, "first floor applies");
assert(settleFloor(0.6, 0.7) === 0.7, "a higher floor applies at once");
assert(settleFloor(0.7, 0.68) === 0.7, "a small drop holds the higher floor");
assert(settleFloor(0.7, 0.65) === 0.65 && 0.7 - 0.65 < HYSTERESIS + 1e-9, "a drop of one band applies");
assert(settleFloor(0.7, 0.5) === 0.5, "a large drop applies");

// Settings: off keeps the user's value, translucency off is solid, no floor yet keeps the user's value.
const on = { translucent: true, opacity: 0.45, readable: true };
assert(effectiveOpacity(on, 0.7) === 0.7, "readable raises a low opacity to the floor");
assert(effectiveOpacity({ ...on, opacity: 0.9 }, 0.7) === 0.9, "readable never lowers the user's opacity");
assert(effectiveOpacity({ ...on, readable: false }, 0.7) === 0.45, "readable off keeps the user's opacity");
assert(effectiveOpacity({ ...on, translucent: false }, 0.7) === 1, "translucency off is solid");
assert(effectiveOpacity(on, null) === 0.45, "no floor yet keeps the user's opacity");

if (failures.length) throw new Error(`readability checks failed:\n${failures.join("\n")}`);
console.log("readability checks passed");
