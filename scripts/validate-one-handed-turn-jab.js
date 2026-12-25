// @ts-check
// ppbpj: One-handed must not mirror a lane-turn hook into a hook that swings
// away from the turn. It becomes a straight jab of the chosen hand instead.
import assert from "node:assert/strict";
import { laneTurnWindows, transformRuntimeBeats } from "../src/runtime-modifiers.js";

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


// --- Lane-change finals by lane plan (real 78ec QA gap): ordinary chart hooks
// that are the last punch before a turn, not bsgen turn hooks.
const right = /** @type {const} */ ({ turn: "right", startMs: 2000, endMs: 6000 });
const left = /** @type {const} */ ({ turn: "left", startMs: 2000, endMs: 6000 });
const straight = (/** @type {"left"|"right"} */ hand, /** @type {number} */ start, /** @type {string} */ id) => ({ start, type: `straight_${hand}`, eventId: id, sourceEventIds: [`src-${id}`],
  spatialTarget: { targetCell: hand === "left" ? 1 : 2, acceptedSubcells: hand === "left" ? [2, 3, 10, 11] : [4, 5, 12, 13], sourceCell: -1, qualificationMs: 100, semanticQualification: "straight" }, timingWindowMs: 180, evidenceFreshnessMs: 150 });
// Right-only, right turn: ordinary hook_left (correct two-handed) mirrors to
// hook_right entry=left. It is the final (beat 9 = 4500 ms < cut 6000) -> jab.
{
  const beats = () => [straight("right", 6, "a"), hook("left", 9, "chart:event:9", ["note-009"])];
  const out = transformRuntimeBeats(beats(), ["one_handed_right"], toMs, { laneTurns: [right] });
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], jab("right", hook("left", 9, "chart:event:9", ["note-009"])), "right-only: mirrored ordinary final hook becomes a straight_right jab");
  // Without a lane plan, the ordinary hook still mirrors as before.
  assert.equal(transformRuntimeBeats(beats(), ["one_handed_right"], toMs)[1].type, "hook_right");
}
// Left-only, left turn: ordinary hook_right mirrors to hook_left entry=right -> jab.
{
  const out = transformRuntimeBeats([hook("right", 9, "chart:event:9", ["note-009"])], ["one_handed_left"], toMs, { laneTurns: [left] });
  assert.deepEqual(out[0], jab("left", hook("right", 9, "chart:event:9", ["note-009"])), "left-only: mirrored ordinary final hook becomes a straight_left jab");
}
// Unmirrored chosen-hand chart hook that already opposes the turn (78ec 23077:
// hook_right entry=left before a RIGHT turn) also becomes a jab.
{
  const out = transformRuntimeBeats([hook("right", 9, "chart:event:9", ["note-009"])], ["one_handed_right"], toMs, { laneTurns: [right] });
  assert.equal(out[0].type, "straight_right");
}
// Final hook that already swings toward the turn is unchanged (mirrored or not).
{
  assert.deepEqual(transformRuntimeBeats([hook("right", 9, "e9", ["n9"])], ["one_handed_left"], toMs, { laneTurns: [right] }), [hook("left", 9, "e9", ["n9"])], "mirrored hook_left entry=right before a right turn stays a hook");
  assert.deepEqual(transformRuntimeBeats([hook("right", 9, "e9", ["n9"])], ["one_handed_right"], toMs, { laneTurns: [left] }), [hook("right", 9, "e9", ["n9"])], "hook_right entry=left before a left turn stays a hook");
}
// Only THE final: an earlier wrong-way hook, a hook after the cut, and a hook
// before the 6 s lookback stay mirrored hooks.
{
  const beats = [hook("left", 1, "early", ["n1"]), hook("left", 6, "mid", ["n6"]), straight("left", 9, "final"), hook("left", 13, "after", ["n13"])];
  const out = transformRuntimeBeats(beats, ["one_handed_right"], toMs, { laneTurns: [{ turn: "right", startMs: 3000, endMs: 5000 }] });
  assert.deepEqual(out.map((beat) => beat.type), ["hook_right", "hook_right", "straight_right", "hook_right"], "only the lane-change final changes; a straight final stays a straight");
  const stale = transformRuntimeBeats([hook("left", 2, "old", ["n2"])], ["one_handed_right"], toMs, { laneTurns: [{ turn: "right", startMs: 10000, endMs: 12000 }] });
  assert.equal(stale[0].type, "hook_right", "a hook older than the 6 s lookback is not a lane-change final");
}
// Previous cut bounds the next turn's lookback; each turn has its own final.
{
  const beats = [hook("left", 4, "t1", ["n4"]), hook("right", 12, "t2", ["n12"])];
  const out = transformRuntimeBeats(beats, ["one_handed_right"], toMs, { laneTurns: [{ turn: "right", startMs: 1000, endMs: 3000 }, { turn: "left", startMs: 4000, endMs: 7000 }] });
  assert.deepEqual(out.map((beat) => beat.type), ["straight_right", "hook_right"], "right-turn final jabs; left-turn final hook_right entry=left already points left");
}
// With a lane plan, a mirrored bsgen turn hook is still covered by the general rule.
{
  const [beat] = transformRuntimeBeats([hook("left", 9, "rulebook-turn:0:c:right", ["rulebook-turn:m"])], ["one_handed_right"], toMs, { laneTurns: [right] });
  assert.deepEqual(beat, jab("right", hook("left", 9, "rulebook-turn:0:c:right", ["rulebook-turn:m"])));
}
// Two-handed play is unchanged even with a lane plan.
assert.deepEqual(transformRuntimeBeats([hook("right", 9, "e9", ["n9"])], [], toMs, { laneTurns: [right] }), [hook("right", 9, "e9", ["n9"])]);

// laneTurnWindows: clockwise heading delta sign, cue -> cut windows, lane-turns plan.
{
  const annotations = { plans: [
    { variant: "mixed", initialState: { mode: "boxing" }, transitions: [] },
    { variant: "lane-turns", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [
      { cueTimeMs: 100, cutTimeMs: 900, state: { clockPosition: 3, headingDegrees: 90 } },
      { cueTimeMs: 1000, cutTimeMs: 1900, state: { clockPosition: 3, headingDegrees: 90 } },
      { cueTimeMs: 2000, cutTimeMs: 2900, state: { clockPosition: 12, headingDegrees: 0 } },
      { cueTimeMs: 3000, cutTimeMs: 3900, state: { clockPosition: 11, headingDegrees: 330 } }] }] };
  assert.deepEqual(laneTurnWindows(annotations), [{ turn: "right", startMs: 100, endMs: 900 }, { turn: "left", startMs: 2000, endMs: 2900 }, { turn: "left", startMs: 3000, endMs: 3900 }]);
  assert.deepEqual(laneTurnWindows(null), []);
  assert.deepEqual(laneTurnWindows({ plans: [{ variant: "mixed", initialState: { mode: "flow" }, transitions: [] }] }), []);
}

console.log("one-handed turn jab: ok");
