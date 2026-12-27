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
const chosenHook = (/** @type {"left"|"right"} */ hand, /** @type {ReturnType<typeof hook>} */ from) => ({ ...from, type: `hook_${hand}` });
const jab = (/** @type {"left"|"right"} */ hand, /** @type {ReturnType<typeof hook>} */ from) => {
  const { entryDirection, ...target } = from.spatialTarget;
  return { ...from, type: `straight_${hand}`, spatialTarget: { ...target, sourceCell: -1, qualificationMs: 100, semanticQualification: "straight" } };
};

// Without played lane turns, only the hand suffix changes: geometry and swing
// stay authored, including bsgen turn hooks. There is no automatic mirror.
{
  const [beat] = transformRuntimeBeats([hook("left", 8, "chart-boxing:event:4", ["note-004"])], ["one_handed_right"], toMs);
  assert.deepEqual(beat, chosenHook("right", hook("left", 8, "chart-boxing:event:4", ["note-004"])), "non-turn hook_left keeps its target and rightward entry");
  const [other] = transformRuntimeBeats([hook("right", 8, "chart-boxing:event:5", ["note-005"])], ["one_handed_left"], toMs);
  assert.deepEqual(other, chosenHook("left", hook("right", 8, "chart-boxing:event:5", ["note-005"])), "non-turn hook_right keeps its target and leftward entry");
}
{
  const [beat] = transformRuntimeBeats([rightTurn()], ["one_handed_right"], toMs);
  assert.deepEqual(beat, chosenHook("right", rightTurn()), "no lane turns: a bsgen turn hook only changes its hand suffix");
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
// Right-only, right turn: hook_right retains entry=left, so its final becomes
// a jab. Hand reassignment must not decide whether a swing opposes the turn.
{
  const beats = () => [straight("right", 6, "a"), hook("right", 9, "chart:event:9", ["note-009"])];
  const out = transformRuntimeBeats(beats(), ["one_handed_right"], toMs, { laneTurns: [right] });
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], jab("right", hook("right", 9, "chart:event:9", ["note-009"])), "right-only: authored wrong-way final becomes a straight_right jab");
  assert.deepEqual(transformRuntimeBeats(beats(), ["one_handed_right"], toMs)[1], hook("right", 9, "chart:event:9", ["note-009"]), "without played turns, the hook stays authored");
}
// Right-only, left turn: opposite-hand hook_left retains entry=right -> jab.
{
  const out = transformRuntimeBeats([hook("left", 9, "chart:event:9", ["note-009"])], ["one_handed_right"], toMs, { laneTurns: [left] });
  assert.deepEqual(out[0], jab("right", hook("left", 9, "chart:event:9", ["note-009"])), "right-only: opposite-hand authored wrong-way final becomes a straight_right jab");
}
// Opposite-hand hook_right entry=left before a RIGHT turn still opposes the
// turn after reassignment to LEFT, and jabs without moving its authored target.
{
  const out = transformRuntimeBeats([hook("right", 9, "chart:event:9", ["note-009"])], ["one_handed_left"], toMs, { laneTurns: [right] });
  assert.deepEqual(out[0], jab("left", hook("right", 9, "chart:event:9", ["note-009"])));
}
// A toward-turn final keeps its authored geometry and entry despite reassignment.
{
  assert.deepEqual(transformRuntimeBeats([hook("left", 9, "e9", ["n9"])], ["one_handed_right"], toMs, { laneTurns: [right] }), [chosenHook("right", hook("left", 9, "e9", ["n9"]))], "authored entry=right before a right turn stays a hook");
  assert.deepEqual(transformRuntimeBeats([hook("right", 9, "e9", ["n9"])], ["one_handed_left"], toMs, { laneTurns: [left] }), [chosenHook("left", hook("right", 9, "e9", ["n9"]))], "authored entry=left before a left turn stays a hook");
  assert.deepEqual(transformRuntimeBeats([hook("left", 9, "e9", ["n9"])], ["mirror", "one_handed_right"], toMs, { laneTurns: [right] }), [jab("right", hook("right", 9, "e9", ["n9"]))], "explicit Mirror changes the retained direction before wrong-way correction");
}
// Only THE final: an earlier wrong-way hook, a hook after the cut, and a hook
// before the 6 s lookback keep their authored swing and target.
{
  const beats = () => [hook("right", 1, "early", ["n1"]), hook("right", 6, "mid", ["n6"]), straight("left", 9, "final"), hook("right", 13, "after", ["n13"])];
  const out = transformRuntimeBeats(beats(), ["one_handed_left"], toMs, { laneTurns: [{ turn: "right", startMs: 3000, endMs: 5000 }] });
  assert.deepEqual(out, beats().map((beat) => ({ ...beat, type: beat.type.replace(/_right$/u, "_left") })), "non-finals only change the hand suffix; a straight final stays a straight");
  const stale = transformRuntimeBeats([hook("right", 2, "old", ["n2"])], ["one_handed_left"], toMs, { laneTurns: [{ turn: "right", startMs: 10000, endMs: 12000 }] });
  assert.deepEqual(stale[0], chosenHook("left", hook("right", 2, "old", ["n2"])), "a hook older than the 6 s lookback is not a lane-change final");
}
// Previous cut bounds the next turn's lookback; each turn has its own final.
{
  const beats = [hook("right", 4, "t1", ["n4"]), hook("right", 12, "t2", ["n12"])];
  const out = transformRuntimeBeats(beats, ["one_handed_left"], toMs, { laneTurns: [{ turn: "right", startMs: 1000, endMs: 3000 }, { turn: "left", startMs: 4000, endMs: 7000 }] });
  assert.deepEqual(out, [jab("left", hook("right", 4, "t1", ["n4"])), chosenHook("left", hook("right", 12, "t2", ["n12"]))], "right-turn final jabs; the next final retains its authored leftward swing");
}
// Bsgen IDs do not override played direction: toward-turn stays a hook; an
// authored wrong-way swing still becomes a jab, regardless of its ID.
{
  const make = () => hook("left", 9, "rulebook-turn:0:c:right", ["rulebook-turn:m"]);
  assert.deepEqual(transformRuntimeBeats([make()], ["one_handed_right"], toMs, { laneTurns: [right] }), [chosenHook("right", make())]);
  assert.deepEqual(transformRuntimeBeats([make()], ["one_handed_right"], toMs, { laneTurns: [left] }), [jab("right", make())]);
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
// annotations. Lane Off (no laneTurns) keeps the authored swing even though the
// package carries a lane-turns plan; an opposing played turn makes it a jab.
{
  const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
  const audio = new TextEncoder().encode("one-handed-turn-jab-audio");
  const audioHash = createHash("sha256").update(audio).digest("hex");
  const pkg = structuredClone(fixture.package);
  pkg.song.audio = { filePath: "song.ogg", contentHash: `sha256:${audioHash}` };
  // Keep the fixture's no-entry-cell hook shape; One-handed must now preserve
  // every authored target/subcell and swing without relying on a column remap.
  const chart = pkg.charts.find((entry) => entry.mode === "boxing");
  for (const beat of chart.beats) beat.spatialTarget.sourceCell = -1;
  chart.prototype.contentHash = `sha256:${createHash("sha256").update(canonicalJson({ beats: chart.beats, sourceHash: chart.prototype.sourceHash, rulesetId: chart.prototype.rulesetId })).digest("hex")}`;
  for (const trace of pkg.conversionTrace.boxing) if (trace.chartId === chart.chartId) trace.contentHash = chart.prototype.contentHash;
  const packageHash = `sha256:${(await validateRuntimePackage(pkg)).packageHash.value}`;
  // First Boxing beat: hook_right entry=left at beat 21 (10500 ms). A left turn cut at 11500 ms follows it;
  // the annotation plan returns to 12 at 20500 ms. Played turns below deliberately
  // differ: only the supplied run context, never this annotation, may trigger a jab.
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
  assert.deepEqual([off.type, off.entry], ["hook_left", "left"], "Lane Off + loaded lane-turns annotations: only the hand suffix changes");
  const turns = [{ turn: "right", startMs: 11000, endMs: 11500 }, { turn: "left", startMs: 20000, endMs: 20500 }];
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
  const twoLane = await two({ laneTurns: [{ turn: "left", startMs: 11000, endMs: 11500 }, { turn: "right", startMs: 20000, endMs: 20500 }] });
  assert.deepEqual([twoLane.type, twoLane.entry, twoLane.eventId], ["hook_left", "right", twoOff.eventId], "two-handed 360: wrong-way final mirrors to the other hand");
  assert.notEqual(twoLane.variant.variantId, boxing.variantId);
  assert.equal(twoLane.variant.ranked, boxing.ranked, "a lane-final-only change keeps the base rank");
  runtime.destroy();
}

// bxmym: One-handed Flow. An authored (or explicitly mirrored) wrong-way final
// becomes Any at the retained target. Toward-turn, vertical and two-handed stay.
{
  const flow = (/** @type {"left"|"right"} */ hand, /** @type {number} */ start, /** @type {number} */ placement, /** @type {number} */ direction, /** @type {string} */ eventId) => ({ start, type: "note", hand, placement, requiresDirection: true, angleOffset: 0, direction }); // real Flow notes carry no eventId
  const turn = /** @type {const} */ ({ turn: "right", startMs: 2000, endMs: 6000 });
  // The authored leftward swing (2) stays leftward after hand reassignment.
  const changed = [];
  const [beat] = transformRuntimeBeats([flow("left", 9, 9, 2, "f9")], ["one_handed_right"], toMs, { laneTurns: [turn], laneChangeFinals: changed });
  assert.deepEqual(beat, { start: 9, type: "note", hand: "right", placement: 9, requiresDirection: false, angleOffset: 0 }, "right-only: wrong-way Flow final becomes Any without moving its target");
  assert.deepEqual(changed, ["9"], "Flow finals are keyed by start beat");
  const [down] = transformRuntimeBeats([flow("left", 9, 9, 6, "f9")], ["one_handed_right"], toMs, { laneTurns: [turn] });
  assert.equal(down.requiresDirection, false, "an authored diagonal away from the turn also becomes Any");
  const [toward] = transformRuntimeBeats([flow("right", 9, 10, 3, "f9")], ["one_handed_right"], toMs, { laneTurns: [turn] });
  assert.deepEqual([toward.direction, toward.requiresDirection], [3, true], "a swing toward the turn is kept");
  const [up] = transformRuntimeBeats([flow("left", 9, 1, 0, "f9")], ["one_handed_right"], toMs, { laneTurns: [{ ...turn, turn: "left" }] });
  assert.deepEqual([up.direction, up.requiresDirection], [0, true], "a vertical swing is kept");
  const [early] = transformRuntimeBeats([flow("left", 9, 9, 2, "f9"), flow("left", 10, 9, 2, "f10")], ["one_handed_right"], toMs, { laneTurns: [turn] });
  assert.deepEqual([early.direction, early.requiresDirection, early.placement], [2, true, 9], "only the final beat before the cut changes");
  const [twoHands] = transformRuntimeBeats([flow("right", 9, 10, 2, "f9")], [], toMs, { laneTurns: [turn] });
  assert.deepEqual([twoHands.direction, twoHands.requiresDirection], [2, true], "two hands: Flow finals are untouched");
  const [noTurns] = transformRuntimeBeats([flow("left", 9, 9, 3, "f9")], ["one_handed_right"], toMs);
  assert.deepEqual([noTurns.direction, noTurns.requiresDirection], [3, true], "no played turns: retain authored direction, never an automatic mirror");
  assert.deepEqual(noTurns, { ...flow("left", 9, 9, 3, "f9"), hand: "right" }, "no played turns: only the hand changes; geometry stays authored");
  const [mirrored] = transformRuntimeBeats([flow("left", 9, 9, 3, "f9")], ["mirror", "one_handed_right"], toMs, { laneTurns: [turn] });
  assert.deepEqual(mirrored, { start: 9, type: "note", hand: "right", placement: 10, requiresDirection: false, angleOffset: 0 }, "explicit Mirror reflects the target and swing before Any correction");
  for (const hand of /** @type {const} */ (["left", "right"])) {
    for (const placement of [0, 1, 2, 3, 8, 9, 10, 11]) {
      const authored = flow(hand === "left" ? "right" : "left", 9, placement, 7, "grid");
      const [retained] = transformRuntimeBeats([{ ...authored }], [`one_handed_${hand}`], toMs);
      assert.deepEqual(retained, { ...authored, hand }, `${hand}-only retains authored Flow cell ${placement} and diagonal direction`);
    }
  }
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
