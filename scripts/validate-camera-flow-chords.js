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
