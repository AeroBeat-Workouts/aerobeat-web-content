// @ts-check
import assert from "node:assert/strict";
import { canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, prefixedSha256, validateAuthoredPackage } from "@aerobeat/web-content-authoring";
import { composeRuntimeVariant, createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";
import { filterCameraFlowChains, longestFlowChain } from "../src/flow-chain-filter.js";
import { transformRuntimeBeats } from "../src/runtime-modifiers.js";

const chainNote = (placement, direction, start = 1, hand = "left", angleOffset = 0) => ({ type: "note", placement, requiresDirection: direction !== 8, ...(direction !== 8 ? { direction } : {}), angleOffset, start, hand });
for (const [input, hitOrder] of [
  [[[0, 0], [1, 8]], [0]],
  [[[0, 0], [4, 0]], [1, 0]],
  [[[0, 0], [4, 4]], [1, 0]],
  [[[0, 0], [4, 4], [5, 2], [6, 8]], [3, 2, 1, 0]],
  [[[0, 4], [8, 6]], [0]]
]) {
  const notes = input.map(([cell, direction]) => chainNote(cell, direction));
  assert.deepEqual(longestFlowChain(notes), hitOrder, "approved eight-direction/45-degree golden");
  const filtered = filterCameraFlowChains(notes);
  assert.equal(filtered.droppedNotes, notes.length - hitOrder.length);
  assert.deepEqual(filtered.beats, notes.filter((_, index) => hitOrder.includes(index)), "retained source order, not hit order");
}
assert.deepEqual(longestFlowChain([chainNote(0, 8), chainNote(1, 8), chainNote(0, 8)]), [0, 1, 2], "distinct notes may revisit a cell");
assert.deepEqual(longestFlowChain([chainNote(0, 8), chainNote(0, 8)]), [0], "zero-delta is not a direction; stable first note survives");
assert.deepEqual(longestFlowChain([chainNote(0, 0, 1, "left", 45), chainNote(1, 8)]), [1, 0], "native counter-clockwise angle offset changes valid hit order");
assert.deepEqual(longestFlowChain([chainNote(0, 0, 1, "left", -45), chainNote(1, 8)]), [0, 1], "45-degree boundary includes signed native offset");
const isolated = [chainNote(0, 0), chainNote(1, 8, 1 + Number.EPSILON), chainNote(1, 8, 1, "right")];
assert.equal(filterCameraFlowChains(isolated).beats, isolated, "exact beat and hand isolation with original bytes/objects retained");

// Genuine small native excerpts, NOT a synthetic failing-source claim. Source:
// b769 stored packet compressed SHA256 3e0cbf2530a43ff8626033de2b953efd09e7669e6e72d1680050ce59218cd85b.
// Native Flow array indices348/349 and977/978; directions use native codes (6=down-left).
const realPairs = [
  [chainNote(9, 1, 175.26198), chainNote(0, 4, 175.26198, "right")],
  [chainNote(10, 7, 461.26198), chainNote(8, 6, 461.26198, "right")]
];
for (const pair of realPairs) {
  const original = structuredClone(pair);
  const remapped = pair.map((beat) => ({ ...beat, hand: "left" }));
  assert.equal(filterCameraFlowChains(remapped).droppedNotes, 1, "actual camera remap creates one incompatible demand");
  assert.deepEqual(transformRuntimeBeats(structuredClone(pair), [], undefined, { cameraFlow: true }), [pair[0]], "actual modifier seam keeps the original first native note");
  assert.deepEqual(transformRuntimeBeats(structuredClone(pair), []), pair, "XR leaves genuine opposite-hand notes untouched");
  const exemptCopy = structuredClone(pair);
  assert.deepEqual(transformRuntimeBeats(exemptCopy, [], undefined, { cameraFlow: true, nearHandExempt: new Set(exemptCopy) }), pair, "full choreography exemption remains unchanged");
  assert.deepEqual(pair, original);
}

// Synthetic source, through the actual public authoring converter and content
// runtime. This is SDK source-boundary evidence, not browser/physical acceptance.
const note = (placement, hand, start, sourceIndex, direction = 2) => ({ cell: (2 - Math.floor(placement / 4)) * 4 + placement % 4, hand, start, sourceIndex, direction, angleOffset: 0 });
const source = { colorNotes: [note(3, "left", 2, 0), note(0, "right", 4, 1), note(2, "left", 6, 2), note(3, "left", 8, 3), note(0, "right", 8, 4), note(3, "left", 10, 5), note(1, "left", 10, 6), note(3, "left", 14, 7)], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const originalSource = structuredClone(source);
const audio = new TextEncoder().encode("synthetic camera nearhand audio");
const { createHash } = await import("node:crypto");
const audioContentHash = `sha256:${createHash("sha256").update(audio).digest("hex")}`;
const options = { difficulty: /** @type {const} */ ("Easy"), songToken: "camera-nearhand", songName: "Camera nearhand fixture", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 0), sourceProvider: "synthetic", sourceId: "camera-nearhand", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"0".repeat(64)}`, sourceDifficultyPath: "Easy.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: `sha256:${"0".repeat(64)}`, notePalette: null, audioPath: "song.ogg", audioContentHash };
const converted = await convertDifficulty(source, options);
const normal = await convertDifficulty(source, { ...options, difficulty: "Normal", sourceDifficultyPath: "Normal.dat" });
const easyPackage = await selectedFixture(converted.package);
const normalPackage = await selectedFixture(normal.package);
const untouched = structuredClone(easyPackage);
const validated = await validateRuntimePackage(easyPackage);
const base = validated.variants.find((variant) => variant.mode === "flow");
assert.ok(base);
const boxing = validated.variants.find((variant) => variant.mode === "boxing");
assert.ok(boxing);
assert.equal(await composeRuntimeVariant(boxing, [], validated.packageId, { inputKind: "camera" }), boxing, "Boxing camera retains exact original object/identity");
assert.equal(await composeRuntimeVariant(base, [], validated.packageId, { inputKind: "xr" }), base, "XR retains authored identity");
const boxingMirrorCamera = await composeRuntimeVariant(boxing, ["mirror"], validated.packageId, { inputKind: "camera" });
const boxingMirrorXr = await composeRuntimeVariant(boxing, ["mirror"], validated.packageId, { inputKind: "xr" });
assert.deepEqual(boxingMirrorCamera, boxingMirrorXr, "Boxing context never changes existing modifier output or identity");
const safe = await convertDifficulty({ ...source, colorNotes: [note(1, "left", 2, 0)] }, options);
const safeValidated = await validateRuntimePackage(safe.package);
const safeFlow = safeValidated.variants.find((variant) => variant.mode === "flow");
assert.ok(safeFlow);
assert.equal(await composeRuntimeVariant(safeFlow, [], safeValidated.packageId, { inputKind: "camera" }), safeFlow, "no applicable correction retains exact authored Flow object/identity");
assert.deepEqual(await composeRuntimeVariant(safeFlow, ["mirror"], safeValidated.packageId, { inputKind: "camera" }), await composeRuntimeVariant(safeFlow, ["mirror"], safeValidated.packageId, { inputKind: "xr" }), "no applicable correction preserves existing Mirror identity");
const runtime = createAeroContentRuntime();
await runtime.loadPackage({ package: easyPackage, assets: [{ path: "song.ogg", hash: audioContentHash, bytes: audio }] });
const flowId = base.variantId;
const camera = await runtime.selectVariant(flowId, { inputKind: "camera" });
const at = (start) => runtime.getSnapshot().resolvedEvents.filter((event) => event.authoredBeat.start === start).map((event) => ({ ...event.authoredBeat }));
const authoredAt = (start) => easyPackage.charts.find((chart) => chart.mode === "flow").beats.filter((beat) => beat.start === start);
assert.equal(camera.provenance.playedInputKind, "camera");
assert.equal(camera.ranked, false);
for (const pair of realPairs) assert.deepEqual(at(pair[0].start), [pair[0]], "public camera events drop the incompatible remapped note and retain first unchanged");
assert.equal(camera.chart.beats.length, base.chart.beats.length - 2, "runtime counts bind the two filtered demands");
assert.equal(camera.chart.contentHash, await prefixedSha256(canonicalJson({ beats: camera.chart.beats, rulesetId: camera.chart.rulesetId, rulesetVariants: camera.chart.rulesetVariants, notePalette: camera.chart.notePalette })), "map integrity binds filtered notes");
assert.equal(`sha256:${camera.mapHash.value}`, camera.chart.contentHash);
const scoreProjection = Object.fromEntries(Object.entries(camera.chart).filter(([key]) => !["notePalette", "contentHash", "rulesetVariants"].includes(key)));
scoreProjection.schemaId = "aerobeat.chart.flow.v4";
scoreProjection.schemaVersion = 4;
const scoringMapHashValue = (await prefixedSha256(canonicalJson(scoreProjection))).slice(7);
assert.equal(`sha256:${camera.scoreIdentityHash.value}`, await prefixedSha256(canonicalJson({ packageId: validated.packageId, chartId: camera.chartId, rulesetId: camera.rulesetId, recipeId: camera.recipeId, modifiers: [], mapHashValue: scoringMapHashValue, ranked: false })), "score identity binds the filtered scoring projection");
const extendedCamera = await composeRuntimeVariant(camera, ["no_bombs"], validated.packageId);
const directCamera = await composeRuntimeVariant(base, ["no_bombs"], validated.packageId, { inputKind: "camera" });
assert.deepEqual(extendedCamera, directCamera, "extending a camera composite recomposes from the immutable root with inherited context");
assert.ok(Object.isFrozen(camera.provenance));
for (const [start, hand] of [[2, "right"], [4, "left"]]) {
  assert.deepEqual(at(start), authoredAt(start).map((beat) => ({ ...beat, hand })), "only hand changes, not cell/time/direction/source");
}
assert.deepEqual(at(6), authoredAt(6), "opposite inner column stays authored");
assert.deepEqual(at(8), authoredAt(8), "existing exact crossed-pair converter result stays unchanged");
assert.equal(at(10).find((beat) => beat.placement === 3).hand, "right", "no blanket all-pairs exemption");
assert.deepEqual(at(12), authoredAt(12), "actual retained emitted beat provenance exempts appended turn swing pairs");
assert.equal(at(14)[0].hand, "right", "same time but different beat is not exempt");
assert.deepEqual(at(16).map((beat) => beat.hand).sort(), ["left", "right"], "one emitted provenance occurrence exempts only one duplicate");
const cameraSnapshot = runtime.getSnapshot();
const cameraBeats = at(2);
await runtime.selectVariant(flowId);
assert.equal(runtime.getSnapshot().selectedVariant.variantId, camera.variantId, "omitted context preserves camera cache");
assert.deepEqual(at(2), cameraBeats);
await runtime.selectVariant(flowId, { inputKind: "xr" });
assert.equal(runtime.getSnapshot().selectedVariant.variantId, base.variantId);
assert.equal(at(2)[0].hand, "left");
for (const pair of realPairs) assert.deepEqual(at(pair[0].start), pair, "XR public events preserve both genuine native notes");
await runtime.selectVariant(flowId, { inputKind: "camera" });
assert.equal(runtime.getSnapshot().selectedVariant.variantId, cameraSnapshot.selectedVariant.variantId, "camera cache cannot be poisoned by XR");
const mirrored = await runtime.selectVariant(flowId, { modifierIds: ["mirror"] });
assert.equal(at(2)[0].hand, "left");
assert.equal(at(2)[0].placement, 0);
assert.equal(at(2)[0].direction, 3, "Mirror direction remains reflected, near-hand does not reflect again");
assert.deepEqual(at(12).map((beat) => [beat.hand, beat.placement]).sort(), [["left", 3], ["right", 0]], "exemption follows exact beat through Mirror");
assert.notEqual(mirrored.variantId, camera.variantId);
for (const hand of ["left", "right"]) {
  const modifiers = [`one_handed_${hand}`, "mirror"];
  await runtime.selectVariant(flowId, { modifierIds: modifiers, inputKind: "camera" });
  assert.ok(runtime.getSnapshot().resolvedEvents.every((event) => event.authoredBeat.hand === hand));
  const xr = await composeRuntimeVariant(base, modifiers, validated.packageId, { inputKind: "xr" });
  assert.equal(runtime.getSnapshot().selectedVariant.variantId, xr.variantId, "explicit physical hand preserves existing XR/accessibility identity");
}
await runtime.selectVariant(flowId, { inputKind: "camera" });
await runtime.loadSiblingPackages([easyPackage, normalPackage]);
const cameraSibling = await runtime.getSiblingChartEvents("Normal");
for (const pair of realPairs) assert.deepEqual(cameraSibling.resolvedEvents.filter((event) => event.authoredBeat.start === pair[0].start).map((event) => ({ ...event.authoredBeat })), [pair[0]], "sibling camera composition applies the same genuine correction");
assert.equal(cameraSibling.resolvedEvents.find((event) => event.authoredBeat.start === 2).authoredBeat.hand, "right");
runtime.setPlaybackState({ state: "running", positionMs: 0 });
const frozen = runtime.getSnapshot();
await assert.rejects(() => runtime.selectVariant(flowId, { inputKind: "xr" }), { code: "variant_swap_running" });
assert.equal(runtime.getSnapshot(), frozen, "context refusal is atomic");
await runtime.selectVariant(boxing.variantId); // Native mode transition omits context.
assert.equal(runtime.getSnapshot().selectedVariant.variantId, boxing.variantId);
await runtime.selectVariant(flowId);
assert.equal(at(2)[0].hand, "right", "Flow->Boxing->Flow retains frozen camera context");
await runtime.swapSiblingChart("Normal", { switchAtMs: 3000 });
assert.equal(runtime.getSnapshot().resolvedEvents.find((event) => event.authoredBeat.start === 14).authoredBeat.hand, "right");
runtime.setPlaybackState({ state: "paused", positionMs: 0 });
const frozenPaused = runtime.getSnapshot();
await assert.rejects(() => runtime.selectVariant(flowId, { inputKind: "xr" }), { code: "variant_swap_running" });
assert.equal(runtime.getSnapshot(), frozenPaused, "paused selection context refusal is atomic");
await assert.rejects(() => runtime.swapFutureVariant(flowId, { inputKind: "xr" }), { code: "variant_swap_running" });
assert.equal(runtime.getSnapshot(), frozenPaused, "paused future context refusal is atomic");
runtime.setPlaybackState({ state: "idle", positionMs: 0 });
await runtime.selectVariant(flowId, { inputKind: "xr" });
const xrSibling = await runtime.getSiblingChartEvents("Normal");
assert.equal(xrSibling.resolvedEvents.find((event) => event.authoredBeat.start === 2).authoredBeat.hand, "left", "sibling cache partitions camera/XR across new idle runs");
await runtime.selectVariant(flowId, { inputKind: "camera" });
runtime.setPlaybackState({ state: "paused", positionMs: 0 });
await runtime.swapFutureVariant(flowId, { inputKind: "camera" });
assert.equal(at(2)[0].hand, "right");
await runtime.swapFutureVariant(boxing.variantId);
await runtime.swapFutureVariant(flowId);
assert.equal(at(2)[0].hand, "right", "paused transitions preserve omitted context too");
await assert.rejects(() => runtime.selectVariant(flowId, { inputKind: /** @type {'camera'} */ (/** @type {unknown} */ ("bad")) }), { code: "selection_invalid" });
assert.deepEqual(easyPackage, untouched, "validated source bytes/trace never mutate");
assert.deepEqual(source, originalSource);
runtime.destroy();

// A paused swap can yield at the existing content gate; resuming during that
// wait must not publish any changed chart into the running session.
let hold = false;
let release = () => {};
let entered = () => {};
const enteredGate = new Promise((resolve) => { entered = () => resolve(undefined); });
const heldGate = new Promise((resolve) => { release = () => resolve(undefined); });
const gated = createAeroContentRuntime({ beforeContentWork: () => {
  if (!hold) return;
  entered();
  return heldGate;
} });
await gated.loadPackage({ package: easyPackage, assets: [{ path: "song.ogg", hash: audioContentHash, bytes: audio }] });
await gated.selectVariant(flowId, { inputKind: "xr" });
gated.setPlaybackState({ state: "paused", positionMs: 0 });
hold = true;
const pending = gated.swapFutureVariant(flowId, { inputKind: "xr", modifierIds: ["mirror"] });
await enteredGate;
gated.setPlaybackState({ state: "running", positionMs: 0 });
const frozenDuringGate = gated.getSnapshot();
hold = false;
release();
await assert.rejects(() => pending, { code: "variant_swap_not_paused" });
assert.equal(gated.getSnapshot(), frozenDuringGate);
await gated.selectVariant(flowId, { inputKind: "xr" });
assert.equal(gated.getSnapshot().resolvedEvents[0].authoredBeat.hand, "left");
gated.destroy();
console.log("Camera Flow near-hand public authoring/runtime composition, source preservation, provenance multiplicity, accessibility and frozen sibling context passed.");

/** Build the same appended-beat trace shape emitted by selected-musical-edits. */
async function selectedFixture(packageValue) {
  const pkg = structuredClone(packageValue);
  const flow = pkg.charts.find((chart) => chart.mode === "flow");
  const trace = pkg.conversionTrace.flow[0];
  const reason = "selected-v1 derived song-modifier choreography";
  const swings = [{ start: 12, type: "note", hand: "left", placement: 3, requiresDirection: true, direction: 2, angleOffset: 0 }, { start: 12, type: "note", hand: "right", placement: 0, requiresDirection: true, direction: 3, angleOffset: 0 }];
  const duplicate = { start: 16, type: "note", hand: "left", placement: 3, requiresDirection: true, direction: 2, angleOffset: 0 };
  for (const beat of [...swings, duplicate]) trace.events.push({ start: beat.start, sourceFamily: "note", result: { action: "emit", reason, beat: structuredClone(beat) } });
  trace.events.push({ start: 16, sourceFamily: "note", result: { action: "emit", reason: "ordinary", beat: structuredClone(duplicate) } });
  // A marked trace at the same time but with a different direction must not exempt.
  trace.events.push({ start: 14, sourceFamily: "note", result: { action: "emit", reason, beat: { ...duplicate, start: 14, direction: 7 } } });
  const realNotes = structuredClone(realPairs.flat());
  for (const beat of realNotes) trace.events.push({ start: beat.start, sourceFamily: "note", result: { action: "emit", reason: "ordinary", beat: structuredClone(beat) } });
  flow.beats.push(...swings, duplicate, structuredClone(duplicate), ...realNotes);
  flow.beats.sort((a, b) => a.start - b.start);
  flow.contentHash = await prefixedSha256(canonicalJson({ beats: flow.beats, rulesetId: flow.rulesetId, rulesetVariants: flow.rulesetVariants, notePalette: flow.notePalette }));
  trace.contentHash = flow.contentHash;
  const admission = await validateAuthoredPackage(pkg);
  assert.equal(admission.valid, true, JSON.stringify(admission.issues));
  return pkg;
}
