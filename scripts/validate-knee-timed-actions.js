// @ts-check
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { composeKneeTimedActions, composeRuntimeVariant, createAeroContentRuntime, retainOneHandedTimedEvents, transformMusicalKneeCues, validateRuntimePackage } from "../src/index.js";
import { canonicalJson, sha256Hex } from "../src/runtime-data.js";

const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
const audioBytes = new TextEncoder().encode("knee-composer-source-fixture-audio");
const audioHash = `sha256:${await sha256Hex(audioBytes)}`;
fixture.package.song.audio = { filePath: "song.ogg", contentHash: audioHash };
const validated = await validateRuntimePackage(fixture.package);
// Use real package admission, runtime resolution, and ordinary modifier derivation.
const runtime = createAeroContentRuntime();
await runtime.loadPackage({ package: fixture.package, assets: [{ path: "song.ogg", bytes: audioBytes, hash: audioHash }] });
const flowSnapshot = runtime.getSnapshot();
assert.equal(flowSnapshot.state, "ready");
assert.equal(flowSnapshot.selectedVariant.mode, "flow");
const boxingVariant = flowSnapshot.variants.find((variant) => variant.mode === "boxing");
await runtime.selectVariant(boxingVariant.variantId);
const snapshot = runtime.getSnapshot();
const cue = { eventId: "drop-left", sourceCandidateId: "analysis-drop-1", actionType: "knee_drop_left", endpointSide: "left", placement: { kind: "calibrated_upper_reach", side: "left" }, hands: ["left", "right"], phases: { prepareStartMs: 700, holdStartMs: 1000, descentStartMs: 1200, contactMs: 1345, recoveryEndMs: 1600 } };
const compose = (actions = [cue], input = snapshot) => composeKneeTimedActions(input, actions);
const result = await compose();
assert.equal(await compose([], flowSnapshot), flowSnapshot, "empty cues preserve ordinary Flow exactly");
const flowResult = await compose([cue], flowSnapshot);
assert.equal(flowResult.selectedVariant.mode, "flow");
assert.equal(flowResult.selectedVariant.rulesetId, "flow_colliders_v1");
assert.equal(flowResult.packageId, flowSnapshot.packageId);
assert.equal(flowResult.lineage, flowSnapshot.lineage);
assert.equal(flowResult.selectedVariant.chartId, flowSnapshot.selectedVariant.chartId);
assert.equal(flowResult.selectedVariant.mapHash, flowSnapshot.selectedVariant.mapHash);
assert.equal(flowResult.selectedVariant.ranked, false);
assert.equal(flowResult.selectedVariant.localOnly, true);
assert.deepEqual(flowResult.selectedVariant.modifierIds, ["knee_drop_upper_body_v1"]);
assert.notDeepEqual(flowResult.selectedVariant.scoreIdentityHash, flowSnapshot.selectedVariant.scoreIdentityHash);
assert.equal(flowResult.resolvedEvents.length, flowSnapshot.resolvedEvents.length + 1);
const flowDrop = flowResult.resolvedEvents.find((event) => event.eventId === cue.eventId);
assert.equal(canonicalJson(flowDrop), canonicalJson({
  schema: "aerobeat/resolved_content_event", version: 3,
  eventId: cue.eventId, sourceCandidateId: cue.sourceCandidateId,
  variantId: flowResult.selectedVariant.variantId, chartId: flowSnapshot.selectedVariant.chartId,
  type: cue.actionType, centerTimestampMs: cue.phases.contactMs,
  endpointSide: cue.endpointSide, placement: cue.placement, hands: cue.hands, phases: cue.phases
}));
for (const event of flowSnapshot.resolvedEvents) {
  const retained = flowResult.resolvedEvents.find((entry) => entry.eventId === event.eventId);
  assert.equal(retained.authoredBeat, event.authoredBeat);
  assert.deepEqual({ ...retained, variantId: event.variantId }, event, "ordinary Flow event geometry/timing/lineage are unchanged");
}
for (const event of flowResult.resolvedEvents) assert.equal(event.variantId, flowResult.selectedVariant.variantId);
const flowPlan = flowResult.selectedVariant.provenance.timedActionPlanHash;
assert.equal(flowPlan.value, await sha256Hex(canonicalJson({ packageId: flowSnapshot.packageId, chartId: flowSnapshot.selectedVariant.chartId, retainedOrdinaryEventIds: flowSnapshot.resolvedEvents.map((event) => event.eventId).sort(), actions: [cue] })));
assert.equal(flowResult.selectedVariant.scoreIdentityHash.value, await sha256Hex(canonicalJson({ packageId: flowSnapshot.packageId, chartId: flowSnapshot.selectedVariant.chartId, baseVariantId: flowSnapshot.selectedVariant.variantId, baseScoreIdentityHash: flowSnapshot.selectedVariant.scoreIdentityHash, modifiers: ["knee_drop_upper_body_v1"], timedActionPlanHash: flowPlan, ranked: false })));
assert.deepEqual(await compose([cue], flowSnapshot), flowResult, "real Flow composition is deterministic");
for (const changed of [{ ...cue, hands: ["left"] }, { ...cue, phases: { ...cue.phases, recoveryEndMs: 1601 } }]) {
  assert.notDeepEqual((await compose([changed], flowSnapshot)).selectedVariant.scoreIdentityHash, flowResult.selectedVariant.scoreIdentityHash);
}
await assert.rejects(() => compose([cue, cue], flowSnapshot), { code: "knee_timed_action_duplicate" });
await assert.rejects(() => compose([{ ...cue, eventId: flowSnapshot.resolvedEvents[0].eventId }], flowSnapshot), { code: "knee_timed_action_duplicate" });
await assert.rejects(() => compose([cue], flowResult), { code: "knee_timed_action_invalid" });
for (const key of ["variantId", "chartId"]) {
  const mismatched = { ...flowSnapshot, resolvedEvents: flowSnapshot.resolvedEvents.map((event, index) => index === 0 ? { ...event, [key]: "foreign" } : event) };
  await assert.rejects(() => compose([cue], mismatched), { code: "knee_timed_action_invalid" });
}
for (const [mode, rulesetId] of [
  ["boxing", "boxing_collider_knee_v1"],
  ["boxing", "boxing_semantic_track_v1"],
  ["boxing", "boxing_hidden_v1"],
  ["flow", "boxing_collider_v1"],
  ["flow", "boxing_collider_vr_v1"],
  ["boxing", "flow_colliders_v1"],
  ["flow", "flow_grid_v2"]
]) {
  const unsupported = { ...snapshot, selectedVariant: { ...snapshot.selectedVariant, mode, rulesetId } };
  assert.equal(await compose([], unsupported), unsupported, "empty cues do not narrow ordinary content domains");
  await assert.rejects(() => compose([cue], unsupported), { code: "knee_timed_action_invalid" });
}
// Focused producer-domain fixture; full VR package/consumer proof remains parent-owned.
const vrSnapshot = { ...snapshot, selectedVariant: { ...snapshot.selectedVariant, rulesetId: "boxing_collider_vr_v1" } };
assert.equal((await compose([cue], vrSnapshot)).selectedVariant.rulesetId, "boxing_collider_vr_v1");
assert.equal(await compose([]), snapshot);
assert.deepEqual(await compose(), result, "identical normal inputs are deterministic");
assert.equal(result.packageId, snapshot.packageId);
assert.equal(result.lineage, snapshot.lineage);
assert.equal(result.selectedVariant.chartId, snapshot.selectedVariant.chartId);
assert.equal(result.selectedVariant.mapHash, snapshot.selectedVariant.mapHash);
assert.equal(result.selectedVariant.ranked, false);
assert.equal(result.selectedVariant.localOnly, true);
assert.deepEqual(result.selectedVariant.modifierIds, ["knee_drop_upper_body_v1"]);
assert.notDeepEqual(result.selectedVariant.scoreIdentityHash, snapshot.selectedVariant.scoreIdentityHash);
assert.equal(result.resolvedEvents.length, snapshot.resolvedEvents.length + 1);
assert.equal(Object.hasOwn(result, "renderEvents"), false);
const withRender = await compose([cue], { ...snapshot, renderEvents: snapshot.resolvedEvents });
assert.equal(withRender.renderEvents, withRender.resolvedEvents);
const drop = result.resolvedEvents.find((event) => event.eventId === cue.eventId);
assert.equal(drop.schema, "aerobeat/resolved_content_event");
assert.equal(drop.version, 3);
assert.equal(drop.type, "knee_drop_left");
assert.equal(drop.centerTimestampMs, 1345, "contact is already final chart time, including any manifest lead; do not infer a beat or re-add an offset");
assert.equal(Object.hasOwn(drop, "authoredBeat"), false);
assert.equal(drop.sourceCandidateId, cue.sourceCandidateId);
assert.deepEqual(drop.hands, ["left", "right"]);
assert.equal(drop.chartId, snapshot.selectedVariant.chartId);
for (const event of snapshot.resolvedEvents) {
  const derived = result.resolvedEvents.find((entry) => entry.eventId === event.eventId);
  assert.equal(derived.authoredBeat, event.authoredBeat, "preserve exact ordinary beats, geometry and lineage");
  assert.deepEqual({ ...derived, variantId: event.variantId }, event);
}
for (const event of result.resolvedEvents) assert.equal(event.variantId, result.selectedVariant.variantId);
const plan = result.selectedVariant.provenance.timedActionPlanHash;
assert.equal(plan.value, await sha256Hex(canonicalJson({ packageId: snapshot.packageId, chartId: snapshot.selectedVariant.chartId, retainedOrdinaryEventIds: snapshot.resolvedEvents.map((event) => event.eventId).sort(), actions: [cue] })));
const score = result.selectedVariant.scoreIdentityHash;
assert.equal(score.value, await sha256Hex(canonicalJson({ packageId: snapshot.packageId, chartId: snapshot.selectedVariant.chartId, baseVariantId: snapshot.selectedVariant.variantId, baseScoreIdentityHash: snapshot.selectedVariant.scoreIdentityHash, modifiers: ["knee_drop_upper_body_v1"], timedActionPlanHash: plan, ranked: false })));
for (const changed of [
  { ...cue, phases: { ...cue.phases, contactMs: 1346 } },
  { ...cue, hands: ["left"] },
  { ...cue, hands: ["right"] },
  { ...cue, actionType: "knee_drop_right", endpointSide: "right", placement: { kind: "calibrated_upper_reach", side: "right" } }
]) {
  const next = await compose([changed]);
  assert.notDeepEqual(next.selectedVariant.scoreIdentityHash, score);
  assert.notEqual(next.selectedVariant.variantId, result.selectedVariant.variantId);
  assert.deepEqual(next.resolvedEvents.find((event) => event.eventId === cue.eventId).hands, changed.hands);
}
assert.notDeepEqual((await compose([cue], { ...snapshot, packageId: "another-package" })).selectedVariant.scoreIdentityHash, score);
const anotherChart = { ...snapshot, selectedVariant: { ...snapshot.selectedVariant, chartId: "another-chart" }, resolvedEvents: snapshot.resolvedEvents.map((event) => ({ ...event, chartId: "another-chart" })) };
assert.notDeepEqual((await compose([cue], anotherChart)).selectedVariant.scoreIdentityHash, score);
const root = validated.variants.find((entry) => entry.variantId === snapshot.selectedVariant.variantId);
const modified = await composeRuntimeVariant(root, ["speed_fast"], validated.packageId);
const modifiedSnapshot = { ...snapshot, selectedVariant: modified, resolvedEvents: snapshot.resolvedEvents.map((event) => ({ ...event, chartId: modified.chartId, variantId: modified.variantId })) };
const combined = await compose([cue], modifiedSnapshot);
assert.deepEqual(combined.selectedVariant.modifierIds, ["knee_drop_upper_body_v1", "speed_fast"]);
assert.deepEqual(combined.selectedVariant.provenance.requestedModifierIds, ["knee_drop_upper_body_v1", "speed_fast"]);
assert.notDeepEqual(combined.selectedVariant.scoreIdentityHash, score);
const second = { ...cue, eventId: "drop-right", sourceCandidateId: "analysis-drop-2", actionType: "knee_drop_right", endpointSide: "right", placement: { kind: "calibrated_upper_reach", side: "right" } };
assert.deepEqual(await compose([cue, second]), await compose([second, cue]), "cue order is not plan identity");
for (const malformed of [
  { ...cue, chartId: "not-replicated-per-difficulty" },
  { ...cue, actionType: "knee_left" },
  { ...cue, hands: [] }, { ...cue, hands: ["left", "left"] }, { ...cue, hands: ["left,right"] },
  { ...cue, placement: { kind: "cell", side: "left" } },
  { ...cue, phases: { ...cue.phases, contactMs: 1100 } },
  { ...cue, phases: { ...cue.phases, recoveryEndMs: Infinity } },
  { ...cue, authoredBeat: { start: 2 } }
]) await assert.rejects(() => compose([malformed]));
await assert.rejects(() => compose([cue, cue]), { code: "knee_timed_action_duplicate" });
await assert.rejects(() => compose([{ ...cue, eventId: snapshot.resolvedEvents[0].eventId }]), { code: "knee_timed_action_duplicate" });
await assert.rejects(() => compose([cue], result), { code: "knee_timed_action_invalid" });
const boxingSnapshot = runtime.getSnapshot();
const boxingResult = await compose([cue], boxingSnapshot);
assert.equal(boxingResult.selectedVariant.chartId, boxingVariant.chartId);
assert.equal(boxingResult.selectedVariant.mapHash, boxingVariant.mapHash);
assert.equal(boxingResult.resolvedEvents.length, boxingSnapshot.resolvedEvents.length + 1);
assert.equal(boxingResult.resolvedEvents.find((event) => event.eventId === cue.eventId).type, "knee_drop_left");
assert.equal(JSON.parse(JSON.stringify(boxingResult)).selectedVariant.scoreIdentityHash.value, boxingResult.selectedVariant.scoreIdentityHash.value);
// Exercise joint retention with real resolved one-hand notes and the actual helper.
for (const variant of [flowSnapshot.selectedVariant, boxingVariant]) for (const hand of ["left", "right"]) {
  await runtime.selectVariant(variant.variantId, { modifierIds: [`one_handed_${hand}`] });
  const oneHand = runtime.getSnapshot();
  const note = oneHand.resolvedEvents.find((event) => event.centerTimestampMs >= 1000);
  assert.ok(note, "real resolved note supplies the boundary clock");
  const t = note.centerTimestampMs;
  const noteOnly = { ...oneHand, resolvedEvents: [note] };
  const makeCue = (id, start, end) => ({ ...cue, eventId: id, sourceCandidateId: `candidate-${id}`, hands: [hand], phases: { prepareStartMs: start, holdStartMs: start + 40, descentStartMs: start + 80, contactMs: start + 120, recoveryEndMs: end } });
  const overlapping = makeCue("overlapping-knee", t - 150, t + 50);
  const overlapResult = await compose([overlapping], noteOnly);
  assert.deepEqual(overlapResult.resolvedEvents.map((event) => event.eventId), [overlapping.eventId], "earlier-start knee excludes the overlapping ordinary hook (10500 / 10350..10550 regression)");
  assert.equal(overlapResult.resolvedEvents[0].centerTimestampMs, overlapping.phases.contactMs);
  const after399 = makeCue("after-399", t + 399, t + 599);
  const after400 = makeCue("after-400", t + 400, t + 600);
  assert.equal(await compose([after399], noteOnly), noteOnly, "no surviving knee restores exact ordinary snapshot/identity");
  const after = await compose([after400], noteOnly);
  assert.deepEqual(after.resolvedEvents.map((event) => event.eventId), [note.eventId, "after-400"]);
  for (const gap of [399, 400]) {
    const before = makeCue(`before-${gap}`, t - gap - 200, t - gap);
    const retained = await compose([before], noteOnly);
    assert.equal(retained.resolvedEvents.some((event) => event.eventId === note.eventId), gap === 400, "knee recovery owns the same 399/400 boundary before ordinary notes");
    const kept = retained.resolvedEvents.find((event) => event.eventId === before.eventId);
    assert.deepEqual({ ...kept.phases }, before.phases, "never shorten or retime retained records");
    assert.equal(kept.centerTimestampMs, before.phases.contactMs);
  }
  const later = makeCue("later", t + 2000, t + 2200);
  const priorExcludesFirst = await compose([after399, later], noteOnly);
  assert.deepEqual(priorExcludesFirst.resolvedEvents.map((event) => event.eventId), [note.eventId, "later"]);
  assert.deepEqual(priorExcludesFirst, await compose([later], noteOnly), "discarded cue does not enter final plan or score identity");
  const withoutOrdinary = await compose([later], { ...noteOnly, resolvedEvents: [] });
  assert.notDeepEqual(withoutOrdinary.selectedVariant.provenance.timedActionPlanHash, priorExcludesFirst.selectedVariant.provenance.timedActionPlanHash, "retained ordinary IDs bind plan identity");
  assert.notDeepEqual(withoutOrdinary.selectedVariant.scoreIdentityHash, priorExcludesFirst.selectedVariant.scoreIdentityHash, "same cues/base but different retained notes partition scores");
  const transformed = transformMusicalKneeCues([after400], oneHand.selectedVariant.modifierIds);
  assert.deepEqual(await compose(transformed, noteOnly), after, "composer consumes caller-transformed cues without applying transforms again");
  const noGlobal = { ...snapshot, resolvedEvents: [snapshot.resolvedEvents[0]] };
  assert.equal(retainOneHandedTimedEvents(noGlobal.resolvedEvents, []), noGlobal.resolvedEvents, "actual helper is exact no-op without global Onehand");
  const together = await compose([makeCue("overlap-no-global", noGlobal.resolvedEvents[0].centerTimestampMs, noGlobal.resolvedEvents[0].centerTimestampMs + 200)], noGlobal);
  assert.equal(together.resolvedEvents.length, 2, "no global Onehand does not cull ordinary/knee overlaps");
}
runtime.destroy();
console.log("Knee timed composer source regression passed (real normal runtime + canonical hashes; not installed acceptance)");
