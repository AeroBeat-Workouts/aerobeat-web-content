// @ts-check

// Sibling difficulty charts: load, listing, refusal codes and live mid-song swaps.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { aeroContentRuntimeCapabilities, createAeroContentRuntime } from "../src/index.js";

const SPAWN_SYMBOL = Symbol.for("aerobeat.web-content.internal-spawn-timing");
const audioBytes = new TextEncoder().encode("deterministic-sibling-audio");
const audioHash = hashBytes(audioBytes);
// 120 BPM: beat b lands at b * 500 ms.
const SPAWN = Object.freeze({
  Easy: spawnTimingFor(10, 1, 3, 1500, 30),
  Normal: spawnTimingFor(10, 0.5, 2.5, 1250, 25),
  Hard: spawnTimingFor(16, 0, 2, 1000, 32)
});
const FLOW_STARTS = Object.freeze({ Easy: [1, 3, 5, 7, 9, 11, 13, 15], Normal: [2, 4, 6, 8, 10, 12, 14, 16], Hard: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] });
// "shared-hash" collides between Easy (beat 4) and Hard (beat 12), like converter recipe|source hashes.
const BOXING_BEATS = Object.freeze({
  Easy: [[2, "easy-a"], [4, "shared-hash"], [10, "easy-b"], [14, "easy-c"]],
  Normal: [[3, "normal-a"], [9, "normal-b"], [15, "normal-c"]],
  Hard: [[2, "hard-a"], [6, "hard-b"], [12, "shared-hash"], [16, "hard-c"]]
});

assert.equal(aeroContentRuntimeCapabilities.liveSiblingChartSwap, true);
const easy = makeSiblingPackage("Easy");
const normal = makeSiblingPackage("Normal");
const hard = makeSiblingPackage("Hard");
const wrap = (/** @type {Record<string, unknown>} */ pkg) => ({ package: pkg, packageHash: `sha256:${hashJson(pkg)}` });

