// @ts-check
import assert from "node:assert/strict";
import { transformRuntimeBeats } from "../src/runtime-modifiers.js";

const note = (start, placement, hand, direction) => ({ start, type: "note", placement, hand, requiresDirection: true, direction, angleOffset: 0 });
const camera = { cameraFlow: true };

// Mount Wario Expert Mixed, in Flow. Neither horizontal cut can cover two rows.
const stacked = [
  note(252.11672, 4, "left", 2), note(252.11672, 8, "right", 2),
  note(252.86672, 11, "left", 3), note(252.86672, 7, "right", 3)
];
assert.deepEqual(transformRuntimeBeats(structuredClone(stacked), [], undefined, camera), stacked, "keep both opposite-hand stacks");
assert.deepEqual(transformRuntimeBeats(structuredClone(stacked), ["mirror"], undefined, camera), [
  note(252.11672, 7, "right", 3), note(252.11672, 11, "left", 3),
  note(252.86672, 8, "right", 2), note(252.86672, 4, "left", 2)
], "mirror once without collapsing the reflected hands");

// 14702 Expert Flow: the opposite diagonals at the two corners need both hands.
for (const start of [172.99905, 188.99905]) {
  const corners = [note(start, 11, "left", 7), note(start, 3, "right", 5)];
  assert.deepEqual(transformRuntimeBeats(structuredClone(corners), [], undefined, camera), corners, `separate diagonal cuts at ${start}`);
  assert.deepEqual(transformRuntimeBeats(structuredClone(corners), ["mirror"], undefined, camera), [
    note(start, 8, "right", 6), note(start, 0, "left", 4)
  ], `separate reflected diagonal cuts at ${start}`);
}

// 1271d Cool Kids (Echosmith), Expert Flow, both occurrences.
for (const start of [53.645, 181.645]) {
  const coolKids = [note(start, 9, "left", 1), note(start, 4, "right", 2)];
  assert.deepEqual(transformRuntimeBeats(structuredClone(coolKids), [], undefined, camera), coolKids, "Cool Kids left and down need separate hands");
  assert.deepEqual(transformRuntimeBeats(structuredClone(coolKids), ["mirror"], undefined, camera), [
    note(start, 10, "right", 1), note(start, 7, "left", 3)
  ], "Cool Kids mirrored right and down need separate hands");
}

const any = (start, placement, hand) => ({ start, placement, hand, type: "note", requiresDirection: false, angleOffset: 0 });
const incompatible = [
  note(6, 4, "right", 2), note(6, 5, "left", 3),
  note(7, 3, "left", 6), note(7, 5, "right", 6),
  note(8, 0, "right", 1), any(8, 5, "left"),
  any(9, 3, "left"), any(9, 5, "right"), any(9, 9, "right"),
  note(204.99905, 10, "left", 1), note(204.99905, 4, "right", 2)
];
assert.deepEqual(transformRuntimeBeats(structuredClone(incompatible), [], undefined, camera), incompatible, "no reversals, parallel diagonals, off-line dots or mixed cuts");
const diagonal = [note(10, 0, "right", 7), any(10, 5, "left"), note(10, 10, "left", 7)];
assert.deepEqual(transformRuntimeBeats(structuredClone(diagonal), [], undefined, camera), diagonal.map(n => ({ ...n, hand: "left" })), "a diagonal through all three centers is playable");

const vertical = [note(1, 0, "right", 1), note(1, 5, "left", 1)];
assert.deepEqual(transformRuntimeBeats(structuredClone(vertical), [], undefined, camera), vertical, "vertical cuts cannot cover different columns");

const legal = [
  note(2, 4, "right", 2), note(2, 5, "left", 2),
  note(3, 3, "left", 1), note(3, 7, "right", 1),
  note(4, 0, "right", 3), note(4, 7, "left", 3)
];
assert.deepEqual(transformRuntimeBeats(structuredClone(legal), [], undefined, camera), [
  note(2, 4, "left", 2), note(2, 5, "left", 2),
  note(3, 3, "right", 1), note(3, 7, "right", 1),
  note(4, 0, "left", 3), note(4, 7, "right", 3)
], "allow same-row horizontals, same-column verticals and simultaneous hand swaps");
assert.deepEqual(transformRuntimeBeats(structuredClone(legal), [], undefined, { cameraFlow: false }), legal, "XR retains authored hands");

const swap = legal.slice(-2);
const beats = structuredClone(swap);
assert.deepEqual(transformRuntimeBeats(beats, [], undefined, { ...camera, nearHandExempt: new Set([beats[1]]) }), swap,
  "an exempt neighbor stays put and blocks the other half of a conflicting swap");
