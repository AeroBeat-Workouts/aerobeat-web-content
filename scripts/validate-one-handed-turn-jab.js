// @ts-check
// ppbpj: One-handed must not mirror a lane-turn hook into a hook that swings
// away from the turn. It becomes a straight jab of the chosen hand instead.
import assert from "node:assert/strict";
import { transformRuntimeBeats } from "../src/runtime-modifiers.js";

const toMs = (/** @type {number} */ beat) => beat * 500;
// Converter/bsgen shapes: canonical inward hook on its own inner column.
const hook = (/** @type {"left"|"right"} */ hand, /** @type {number} */ start, /** @type {string} */ eventId, /** @type {string[]} */ sourceEventIds) => ({
  start, type: `hook_${hand}`, eventId, sourceEventIds,
  spatialTarget: hand === "left"
    ? { targetCell: 5, acceptedSubcells: [18, 19, 26, 27], sourceCell: -1, entryDirection: "right" }
    : { targetCell: 6, acceptedSubcells: [20, 21, 28, 29], sourceCell: -1, entryDirection: "left" },
  timingWindowMs: 180, evidenceFreshnessMs: 150
});
// Right turn => hook_left; left turn => hook_right.
const rightTurn = () => hook("left", 8, "rulebook-turn:0:chart-boxing:right", ["rulebook-turn:moment-a"]);
const leftTurn = () => hook("right", 8, "rulebook-turn:1:chart-boxing:left", ["rulebook-turn:moment-b"]);
const jab = (/** @type {"left"|"right"} */ hand, /** @type {ReturnType<typeof hook>} */ from) => ({
  start: from.start, type: `straight_${hand}`, eventId: from.eventId, sourceEventIds: from.sourceEventIds,
  spatialTarget: hand === "left"
    ? { targetCell: 5, acceptedSubcells: [18, 19, 26, 27], sourceCell: -1, qualificationMs: 100, semanticQualification: "straight" }
    : { targetCell: 6, acceptedSubcells: [20, 21, 28, 29], sourceCell: -1, qualificationMs: 100, semanticQualification: "straight" },
  timingWindowMs: 180, evidenceFreshnessMs: 150
});

// Right-only, right turn (hook_left) -> right-hand jab, same timing/lineage.
{
  const [beat] = transformRuntimeBeats([rightTurn()], ["one_handed_right"], toMs);
  assert.deepEqual(beat, jab("right", rightTurn()), "right-only: right-turn hook_left becomes a straight_right jab");
}
// Left-only, left turn (hook_right) -> left-hand jab.
{
  const [beat] = transformRuntimeBeats([leftTurn()], ["one_handed_left"], toMs);
  assert.deepEqual(beat, jab("left", leftTurn()), "left-only: left-turn hook_right becomes a straight_left jab");
}
// Turn hook already on the chosen hand: unchanged, it already points the turn's way.
{
  assert.deepEqual(transformRuntimeBeats([rightTurn()], ["one_handed_left"], toMs), [rightTurn()], "left-only keeps the right-turn hook_left");
  assert.deepEqual(transformRuntimeBeats([leftTurn()], ["one_handed_right"], toMs), [leftTurn()], "right-only keeps the left-turn hook_right");
}
// Older selected-turn bakes use the same trailing direction.
{
  const old = hook("left", 8, "selected-turn:0:2:right", ["selected-turn:2:drop"]);
  const [beat] = transformRuntimeBeats([structuredClone(old)], ["one_handed_right"], toMs);
  assert.equal(beat.type, "straight_right");
  assert.equal(beat.eventId, old.eventId);
}
// Ordinary (non-turn) hooks still mirror as before.
{
  const [beat] = transformRuntimeBeats([hook("left", 8, "chart-boxing:event:4", ["note-004"])], ["one_handed_right"], toMs);
  assert.deepEqual(beat, hook("right", 8, "chart-boxing:event:4", ["note-004"]), "non-turn hook_left mirrors to hook_right");
  const [other] = transformRuntimeBeats([hook("right", 8, "chart-boxing:event:5", ["note-005"])], ["one_handed_left"], toMs);
  assert.deepEqual(other, hook("left", 8, "chart-boxing:event:5", ["note-005"]), "non-turn hook_right mirrors to hook_left");
}
// No One-handed: turn hooks are untouched.
assert.deepEqual(transformRuntimeBeats([rightTurn()], ["seated"], toMs), [{ ...rightTurn(), spatialTarget: { ...rightTurn().spatialTarget } }]);
assert.deepEqual(transformRuntimeBeats([rightTurn()], [], toMs), [rightTurn()]);

console.log("one-handed turn jab: ok");