// --- Load + listing order -------------------------------------------------
const runtime = createAeroContentRuntime();
await runtime.loadPackage({ package: easy, packageHash: `sha256:${hashJson(easy)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.equal(runtime.getSnapshot().siblingCharts, null, "no sibling set is held after a fresh load");
await assert.rejects(() => runtime.getSiblingChartEvents("Hard"), hasCode("sibling_charts_unavailable"));
await runtime.loadSiblingPackages([wrap(hard), easy, wrap(normal)]);
let listing = runtime.getSnapshot().siblingCharts;
assert.ok(listing && Object.isFrozen(listing) && Object.isFrozen(listing.charts));
assert.equal(listing.songId, "song-sibling");
assert.equal(listing.activeDifficulty, "Easy");
assert.deepEqual(listing.charts.map((chart) => chart.difficulty), ["Easy", "Normal", "Hard"], "charts list in canonical difficulty order");
assert.deepEqual(listing.charts.map((chart) => chart.packageId), ["package-sibling-easy", "package-sibling-normal", "package-sibling-hard"]);
assert.equal(listing.charts[2].packageHash.value, hashJson(hard));
assert.deepEqual(listing.charts[1].variants.map((variant) => variant.mode).sort(), ["boxing", "flow"]);
assert.equal(Object.hasOwn(listing.charts[0].variants[0], "chart"), false, "sibling listing exposes public variants only");

// --- Refusals clear the held set ------------------------------------------
const shiftedTiming = structuredClone(normal); shiftedTiming.song.timing.anchorMs = 25;
await assert.rejects(() => runtime.loadSiblingPackages([easy, shiftedTiming]), hasCode("sibling_timing_mismatch"));
assert.equal(runtime.getSnapshot().siblingCharts, null, "a refused sibling set clears the held set");
// Real bsgen siblings differ in durationSec (it follows each chart's last object); that is accepted.
const longer = structuredClone(normal); longer.song.durationSec = 11;
assert.equal((await runtime.loadSiblingPackages([easy, longer])).charts.length, 2, "a different durationSec alone does not refuse siblings");
const otherSource = makeSiblingPackage("Normal", { sourceId: "another-map" });
await assert.rejects(() => runtime.loadSiblingPackages([easy, otherSource]), hasCode("sibling_song_mismatch"));
const otherAudio = structuredClone(normal); otherAudio.song.audio.contentHash = `sha256:${"7".repeat(64)}`;
await assert.rejects(() => runtime.loadSiblingPackages([easy, otherAudio]), hasCode("sibling_song_mismatch"));
const easyCopy = makeSiblingPackage("Easy", { packageId: "package-sibling-easy-copy" });
await assert.rejects(() => runtime.loadSiblingPackages([easy, easyCopy]), hasCode("sibling_difficulty_duplicate"));
await assert.rejects(() => runtime.loadSiblingPackages([normal, hard]), hasCode("sibling_loaded_package_missing"));
await assert.rejects(() => runtime.loadSiblingPackages([{ package: easy, packageHash: `sha256:${"0".repeat(64)}` }]), hasCode("package_hash_mismatch"));
await assert.rejects(() => runtime.loadSiblingPackages([]), hasCode("sibling_inputs_invalid"));
assert.equal(runtime.getSnapshot().siblingCharts, null);
await runtime.loadSiblingPackages([easy, normal, hard]);

// --- getSiblingChartEvents --------------------------------------------------
const flowHard = await runtime.getSiblingChartEvents("Hard");
assert.ok(Object.isFrozen(flowHard));
assert.equal(flowHard.packageId, "package-sibling-hard");
assert.equal(flowHard.variant.mode, "flow");
assert.equal(flowHard.variant.variantId, "chart-flow-hard");
assert.deepEqual(flowHard.resolvedEvents.map((event) => event.centerTimestampMs), FLOW_STARTS.Hard.map((beat) => beat * 500));
await assert.rejects(() => runtime.getSiblingChartEvents("ExpertPlus"), hasCode("sibling_difficulty_unknown"));

// --- Swap refusals -----------------------------------------------------------
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 4000 }), hasCode("sibling_swap_not_playing"), "idle playback refuses live swaps");
runtime.setPlaybackState({ state: "running", positionMs: 0 });
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: Number.NaN }), hasCode("sibling_swap_invalid"));
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: -1 }), hasCode("sibling_swap_invalid"));
await assert.rejects(() => runtime.swapSiblingChart("Easy", { switchAtMs: 4000 }), hasCode("sibling_swap_same_chart"));
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 1000 }), hasCode("sibling_swap_inside_lead_window"), "default lead is the starting package reaction time (1500 ms)");
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 1800, spawnLeadMs: 2000 }), hasCode("sibling_swap_inside_lead_window"), "an explicit spawnLeadMs overrides the default lead");
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 4000, spawnLeadMs: 0 }), hasCode("sibling_swap_invalid"));
runtime.setPlaybackState({ state: "running", positionMs: 3000 });
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 4000 }), hasCode("sibling_swap_inside_lead_window"));
const atSwitch = runtime.getSnapshot().resolvedEvents.find((event) => event.centerTimestampMs === 4500);
assert.ok(atSwitch);
runtime.setPlaybackState({ state: "running", positionMs: 0, judgedEventIds: [String(atSwitch.eventId)] });
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 4000 }), hasCode("sibling_swap_events_in_flight"));
runtime.setPlaybackState({ state: "running", positionMs: 0, activeEventIds: [String(atSwitch.eventId)] });
await assert.rejects(() => runtime.swapSiblingChart("Normal", { switchAtMs: 4000 }), hasCode("sibling_swap_events_in_flight"));
assert.equal(runtime.getSnapshot().selectedVariant?.variantId, "chart-flow-easy", "refused swaps leave the selection untouched");

// --- Successful Flow swap ---------------------------------------------------------
const beforeFirst = runtime.getSnapshot().resolvedEvents[0];
runtime.setPlaybackState({ state: "running", positionMs: 500, judgedEventIds: [String(beforeFirst.eventId)] });
const before = runtime.getSnapshot();
const spawnBefore = runtime[SPAWN_SYMBOL](before.generation);
assert.equal(spawnBefore?.reactionTimeMs, 1500);
const swapped = await runtime.swapSiblingChart("Normal", { switchAtMs: 4000 });
const after = runtime.getSnapshot();
assert.equal(swapped.variantId, "chart-flow-normal");
assert.equal(after.selectedVariant?.variantId, "chart-flow-normal");
assert.equal(after.siblingCharts?.activeDifficulty, "Normal");
const oldBefore = before.resolvedEvents.filter((event) => event.centerTimestampMs < 4000);
const newAfter = (await runtime.getSiblingChartEvents("Normal")).resolvedEvents.filter((event) => event.centerTimestampMs >= 4000);
assert.equal(after.resolvedEvents.length, oldBefore.length + newAfter.length, "no event is lost or duplicated");
assert.equal(new Set(after.resolvedEvents.map((event) => event.eventId)).size, after.resolvedEvents.length, "event IDs stay unique");
oldBefore.forEach((event, index) => assert.equal(after.resolvedEvents[index], event, "pre-switch events keep exact frozen identity"));
assert.ok(after.resolvedEvents.filter((event) => event.centerTimestampMs >= 4000).every((event) => event.chartId === "chart-flow-normal" && event.variantId === "chart-flow-normal"), "post-switch events come only from the new chart");
assert.deepEqual(after.resolvedEvents.filter((event) => event.centerTimestampMs >= 4000).map((event) => event.centerTimestampMs), FLOW_STARTS.Normal.filter((beat) => beat >= 8).map((beat) => beat * 500));
assert.ok(Object.isFrozen(after.resolvedEvents));
assert.equal(after.packageId, "package-sibling-easy", "starting package identity is unchanged");
assert.equal(after.generation, before.generation);
assert.equal(runtime[SPAWN_SYMBOL](after.generation), spawnBefore, "one spawn timing per song survives the swap");
assert.equal(after.packageHash, before.packageHash);
assert.deepEqual(after.playback.judgedEventIds, [String(beforeFirst.eventId)]);

// --- Swap back to the starting difficulty ---------------------------------
const backVariant = await runtime.swapSiblingChart("Easy", { switchAtMs: 6000 });
const back = runtime.getSnapshot();
assert.equal(backVariant.variantId, "chart-flow-easy");
assert.equal(back.siblingCharts?.activeDifficulty, "Easy");
assert.deepEqual(back.resolvedEvents.map((event) => `${event.chartId}@${event.centerTimestampMs}`), [
  ...FLOW_STARTS.Easy.filter((beat) => beat * 500 < 4000).map((beat) => `chart-flow-easy@${beat * 500}`),
  ...FLOW_STARTS.Normal.filter((beat) => beat * 500 >= 4000 && beat * 500 < 6000).map((beat) => `chart-flow-normal@${beat * 500}`),
  ...FLOW_STARTS.Easy.filter((beat) => beat * 500 >= 6000).map((beat) => `chart-flow-easy@${beat * 500}`)
]);
assert.equal(new Set(back.resolvedEvents.map((event) => event.eventId)).size, back.resolvedEvents.length);
assert.equal(runtime[SPAWN_SYMBOL](back.generation), spawnBefore);

// --- Boxing swap renames colliding event IDs ----------------------------------
const boxingRuntime = createAeroContentRuntime();
await boxingRuntime.loadPackage({ package: easy, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await boxingRuntime.loadSiblingPackages([easy, normal, hard]);
await boxingRuntime.selectVariant("chart-boxing-easy");
const boxingHard = await boxingRuntime.getSiblingChartEvents("Hard");
assert.equal(boxingHard.variant.variantId, "chart-boxing-hard");
assert.equal(boxingHard.variant.rulesetId, "boxing_collider_v1");
assert.deepEqual(boxingHard.resolvedEvents.map((event) => event.eventId), BOXING_BEATS.Hard.map(([, id]) => id));
boxingRuntime.setPlaybackState({ state: "paused", positionMs: 0 });
const boxingBefore = boxingRuntime.getSnapshot();
await boxingRuntime.swapSiblingChart("Hard", { switchAtMs: 4000 });
const boxingAfter = boxingRuntime.getSnapshot();
const retainedShared = boxingAfter.resolvedEvents.find((event) => event.eventId === "shared-hash");
assert.ok(retainedShared && retainedShared.centerTimestampMs === 2000 && retainedShared === boxingBefore.resolvedEvents.find((event) => event.eventId === "shared-hash"), "retained Easy event keeps its ID and identity");
const renamed = boxingAfter.resolvedEvents.find((event) => event.eventId === "shared-hash~chart-boxing-hard");
assert.ok(renamed, "colliding incoming Boxing ID is renamed with the new chart ID");
assert.equal(renamed.centerTimestampMs, 6000);
assert.equal(renamed.chartId, "chart-boxing-hard");
assert.equal(renamed.authoredBeat.eventId, "shared-hash~chart-boxing-hard", "authored beat ID agrees with the envelope ID");
assert.ok(Object.isFrozen(renamed) && Object.isFrozen(renamed.authoredBeat));
assert.equal(boxingHard.resolvedEvents.find((event) => event.centerTimestampMs === 6000)?.authoredBeat.eventId, "shared-hash", "the held sibling chart is not mutated");
assert.deepEqual(boxingAfter.resolvedEvents.map((event) => event.eventId), ["easy-a", "shared-hash", "shared-hash~chart-boxing-hard", "hard-c"]);
assert.equal(new Set(boxingAfter.resolvedEvents.map((event) => event.eventId)).size, boxingAfter.resolvedEvents.length);
const renderProjection = boxingRuntime[Symbol.for("aerobeat.web-content.internal-render-projection")]();
assert.equal(renderProjection, boxingRuntime.getSnapshot().resolvedEvents, "sibling swaps render the resolved events unchanged");
assert.equal(renderProjection.some((event) => Object.hasOwn(event, "appearanceColor")), false, "sibling punches carry no per-song appearanceColor");

// --- Runtime composites carry their requested modifiers to the sibling -------
const compositeRuntime = createAeroContentRuntime();
await compositeRuntime.loadPackage({ package: easy, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await compositeRuntime.loadSiblingPackages([easy, hard]);
await compositeRuntime.selectVariant("chart-boxing-easy", { modifierIds: ["any_punch"] });
const compositeHard = await compositeRuntime.getSiblingChartEvents("Hard");
assert.equal(compositeHard.variant.provenance.kind, "runtime_composite");
assert.equal(compositeHard.variant.provenance.baseVariantId, "chart-boxing-hard");
assert.deepEqual([...compositeHard.variant.modifierIds], ["any_punch"]);
assert.ok(compositeHard.resolvedEvents.every((event) => event.authoredBeat.modifier === "any_punch"));

// Identity-only speed choices also follow the selected sibling without
// changing authoritative song timestamps or authored targets.
for (const mode of ["flow", "boxing"]) for (const speed of ["speed_slow", "speed_fast"]) {
  await compositeRuntime.selectVariant(`chart-${mode}-easy`);
  const baseline = await compositeRuntime.getSiblingChartEvents("Hard");
  const modifierIds = [speed];
  await compositeRuntime.selectVariant(`chart-${mode}-easy`, { modifierIds });
  const preview = await compositeRuntime.getSiblingChartEvents("Hard");
  assert.deepEqual([...preview.variant.modifierIds], modifierIds);
  assert.deepEqual([...preview.variant.provenance.requestedModifierIds], modifierIds);
  assert.equal(preview.variant.ranked, false);
  assert.equal(preview.variant.localOnly, true);
  assert.deepEqual(preview.resolvedEvents.map((event) => [event.centerTimestampMs, event.authoredBeat]), baseline.resolvedEvents.map((event) => [event.centerTimestampMs, event.authoredBeat]), "sibling identity-only selections preserve chart timing and targets");
}

// Runtime-only hazard IDs are retained when selecting another difficulty.
for (const [mode, modifierIds] of [["flow", ["no_bombs"]], ["flow", ["no_bombs", "no_obstacles"]], ["boxing", ["no_obstacles"]]]) {
  await compositeRuntime.selectVariant(`chart-${mode}-easy`);
  const baseline = await compositeRuntime.getSiblingChartEvents("Hard");
  await compositeRuntime.selectVariant(`chart-${mode}-easy`, { modifierIds });
  const preview = await compositeRuntime.getSiblingChartEvents("Hard");
  assert.deepEqual([...preview.variant.modifierIds], modifierIds);
  assert.deepEqual([...preview.variant.provenance.requestedModifierIds], modifierIds);
  assert.equal(preview.variant.ranked, false);
  assert.equal(preview.variant.localOnly, true);
  assert.deepEqual(preview.resolvedEvents.map((event) => [event.centerTimestampMs, event.authoredBeat]), baseline.resolvedEvents.map((event) => [event.centerTimestampMs, event.authoredBeat]), "sibling charts without the selected hazard keep all original notes/punches and timing");
}

// --- Accessibility requests survive both preview and live sibling swaps ------
for (const mode of ["flow", "boxing"]) for (const hand of ["left", "right"]) {
  const accessible = createAeroContentRuntime();
  await accessible.loadPackage({ package: easy, packageHash: `sha256:${hashJson(easy)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  await accessible.loadSiblingPackages([easy, hard]);
  const modifiers = ["mirror", `one_handed_${hand}`, "seated"];
  await accessible.selectVariant(`chart-${mode}-easy`, { modifierIds: modifiers });
  const selected = accessible.getSnapshot();
  const preview = await accessible.getSiblingChartEvents("Hard");
  assert.equal(preview.variant.mode, mode);
  assert.equal(preview.variant.provenance.baseVariantId, `chart-${mode}-hard`);
  assert.deepEqual([...preview.variant.provenance.requestedModifierIds], modifiers);
  assert.deepEqual([...preview.variant.modifierIds], modifiers);
  assert.equal(preview.variant.ranked, false);
  assert.equal(preview.variant.localOnly, true);
  assert.notEqual(preview.variant.scoreIdentityHash.value, selected.selectedVariant.scoreIdentityHash.value, "sibling retains its own modified chart identity");
  assert.ok(preview.resolvedEvents.length > 0);
  for (const event of preview.resolvedEvents) {
    assert.ok(Object.isFrozen(event) && Object.isFrozen(event.authoredBeat));
    assert.equal(event.variantId, preview.variant.variantId);
    assert.equal(event.chartId, preview.variant.chartId);
    if (mode === "flow") {
      assert.equal(event.authoredBeat.hand, hand, "sibling mirror leaves chosen physical hand selected");
      assert.equal(event.authoredBeat.placement, hand === "left" ? 5 : 6);
    } else {
      assert.equal(event.authoredBeat.type, `straight_${hand}`);
      assert.equal(event.authoredBeat.spatialTarget.targetCell, hand === "left" ? 5 : 6);
    }
  }
  accessible.setPlaybackState({ state: "running", positionMs: 0 });
  const beforeSwap = accessible.getSnapshot();
  await accessible.swapSiblingChart("Hard", { switchAtMs: 4000 });
  const afterSwap = accessible.getSnapshot();
  assert.equal(afterSwap.selectedVariant.variantId, preview.variant.variantId);
  assert.deepEqual([...afterSwap.selectedVariant.provenance.requestedModifierIds], modifiers);
  assert.equal(afterSwap.siblingCharts.activeDifficulty, "Hard");
  const retained = beforeSwap.resolvedEvents.filter((event) => event.centerTimestampMs < 4000);
  retained.forEach((event, index) => assert.equal(afterSwap.resolvedEvents[index], event, "accessible pre-switch events retain exact identity"));
  const incoming = afterSwap.resolvedEvents.filter((event) => event.centerTimestampMs >= 4000);
  assert.deepEqual(incoming.map((event) => event.centerTimestampMs), preview.resolvedEvents.filter((event) => event.centerTimestampMs >= 4000).map((event) => event.centerTimestampMs));
  assert.ok(incoming.every((event) => event.variantId === preview.variant.variantId && event.chartId === preview.variant.chartId));
  for (let index = 1; index < afterSwap.resolvedEvents.length; index += 1) assert.ok(afterSwap.resolvedEvents[index].centerTimestampMs - afterSwap.resolvedEvents[index - 1].centerTimestampMs >= 400);
  accessible.destroy();
}

// --- One-hand recovery across a real live difficulty seam -------------------
for (const mode of ["flow", "boxing"]) for (const gapMs of [100, 400]) {
  const seamEasy = makeSiblingPackage("Easy");
  const seamHard = makeSiblingPackage("Hard");
  for (const [pkg, starts] of [[seamEasy, [(4000 - gapMs) / 500]], [seamHard, [8, 9, 9.8]]]) {
    const chart = pkg.charts.find((entry) => entry.mode === mode);
    const template = chart.beats[0];
    chart.beats = starts.map((start, index) => ({ ...structuredClone(template), start, ...(mode === "boxing" ? { eventId: `seam-${pkg.source.difficulty}-${index}`, sourceEventIds: [`seam-source-${pkg.source.difficulty}-${index}`] } : {}) }));
    rehashSiblingChart(pkg, mode);
  }
  const seamRuntime = createAeroContentRuntime();
  await seamRuntime.loadPackage({ package: seamEasy, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  await seamRuntime.loadSiblingPackages([seamEasy, seamHard]);
  await seamRuntime.selectVariant(`chart-${mode}-easy`, { modifierIds: ["one_handed_left"] });
  const kept = seamRuntime.getSnapshot().resolvedEvents[0];
  const preview = await seamRuntime.getSiblingChartEvents("Hard");
  assert.equal(preview.resolvedEvents[0].centerTimestampMs, 4000, "seam candidate exists before filtering");
  assert.equal(preview.resolvedEvents[0].centerTimestampMs - kept.centerTimestampMs, gapMs, "fixture has a genuine cross-chart 100ms seam, not only >=500ms intra-chart spacing");
  seamRuntime.setPlaybackState({ state: "running", positionMs: 0 });
  await seamRuntime.swapSiblingChart("Hard", { switchAtMs: 4000 });
  const events = seamRuntime.getSnapshot().resolvedEvents;
  assert.equal(events[0], kept, "seam filtering never rewrites the held target");
  assert.deepEqual(events.slice(1).map((event) => event.centerTimestampMs), gapMs < 400 ? [4500, 4900] : [4000, 4500, 4900], `${mode}: sibling seam removes sub-400ms demands but retains the inclusive boundary`);
  seamRuntime.destroy();
}

// A preserved Boxing interval may extend past the difficulty switch itself.
{
  const seamEasy = makeSiblingPackage("Easy");
  const seamHard = makeSiblingPackage("Hard");
  const oldChart = seamEasy.charts.find((chart) => chart.mode === "boxing");
  oldChart.beats = [{ ...structuredClone(oldChart.beats[0]), start: 7, end: 10 }];
  rehashSiblingChart(seamEasy, "boxing");
  const newChart = seamHard.charts.find((chart) => chart.mode === "boxing");
  const template = newChart.beats[0];
  newChart.beats = [8, 9, 10, 10.8, 11.6].map((start, index) => ({ ...structuredClone(template), start, eventId: `cross-seam-${index}`, sourceEventIds: [`cross-seam-source-${index}`] }));
  rehashSiblingChart(seamHard, "boxing");
  const seamRuntime = createAeroContentRuntime();
  await seamRuntime.loadPackage({ package: seamEasy, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  await seamRuntime.loadSiblingPackages([seamEasy, seamHard]);
  await seamRuntime.selectVariant("chart-boxing-easy", { modifierIds: ["one_handed_right"] });
  const held = seamRuntime.getSnapshot().resolvedEvents[0];
  assert.equal(held.intervalEndTimestampMs, 5000);
  seamRuntime.setPlaybackState({ state: "running", positionMs: 0 });
  await seamRuntime.swapSiblingChart("Hard", { switchAtMs: 4000 });
  const events = seamRuntime.getSnapshot().resolvedEvents;
  assert.equal(events[0], held, "sustained target crossing a sibling seam retains exact frozen identity");
  assert.deepEqual(events.slice(1).map((event) => event.centerTimestampMs), [5400, 5800], "incoming demands wait until the preserved interval ends plus 400ms");
  seamRuntime.destroy();
}

// --- New loads drop the held set ---------------------------------------------
await runtime.loadPackage({ package: easy, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.equal(runtime.getSnapshot().siblingCharts, null, "every new load clears the sibling set");

console.log("Sibling chart unit checks passed.");

/**
 * @param {"Easy"|"Normal"|"Hard"} difficulty
 * @param {{sourceId?: string, packageId?: string}} [overrides]
 */
function makeSiblingPackage(difficulty, overrides = {}) {
  const lower = difficulty.toLowerCase();
  const spawnTiming = SPAWN[difficulty];
  const sourceHash = `sha256:${hashBytes(new TextEncoder().encode(`sibling-source-${lower}`))}`;
  const difficultyHash = `sha256:${hashBytes(new TextEncoder().encode(`sibling-difficulty-${lower}`))}`;
  const boxingBeats = BOXING_BEATS[difficulty].map(([start, eventId], index) => index % 2 === 0
    ? { start, type: "straight_left", eventId, sourceEventIds: [`source-${eventId}-${lower}`], spatialTarget: { targetCell: 5, acceptedSubcells: [20, 21], sourceCell: 9, qualificationMs: 100 } }
    : { start, type: "straight_right", eventId, sourceEventIds: [`source-${eventId}-${lower}`], spatialTarget: { targetCell: 6, acceptedSubcells: [26, 27], sourceCell: 5, entryDirection: "left" } });
  const boxingChart = { schemaId: "aerobeat.chart.boxing.v1", schemaVersion: 1, recordVersion: 1, chartId: `chart-boxing-${lower}`, chartName: `Boxing ${difficulty}`, mode: "boxing", difficulty, prototype: { contractId: "aerobeat.boxing.prototype.v1", recipeVersion: "1.0.0", rulesetId: "boxing_collider_v1", rulesetVersion: "1.0.0", sourceHash, recipeHash: `sha256:${"1".repeat(64)}`, rulesetHash: `sha256:${"2".repeat(64)}`, contentHash: `sha256:${hashJson({ beats: boxingBeats, sourceHash, rulesetId: "boxing_collider_v1" })}`, modifiers: [], regenerationRequiredFor: [] }, beats: boxingBeats };
  const flowBeats = FLOW_STARTS[difficulty].map((start, index) => ({ start, type: "note", hand: index % 2 === 0 ? "left" : "right", placement: index % 12, requiresDirection: true, angleOffset: 0, direction: index % 8 }));
  const flowContentHash = `sha256:${hashJson({ beats: flowBeats, rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], notePalette: null })}`;
  const flowChart = { schemaId: "aerobeat.chart.flow.v5", schemaVersion: 5, recordVersion: 2, rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], chartId: `chart-flow-${lower}`, chartName: `Flow ${difficulty}`, mode: "flow", difficulty, notePalette: null, contentHash: flowContentHash, beats: flowBeats };
  const charts = [boxingChart, flowChart];
  const provenance = { sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"1".repeat(64)}`, sourceDifficultyPath: `${difficulty}.dat`, sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: difficultyHash };
  return {
    schemaId: "aerobeat.song-package.v6", schemaVersion: 6, packageVersion: "6.0.0", packageId: overrides.packageId ?? `package-sibling-${lower}`, songId: "song-sibling", songName: "Sibling Song", notePalette: null,
    source: { provider: "community", sourceId: overrides.sourceId ?? "sibling-map", sourceVersionHash: "sibling-version", difficulty, ...provenance, sourceHash, spawnTiming: structuredClone(spawnTiming), obstacleContract: "normalized_obstacle_v2" },
    song: { schemaId: "aerobeat.song.v1", schemaVersion: 1, recordVersion: 1, songId: "song-sibling", songName: "Sibling Song", durationSec: 10, audio: { filePath: "song.ogg", contentHash: `sha256:${audioHash}` }, timing: { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] } },
    charts,
    sets: charts.map((chart, index) => ({ schemaId: "aerobeat.set.v1", schemaVersion: 1, recordVersion: 1, setId: `set-${lower}-${index}`, setName: chart.chartName, songId: "song-sibling", chartId: chart.chartId })),
    recipeDefinitions: [], rulesetDefinitions: [],
    conversionTrace: { notePalette: null, spawnTiming: structuredClone(spawnTiming), boxing: [{ chartId: boxingChart.chartId, spawnTiming: structuredClone(spawnTiming) }], flow: [{ difficulty, events: [], obstacleContract: "normalized_obstacle_v2", rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], sourceHash, ...provenance, spawnTiming: structuredClone(spawnTiming), notePalette: null, contentHash: flowContentHash }] },
    presentationSuggestion: null
  };
}
/** @param {Record<string, unknown>} pkg @param {string} mode */
function rehashSiblingChart(pkg, mode) {
  const chart = pkg.charts.find((entry) => entry.mode === mode);
  if (mode === "flow") {
    chart.contentHash = `sha256:${hashJson({ beats: chart.beats, rulesetId: chart.rulesetId, rulesetVariants: chart.rulesetVariants, notePalette: chart.notePalette })}`;
    pkg.conversionTrace.flow[0].contentHash = chart.contentHash;
  } else chart.prototype.contentHash = `sha256:${hashJson({ beats: chart.beats, sourceHash: chart.prototype.sourceHash, rulesetId: chart.prototype.rulesetId })}`;
}

/** @param {number} njs @param {number} offset @param {number} halfJumpDurationBeats @param {number} reactionTimeMs @param {number} jumpDistanceMeters */
function spawnTimingFor(njs, offset, halfJumpDurationBeats, reactionTimeMs, jumpDistanceMeters) {
  return Object.freeze({ schema: "aerobeat/beatsaber_spawn_timing", version: 1, algorithm: "beatsaber_core_hjd_v1", bpm: 120, noteJumpMovementSpeed: njs, noteJumpStartBeatOffset: offset, maxHalfJumpDistance: 17.999, startHalfJumpDurationBeats: 4, minimumHalfJumpDurationBeats: 0.25, halfJumpDurationBeats, reactionTimeMs, jumpDistanceMeters });
}
/** @param {string} expected */
function hasCode(expected) { return (/** @type {unknown} */ error) => Boolean(error && typeof error === "object" && "code" in error && error.code === expected); }
/** @param {Uint8Array} bytes */
function hashBytes(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
/** @param {unknown} value */
function hashJson(value) { return hashBytes(new TextEncoder().encode(JSON.stringify(sortKeys(value)))); }
/** @param {unknown} value @returns {unknown} */
function sortKeys(value) { if (Array.isArray(value)) return value.map(sortKeys); if (value && typeof value === "object") { /** @type {Record<string, unknown>} */ const result = {}; for (const key of Object.keys(value).sort()) result[key] = sortKeys(/** @type {Record<string, unknown>} */ (value)[key]); return result; } return value; }
