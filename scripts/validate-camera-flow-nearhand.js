// @ts-check
import assert from "node:assert/strict";
import "./validate-camera-flow-chords.js";
import { canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, prefixedSha256, validateAuthoredPackage } from "@aerobeat/web-content-authoring";
import { composeRuntimeVariant, createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";

// Synthetic source, through the actual public authoring converter and content
// runtime. This is SDK source-boundary evidence, not browser/physical acceptance.
const note = (placement, hand, start, sourceIndex, direction = 2) => ({ cell: (2 - Math.floor(placement / 4)) * 4 + placement % 4, hand, start, sourceIndex, direction, angleOffset: 0 });
const source = { colorNotes: [note(3, "left", 2, 0), note(0, "right", 4, 1), note(2, "left", 6, 2), note(3, "left", 8, 3), note(0, "right", 8, 4), note(3, "left", 10, 5), note(1, "left", 10, 6), note(3, "left", 14, 7)], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const originalSource = structuredClone(source);
const audio = new TextEncoder().encode("synthetic camera nearhand audio");
const { createHash } = await import("node:crypto");
const audioContentHash = `sha256:${createHash("sha256").update(audio).digest("hex")}`;
const options = { difficulty: /** @type {const} */ ("Easy"), songToken: "camera-nearhand", songName: "Camera nearhand fixture", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 0), sourceProvider: "synthetic", sourceId: "camera-nearhand", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"0".repeat(64)}`, sourceDifficultyPath: "Easy.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: `sha256:${"0".repeat(64)}`, notePalette: null, audioPath: "song.ogg", audioContentHash };
const blocked = await convertDifficulty({ ...source, colorNotes: [note(4, "left", 2, 0), note(8, "right", 2, 1)] }, options);
const blockedPackage = await validateRuntimePackage(blocked.package);
const blockedFlow = blockedPackage.variants.find((variant) => variant.mode === "flow");
assert.ok(blockedFlow);
assert.deepEqual(blocked.package.charts.find((chart) => chart.mode === "flow").beats.map(({ placement, hand }) => [placement, hand]), [[4, "left"], [8, "right"]]);
assert.equal(await composeRuntimeVariant(blockedFlow, [], blockedPackage.packageId, { inputKind: "camera" }), blockedFlow, "a blocked move alone must not change authored identity or ranking");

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
  flow.beats.push(...swings, duplicate, structuredClone(duplicate));
  flow.beats.sort((a, b) => a.start - b.start);
  flow.contentHash = await prefixedSha256(canonicalJson({ beats: flow.beats, rulesetId: flow.rulesetId, rulesetVariants: flow.rulesetVariants, notePalette: flow.notePalette }));
  trace.contentHash = flow.contentHash;
  const admission = await validateAuthoredPackage(pkg);
  assert.equal(admission.valid, true, JSON.stringify(admission.issues));
  return pkg;
}
