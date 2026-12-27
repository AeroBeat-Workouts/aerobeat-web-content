// @ts-check
// ppbpj + 9yzke: a lane-change final hook that swings away from the turn becomes
// a straight jab of the chosen hand (One-handed) or moves to the other hand
// (two hands). Only the run's played lane turns count; annotations never do.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { transformRuntimeBeats } from "../src/runtime-modifiers.js";
import { createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";
import { canonicalJson } from "../src/runtime-data.js";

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

// Without played lane turns, every hook mirrors as before (bsgen turn hooks included).
{
  const [beat] = transformRuntimeBeats([hook("left", 8, "chart-boxing:event:4", ["note-004"])], ["one_handed_right"], toMs);
  assert.deepEqual(beat, hook("right", 8, "chart-boxing:event:4", ["note-004"]), "non-turn hook_left mirrors to hook_right");
  const [other] = transformRuntimeBeats([hook("right", 8, "chart-boxing:event:5", ["note-005"])], ["one_handed_left"], toMs);
  assert.deepEqual(other, hook("left", 8, "chart-boxing:event:5", ["note-005"]), "non-turn hook_right mirrors to hook_left");
}
{
  const [beat] = transformRuntimeBeats([rightTurn()], ["one_handed_right"], toMs);
  assert.deepEqual(beat, hook("right", 8, rightTurn().eventId, rightTurn().sourceEventIds), "no lane turns: a bsgen turn hook mirrors like any hook");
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
// 9yzke two-handed: a wrong-way lane-change final hook moves to the other hand
// (mirrorBeat: hand, type, cell, direction), same time and eventId/lineage.
{
  const changed = [];
  const [beat] = transformRuntimeBeats([hook("right", 9, "e9", ["n9"])], [], toMs, { laneTurns: [right], laneChangeFinals: changed });
  assert.deepEqual(beat, hook("left", 9, "e9", ["n9"]), "right turn: hook_right entry=left becomes hook_left entry=right");
  assert.deepEqual(changed, ["e9"]);
  assert.deepEqual(transformRuntimeBeats([hook("left", 9, "e9", ["n9"])], [], toMs, { laneTurns: [left] }), [hook("right", 9, "e9", ["n9"])], "left turn: hook_left entry=right becomes hook_right entry=left");
  // Already toward the turn: unchanged.
  assert.deepEqual(transformRuntimeBeats([hook("left", 9, "e9", ["n9"])], [], toMs, { laneTurns: [right] }), [hook("left", 9, "e9", ["n9"])]);
  assert.deepEqual(transformRuntimeBeats([hook("right", 9, "e9", ["n9"])], [], toMs, { laneTurns: [left] }), [hook("right", 9, "e9", ["n9"])]);
  // Lane Off (no turns): nothing changes, the same beats come back.
  const offBeats = [hook("right", 9, "e9", ["n9"])];
  assert.equal(transformRuntimeBeats(offBeats, [], toMs), offBeats);
  assert.deepEqual(offBeats, [hook("right", 9, "e9", ["n9"])]);
  // Only the final changes; earlier wrong-way hooks stay.
  assert.deepEqual(transformRuntimeBeats([hook("right", 6, "e6", ["n6"]), hook("right", 9, "e9", ["n9"])], [], toMs, { laneTurns: [right] }).map((entry) => entry.type), ["hook_right", "hook_left"]);
  // A simultaneous punch on the other hand wins: both are left as authored.
  const pair = () => [hook("right", 9, "e9", ["n9"]), straight("left", 9, "s9")];
  const kept = [];
  assert.deepEqual(transformRuntimeBeats(pair(), [], toMs, { laneTurns: [right], laneChangeFinals: kept }), pair(), "other hand busy at the same time: no mirror");
  assert.deepEqual(kept, []);
}

// Runtime selection: the jab follows the run's played turns, not the loaded
// annotations. Lane Off (no laneTurns) keeps the mirrored hook even though the
// package carries a lane-turns plan; 360 (laneTurns supplied) jabs.
{
  const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
  const audio = new TextEncoder().encode("one-handed-turn-jab-audio");
  const audioHash = createHash("sha256").update(audio).digest("hex");
  const pkg = structuredClone(fixture.package);
  pkg.song.audio = { filePath: "song.ogg", contentHash: `sha256:${audioHash}` };
  // bsgen hooks carry sourceCell -1 (no entry cell), so their swing survives the one-hand column remap.
  const chart = pkg.charts.find((entry) => entry.mode === "boxing");
  for (const beat of chart.beats) beat.spatialTarget.sourceCell = -1;
  chart.prototype.contentHash = `sha256:${createHash("sha256").update(canonicalJson({ beats: chart.beats, sourceHash: chart.prototype.sourceHash, rulesetId: chart.prototype.rulesetId })).digest("hex")}`;
  for (const trace of pkg.conversionTrace.boxing) if (trace.chartId === chart.chartId) trace.contentHash = chart.prototype.contentHash;
  const packageHash = `sha256:${(await validateRuntimePackage(pkg)).packageHash.value}`;
  // First Boxing beat: hook_right entry=left at beat 21 (10500 ms). A left turn cut at 11500 ms follows it;
  // the plan returns to 12 at 20500 ms (its final, beat 39, mirrors to a right-swinging hook and stays).
  const plan = { variant: "lane-turns", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [
    { id: "lane-turns:authored:left", sourceCandidateId: "left", sourceCandidateKind: "authored", cueTimeMs: 11000, cutTimeMs: 11500, authoredBeat: 23, state: { clockPosition: 11, headingDegrees: 330 } },
    { id: "lane-turns:authored:back", sourceCandidateId: "back", sourceCandidateKind: "authored", cueTimeMs: 20000, cutTimeMs: 20500, authoredBeat: 41, state: { clockPosition: 12, headingDegrees: 0 } }] };
  const musicalVariants = { schema: "aerobeat.musical-variants", schemaVersion: 4, plannerVersion: "4.0.0", durationMs: 28000,
    policy: { recoveryMs: 0, maximumShiftMs: 2000, minimumSpacingMs: 0, beatStep: 0.25 }, lateJudgementMs: 1000, activityIntervalsMs: [],
    chartBindings: [{ packageId: pkg.packageId, packageHash, chartIds: pkg.charts.map((chart) => chart.chartId).sort() }], plans: [plan], stanceActions: [] };
  const runtime = createAeroContentRuntime();
  await runtime.loadPackage({ package: pkg, packageHash, assets: [{ path: "song.ogg", bytes: audio, hash: audioHash }], musicalVariants });
  assert.equal(runtime.getMusicalVariants()?.plans[0].variant, "lane-turns", "annotations with a lane-turns plan are loaded");
  const boxing = runtime.getSnapshot().variants.find((variant) => variant.mode === "boxing");
  const first = async (/** @type {Record<string, unknown>} */ selection) => {
    await runtime.selectVariant(boxing.variantId, { modifierIds: ["one_handed_left"], ...selection });
    const event = runtime.getSnapshot().resolvedEvents.find((entry) => entry.centerTimestampMs === 10500);
    return { type: event?.authoredBeat?.type, entry: event?.authoredBeat?.spatialTarget?.entryDirection, variantId: runtime.getSnapshot().selectedVariant.variantId };
  };
  const off = await first({});
  assert.deepEqual([off.type, off.entry], ["hook_left", "right"], "Lane Off + loaded lane-turns annotations: the mirrored final hook stays a hook");
  const turns = [{ turn: "left", startMs: 11000, endMs: 11500 }, { turn: "right", startMs: 20000, endMs: 20500 }];
  const lane = await first({ laneTurns: turns });
  assert.deepEqual([lane.type, lane.entry], ["straight_left", undefined], "360: the wrong-way final hook becomes a left jab");
  assert.notEqual(lane.variantId, off.variantId, "played lane turns bind the composite identity");
  assert.deepEqual([(await first({})).type, (await first({ laneTurns: turns })).type], ["hook_left", "straight_left"], "cache keys keep the two selections apart");
  await assert.rejects(() => runtime.selectVariant(boxing.variantId, { modifierIds: ["one_handed_left"], laneTurns: [{ turn: "up", startMs: 0, endMs: 1 }] }), { code: "selection_invalid" });
  // 9yzke two-handed through the runtime: final before the right turn (beat 39, 19500 ms) is hook_right entry=left.
  const two = async (/** @type {Record<string, unknown>} */ selection) => {
    await runtime.selectVariant(boxing.variantId, { modifierIds: [], ...selection });
    const snapshot = runtime.getSnapshot(), event = snapshot.resolvedEvents.find((entry) => entry.centerTimestampMs === 19500);
    return { type: event?.authoredBeat?.type, entry: event?.authoredBeat?.spatialTarget?.entryDirection, eventId: event?.eventId, variant: snapshot.selectedVariant };
  };
  const twoOff = await two({});
  assert.deepEqual([twoOff.type, twoOff.entry, twoOff.variant.variantId], ["hook_right", "left", boxing.variantId], "two-handed Lane Off: authored chart unchanged");
  const twoLane = await two({ laneTurns: turns });
  assert.deepEqual([twoLane.type, twoLane.entry, twoLane.eventId], ["hook_left", "right", twoOff.eventId], "two-handed 360: wrong-way final mirrors to the other hand");
  assert.notEqual(twoLane.variant.variantId, boxing.variantId);
  assert.equal(twoLane.variant.ranked, boxing.ranked, "a lane-final-only change keeps the base rank");
  runtime.destroy();
}

// bxmym: One-handed Flow. A mirrored final swing away from its turn becomes an
// Any note (same time, cell, hand, eventId); toward-turn, vertical and two-handed stay.
{
  const flow = (/** @type {"left"|"right"} */ hand, /** @type {number} */ start, /** @type {number} */ placement, /** @type {number} */ direction, /** @type {string} */ eventId) => ({ start, type: "note", hand, placement, requiresDirection: true, angleOffset: 0, direction }); // real Flow notes carry no eventId
  const turn = /** @type {const} */ ({ turn: "right", startMs: 2000, endMs: 6000 });
  // Two-handed right turn: left hand swings right (3). Right-only mirrors it to swing left (2).
  const changed = [];
  const [beat] = transformRuntimeBeats([flow("left", 9, 9, 3, "f9")], ["one_handed_right"], toMs, { laneTurns: [turn], laneChangeFinals: changed });
  assert.deepEqual(beat, { start: 9, type: "note", hand: "right", placement: 10, requiresDirection: false, angleOffset: 0 }, "right-only: wrong-way Flow final becomes an Any note");
  assert.deepEqual(changed, ["9"], "Flow finals are keyed by start beat");
  const [down] = transformRuntimeBeats([flow("left", 9, 9, 7, "f9")], ["one_handed_right"], toMs, { laneTurns: [turn] });
  assert.equal(down.requiresDirection, false, "a diagonal away from the turn also becomes Any");
  const [toward] = transformRuntimeBeats([flow("right", 9, 10, 3, "f9")], ["one_handed_right"], toMs, { laneTurns: [turn] });
  assert.deepEqual([toward.direction, toward.requiresDirection], [3, true], "a swing toward the turn is kept");
  const [up] = transformRuntimeBeats([flow("left", 9, 1, 0, "f9")], ["one_handed_right"], toMs, { laneTurns: [{ ...turn, turn: "left" }] });
  assert.deepEqual([up.direction, up.requiresDirection], [0, true], "a vertical swing is kept");
  const [early] = transformRuntimeBeats([flow("left", 9, 9, 3, "f9"), flow("left", 10, 9, 3, "f10")], ["one_handed_right"], toMs, { laneTurns: [turn] });
  assert.deepEqual([early.direction, early.requiresDirection], [2, true], "only the final beat before the cut changes");
  const [twoHands] = transformRuntimeBeats([flow("right", 9, 10, 2, "f9")], [], toMs, { laneTurns: [turn] });
  assert.deepEqual([twoHands.direction, twoHands.requiresDirection], [2, true], "two hands: Flow finals are untouched");
  const [noTurns] = transformRuntimeBeats([flow("left", 9, 9, 3, "f9")], ["one_handed_right"], toMs);
  assert.deepEqual([noTurns.direction, noTurns.requiresDirection], [2, true], "no played turns: ordinary mirror");
}

// 83k2a: two hands, a Flow lane-change final swinging toward the turn across two
// columns keeps only the outer column (both hands still play).
{
  const flow = (/** @type {"left"|"right"} */ hand, /** @type {number} */ start, /** @type {number} */ placement, /** @type {number} */ direction) => ({ start, type: "note", hand, placement, requiresDirection: true, angleOffset: 0, direction });
  const right = /** @type {const} */ ({ turn: "right", startMs: 2000, endMs: 6000 }), left = /** @type {const} */ ({ ...right, turn: "left" });
  const pair = (/** @type {number} */ d, /** @type {number[]} */ cells) => [flow("right", 9, cells[0], d), flow("left", 9, cells[1], d), flow("right", 9, cells[2], d), flow("left", 9, cells[3], d)];
  const changed = [];
  const outR = transformRuntimeBeats([flow("left", 6, 4, 1), ...pair(3, [6, 10, 7, 11])], [], toMs, { laneTurns: [right], laneChangeFinals: changed });
  assert.deepEqual(outR.map((b) => [b.hand, b.placement]), [["left", 4], ["right", 7], ["left", 11]], "right turn keeps column 3 for both hands");
  assert.deepEqual(changed, ["9", "9"]);
  const outL = transformRuntimeBeats(pair(2, [5, 9, 4, 8]), [], toMs, { laneTurns: [left] });
  assert.deepEqual(outL.map((b) => b.placement).sort(), [4, 8], "left turn keeps column 0");
  assert.deepEqual(new Set(outL.map((b) => b.hand)).size, 2, "both hands still play");
  const one = pair(3, [6, 10, 7, 11]).slice(2);
  assert.equal(transformRuntimeBeats(one, [], toMs, { laneTurns: [right] }).length, 2, "already one column: unchanged");
  assert.equal(transformRuntimeBeats(pair(2, [6, 10, 7, 11]), [], toMs, { laneTurns: [right] }).length, 4, "swing away from the turn: unchanged");
  assert.equal(transformRuntimeBeats(pair(3, [6, 10, 7, 11]), [], toMs).length, 4, "no played turns: unchanged");
}

console.log("one-handed turn jab: ok");
