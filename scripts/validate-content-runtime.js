// @ts-check

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  aeroContentRuntimeCapabilities,
  aeroContentRuntimeDescriptor,
  aeroContentServiceId,
  authoredBeatToTimelineMs,
  assertCurrentFlowRulesetBinding,
  composeRuntimeVariant,
  createAeroContentRuntime,
  createAuthoredBeatToTimelineMs,
  maximumAuthoredTimelineMs,
  retainOneHandedTimedEvents,
  transformMusicalKneeCues,
  validateRuntimePackage
} from "../src/index.js";
import { maximumObstaclesPerChart } from "@aerobeat/web-contracts/obstacle-contracts";
import { parseAeroPackage } from "../src/assets.js";
import { canonicalJson, canonicalJsonSteps, cloneFrozenData, cloneFrozenDataSteps, createValidationScheduler, sha256Hex } from "../src/runtime-data.js";

const BOXING_PUNCH_CASES=Object.freeze([Object.freeze({type:"straight_left",hand:"left"}),Object.freeze({type:"straight_right",hand:"right"}),Object.freeze({type:"hook_left",hand:"left"}),Object.freeze({type:"hook_right",hand:"right"}),Object.freeze({type:"uppercut_left",hand:"left"}),Object.freeze({type:"uppercut_right",hand:"right"})]);
// z7nw — new imports expose exactly one Boxing variant: the sole collider ruleset.
const BOXING_COLLIDER_RULESET_ID="boxing_collider_v1";
const LEGACY_BOXING_VARIANTS=Object.freeze([["row_family_balanced_height_v1","boxing_semantic_track_v1"],["row_family_balanced_height_v1","boxing_spatial_grid_v1"],["cut_family_source_height_v1","boxing_semantic_track_v1"],["cut_family_source_height_v1","boxing_spatial_grid_v1"]].map((entry)=>Object.freeze(entry)));
const spawnTiming = Object.freeze({ schema:"aerobeat/beatsaber_spawn_timing",version:1,algorithm:"beatsaber_core_hjd_v1",bpm:120,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,maxHalfJumpDistance:17.999,startHalfJumpDurationBeats:4,minimumHalfJumpDurationBeats:.25,halfJumpDurationBeats:3,reactionTimeMs:1500,jumpDistanceMeters:30 });
const audioBytes = new TextEncoder().encode("deterministic-audio-fixture");
const audioHash = hashBytes(audioBytes);
const basePackage = await makePackage(audioHash);
const packageHash = hashJson(basePackage);
const canonicalConverterProfile = Object.freeze({ schema: "aerobeat/prototype_profile", version: 1, profileId: "aero.converter.canonical", profileVersion: "1.0.0", class: "converter_regeneration", label: "Canonical Converter (Experimental)", experimental: true, settings: Object.freeze({ guardRelocationRadius: 1, reachAllowanceSubcells: 0, guardSpacing: 1, uppercutOppositeLane: false, anyOppositeLane: true }), contentHash: "30428615e19b695e31b2b7ce931f692d541bfb5daf73c46c5db77ee9c76b4895" });
const sourceGeometry = Object.freeze({ schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v2_legacy_obstacle",kind:"v2_type_1",x:1,y:2,width:1,height:3 });
const gameplayGeometry = Object.freeze({ schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"aerobeat_top_left_grid",x:1,y:0,width:1,height:3 });
const reachConverterProfile = Object.freeze({ schema: "aerobeat/prototype_profile", version: 1, profileId: "aero.converter.prototype-reach", profileVersion: "1.0.0", class: "converter_regeneration", label: "Prototype Reach Converter (Experimental)", experimental: true, settings: Object.freeze({ guardRelocationRadius: 2, reachAllowanceSubcells: 1, guardSpacing: 1, uppercutOppositeLane: false, anyOppositeLane: true }), contentHash: "152e8d9a5c208605dcd36521d4befbc8c7868cdaac66ed4d552025feb560c56c" });

await verifyFlowAdmissionSecurity(basePackage, audioBytes, audioHash);
await verifyBoxingShapeSeparation(basePackage);

assert.equal(aeroContentServiceId, "aero.content.library");
assert.equal(aeroContentRuntimeDescriptor.implementationState, "implemented");
assert.equal(aeroContentRuntimeCapabilities.playlistAllowlistRequired, false);
assert.equal(maximumAuthoredTimelineMs, 86_400_000);
const successorFixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
assert.deepEqual(successorFixture.expected, {
  // z7nw — new-shape successor bytes: Flow + sole collider. Flow hash is unchanged (Flow conversion untouched).
  packageHash: "sha256:8d87bd5f929e51699b276c41da2fea3a1c1d59a08da17eff40d9d487a0c521dc",
  flowContentHash: "sha256:9c48a53b0fac85d3798756a38797fccf1f88360ac38e312a5b4d103d98d1d39d",
  semanticParityHash: "sha256:ae0da15a7b7c9f77cfe29f3dd364f75e9740354bf667eae837bc2e62bff71c01"
});
await verifyCooperativeValidation(successorFixture.package);
await verifyContentWorkDeferral(successorFixture.package);
const successorEnvelope = makeAeroPackage(successorFixture.package, successorFixture.expected.packageHash.slice(7), []);
const parsedSuccessorEnvelope = await parseAeroPackage(successorEnvelope);
assert.equal(parsedSuccessorEnvelope.packageHash, successorFixture.expected.packageHash, "AEROPKG1 envelope must retain the exact declared package hash");
const successorValidation = await validateRuntimePackage(parsedSuccessorEnvelope.package, { declaredPackageHash: parsedSuccessorEnvelope.packageHash });
const successorFlowChart = successorValidation.package.charts.find((chart) => chart.mode === "flow");
const successorFlowVariants = successorValidation.variants.filter((variant) => variant.mode === "flow");
assert.equal(successorFlowChart.contentHash, successorFixture.expected.flowContentHash);
assert.equal(successorValidation.packageHash.value, successorFixture.expected.packageHash.slice(7));
assert.equal(successorValidation.semanticParityHash.value, successorFixture.expected.semanticParityHash.slice(7));
assert.equal(successorValidation.variants.length, 2, "z7nw: validated new-shape v6 package exposes the single Flow variant plus the sole collider Boxing variant");
assert.deepEqual(successorFlowVariants.map((variant) => [variant.variantId, variant.rulesetId, variant.recipeId, variant.ranked, variant.localOnly]), [
  [successorFlowChart.chartId, "flow_colliders_v1", null, true, false]
]);
const successorFlowVariant = successorFlowVariants[0];
assert.equal(successorFlowVariant.chart, successorFlowChart, "the sole Flow variant exposes the exact frozen chart object");
const successorScoringChart = structuredClone(successorFlowChart); successorScoringChart.schemaId = "aerobeat.chart.flow.v4"; successorScoringChart.schemaVersion = 4; delete successorScoringChart.rulesetVariants; delete successorScoringChart.notePalette; delete successorScoringChart.contentHash;
assert.equal(successorFlowVariant.scoreIdentityHash.value, hashJson({ packageId: successorValidation.packageId, chartId: successorFlowChart.chartId, rulesetId: "flow_colliders_v1", recipeId: null, modifierIds: [], mapHash: hashJson(successorScoringChart), ranked: true }), "the single Flow variant owns the colliders score partition over the v4-projected scoring chart");
// z7nw — positive new-shape coverage: exactly two variants (Flow + the sole collider),
// collider ranked/localOnly as authored and carrying no conversion recipe identity.
const successorBoxingVariants = successorValidation.variants.filter((variant) => variant.mode === "boxing");
assert.deepEqual(successorBoxingVariants.map((variant) => [variant.variantId, variant.rulesetId, variant.recipeId, variant.ranked, variant.localOnly]), [
  [`ab-chart-${successorFlowChart.chartId.replace(/^ab-chart-/, "").replace(/-flow-easy$/, "-boxing-collider-easy")}`, BOXING_COLLIDER_RULESET_ID, null, true, false]
]);
assert.equal(Object.hasOwn(successorBoxingVariants[0].chart.prototype, "recipeId"), false, "new-shape collider prototype carries no conversion recipe identity");
// New v6 packages add a second, independent knee-enabled Boxing chart. Keep
// this older single-collider fixture above unchanged to guard stored reads.
const paired = structuredClone(successorFixture.package);
const noKneeChart = paired.charts.find((chart) => chart.mode === "boxing");
const kneeChart = structuredClone(noKneeChart);
kneeChart.chartId = noKneeChart.chartId.replace("-boxing-collider-", "-boxing-collider-knee-");
kneeChart.prototype.rulesetId = "boxing_collider_knee_v1";
kneeChart.prototype.rulesetHash = `sha256:${hashJson({ contractId: kneeChart.prototype.contractId, rulesetId: kneeChart.prototype.rulesetId, version: kneeChart.prototype.rulesetVersion })}`;
const oldBeat = kneeChart.beats[0];
kneeChart.beats[0] = { start: oldBeat.start, type: "knee_left", eventId: "knee-fixture-left", sourceEventIds: oldBeat.sourceEventIds, spatialTarget: { targetCell: 9, acceptedSubcells: [34, 35, 42, 43] }, timingWindowMs: 180, evidenceFreshnessMs: 150 };
kneeChart.prototype.contentHash = `sha256:${hashJson({ beats: kneeChart.beats, sourceHash: kneeChart.prototype.sourceHash, rulesetId: kneeChart.prototype.rulesetId })}`;
paired.charts.splice(1, 0, kneeChart);
paired.sets.push({ ...paired.sets[0], setId: paired.sets[0].setId.replace("-boxing-collider-", "-boxing-collider-knee-"), chartId: kneeChart.chartId });
paired.conversionTrace.boxing.push({ ...structuredClone(paired.conversionTrace.boxing[0]), chartId: kneeChart.chartId, rulesetId: kneeChart.prototype.rulesetId, contentHash: kneeChart.prototype.contentHash });
const pairedResult = await validateRuntimePackage(paired);
assert.deepEqual(pairedResult.variants.filter((variant) => variant.mode === "boxing").map((variant) => variant.rulesetId), ["boxing_collider_v1", "boxing_collider_knee_v1"]);
assert.notEqual(pairedResult.variants[0].scoreIdentityHash.value, pairedResult.variants[1].scoreIdentityHash.value, "knee and no-knee cannot share score identity");
assert.equal(pairedResult.variants.filter((variant) => variant.mode === "flow").length, 1);
const pairedRuntime = createAeroContentRuntime();
paired.song.audio = { filePath: "song.ogg", contentHash: `sha256:${audioHash}` };
await pairedRuntime.loadPackage({ package: paired, assets: [{ path: "song.ogg", bytes: audioBytes, hash: `sha256:${audioHash}` }] });
assert.equal(pairedRuntime.getSnapshot().variants.length, 3, "new package loads one Flow and two distinct Boxing variants");
await pairedRuntime.selectVariant(kneeChart.chartId);
assert.equal(pairedRuntime.getSnapshot().selectedVariant.rulesetId, "boxing_collider_knee_v1");
assert.equal(pairedRuntime.getSnapshot().resolvedEvents.some((event) => event.authoredBeat.type === "knee_left"), true, "selected knee chart exposes a real authored knee event");
await pairedRuntime.selectVariant(noKneeChart.chartId);
assert.equal(pairedRuntime.getSnapshot().selectedVariant.rulesetId, "boxing_collider_v1");
assert.equal(pairedRuntime.getSnapshot().resolvedEvents.some((event) => event.authoredBeat.type.startsWith("knee_")), false, "old Boxer chart cannot inherit knee events from the other variant");
pairedRuntime.destroy();
for (const [mutate, code] of [
  [(value) => { value.charts[1].prototype.rulesetId = "boxing_collider_v1"; }, "knee_ruleset_invalid"],
  [(value) => { value.charts[1].beats[0].type = "knee_right"; }, "knee_event_invalid"],
  [(value) => { value.charts[1].beats[0].spatialTarget.targetCell = 10; }, "knee_event_invalid"],
  [(value) => { value.charts[0].beats[0].type = "knee_left"; }, "knee_ruleset_invalid"],
  [(value) => { value.conversionTrace.boxing.pop(); }, "boxing_trace_invalid"],
  [(value) => { value.conversionTrace.boxing[1].chartId = value.conversionTrace.boxing[0].chartId; }, "boxing_trace_invalid"],
  [(value) => { value.sets[2].setId = value.sets[0].setId; }, "set_reference_invalid"]
]) {
  const tampered = structuredClone(paired);
  mutate(tampered);
  await assert.rejects(() => validateRuntimePackage(tampered), hasCode(code), `paired package rejects ${code}`);
}
// 0.1.1 (m5ix.25): imports add a third collider chart for VR controllers (boxing_collider_vr_v1,
// denser 200 ms floor). It is its own variant with its own score identity; no knee beats.
const triple = structuredClone(paired);
const vrChart = structuredClone(noKneeChart);
vrChart.chartId = noKneeChart.chartId.replace("-boxing-collider-", "-boxing-collider-vr-");
vrChart.prototype.rulesetId = "boxing_collider_vr_v1";
vrChart.prototype.rulesetHash = `sha256:${hashJson({ contractId: vrChart.prototype.contractId, rulesetId: vrChart.prototype.rulesetId, version: vrChart.prototype.rulesetVersion })}`;
vrChart.prototype.contentHash = `sha256:${hashJson({ beats: vrChart.beats, sourceHash: vrChart.prototype.sourceHash, rulesetId: vrChart.prototype.rulesetId })}`;
triple.charts.splice(2, 0, vrChart);
triple.sets.push({ ...triple.sets[0], setId: triple.sets[0].setId.replace("-boxing-collider-", "-boxing-collider-vr-"), chartId: vrChart.chartId });
triple.conversionTrace.boxing.push({ ...structuredClone(triple.conversionTrace.boxing[0]), chartId: vrChart.chartId, rulesetId: vrChart.prototype.rulesetId, contentHash: vrChart.prototype.contentHash });
const tripleResult = await validateRuntimePackage(triple);
const tripleBoxing = tripleResult.variants.filter((variant) => variant.mode === "boxing");
assert.deepEqual(tripleBoxing.map((variant) => variant.rulesetId), ["boxing_collider_v1", "boxing_collider_knee_v1", "boxing_collider_vr_v1"]);
assert.equal(new Set(tripleBoxing.map((variant) => variant.scoreIdentityHash.value)).size, 3, "the VR chart has its own score identity");
for (const [mutate, code] of [
  [(value) => { value.charts[2].beats[0] = structuredClone(value.charts[1].beats[0]); }, "knee_ruleset_invalid"],
  [(value) => { value.conversionTrace.boxing.pop(); }, "boxing_trace_invalid"]
]) {
  const tampered = structuredClone(triple);
  mutate(tampered);
  await assert.rejects(() => validateRuntimePackage(tampered), hasCode(code), `VR package rejects ${code}`);
}
const compositeModifiers = ["obstacle_visual_only"];
const [successorColliderComposite, repeatedColliderComposite] = await Promise.all([
  composeRuntimeVariant(successorFlowVariant, compositeModifiers, successorValidation.packageId),
  composeRuntimeVariant(successorFlowVariant, [...compositeModifiers].reverse(), successorValidation.packageId)
]);
assert.deepEqual(successorColliderComposite, repeatedColliderComposite, "composite identity is deterministic and modifier-order canonical");
assert.deepEqual(successorColliderComposite.modifierIds, compositeModifiers);
assert.deepEqual([successorColliderComposite.rulesetId, successorColliderComposite.provenance.baseVariantId], ["flow_colliders_v1", successorFlowVariant.variantId]);
assert.equal(successorColliderComposite.chartId, `${successorFlowChart.chartId}~mods-${hashJson({ baseChartId: successorFlowChart.chartId, modifiers: compositeModifiers }).slice(0, 12)}`, "derived Flow chart retains the map-derived chart identity");
assert.equal(successorColliderComposite.ranked, false);
assert.equal(successorColliderComposite.localOnly, true);
for (const rulesetVariants of [undefined, ["flow_grid_v2"], ["flow_colliders_v1", "flow_grid_v2"], ["flow_colliders_v1", "flow_colliders_v1"]]) {
  const tampered = structuredClone(successorFixture.package);
  const chart = tampered.charts.find((entry) => entry.mode === "flow");
  const trace = tampered.conversionTrace.flow[0];
  if (rulesetVariants === undefined) { delete chart.rulesetVariants; delete trace.rulesetVariants; }
  else { chart.rulesetVariants = rulesetVariants; trace.rulesetVariants = rulesetVariants; }
  chart.contentHash = `sha256:${hashJson({ beats: chart.beats, rulesetId: chart.rulesetId, ...(rulesetVariants === undefined ? {} : { rulesetVariants }), notePalette: chart.notePalette })}`;
  trace.contentHash = chart.contentHash;
  await assert.rejects(() => validateRuntimePackage(tampered), hasCode("flow_chart_schema_invalid"), "missing, partial, reordered, or duplicate successor identities fail closed after attacker rehash");
}
const traceRulesetMismatch = structuredClone(successorFixture.package); traceRulesetMismatch.conversionTrace.flow[0].rulesetVariants = ["flow_colliders_v1", "flow_grid_v2"];
await assert.rejects(() => validateRuntimePackage(traceRulesetMismatch), hasCode("flow_trace_invalid"), "Flow trace ruleset variants must agree with the sole colliders chart identity");
// Management-readable, playback-reimport split: legacy two-variant Flow Grid bytes remain
// readable (historical reads) but are reimport-required for playback via the exact boundary code.
const legacyFlowGridPackage = structuredClone(successorFixture.package);
{
  const chart = legacyFlowGridPackage.charts.find((entry) => entry.mode === "flow");
  const trace = legacyFlowGridPackage.conversionTrace.flow[0];
  chart.rulesetId = "flow_grid_v2";
  chart.rulesetVariants = ["flow_grid_v2", "flow_colliders_v1"];
  trace.rulesetId = "flow_grid_v2";
  trace.rulesetVariants = ["flow_grid_v2", "flow_colliders_v1"];
  const legacyFlowContentHash = `sha256:${hashJson({ beats: chart.beats, rulesetId: chart.rulesetId, rulesetVariants: chart.rulesetVariants, notePalette: chart.notePalette })}`;
  chart.contentHash = legacyFlowContentHash;
  trace.contentHash = legacyFlowContentHash;
}
const legacyFlowGridHash = hashJson(legacyFlowGridPackage);
const legacyFlowGridReadable = await validateRuntimePackage(legacyFlowGridPackage, { declaredPackageHash: `sha256:${legacyFlowGridHash}` });
assert.equal(legacyFlowGridReadable.variants.length, 2, "z7nw: legacy two-variant Flow Grid bytes over new-shape boxing charts remain readable for historical reads");
assert.deepEqual(legacyFlowGridReadable.variants.filter((variant) => variant.mode === "flow").map((variant) => [variant.variantId, variant.rulesetId, variant.ranked, variant.localOnly]), [[successorFlowChart.chartId, "flow_colliders_v1", true, false]], "legacy bytes resolve one playable colliders runtime variant bound to the authored chart ID");
assert.throws(() => assertCurrentFlowRulesetBinding(legacyFlowGridPackage), hasCode("flow_grid_reimport_required"), "retired Flow Grid binds are reimport-required for playback at the authoring/persistence boundary");
assert.doesNotThrow(() => assertCurrentFlowRulesetBinding(successorFixture.package), "current single-variant colliders bindings pass the playback boundary");
const perVariantBeats = structuredClone(successorFixture.package); perVariantBeats.charts.find((chart) => chart.mode === "flow").beatsByRuleset = { flow_grid_v2: [], flow_colliders_v1: [] };
await assert.rejects(() => validateRuntimePackage(perVariantBeats), hasCode("flow_chart_shape_invalid"), "per-ruleset beat authority is forbidden");
const canonicalTiming = { anchorMs: 250, tempoSegments: [{ startBeat: 0, bpm: 120 }, { startBeat: 4, bpm: 60 }, { startBeat: 8, bpm: 240 }], stopSegments: [{ startBeat: 2, durationMs: 125 }, { startBeat: 6, durationMs: 375 }], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const canonicalMapper = createAuthoredBeatToTimelineMs(canonicalTiming);
assert.equal(authoredBeatToTimelineMs({ anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] }, 3), 1500, "constant timing uses the contract authority");
assert.equal(canonicalMapper(2), 1375, "a stop contributes inclusively at S <= b");
assert.equal(canonicalMapper(6), 4750, "anchor, cross-segment tempo, and ordered stops compose exactly");
assert.equal(canonicalMapper(9), 7000, "the final tempo segment extends to the target");
canonicalTiming.tempoSegments[0].bpm = 1;
canonicalTiming.stopSegments[0].durationMs = 999;
assert.equal(canonicalMapper(6), 4750, "the mapper snapshots timing before caller mutation");
for (const malformed of [
  { anchorMs: 0, tempoSegments: [{ startBeat: 1, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] },
  { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }, { startBeat: 0, bpm: 90 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] },
  { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [{ startBeat: 2, durationMs: 1 }, { startBeat: 2, durationMs: 1 }], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] },
  { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [{ startBeat: 1, durationMs: 0 }], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] }
]) assert.throws(() => createAuthoredBeatToTimelineMs(malformed), TypeError);
const legacyValidation = await validateRuntimePackage(basePackage);
assert.equal(legacyValidation.variants.length, 2, "z7nw: new-shape package exposes two variants");
assert.throws(() => cloneFrozenData(Array(100_000).fill(null)), hasCode("data_too_large"), "generic data cloning must retain its 100,000-item default");
const largeCanonicalPackage = packageWithFlowEvents(basePackage, 20_000);
assert.equal((await validateRuntimePackage(largeCanonicalPackage)).variants.length, 2, "package validation must admit a valid canonical package above the generic item bound");
const excessiveCanonicalPackage = packageWithFlowEvents(basePackage, 84_000);
await assert.rejects(() => validateRuntimePackage(excessiveCanonicalPackage), hasCode("data_too_large"), "package validation must remain bounded at 500,000 items");
const cyclicPackage = structuredClone(basePackage); cyclicPackage.loop = cyclicPackage;
await assert.rejects(() => validateRuntimePackage(cyclicPackage), hasCode("data_cycle"));
const deepPackage = structuredClone(basePackage); let deepCursor = deepPackage; for (let index = 0; index < 50; index += 1) { deepCursor.deep = {}; deepCursor = deepCursor.deep; }
await assert.rejects(() => validateRuntimePackage(deepPackage), hasCode("data_too_deep"));
const longStringPackage = structuredClone(basePackage); longStringPackage.long = "x".repeat(1_000_001);
await assert.rejects(() => validateRuntimePackage(longStringPackage), hasCode("string_too_large"));
const legacyBase = legacyValidation.variants.find((entry) => entry.mode === "boxing");
assert.ok(legacyBase);
const legacyComposite = await composeRuntimeVariant(legacyBase, ["no_squats"], basePackage.packageId);
const legacyCompositeId = `${legacyBase.chartId}~mods-${hashJson({ baseChartId: legacyBase.chartId, modifiers: ["no_squats"] }).slice(0, 12)}`;
assert.deepEqual([legacyComposite.variantId, legacyComposite.chartId], [legacyCompositeId, legacyCompositeId], "Boxing composite public identities retain the pre-Flow-Colliders formula");
assert.equal(Object.hasOwn(legacyComposite.chart.prototype, "converterProfile"), false);
// z7nw — collider composites keep the recipeId-absent content projection.
assert.equal(legacyComposite.chart.prototype.contentHash, `sha256:${hashJson({ beats: legacyComposite.chart.beats, sourceHash: legacyComposite.chart.prototype.sourceHash, rulesetId: legacyComposite.rulesetId })}`);
assert.equal(legacyComposite.recipeId, null);
const profilePackage = await makePackage(audioHash, canonicalConverterProfile);
const profileValidation = await validateRuntimePackage(profilePackage);
assert.equal(profileValidation.variants.length, 2);
assert.deepEqual(profileValidation.variants.filter((entry) => entry.mode === "boxing").map((entry) => entry.chart.prototype.converterProfile.contentHash), [canonicalConverterProfile.contentHash]);
const reachPackage = await makePackage(audioHash, reachConverterProfile);
assert.equal((await validateRuntimePackage(reachPackage)).variants.length, 2);
const profileBase = profileValidation.variants.find((entry) => entry.mode === "boxing");
assert.ok(profileBase);
const profileComposite = await composeRuntimeVariant(profileBase, ["no_squats"], profilePackage.packageId);
assert.equal(canonical(profileComposite.chart.prototype.converterProfile), canonical(canonicalConverterProfile));
assert.equal(profileComposite.chart.prototype.contentHash, `sha256:${hashJson({ beats: profileComposite.chart.beats, sourceHash: profileComposite.chart.prototype.sourceHash, rulesetId: profileComposite.rulesetId, converterProfile: canonicalConverterProfile })}`, "z7nw: collider profile composite keeps the recipeId-absent content projection");
await verifyProfileRejections(profilePackage);

const runtime = createAeroContentRuntime({ onListenerError() { throw new Error("listener error callback should be isolated too"); } });
const timingMapperSymbol = Symbol.for("aerobeat.web-content.internal-timing-mapper");
const removedEffectivePaletteSymbol = Symbol.for("aerobeat.web-content.internal-effective-palette");
const spawnTimingSymbol = Symbol.for("aerobeat.web-content.internal-spawn-timing");
const timingMapperDescriptor = Object.getOwnPropertyDescriptor(runtime, timingMapperSymbol);
const spawnTimingDescriptor = Object.getOwnPropertyDescriptor(runtime, spawnTimingSymbol);
assert.deepEqual({ enumerable: timingMapperDescriptor?.enumerable, writable: timingMapperDescriptor?.writable, configurable: timingMapperDescriptor?.configurable }, { enumerable: false, writable: false, configurable: false });
assert.equal(Object.hasOwn(runtime, removedEffectivePaletteSymbol), false, "note colours come from the theme: the per-song effective-palette accessor is gone");
assert.deepEqual({ enumerable: spawnTimingDescriptor?.enumerable, writable: spawnTimingDescriptor?.writable, configurable: spawnTimingDescriptor?.configurable }, { enumerable: false, writable: false, configurable: false });
assert.equal(runtime[spawnTimingSymbol](runtime.getSnapshot().generation), null, "private spawn timing is unavailable before readiness");
assert.equal(runtime[timingMapperSymbol](runtime.getSnapshot().generation), null, "private timing mapper is unavailable before readiness");
let listenerCalls = 0;
runtime.subscribe(() => { listenerCalls += 1; throw new Error("expected isolated listener failure"); });
await runtime.loadPackage({ package: basePackage, packageHash: `sha256:${packageHash}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
let snapshot = runtime.getSnapshot();
assert.equal(snapshot.state, "ready");
assert.equal(snapshot.variants.length, 2);
const runtimeFlowVariants = snapshot.variants.filter((variant) => variant.mode === "flow");
assert.deepEqual(runtimeFlowVariants.map((variant) => variant.rulesetId), ["flow_colliders_v1"], "the sole Flow runtime variant is the colliders ruleset");
assert.equal(snapshot.selectedVariant.rulesetId, "flow_colliders_v1", "Flow (colliders) remains the exact default");
assert.equal(snapshot.selectedVariant.ranked, true);
assert.equal(snapshot.selectedVariant.localOnly, false);
const flowResolvedEvents = snapshot.resolvedEvents;
await runtime.selectVariant(runtimeFlowVariants[0].variantId);
const reselectedFlowEvents = runtime.getSnapshot().resolvedEvents;
assert.equal(reselectedFlowEvents.every((event, index) => event.authoredBeat === flowResolvedEvents[index].authoredBeat), true, "reselecting the sole Flow variant resolves the same exact authored event objects");
await runtime.selectVariant(runtimeFlowVariants[0].variantId, { modifierIds: ["no_obstacles"] });
const colliderCompositeSnapshot = runtime.getSnapshot();
assert.deepEqual(colliderCompositeSnapshot.selectedVariant.mapHash, runtimeFlowVariants[0].mapHash);
assert.notDeepEqual(colliderCompositeSnapshot.selectedVariant.scoreIdentityHash, runtimeFlowVariants[0].scoreIdentityHash);
assert.equal(colliderCompositeSnapshot.resolvedEvents.every((event) => event.variantId === colliderCompositeSnapshot.selectedVariant.variantId && event.chartId === colliderCompositeSnapshot.selectedVariant.chartId), true);
assert.deepEqual([colliderCompositeSnapshot.selectedVariant.rulesetId, colliderCompositeSnapshot.selectedVariant.provenance.baseVariantId], ["flow_colliders_v1", runtimeFlowVariants[0].variantId]);
await runtime.selectVariant(runtimeFlowVariants[0].variantId, { modifierIds: ["no_obstacles"] });
assert.equal(runtime.getSnapshot().selectedVariant.variantId, colliderCompositeSnapshot.selectedVariant.variantId, "repeated selection reuses the deterministic Flow composite cache entry");
await runtime.selectVariant(runtimeFlowVariants[0].variantId);
snapshot = runtime.getSnapshot();
const publicSuccessorJson = JSON.stringify(snapshot);
for (const forbidden of ["colliderRadius", "colliderCenter", "collisionSettings", "wrist", "nose", "trajectory", "segmentEndpoint", "confidence", "calibrationId", "frameId", "contactEpisode"]) assert.equal(publicSuccessorJson.includes(forbidden), false, `public content snapshot omits private ${forbidden} evidence`);
assert.equal(snapshot.assets[0].readable, true);
assert.equal(snapshot.lineage.sourceId, "not-an-allowlist-id");
assert.equal(Object.isFrozen(snapshot), true);
assert.equal(Object.isFrozen(snapshot.variants), true);
assert.equal(JSON.stringify(snapshot).includes("deterministic-audio-fixture"), false);
assert.deepEqual(runtime.readAsset("SONG.OGG"), audioBytes);
assert.ok(listenerCalls >= 2);
assert.equal(Object.getPrototypeOf(snapshot.song.timing), null, "canonical runtime timing remains an immutable null-prototype record");
assert.equal(Object.getPrototypeOf(snapshot.song.timing.tempoSegments[0]), null, "canonical tempo segments remain null-prototype records");
assert.throws(() => createAuthoredBeatToTimelineMs(snapshot.song.timing), /Invalid authored song timing/u, "red-before path: the public canonical null-prototype timing cannot be revalidated as caller-authored timing");
const readyTimingMapper = runtime[timingMapperSymbol](snapshot.generation);
assert.equal(typeof readyTimingMapper, "function", "green-after path: the ready generation exposes its already-validated private mapper");
assert.equal(runtime[timingMapperSymbol](snapshot.generation), readyTimingMapper, "the current ready generation retains exact mapper identity");
assert.equal(runtime[timingMapperSymbol](snapshot.generation - 1), null, "a mismatched generation cannot obtain the mapper");
const readySpawnTiming=runtime[spawnTimingSymbol](snapshot.generation);
assert.deepEqual(Object.fromEntries(Object.entries(readySpawnTiming)),spawnTiming,"the ready generation exposes exact immutable spawn timing");
assert.equal(Object.isFrozen(readySpawnTiming),true);
assert.equal(runtime[spawnTimingSymbol](snapshot.generation-1),null);
assert.equal(JSON.stringify(snapshot).includes("beatsaber_spawn_timing"),false,"spawn timing stays out of public snapshots");
const firstResolvedEvent = snapshot.resolvedEvents[0];
assert.equal(readyTimingMapper(firstResolvedEvent.authoredBeat.start), firstResolvedEvent.centerTimestampMs, "private mapper reproduces resolved event timing exactly");
assert.equal(Object.keys(runtime).some((key) => key.includes("timing") || key.includes("mapper")), false, "the timing mapper seam is not a public string-keyed API");
assert.equal(JSON.stringify(runtime).includes("internal-timing-mapper"), false, "the private mapper cannot serialize");
assert.equal(Object.keys(runtime).some((key) => key.includes("palette")), false, "no palette seam is exposed as a public string-keyed API");
assert.equal(Object.getOwnPropertySymbols(runtime).some((symbol) => String(symbol.description).includes("palette")), false, "no palette seam is exposed as a private symbol either");
const projectionSymbol = Symbol.for("aerobeat.web-content.internal-render-projection");
const projectionDescriptor = Object.getOwnPropertyDescriptor(runtime, projectionSymbol);
assert.deepEqual({ enumerable: projectionDescriptor?.enumerable, writable: projectionDescriptor?.writable, configurable: projectionDescriptor?.configurable }, { enumerable: false, writable: false, configurable: false });
assert.equal(Object.keys(runtime).some((key) => key.includes("render")), false, "the internal renderer seam is not a public string-keyed API");
const defaultRenderEvents = runtime[projectionSymbol]();
assert.equal(defaultRenderEvents, runtime.getSnapshot().resolvedEvents, "render events are the resolved events unchanged");
assertNoAppearanceColor(defaultRenderEvents, "default Flow render events");

const palettePackage = withPalette(basePackage, "#FF0000", "#808080");
const baseFlowIdentity = (await validateRuntimePackage(basePackage)).variants.find((variant) => variant.mode === "flow");
const paletteFlowIdentity = (await validateRuntimePackage(palettePackage)).variants.find((variant) => variant.mode === "flow");
assert.ok(baseFlowIdentity && paletteFlowIdentity);
assert.notDeepEqual(paletteFlowIdentity.mapHash, baseFlowIdentity.mapHash, "Flow visual hash may bind palette changes");
assert.deepEqual(paletteFlowIdentity.scoreIdentityHash, baseFlowIdentity.scoreIdentityHash, "Flow palette must not change scoring identity");
const [baseFlowCompositeIdentity, paletteFlowCompositeIdentity] = await Promise.all([composeRuntimeVariant(baseFlowIdentity, ["no_obstacles"], basePackage.packageId), composeRuntimeVariant(paletteFlowIdentity, ["no_obstacles"], palettePackage.packageId)]);
assert.deepEqual(paletteFlowCompositeIdentity.scoreIdentityHash, baseFlowCompositeIdentity.scoreIdentityHash, "runtime-composite Flow palette must not change scoring identity");
assert.notDeepEqual(paletteFlowCompositeIdentity.mapHash, baseFlowCompositeIdentity.mapHash, "runtime-composite visual hash may bind palette changes");
const paletteFlow = palettePackage.charts.find((chart) => chart.mode === "flow");
paletteFlow.beats = [
  { start: 1, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 },
  { start: 2, type: "note", hand: "right", placement: 7, requiresDirection: false, angleOffset: 0 },
  { start: 5, type: "bomb", placement: 6 },
  { start: 6, end: 7, type: "arc", hand: "left", startPlacement: 4, endPlacement: 5, startDirection: 1, endDirection: 1, headCurveMultiplier: 1, tailCurveMultiplier: 1, midAnchorMode: 0 },
  { start: 8, end: 9, type: "burst", hand: "right", placement: 7, direction: 0, tailPlacement: 6, checkpointCount: 3 },
  { start: 10, end: 11, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }
];
rehashFlow(palettePackage);
const paletteRuntime = createAeroContentRuntime();
await paletteRuntime.loadPackage({ package: palettePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
const paletteRenderEvents = paletteRuntime[projectionSymbol]();
assert.equal(paletteRenderEvents, paletteRuntime.getSnapshot().resolvedEvents, "a palette-bearing package still renders its resolved events unchanged");
assert.equal(paletteRenderEvents.some((event) => event.authoredBeat.type === "note"), true);
assertNoAppearanceColor(paletteRenderEvents, "palette-bearing Flow render events");
const publicPaletteJson = JSON.stringify(paletteRuntime.getSnapshot());
for (const privateToken of ["#FF0000", "#808080", palettePackage.notePalette.paletteHash, "aerobeat/authored_note_palette", "difficulty_custom_data", "v2_custom"]) assert.equal(publicPaletteJson.includes(privateToken), false, `public snapshot must not leak ${privateToken}`);
const paletteFlowId = paletteRuntime.getSnapshot().selectedVariant.variantId;
paletteRuntime.setPlaybackState({ state: "paused", positionMs: 1_250 });
const preservedPaletteNote = paletteRuntime[projectionSymbol]().find((event) => event.centerTimestampMs < 1_250 && event.authoredBeat.type === "note");
await paletteRuntime.swapFutureVariant(paletteFlowId, { modifierIds: ["no_obstacles"] });
assert.equal(paletteRuntime[projectionSymbol]().some((event) => event.authoredBeat.type === "obstacle"), false);
assert.equal(paletteRuntime[projectionSymbol]().find((event) => event.eventId === preservedPaletteNote?.eventId), preservedPaletteNote, "future swaps retain the exact past event object");
assertNoAppearanceColor(paletteRuntime[projectionSymbol](), "future-swapped Flow render events");
const paletteBoxingVariants = paletteRuntime.getSnapshot().variants.filter((variant) => variant.mode === "boxing");
// z7nw — the new-shape package exposes exactly one Boxing variant: the sole collider.
assert.deepEqual(paletteBoxingVariants.map((variant)=>[variant.recipeId,variant.rulesetId]),[[null,BOXING_COLLIDER_RULESET_ID]],"sole collider variant replaces the legacy four-chart Lanes/Grid matrix for new imports");
await paletteRuntime.swapFutureVariant(paletteBoxingVariants[0].variantId);
assert.equal(paletteRuntime[projectionSymbol]().find((event) => event.eventId === preservedPaletteNote?.eventId), undefined, "a Flow -> Boxing mode change drops the old-Flow beats (the beats reload for the new mode; equipment changing while beats stay the same is the bug this fixes)");
for(const variant of paletteBoxingVariants){await paletteRuntime.selectVariant(variant.variantId);const events=paletteRuntime[projectionSymbol]().filter((event)=>event.variantId===variant.variantId);assert.deepEqual(events.filter((event)=>BOXING_PUNCH_CASES.some(({type})=>type===event.authoredBeat.type)).map((event)=>event.authoredBeat.type),BOXING_PUNCH_CASES.map(({type})=>type),`all six canonical punches render for ${variant.variantId}`);assertNoAppearanceColor(paletteRuntime[projectionSymbol](),`Boxing render events for ${variant.variantId}`);}
{const variant=paletteBoxingVariants[0];await paletteRuntime.selectVariant(variant.variantId);const publicSnapshot=paletteRuntime.getSnapshot();assert.equal(paletteRuntime[projectionSymbol](),publicSnapshot.resolvedEvents,"Boxing render events are the resolved events unchanged");assert.equal(JSON.stringify(publicSnapshot).includes(palettePackage.notePalette.paletteHash)||JSON.stringify(publicSnapshot).includes("#FF0000")||JSON.stringify(publicSnapshot).includes("#808080"),false,"collider public snapshot omits palette provenance and colors");}
const stalePaletteEvents = paletteRuntime[projectionSymbol]();
await paletteRuntime.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.notEqual(paletteRuntime[projectionSymbol](), stalePaletteEvents);
assert.equal(paletteRuntime[projectionSymbol](), paletteRuntime.getSnapshot().resolvedEvents, "package replacement publishes the fresh resolved events");
paletteRuntime.destroy();
assert.deepEqual(paletteRuntime[projectionSymbol](), [], "destroy clears private render projection state");

const stalePaletteHash = structuredClone(withPalette(basePackage, "#00FF00", "#0000FF"));
stalePaletteHash.notePalette.left = "#FFFFFF";
await assert.rejects(() => validateRuntimePackage(stalePaletteHash), hasCode("note_palette_hash_mismatch"));
const mismatchedPaletteReference = structuredClone(withPalette(basePackage, "#00FF00", "#0000FF"));
mismatchedPaletteReference.charts.find((chart) => chart.mode === "flow").notePalette.paletteHash = `sha256:${"0".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(mismatchedPaletteReference), hasCode("flow_note_palette_mismatch"));
const mismatchedFlowHash = structuredClone(withPalette(basePackage, "#00FF00", "#0000FF"));
mismatchedFlowHash.charts.find((chart) => chart.mode === "flow").contentHash = `sha256:${"0".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(mismatchedFlowHash), hasCode("flow_content_hash_mismatch"));
const compatibleV2Beatmap = structuredClone(basePackage);
compatibleV2Beatmap.source.sourceBeatmapFormat = "v2";
compatibleV2Beatmap.source.sourceBeatmapVersion = "2.6.0";
compatibleV2Beatmap.conversionTrace.flow[0].sourceBeatmapFormat = "v2";
compatibleV2Beatmap.conversionTrace.flow[0].sourceBeatmapVersion = "2.6.0";
await validateRuntimePackage(compatibleV2Beatmap);
const compatibleV4NullVersions = structuredClone(basePackage);
compatibleV4NullVersions.source.sourceInfoFormat = "v4";
compatibleV4NullVersions.source.sourceInfoVersion = null;
compatibleV4NullVersions.source.sourceBeatmapFormat = "v4";
compatibleV4NullVersions.source.sourceBeatmapVersion = null;
compatibleV4NullVersions.conversionTrace.flow[0].sourceInfoFormat = "v4";
compatibleV4NullVersions.conversionTrace.flow[0].sourceInfoVersion = null;
compatibleV4NullVersions.conversionTrace.flow[0].sourceBeatmapFormat = "v4";
compatibleV4NullVersions.conversionTrace.flow[0].sourceBeatmapVersion = null;
await validateRuntimePackage(compatibleV4NullVersions);
const mismatchedFlowSourceTrace = structuredClone(basePackage); mismatchedFlowSourceTrace.conversionTrace.flow[0].sourceDifficultyHash = `sha256:${"9".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(mismatchedFlowSourceTrace), hasCode("flow_trace_invalid"), "Flow trace must agree with exact package source provenance");
for (const [infoFormat, beatmapFormat] of [["v2", "v4"], ["v4", "v2"], ["v4", "v3"]]) {
  const incompatibleFormats = structuredClone(basePackage);
  incompatibleFormats.source.sourceInfoFormat = infoFormat;
  incompatibleFormats.source.sourceBeatmapFormat = beatmapFormat;
  await assert.rejects(() => validateRuntimePackage(incompatibleFormats), hasCode("source_format_provenance_invalid"), `${infoFormat} Info cannot pair with ${beatmapFormat} beatmap format`);
}
for (const [field, value] of [["sourceInfoVersion", "2.1"], ["sourceInfoVersion", 2.1], ["sourceBeatmapVersion", "3"], ["sourceBeatmapVersion", false]]) {
  const invalidVersion = structuredClone(basePackage);
  invalidVersion.source[field] = value;
  await assert.rejects(() => validateRuntimePackage(invalidVersion), hasCode("source_format_provenance_invalid"), `${field} must be null or an exact semantic version`);
}
const mismatchedPaletteSource = structuredClone(withPalette(basePackage, "#00FF00", "#0000FF"));
mismatchedPaletteSource.source.sourceInfoHash = `sha256:${"9".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(mismatchedPaletteSource), hasCode("note_palette_provenance_mismatch"));
const mismatchedPaletteDifficulty = structuredClone(withPalette(basePackage, "#00FF00", "#0000FF"));
mismatchedPaletteDifficulty.source.sourceDifficultyHash = `sha256:${"8".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(mismatchedPaletteDifficulty), hasCode("note_palette_provenance_mismatch"));
const mismatchedPaletteTrace = structuredClone(withPalette(basePackage, "#00FF00", "#0000FF"));
mismatchedPaletteTrace.conversionTrace.notePalette = null;
await assert.rejects(() => validateRuntimePackage(mismatchedPaletteTrace), hasCode("note_palette_trace_mismatch"));
const mismatchedFlowTraceHash = structuredClone(basePackage);
mismatchedFlowTraceHash.conversionTrace.flow[0].contentHash = `sha256:${"0".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(mismatchedFlowTraceHash), hasCode("flow_trace_content_hash_mismatch"));
const boxingPalette = structuredClone(basePackage); boxingPalette.charts.find((chart) => chart.mode === "boxing").notePalette = null;
await assert.rejects(() => validateRuntimePackage(boxingPalette), hasCode("boxing_palette_forbidden"));
const authoredAppearance = structuredClone(basePackage); authoredAppearance.charts.find((chart) => chart.mode === "flow").beats[0].appearanceColor = "#FFFFFF";
await assert.rejects(() => validateRuntimePackage(authoredAppearance), hasCode("authored_appearance_forbidden"));
const boxingBeatPalette = structuredClone(basePackage); boxingBeatPalette.charts.find((chart) => chart.mode === "boxing").beats[0].paletteHash = `sha256:${"0".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(boxingBeatPalette), hasCode("boxing_palette_forbidden"));
const songPaletteLeak = structuredClone(basePackage); songPaletteLeak.song.paletteHash = `sha256:${"0".repeat(64)}`;
await assert.rejects(() => validateRuntimePackage(songPaletteLeak), hasCode("song_palette_forbidden"));
let paletteAccessorCalls = 0;
const accessorPalettePackage = withPalette(basePackage, "#00FF00", "#0000FF");
Object.defineProperty(accessorPalettePackage.notePalette, "left", { enumerable: true, get() { paletteAccessorCalls += 1; return "#00FF00"; } });
await assert.rejects(() => validateRuntimePackage(accessorPalettePackage), hasCode("data_record_invalid"));
assert.equal(paletteAccessorCalls, 0, "palette accessors must never execute");

const idlePlaybackSnapshot = runtime.getSnapshot(); const idlePlaybackListenerCalls = listenerCalls;
runtime.setPlaybackState({ state: "idle", positionMs: 0, judgedEventIds: [], activeEventIds: [] });
assert.equal(runtime.getSnapshot(), idlePlaybackSnapshot, "equivalent playback truth must retain the exact public snapshot");
assert.equal(listenerCalls, idlePlaybackListenerCalls, "equivalent playback truth must not publish");
runtime.setPlaybackState({ state: "paused", positionMs: 125, judgedEventIds: ["judged-a", "judged-b"], activeEventIds: ["active-a"] });
const changedPlaybackSnapshot = runtime.getSnapshot(); const changedPlaybackListenerCalls = listenerCalls;
assert.notEqual(changedPlaybackSnapshot, idlePlaybackSnapshot, "truthful playback changes must publish a fresh snapshot");
runtime.setPlaybackState({ state: "paused", positionMs: 125, judgedEventIds: ["judged-b", "judged-a", "judged-a"], activeEventIds: ["active-a", "active-a"] });
assert.equal(runtime.getSnapshot(), changedPlaybackSnapshot, "equivalent playback ID sets must be order/duplicate independent");
assert.equal(listenerCalls, changedPlaybackListenerCalls, "equivalent playback ID sets must not publish");

const intervalPackage = structuredClone(basePackage);
intervalPackage.song.durationSec = 90;
intervalPackage.song.timing.tempoSegments[0].bpm = 150;
replaceSpawnTiming(intervalPackage,{...spawnTiming,bpm:150,halfJumpDurationBeats:5,reactionTimeMs:2000,jumpDistanceMeters:40});
const intervalFlowChart = intervalPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(intervalFlowChart);
intervalFlowChart.beats = [
  { start: 1, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 },
  { start: 2, end: 3, type: "arc", hand: "left", startPlacement: 4, endPlacement: 5, startDirection: 1, endDirection: 1, headCurveMultiplier: 1, tailCurveMultiplier: 1, midAnchorMode: 0 },
  { start: 4, end: 4.5, type: "burst", hand: "right", placement: 7, direction: 0, tailPlacement: 6, checkpointCount: 3 },
  { start: 74.5999984741211, end: 74.6624984741211, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }
];
rehashFlow(intervalPackage);
const intervalRuntime = createAeroContentRuntime();
await intervalRuntime.loadPackage({ package: intervalPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
const intervalSnapshot = intervalRuntime.getSnapshot();
const noteEvent = intervalSnapshot.resolvedEvents.find((event) => event.authoredBeat.type === "note");
const arcEvent = intervalSnapshot.resolvedEvents.find((event) => event.authoredBeat.type === "arc");
const burstEvent = intervalSnapshot.resolvedEvents.find((event) => event.authoredBeat.type === "burst");
const obstacleEvent = intervalSnapshot.resolvedEvents.find((event) => event.authoredBeat.type === "obstacle");
assert.ok(noteEvent && arcEvent && burstEvent && obstacleEvent);
assert.equal(noteEvent.version, 3);
assert.deepEqual(Object.keys(noteEvent), ["schema", "version", "eventId", "variantId", "chartId", "centerTimestampMs", "authoredBeat"], "instant event envelope remains byte-shape compatible");
assert.equal(Object.hasOwn(noteEvent, "intervalEndTimestampMs"), false);
assert.equal(arcEvent.intervalEndTimestampMs, 1200);
assert.equal(burstEvent.intervalEndTimestampMs, 1800);
assert.equal(obstacleEvent.centerTimestampMs, 29839.999389648438);
assert.equal(obstacleEvent.intervalStartTimestampMs, obstacleEvent.centerTimestampMs);
assert.equal(obstacleEvent.intervalEndTimestampMs, 29864.999389648438);
assert.equal(Object.isFrozen(obstacleEvent), true);
assert.equal(Object.isFrozen(obstacleEvent.authoredBeat), true);
assert.deepEqual(JSON.parse(JSON.stringify(obstacleEvent)).authoredBeat.gridMask, [1,5,9]);
const beforeIntervalSwap = intervalSnapshot.resolvedEvents;
intervalRuntime.setPlaybackState({ state: "paused", positionMs: 500 });
await intervalRuntime.swapFutureVariant(intervalSnapshot.selectedVariant.variantId);
const afterIntervalSwap = intervalRuntime.getSnapshot().resolvedEvents;
assert.equal(afterIntervalSwap.includes(noteEvent), true, "paused swap preserves exact past instant event identity");
const replacedObstacle = afterIntervalSwap.find((event) => event.authoredBeat.type === "obstacle");
assert.ok(replacedObstacle);
assert.notEqual(replacedObstacle, obstacleEvent, "future interval receives a new immutable timeline envelope");
assert.equal(replacedObstacle.intervalEndTimestampMs, 29864.999389648438);
intervalRuntime.setPlaybackState({ state: "paused", positionMs: 29850, activeEventIds: [replacedObstacle.eventId] });
await intervalRuntime.swapFutureVariant(intervalSnapshot.selectedVariant.variantId);
assert.equal(intervalRuntime.getSnapshot().resolvedEvents.includes(replacedObstacle), true, "active interval identity and end timestamp survive paused swaps");
assert.equal(beforeIntervalSwap.some((event) => event.intervalEndTimestampMs !== undefined), true);
const segmentedPackage = structuredClone(basePackage);
segmentedPackage.song.timing = { anchorMs: 250, tempoSegments: [{ startBeat: 0, bpm: 120 }, { startBeat: 4, bpm: 60 }, { startBeat: 8, bpm: 240 }], stopSegments: [{ startBeat: 2, durationMs: 125 }, { startBeat: 6, durationMs: 375 }], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const segmentedFlow = segmentedPackage.charts.find((chart) => chart.mode === "flow");
segmentedFlow.beats = [{ start: 2, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 }, { start: 3, end: 9, type: "arc", hand: "left", startPlacement: 4, endPlacement: 5, startDirection: 1, endDirection: 1, headCurveMultiplier: 1, tailCurveMultiplier: 1, midAnchorMode: 0 }];
rehashFlow(segmentedPackage);
const segmentedRuntime = createAeroContentRuntime();
await segmentedRuntime.loadPackage({ package: segmentedPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.deepEqual(segmentedRuntime.getSnapshot().resolvedEvents.map((event) => [event.centerTimestampMs, event.intervalEndTimestampMs ?? null]), [[1375, null], [1875, 7000]], "resolved center/end use one snapshotted anchor/tempo/stop mapper");
for (const mutateTiming of [
  (timing) => { timing.tempoSegments = [{ startBeat: 0, bpm: 120 }, { startBeat: 0, bpm: 90 }]; },
  (timing) => { timing.stopSegments = [{ startBeat: 3, durationMs: 10 }, { startBeat: 2, durationMs: 20 }]; }
]) {
  const malformedTimingPackage = structuredClone(basePackage); mutateTiming(malformedTimingPackage.song.timing);
  await assert.rejects(() => validateRuntimePackage(malformedTimingPackage), hasCode("song_timing_invalid"));
}
const nonFiniteTimingPackage = structuredClone(basePackage); nonFiniteTimingPackage.song.timing.anchorMs = Number.NaN;
await assert.rejects(() => validateRuntimePackage(nonFiniteTimingPackage), hasCode("number_invalid"));
const exactStopCapacityPackage = structuredClone(basePackage);
exactStopCapacityPackage.song.timing.stopSegments = Array.from({ length: 4_096 }, (_, index) => ({ startBeat: index / 2, durationMs: 1 }));
await validateRuntimePackage(exactStopCapacityPackage);
const excessiveStopCapacityPackage = structuredClone(exactStopCapacityPackage);
excessiveStopCapacityPackage.song.timing.stopSegments.push({ startBeat: 2_048, durationMs: 1 });
await assert.rejects(() => validateRuntimePackage(excessiveStopCapacityPackage), hasCode("song_timing_invalid"), "timing segment capacity must fail closed above the contract limit");
const exactAnchorBoundaryPackage = structuredClone(basePackage);
exactAnchorBoundaryPackage.song.timing.anchorMs = 100;
exactAnchorBoundaryPackage.charts.find((chart) => chart.mode === "flow").beats = [{ start: 172799.8, type: "note", hand: "right", placement: 4, requiresDirection: false, angleOffset: 0 }];
rehashFlow(exactAnchorBoundaryPackage);
const exactAnchorBoundaryRuntime = createAeroContentRuntime();
await exactAnchorBoundaryRuntime.loadPackage({ package: exactAnchorBoundaryPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.equal(exactAnchorBoundaryRuntime.getSnapshot().resolvedEvents[0].centerTimestampMs, maximumAuthoredTimelineMs, "inclusive 24-hour anchor boundary is accepted");
const accessibilityRuntime = createAeroContentRuntime();
await accessibilityRuntime.loadPackage({ package: intervalPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
const accessibilityFlowId = accessibilityRuntime.getSnapshot().selectedVariant.variantId;
await accessibilityRuntime.selectVariant(accessibilityFlowId, { modifierIds: ["no_obstacles"] });
assert.equal(accessibilityRuntime.getSnapshot().resolvedEvents.some((event) => event.authoredBeat.type === "obstacle"), false);
assert.deepEqual({ ranked: accessibilityRuntime.getSnapshot().selectedVariant.ranked, localOnly: accessibilityRuntime.getSnapshot().selectedVariant.localOnly }, { ranked: false, localOnly: true });
await accessibilityRuntime.selectVariant(accessibilityFlowId, { modifierIds: ["obstacle_visual_only"] });
assert.equal(accessibilityRuntime.getSnapshot().resolvedEvents.some((event) => event.authoredBeat.type === "obstacle"), true);
await assert.rejects(() => accessibilityRuntime.selectVariant(accessibilityFlowId, { modifierIds: ["no_obstacles", "obstacle_visual_only"] }), hasCode("modifier_conflict"));
// z7nw — mutation-based flow tests now use the new-shape collider base package, whose sole
// boxing chart carries no obstacle beats; hostile obstacle payloads are therefore injected into
// the FLOW chart (validated against the Flow event schema with closed exact keys).
const backwardsIntervalPackage = structuredClone(basePackage);
const backwardsFlow = backwardsIntervalPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(backwardsFlow);
backwardsFlow.beats = [{ start: 2, end: 1, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }];
rehashFlow(backwardsIntervalPackage);
await assert.rejects(() => validateRuntimePackage(backwardsIntervalPackage), hasCode("event_interval_invalid"));
// Map 54510 source obstacle 437 extends left of the grid; the authored clip is one cell.
// Keep source evidence intact while independently checking the playable geometry and mask.
const clippedSourceGeometry = { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v2_legacy_obstacle", kind: "v2_type_1", x: -2, y: 2, width: 3, height: 1 };
const clippedGameplayGeometry = { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 0, y: 0, width: 1, height: 1 };
const clippedObstaclePackage = structuredClone(basePackage);
clippedObstaclePackage.charts.find((chart) => chart.mode === "flow").beats = [{ start: 1, end: 2, type: "obstacle", sourceGeometry: clippedSourceGeometry, gameplayGeometry: clippedGameplayGeometry, gridMask: [0] }];
rehashFlow(clippedObstaclePackage);
const clippedPackageHash = `sha256:${hashJson(clippedObstaclePackage)}`;
const clippedRuntime = createAeroContentRuntime();
await clippedRuntime.loadPackage({ package: clippedObstaclePackage, packageHash: clippedPackageHash, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.equal(clippedRuntime.getSnapshot().state, "ready", "hash-bound off-grid source evidence must not reject a valid gameplay clip");
const clippedEvent = clippedRuntime.getSnapshot().resolvedEvents.find((event) => event.authoredBeat.type === "obstacle");
assert.deepEqual(JSON.parse(JSON.stringify(clippedEvent.authoredBeat.sourceGeometry)), clippedSourceGeometry);
assert.deepEqual(JSON.parse(JSON.stringify(clippedEvent.authoredBeat.gameplayGeometry)), clippedGameplayGeometry);
assert.deepEqual(clippedEvent.authoredBeat.gridMask, [0]);
for (const [label, mutate] of [
  ["malformed source", (beat) => { beat.sourceGeometry.width = 0; }],
  ["mismatched clip mask", (beat) => { beat.gridMask = [1]; }]
]) {
  const invalid = structuredClone(clippedObstaclePackage);
  mutate(invalid.charts.find((chart) => chart.mode === "flow").beats[0]);
  rehashFlow(invalid);
  await assert.rejects(() => validateRuntimePackage(invalid, { declaredPackageHash: `sha256:${hashJson(invalid)}` }), hasCode("flow_obstacle_invalid"), `${label} must fail even after package and chart rehash`);
}
const maskMismatchPackage = structuredClone(basePackage);
maskMismatchPackage.charts.find((chart) => chart.mode === "flow").beats = [{ start: 1, end: 2, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1] }];
rehashFlow(maskMismatchPackage);
await assert.rejects(() => validateRuntimePackage(maskMismatchPackage), hasCode("flow_obstacle_invalid"));
// The Flow obstacle admission cap is contracts `maximumObstaclesPerChart` (4,096 since
// 0.0.148). A real human-made map measured 1,091 normalized walls, so the exact bound
// admits it and only one more wall is rejected.
const tooManyObstacles = structuredClone(basePackage);
tooManyObstacles.charts.find((chart) => chart.mode === "flow").beats = Array.from({ length: maximumObstaclesPerChart + 1 }, (_, index) => ({ start: index / 4, end: index / 4 + 0.5, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }));
rehashFlow(tooManyObstacles);
await assert.rejects(() => validateRuntimePackage(tooManyObstacles), hasCode("flow_obstacle_limit_exceeded"));
const exactObstacleLimit = structuredClone(tooManyObstacles);
exactObstacleLimit.charts.find((chart) => chart.mode === "flow").beats.pop();
rehashFlow(exactObstacleLimit);
await validateRuntimePackage(exactObstacleLimit);
const legacyPackage = structuredClone(basePackage); legacyPackage.schemaId = "aerobeat.song-package.v1"; legacyPackage.schemaVersion = 1; legacyPackage.packageVersion = "1.0.0";
await assert.rejects(() => validateRuntimePackage(legacyPackage), hasCode("spawn_timing_reimport_required"));
const versionTwoPackage = structuredClone(basePackage); versionTwoPackage.schemaId = "aerobeat.song-package.v2"; versionTwoPackage.schemaVersion = 2; versionTwoPackage.packageVersion = "2.0.0";
await assert.rejects(() => validateRuntimePackage(versionTwoPackage), hasCode("spawn_timing_reimport_required"));
const versionThreePackage = structuredClone(basePackage); versionThreePackage.schemaId = "aerobeat.song-package.v3"; versionThreePackage.schemaVersion = 3; versionThreePackage.packageVersion = "3.0.0";
await assert.rejects(() => validateRuntimePackage(versionThreePackage), hasCode("spawn_timing_reimport_required"));
const versionFourPackage = structuredClone(basePackage); versionFourPackage.schemaId = "aerobeat.song-package.v4"; versionFourPackage.schemaVersion = 4; versionFourPackage.packageVersion = "4.0.0";
await assert.rejects(() => validateRuntimePackage(versionFourPackage), hasCode("spawn_timing_reimport_required"));
const versionFivePackage = structuredClone(basePackage); versionFivePackage.schemaId = "aerobeat.song-package.v5"; versionFivePackage.schemaVersion = 5; versionFivePackage.packageVersion = "5.0.0";
await assert.rejects(() => validateRuntimePackage(versionFivePackage), hasCode("flow_colliders_reimport_required"), "the successor runtime never promotes historical v5 bytes");
for(const [mutate,code] of [[(value)=>{delete value.source.spawnTiming.noteJumpStartBeatOffset;},"spawn_timing_invalid"],[(value)=>{value.source.spawnTiming.extra=true;},"spawn_timing_invalid"],[(value)=>{value.source.spawnTiming.reactionTimeMs+=1;},"spawn_timing_mismatch"],[(value)=>{value.source.spawnTiming.noteJumpMovementSpeed=0;},"spawn_timing_njs_invalid"],[(value)=>{value.source.spawnTiming.bpm=0;},"spawn_timing_bpm_invalid"]]){const invalid=structuredClone(basePackage);mutate(invalid);await assert.rejects(()=>validateRuntimePackage(invalid),hasCode(code));}
const traceTimingMismatch=structuredClone(basePackage);traceTimingMismatch.conversionTrace.boxing[0].spawnTiming.reactionTimeMs+=1;await assert.rejects(()=>validateRuntimePackage(traceTimingMismatch),hasCode("spawn_timing_trace_mismatch"));
const shadowedResolvedField = structuredClone(basePackage);
shadowedResolvedField.charts.find((chart) => chart.mode === "flow").beats[0].centerTimestampMs = 500;
rehashFlow(shadowedResolvedField);
const shadowRuntime = createAeroContentRuntime();
await assert.rejects(() => shadowRuntime.loadPackage({ package: shadowedResolvedField, assets: [{ path: "song.ogg", bytes: audioBytes }] }), hasCode("flow_event_shape_invalid"));
assert.equal(shadowRuntime.getSnapshot().state, "error");
const startOverflowPackage = structuredClone(basePackage);
const startOverflowFlow = startOverflowPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(startOverflowFlow);
startOverflowFlow.beats = [{ start: 1e308, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 }];
await assert.rejects(() => validateRuntimePackage(startOverflowPackage), hasCode("event_timeline_invalid"), "finite authored start that derives Infinity must reject before publication");
const endOverflowPackage = structuredClone(basePackage);
const endOverflowFlow = endOverflowPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(endOverflowFlow);
endOverflowFlow.beats = [{ start: 0, end: 1e308, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }];
await assert.rejects(() => validateRuntimePackage(endOverflowPackage), hasCode("event_timeline_invalid"), "finite authored end that derives Infinity must reject before publication");
const boundaryPackage = structuredClone(basePackage);
boundaryPackage.song.durationSec = 86_400;
const boundaryFlow = boundaryPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(boundaryFlow);
boundaryFlow.beats = [{ start: 172_800, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 }, { start: 172_799, end: 172_800, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }];
rehashFlow(boundaryPackage);
await validateRuntimePackage(boundaryPackage);
const timelineBoundaryRuntime = createAeroContentRuntime();
await timelineBoundaryRuntime.loadPackage({ package: boundaryPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
const boundaryEvents = timelineBoundaryRuntime.getSnapshot().resolvedEvents;
assert.equal(boundaryEvents.find((event) => event.authoredBeat.type === "note")?.centerTimestampMs, 86_400_000, "exact 24-hour center boundary is accepted");
assert.equal(boundaryEvents.find((event) => event.authoredBeat.type === "obstacle")?.intervalEndTimestampMs, 86_400_000, "exact 24-hour interval boundary is accepted");
assert.equal(boundaryEvents.every((event) => Number.isFinite(event.centerTimestampMs) && event.centerTimestampMs <= 86_400_000 && (!Object.hasOwn(event, "intervalEndTimestampMs") || Number.isFinite(event.intervalEndTimestampMs) && event.intervalEndTimestampMs <= 86_400_000)), true);
assert.equal(JSON.stringify(boundaryEvents).includes('"intervalEndTimestampMs":null'), false, "public interval JSON never degrades Infinity to null");
const centerPastBoundaryPackage = structuredClone(basePackage);
const centerPastBoundaryFlow = centerPastBoundaryPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(centerPastBoundaryFlow);
centerPastBoundaryFlow.beats = [{ start: 172_800.000001, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 }];
await assert.rejects(() => validateRuntimePackage(centerPastBoundaryPackage), hasCode("event_timeline_invalid"), "center immediately after 24 hours rejects");
const endPastBoundaryPackage = structuredClone(basePackage);
const endPastBoundaryFlow = endPastBoundaryPackage.charts.find((chart) => chart.mode === "flow");
assert.ok(endPastBoundaryFlow);
endPastBoundaryFlow.beats = [{ start: 172_799, end: 172_800.000001, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1,5,9] }];
await assert.rejects(() => validateRuntimePackage(endPastBoundaryPackage), hasCode("event_timeline_invalid"), "interval end immediately after 24 hours rejects");

// z7nw — the new-shape package's sole Boxing variant is the collider.
const boxing = snapshot.variants.find((variant) => variant.rulesetId === BOXING_COLLIDER_RULESET_ID);
assert.ok(boxing);
await runtime.selectVariant(boxing.variantId, { modifierIds: ["no_squats", "cross_body"] });
snapshot = runtime.getSnapshot();
assert.equal(snapshot.selectedVariant.ranked, false);
assert.equal(snapshot.selectedVariant.provenance.kind, "runtime_composite");
assert.deepEqual(snapshot.selectedVariant.modifierIds, ["cross_body", "no_squats"]);
assert.equal(snapshot.resolvedEvents.some((event) => event.authoredBeat.type === "squat"), false);
const ordinaryGuard = snapshot.resolvedEvents.find((event) => event.authoredBeat.type === "guard");
assert.deepEqual([ordinaryGuard.authoredBeat.guardTarget.leftCell, ordinaryGuard.authoredBeat.guardTarget.rightCell], [0, 3], "ordinary composition keeps same-side guard cells unchanged");
assert.deepEqual(ordinaryGuard.authoredBeat.sourceEventIds, ["source-guard"]);
const beforeRetiredSelection = runtime.getSnapshot();
await assert.rejects(() => runtime.selectVariant(boxing.variantId, { modifierIds: ["crossed_guard"] }), hasCode("crossed_guard_reimport_required"), "retired runtime selection fails with an actionable reimport reason");
assert.equal(runtime.getSnapshot(), beforeRetiredSelection, "retired selection does not change the published variant or events");
const boxingRenderEvents=runtime[projectionSymbol]();assert.equal(boxingRenderEvents.some((event)=>BOXING_PUNCH_CASES.some(({type})=>type===event.authoredBeat.type)),true,"Boxing punches render under modifiers");assertNoAppearanceColor(boxingRenderEvents,"Boxing render events under modifiers");assert.equal(boxingRenderEvents,snapshot.resolvedEvents,"Boxing render events are the resolved events unchanged");
const emittedPackage = structuredClone(basePackage);
emittedPackage.charts[0].prototype.modifiers = ["cross_body"];
const emittedRuntime = createAeroContentRuntime();
await emittedRuntime.loadPackage({ package: emittedPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await emittedRuntime.selectVariant(emittedPackage.charts[0].chartId, { modifierIds: ["no_squats"] });
assert.deepEqual(emittedRuntime.getSnapshot().selectedVariant.modifierIds, ["cross_body", "no_squats"]);
assert.deepEqual(Object.values(emittedRuntime.getSnapshot().resolvedEvents.find((event) => event.authoredBeat.type === "guard").authoredBeat.guardTarget), [0, 3]);

// z7nw — with a single authored collider variant, the distinct second Boxing identity is a
// same-base composite: the runtime composes it from the base id plus modifier selection.
const oldEvents = snapshot.resolvedEvents;
runtime.setPlaybackState({ state: "paused", positionMs: 1250, judgedEventIds: [oldEvents[0].eventId], activeEventIds: [oldEvents[2].eventId] });
await runtime.selectVariant(boxing.variantId, { modifierIds: ["any_punch"] });
snapshot = runtime.getSnapshot();
assert.equal(snapshot.selectedVariant.recipeId, null);
assert.equal(snapshot.selectedVariant.ranked, false);
assert.deepEqual(snapshot.selectedVariant.modifierIds, ["any_punch"]);
assert.notEqual(snapshot.selectedVariant.variantId, boxing.variantId, "the any_punch composition derives a distinct variant identity");
// z7nw — the any_punch composite adds no beats and removes none: its timeline covers the
// same authored IDs plus whatever the prior no_squats composition had dropped from view.
const oldEventIds = new Set(oldEvents.map((event) => String(event.eventId)));
assert.equal(snapshot.resolvedEvents.every((event) => oldEventIds.has(String(event.eventId)) || String(event.authoredBeat.type) === "squat"), true, "any_punch composite re-exposes the squats the no_squats composition dropped, and adds nothing else");
assert.equal(snapshot.resolvedEvents.some((event) => String(event.authoredBeat.type) === "squat"), true, "no_squats was scoped to its own composition, so the plain any_punch selection re-includes squat obstacles");
runtime.setPlaybackState({ state: "running", positionMs: 1250 });
await assert.rejects(() => runtime.swapFutureVariant(boxing.variantId), hasCode("variant_swap_not_paused"));
await assert.rejects(() => runtime.selectVariant(boxing.variantId), hasCode("variant_swap_running"));

// z7nw — with the single collider variant there is no second authored Boxing identity;
// the swap evidence now distinguishes the composite (same base rule set, different modifiers).
const boundaryRuntime = createAeroContentRuntime();
await boundaryRuntime.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await boundaryRuntime.selectVariant(boxing.variantId, { modifierIds: ["any_punch"] });
const boundaryOld = boundaryRuntime.getSnapshot().resolvedEvents;
const boundarySelectedCompositeId = boundaryRuntime.getSnapshot().selectedVariant.variantId;
boundaryRuntime.setPlaybackState({ state: "paused", positionMs: 1000 });
await boundaryRuntime.selectVariant(boxing.variantId);
const boundaryNew = boundaryRuntime.getSnapshot().resolvedEvents;
assert.equal(boundaryNew.length, boundaryOld.length, "collider base and its any_punch composite resolve the same authored event set");
assert.equal(boundaryNew[0].eventId, boundaryOld[0].eventId, "collider composite shares authored event IDs with its base");
assert.notEqual(boundarySelectedCompositeId, boxing.variantId, "the composite carries a distinct derived identity");
await boundaryRuntime.swapFutureVariant(boxing.variantId, { modifierIds: ["no_weaves"] });
assert.equal(boundaryRuntime.getSnapshot().resolvedEvents.some((event) => String(event.authoredBeat.type).startsWith("weave_")), false, "future-only swaps retain past identity and apply new modifiers to future targets only");

const cosmeticPackage = structuredClone(basePackage);
cosmeticPackage.presentationSuggestion = { background: { schema: "aerobeat/background_suggestion", version: 1, source: "song", kind: "image", url: "https://assets.example.invalid/background.webp", hash: null, themeId: null } };
const cosmeticRuntime = createAeroContentRuntime({ fetch: async () => { throw new TypeError("CORS denied"); } });
await cosmeticRuntime.loadPackage({ package: cosmeticPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
assert.equal(cosmeticRuntime.getSnapshot().state, "ready");
assert.equal(cosmeticRuntime.getSnapshot().background.kind, "css");
assert.equal(cosmeticRuntime.getSnapshot().background.degradationReason, "cors_unreadable");
const hostBackground = { schema: "aerobeat/background_suggestion", version: 1, source: "athlete", kind: "image", url: "https://host.example.invalid/owned.webp", hash: null, themeId: null };
const precedenceRuntime = createAeroContentRuntime({ fetch: async () => { throw new TypeError("package background denied"); } });
await precedenceRuntime.loadPackage({ package: cosmeticPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] }, { hostBackground });
assert.equal(precedenceRuntime.getSnapshot().background.url, hostBackground.url);

await assert.rejects(() => createAeroContentRuntime().loadPackage({ package: basePackage, packageHash: `sha256:${"0".repeat(64)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] }), hasCode("package_hash_mismatch"));
await assert.rejects(() => createAeroContentRuntime().loadPackage({ package: basePackage, packageHash: "not-a-hash", assets: [{ path: "song.ogg", bytes: audioBytes }] }), hasCode("package_hash_invalid"));
const badAudioRuntime = createAeroContentRuntime();
await assert.rejects(() => badAudioRuntime.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: new Uint8Array([1, 2, 3]) }] }), hasCode("asset_hash_mismatch"));
assert.equal(badAudioRuntime.getSnapshot().state, "error");
const badChartPackage = structuredClone(basePackage);
badChartPackage.charts[0].beats[2].spatialTarget.targetCell = 6;
await assert.rejects(() => createAeroContentRuntime().loadPackage({ package: badChartPackage, assets: [{ path: "song.ogg", bytes: audioBytes }] }), hasCode("chart_hash_mismatch"));

const externalUrl = "https://community.example/maps/arbitrary-compatible-map.json";
const externalAudioUrl = "https://community.example/maps/song.ogg";
const externalRuntime = createAeroContentRuntime({ fetch: async (url) => {
  if (String(url) === externalUrl) return new Response(JSON.stringify({ package: basePackage, packageHash: `sha256:${packageHash}`, assets: [{ path: "song.ogg", url: externalAudioUrl, hash: `sha256:${audioHash}` }] }), { status: 200, headers: { "content-type": "application/json" } });
  if (String(url) === externalAudioUrl) return new Response(audioBytes, { status: 200 });
  throw new TypeError("unexpected URL");
} });
await externalRuntime.loadExternalPackage(externalUrl);
assert.equal(externalRuntime.getSnapshot().source.id, externalUrl);
const paletteExternalHash = hashJson(palettePackage);
const paletteExternalUrl = "https://community.example/maps/palette-package.json";
const paletteExternalRuntime = createAeroContentRuntime({ fetch: async (url) => String(url) === paletteExternalUrl
  ? new Response(JSON.stringify({ package: palettePackage, packageHash: `sha256:${paletteExternalHash}`, assets: [{ path: "song.ogg", url: externalAudioUrl, hash: `sha256:${audioHash}` }] }), { status: 200 })
  : new Response(audioBytes, { status: 200 }) });
await paletteExternalRuntime.loadExternalPackage(paletteExternalUrl);
assert.equal(paletteExternalRuntime[projectionSymbol](), paletteExternalRuntime.getSnapshot().resolvedEvents, "external URL loading renders the resolved events unchanged");
assertNoAppearanceColor(paletteExternalRuntime[projectionSymbol](), "external URL render events");
const corsRuntime = createAeroContentRuntime({ fetch: async (url) => {
  if (String(url).endsWith("package.json")) return new Response(JSON.stringify({ package: basePackage, assets: [{ path: "song.ogg", url: externalAudioUrl, hash: audioHash }] }), { status: 200 });
  throw new TypeError("CORS denied");
} });
await assert.rejects(() => corsRuntime.loadExternalPackage("https://another-community.example/package.json"), hasCode("cors_unreadable"));
assert.equal(corsRuntime.getSnapshot().state, "error");

const exportBytes = makeAeroPackage(basePackage, packageHash, [{ path: "song.ogg", bytes: audioBytes, hash: audioHash }]);
const tamperedExportBytes = exportBytes.slice();
tamperedExportBytes[tamperedExportBytes.byteLength - 1] ^= 1;
const tamperedExportRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return { bytes: tamperedExportBytes }; } } });
const tamperedExportHandle = Object.freeze({ schema: "aerobeat/persistence_handle", version: 1, storage: "memory", namespace: "test.authored", key: "tampered-export", packageId: basePackage.packageId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: packageHash } });
await assert.rejects(() => tamperedExportRuntime.loadPersistenceHandle(tamperedExportHandle), hasCode("asset_hash_mismatch"), "one-byte AEROPKG asset tampering must fail closed");
assert.equal(tamperedExportRuntime.getSnapshot().state, "error");
assert.equal(tamperedExportRuntime.getSnapshot().packageId, null);
let persistenceExists = true;
const handle = Object.freeze({ schema: "aerobeat/persistence_handle", version: 1, storage: "memory", namespace: "test.authored", key: "arbitrary-key", packageId: basePackage.packageId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: packageHash } });
const persistenceRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { if (!persistenceExists) throw Object.assign(new Error("deleted"), { code: "package_not_found" }); return { bytes: exportBytes }; } } });
await persistenceRuntime.loadPersistenceHandle(handle);
assert.equal(persistenceRuntime.getSnapshot().source.kind, "persistence_handle");
const paletteExportBytes = makeAeroPackage(palettePackage, paletteExternalHash, [{ path: "song.ogg", bytes: audioBytes, hash: audioHash }]);
const paletteHandle = Object.freeze({ ...handle, key: "palette-package", packageId: palettePackage.packageId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: paletteExternalHash } });
const palettePersistenceRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return paletteExportBytes; } } });
await palettePersistenceRuntime.loadPersistenceHandle(paletteHandle);
assert.equal(palettePersistenceRuntime[projectionSymbol](), palettePersistenceRuntime.getSnapshot().resolvedEvents, "AEROPKG persistence loading renders the resolved events unchanged");
assertNoAppearanceColor(palettePersistenceRuntime[projectionSymbol](), "AEROPKG persistence render events");
const paletteFallbackRuntime = createAeroContentRuntime({ persistenceResolver: { async loadPackage() { return { package: palettePackage, assetPaths: ["song.ogg"] }; }, async readAsset() { return audioBytes; } } });
await paletteFallbackRuntime.loadPersistenceHandle(paletteHandle, { assetHashes: { "song.ogg": audioHash } });
assert.equal(paletteFallbackRuntime[projectionSymbol](), paletteFallbackRuntime.getSnapshot().resolvedEvents, "fallback persistence loading renders the resolved events unchanged");
assertNoAppearanceColor(paletteFallbackRuntime[projectionSymbol](), "fallback persistence render events");
const largePackageHash = hashJson(largeCanonicalPackage);
const largeExportBytes = makeAeroPackage(largeCanonicalPackage, largePackageHash, [{ path: "song.ogg", bytes: audioBytes, hash: audioHash }]);
const largeHandle = Object.freeze({ ...handle, key: "large-canonical", packageId: largeCanonicalPackage.packageId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: largePackageHash } });
const largePersistenceRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return { bytes: largeExportBytes }; } } });
await largePersistenceRuntime.loadPersistenceHandle(largeHandle);
assert.equal(largePersistenceRuntime.getSnapshot().state, "ready", "AEROPKG persistence must admit a valid canonical package above 100,000 items");
persistenceExists = false;
await assert.rejects(() => persistenceRuntime.reload(), hasCode("package_not_found"));
assert.equal(persistenceRuntime.getSnapshot().state, "error");
assert.equal(persistenceRuntime.getSnapshot().packageId, null);

let releaseResolver;
const delayedResolver = new Promise((resolve) => { releaseResolver = resolve; });
const resolverRace = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { await delayedResolver; return exportBytes; } } });
const staleResolverLoad = resolverRace.loadPersistenceHandle(handle);
const staleResolverRejected = assert.rejects(() => staleResolverLoad, hasCode("operation_aborted"));
await resolverRace.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await staleResolverRejected;
releaseResolver();
assert.equal(resolverRace.getSnapshot().state, "ready");

const isolatedA = createAeroContentRuntime();
const isolatedB = createAeroContentRuntime();
await Promise.all([
  isolatedA.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] }),
  isolatedB.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] })
]);
await isolatedA.selectVariant(boxing.variantId, { modifierIds: ["no_weaves"] });
assert.notEqual(isolatedA.getSnapshot().selectedVariant.variantId, isolatedB.getSnapshot().selectedVariant.variantId);
isolatedA.destroy();
assert.equal(isolatedA.getSnapshot().state, "destroyed");
assert.equal(isolatedA.getSnapshot().packageId, null);
assert.equal(isolatedB.getSnapshot().state, "ready");

let releaseTimingReload;
const delayedTimingReload = new Promise((resolve) => { releaseTimingReload = resolve; });
const timingLifecycle = createAeroContentRuntime({ fetch: async (url) => {
  if (String(url).endsWith("package.json")) { await delayedTimingReload; return new Response(JSON.stringify({ package: basePackage, assets: [{ path: "song.ogg", url: "https://timing.example/song.ogg", hash: audioHash }] }), { status: 200 }); }
  return new Response(audioBytes, { status: 200 });
} });
await timingLifecycle.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
const priorTimingGeneration = timingLifecycle.getSnapshot().generation;
const priorTimingMapper = timingLifecycle[timingMapperSymbol](priorTimingGeneration);
const timingReload = timingLifecycle.loadExternalPackage("https://timing.example/package.json");
assert.equal(timingLifecycle.getSnapshot().state, "loading");
assert.equal(timingLifecycle[timingMapperSymbol](priorTimingGeneration), null, "starting a new generation immediately invalidates its prior mapper");
releaseTimingReload();
await timingReload;
const replacementTimingGeneration = timingLifecycle.getSnapshot().generation;
assert.notEqual(timingLifecycle[timingMapperSymbol](replacementTimingGeneration), priorTimingMapper, "a replacement generation owns a freshly snapshotted mapper");
timingLifecycle.destroy();
assert.equal(timingLifecycle[timingMapperSymbol](replacementTimingGeneration), null, "destroy invalidates the current mapper");

let releaseFirst;
const delayed = new Promise((resolve) => { releaseFirst = resolve; });
const replacing = createAeroContentRuntime({ fetch: async (url) => {
  if (String(url).includes("first")) { await delayed; return new Response(JSON.stringify({ package: palettePackage, assets: [{ path: "song.ogg", url: "https://example.invalid/song.ogg", hash: audioHash }] }), { status: 200 }); }
  if (String(url).endsWith("song.ogg")) return new Response(audioBytes, { status: 200 });
  return new Response(JSON.stringify({ package: basePackage, assets: [{ path: "song.ogg", url: "https://example.invalid/song.ogg", hash: audioHash }] }), { status: 200 });
} });
const first = replacing.loadExternalPackage("https://example.invalid/first.json");
const second = replacing.loadExternalPackage("https://example.invalid/second.json");
releaseFirst();
await assert.rejects(() => first, hasCode("operation_aborted"));
await second;
assert.equal(replacing.getSnapshot().source.id, "https://example.invalid/second.json");
assert.equal(replacing[projectionSymbol](), replacing.getSnapshot().resolvedEvents, "a stale palette-bearing load cannot overwrite the current generation");
const selectionRace = createAeroContentRuntime();
await selectionRace.loadPackage({ package: palettePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
const staleSelection = selectionRace.selectVariant(selectionRace.getSnapshot().selectedVariant.variantId, { modifierIds: ["no_obstacles"] });
const staleSelectionRejected = assert.rejects(() => staleSelection, hasCode("operation_aborted"));
await selectionRace.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await staleSelectionRejected;
assert.equal(selectionRace[projectionSymbol](), selectionRace.getSnapshot().resolvedEvents, "stale async variant composition cannot republish a prior generation");
assert.equal(selectionRace.getSnapshot().selectedVariant.provenance?.kind === "runtime_composite", false, "stale async variant composition cannot republish a prior generation (no stale composite)");
const swapRace = createAeroContentRuntime();
await swapRace.loadPackage({ package: palettePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
swapRace.setPlaybackState({ state: "paused", positionMs: 0 });
const staleSwap = swapRace.swapFutureVariant(swapRace.getSnapshot().selectedVariant.variantId, { modifierIds: ["no_obstacles"] });
const staleSwapRejected = assert.rejects(() => staleSwap, hasCode("operation_aborted"));
await swapRace.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
await staleSwapRejected;
assert.equal(swapRace[projectionSymbol](), swapRace.getSnapshot().resolvedEvents, "stale future swaps cannot republish a prior generation");
assert.equal(swapRace.getSnapshot().selectedVariant.provenance?.kind === "runtime_composite", false, "stale future swaps cannot republish a prior generation (no stale composite)");

// Adversarial public-boundary narrowing must not execute getters or coercion hooks.
let executed = false;
const accessorOptions = {};
Object.defineProperty(accessorOptions, "fetch", { enumerable: true, get() { executed = true; throw new Error("getter executed"); } });
assert.throws(() => createAeroContentRuntime(accessorOptions), hasCode("runtime_options_invalid"));
assert.equal(executed, false);
const hostileModifier = { toString() { executed = true; return "no_squats"; } };
await assert.rejects(() => isolatedB.selectVariant(boxing.variantId, { modifierIds: [hostileModifier] }), hasCode("modifiers_invalid"));
assert.equal(executed, false);
const hostilePlayback = {};
Object.defineProperty(hostilePlayback, "state", { enumerable: true, get() { executed = true; return "paused"; } });
assert.throws(() => isolatedB.setPlaybackState(hostilePlayback), hasCode("playback_state_invalid"));
assert.equal(executed, false);

// Persisted path lists are strict and bounded; entries cannot coerce arbitrary objects.
const fallbackResolver = createAeroContentRuntime({ persistenceResolver: {
  async loadPackage() { return { package: basePackage, assetPaths: [{ toString() { executed = true; return "song.ogg"; } }] }; },
  async readAsset() { return audioBytes; }
} });
await assert.rejects(() => fallbackResolver.loadPersistenceHandle(handle, { assetHashes: { "song.ogg": audioHash } }), hasCode("asset_path_invalid"));
assert.equal(executed, false);

// Package-owned abort and timeout races settle even when injected fetch ignores signals.
const ignoredFetch = createAeroContentRuntime({ timeoutMs: 10, fetch: async () => new Promise(() => {}) });
await assert.rejects(() => ignoredFetch.loadExternalPackage("https://ignored.example/package.json"), hasCode("fetch_timeout"));
const replacedIgnored = createAeroContentRuntime({ timeoutMs: 1_000, fetch: async (url) => {
  if (String(url).includes("never")) return new Promise(() => {});
  if (String(url).endsWith("song.ogg")) return new Response(audioBytes, { status: 200 });
  return new Response(JSON.stringify({ package: basePackage, assets: [{ path: "song.ogg", url: "https://replace.example/song.ogg", hash: audioHash }] }), { status: 200 });
} });
const never = replacedIgnored.loadExternalPackage("https://replace.example/never.json");
const neverRejected = assert.rejects(() => never, hasCode("operation_aborted"));
await replacedIgnored.loadExternalPackage("https://replace.example/current.json");
await neverRejected;

// Declared package lengths and exact AEROPKG metadata fail closed.
const oversizedResponse = createAeroContentRuntime({ maximumPackageBytes: 64, fetch: async () => new Response("{}", { status: 200, headers: { "content-length": "65" } }) });
await assert.rejects(() => oversizedResponse.loadExternalPackage("https://length.example/package.json"), hasCode("package_too_large"));
const extraMetadataExport = rewriteAeroMetadata(exportBytes, (metadata) => ({ ...metadata, unexpected: true }));
const archiveRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return { bytes: extraMetadataExport }; } } });
await assert.rejects(() => archiveRuntime.loadPersistenceHandle(handle), hasCode("aeropkg_schema_invalid"));
const excessivePackageHash = hashJson(excessiveCanonicalPackage);
const excessiveExport = makeAeroPackage(excessiveCanonicalPackage, excessivePackageHash, [{ path: "song.ogg", bytes: audioBytes, hash: audioHash }]);
const excessiveHandle = Object.freeze({ ...handle, key: "excessive-canonical", packageId: excessiveCanonicalPackage.packageId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: excessivePackageHash } });
const excessiveArchiveRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return { bytes: excessiveExport }; } } });
await assert.rejects(() => excessiveArchiveRuntime.loadPersistenceHandle(excessiveHandle), hasCode("data_too_large"));
const hostileTableExport = rewriteAeroMetadata(exportBytes, (metadata) => ({ ...metadata, assets: [{ ...metadata.assets[0], unexpected: true }] }));
const hostileTableRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return hostileTableExport; } } });
await assert.rejects(() => hostileTableRuntime.loadPersistenceHandle(handle), hasCode("aeropkg_asset_invalid"));
const overflowExport = rewriteAeroMetadata(exportBytes, (metadata) => ({ ...metadata, assets: [{ ...metadata.assets[0], byteLength: Number.MAX_SAFE_INTEGER }] }));
const overflowRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return overflowExport; } } });
await assert.rejects(() => overflowRuntime.loadPersistenceHandle(handle), hasCode("aeropkg_asset_range_invalid"));
const noncanonicalExport = rewriteAeroMetadata(exportBytes, (metadata) => ({ ...metadata, assets: [{ ...metadata.assets[0], path: "SONG\\song.ogg" }] }));
const noncanonicalRuntime = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { return noncanonicalExport; } } });
await assert.rejects(() => noncanonicalRuntime.loadPersistenceHandle(handle), hasCode("aeropkg_asset_path_noncanonical"));

// Emitted ordinary modifiers remain bound to chart identity, not hidden per-event state.
const hiddenModifier = structuredClone(basePackage);
hiddenModifier.charts[0].beats[0].modifier = "any_punch";
// z7nw — collider content projection omits the recipe identity.
hiddenModifier.charts[0].prototype.contentHash = `sha256:${hashJson({ beats: hiddenModifier.charts[0].beats, sourceHash: hiddenModifier.charts[0].prototype.sourceHash, rulesetId: hiddenModifier.charts[0].prototype.rulesetId })}`;
await assert.rejects(() => createAeroContentRuntime().loadPackage({ package: hiddenModifier, assets: [{ path: "song.ogg", bytes: audioBytes }] }), hasCode("event_modifier_not_in_identity"));

// A signed legacy crossing must not be silently swapped back: signed chart/package
// hashes are verified first, then legacy cells, flags, and emitted modifiers require reimport.
for (const crossing of ["reversed_left", "reversed_right", "crossed_flag", "crossed_type", "crossed_modifier", "crossed_runtime_modifier", "crossed_chart_modifier"]) {
  const legacy = structuredClone(basePackage);
  const boxingChart = legacy.charts[0];
  const guard = boxingChart.beats.find((beat) => beat.type === "guard");
  if (crossing === "reversed_left") guard.guardTarget.leftCell = 2;
  if (crossing === "reversed_right") guard.guardTarget.rightCell = 1;
  if (crossing === "crossed_flag") guard.guardTarget.crossed = true;
  if (crossing === "crossed_type") guard.type = "crossed_guard";
  if (crossing === "crossed_modifier") guard.modifier = "crossed_guard";
  if (crossing === "crossed_runtime_modifier") guard.runtimeModifiers = ["crossed_guard"];
  if (crossing === "crossed_chart_modifier" || crossing === "crossed_modifier" || crossing === "crossed_runtime_modifier") boxingChart.prototype.modifiers = ["crossed_guard"];
  boxingChart.prototype.contentHash = `sha256:${hashJson({ beats: boxingChart.beats, sourceHash: boxingChart.prototype.sourceHash, rulesetId: boxingChart.prototype.rulesetId })}`;
  const signedHash = `sha256:${hashJson(legacy)}`;
  const rejection = (error) => hasCode("crossed_guard_reimport_required")(error) && /reimport/i.test(error.message);
  await assert.rejects(() => validateRuntimePackage(legacy, { declaredPackageHash: signedHash }), rejection, `signed historical ${crossing} requires reimport`);
  const load = createAeroContentRuntime();
  await assert.rejects(() => load.loadPackage({ package: legacy, packageHash: signedHash, assets: [{ path: "song.ogg", bytes: audioBytes }] }), rejection);
  assert.equal(load.getSnapshot().state, "error", "invalid historical crossing never becomes ready");
  assert.equal(load.getSnapshot().resolvedEvents.length, 0, "invalid crossing never publishes targets");
  assert.deepEqual(legacy.charts[0].beats.find((beat) => beat.eventId === guard.eventId), guard, "rejected signed guard stays untouched");
  await assert.rejects(() => validateRuntimePackage(legacy, { declaredPackageHash: `sha256:${"f".repeat(64)}` }), hasCode("package_hash_mismatch"), "hash tampering remains a hash failure, not a legacy migration");
}

// --- Mode switch (Flow <-> Boxing) must reload the new mode's beats ----------
// Regression for Derrick's report: switching gameplay mode changed the
// equipment (saber <-> glove) but the BEATS stayed the same. The content
// runtime previously preserved already-judged/past/active event objects across
// a mode switch (to protect the in-progress score on same-ruleset swaps), which
// left the old mode's beats on the screen. A mode change re-resolves the FULL
// new-mode timeline; the old-mode events are structurally incompatible.
{
  const modeSwitchRuntime = createAeroContentRuntime();
  await modeSwitchRuntime.loadPackage({ package: basePackage, packageHash: `sha256:${packageHash}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  const modeSnapshot = modeSwitchRuntime.getSnapshot();
  const flowModeVariant = modeSnapshot.variants.find((variant) => variant.mode === "flow");
  const boxingModeVariant = modeSnapshot.variants.find((variant) => variant.mode === "boxing");
  assert.ok(flowModeVariant && boxingModeVariant, "fixture carries both a Flow and a Boxing variant");

  // Start on Flow, then switch to Boxing while running.
  await modeSwitchRuntime.selectVariant(flowModeVariant.variantId);
  const flowEventCount = modeSwitchRuntime.getSnapshot().resolvedEvents.length;
  assert.ok(flowEventCount > 0, "Flow variant resolves beats");
  modeSwitchRuntime.setPlaybackState({ state: "running", positionMs: 1000, judgedEventIds: [modeSwitchRuntime.getSnapshot().resolvedEvents[0].eventId], activeEventIds: [] });
  await modeSwitchRuntime.selectVariant(boxingModeVariant.variantId);
  const afterModeSwitch = modeSwitchRuntime.getSnapshot();
  assert.equal(afterModeSwitch.selectedVariant.mode, "boxing", "selected variant is Boxing after the mode switch");
  assert.ok(afterModeSwitch.resolvedEvents.length > 0, "Boxing mode resolves beats after the switch");
  assert.equal(afterModeSwitch.resolvedEvents.every((event) => event.variantId === boxingModeVariant.variantId && event.chartId === boxingModeVariant.chartId), true, "a mode switch drops ALL old-Flow beats (including judged/past) and resolves only the new Boxing beats");
  assert.equal(afterModeSwitch.resolvedEvents.some((event) => event.variantId === flowModeVariant.variantId), false, "no old-Flow beat survives a Flow -> Boxing mode switch");

  // Switch back to Flow: the old Boxing beats must be gone too.
  modeSwitchRuntime.setPlaybackState({ state: "running", positionMs: 1000, judgedEventIds: [afterModeSwitch.resolvedEvents[0].eventId], activeEventIds: [] });
  await modeSwitchRuntime.selectVariant(flowModeVariant.variantId);
  const backToFlow = modeSwitchRuntime.getSnapshot();
  assert.equal(backToFlow.selectedVariant.mode, "flow", "selected variant is Flow after switching back");
  assert.equal(backToFlow.resolvedEvents.every((event) => event.variantId === flowModeVariant.variantId && event.chartId === flowModeVariant.chartId), true, "a Boxing -> Flow switch resolves only the new Flow beats");
  assert.equal(backToFlow.resolvedEvents.some((event) => event.variantId === boxingModeVariant.variantId), false, "no old-Boxing beat survives a Boxing -> Flow mode switch");
}

await verifyMusicalKneeCueModifiers();
await verifyRuntimeAccessibility();
await verifyRuntimeIdentityOnlyModifiers();
await verifyRuntimeHazardChoices();
console.log("Content runtime unit checks passed.");

async function verifyMusicalKneeCueModifiers() {
  // Captured from @aerobeat/web-content-authoring 8919a38a40227df573649605552d26002ece2953:
  // public musical-variant-planner bakeMusicalKneePlan -> musical-variant-annotations
  // validateMusicalKneePlan(plan, 20000). Drops use strength .8/confidence .7 and
  // reasons ["sustained_energy_release"], sections/activity empty; no beat mapper.
  // Both: contacts [3.317, 7.3] seconds, durations [500,700,300,800] ms.
  // Singletons: [1,1.25,1.599,1.85,2.45] seconds, all four durations 50 ms.
  const twoHand = /** @type {const} */ ([
    { eventId: "knee:left+right:drop:drop-0", sourceCandidateId: "drop-0", hands: ["left", "right"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 1817, holdStartMs: 2317, descentStartMs: 3017, contactMs: 3317, recoveryEndMs: 4117 } },
    { eventId: "knee:left+right:drop:drop-1", sourceCandidateId: "drop-1", hands: ["left", "right"], endpointSide: "right", actionType: "knee_drop_right", placement: { kind: "calibrated_upper_reach", side: "right" }, phases: { prepareStartMs: 5800, holdStartMs: 6300, descentStartMs: 7000, contactMs: 7300, recoveryEndMs: 8100 } }
  ]);
  const left = /** @type {const} */ ([
    { eventId: "knee:left:drop:drop-0", sourceCandidateId: "drop-0", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 850, holdStartMs: 900, descentStartMs: 950, contactMs: 1000, recoveryEndMs: 1050 } },
    { eventId: "knee:left:drop:drop-1", sourceCandidateId: "drop-1", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 1100, holdStartMs: 1150, descentStartMs: 1200, contactMs: 1250, recoveryEndMs: 1300 } },
    { eventId: "knee:left:drop:drop-2", sourceCandidateId: "drop-2", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 1449, holdStartMs: 1499, descentStartMs: 1549, contactMs: 1599, recoveryEndMs: 1649 } },
    { eventId: "knee:left:drop:drop-3", sourceCandidateId: "drop-3", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 1700, holdStartMs: 1750, descentStartMs: 1800, contactMs: 1850, recoveryEndMs: 1900 } },
    { eventId: "knee:left:drop:drop-4", sourceCandidateId: "drop-4", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 2300, holdStartMs: 2350, descentStartMs: 2400, contactMs: 2450, recoveryEndMs: 2500 } }
  ]);
  const right = /** @type {const} */ ([
    { eventId: "knee:right:drop:drop-0", sourceCandidateId: "drop-0", hands: ["right"], endpointSide: "right", actionType: "knee_drop_right", placement: { kind: "calibrated_upper_reach", side: "right" }, phases: { prepareStartMs: 850, holdStartMs: 900, descentStartMs: 950, contactMs: 1000, recoveryEndMs: 1050 } },
    { eventId: "knee:right:drop:drop-1", sourceCandidateId: "drop-1", hands: ["right"], endpointSide: "right", actionType: "knee_drop_right", placement: { kind: "calibrated_upper_reach", side: "right" }, phases: { prepareStartMs: 1100, holdStartMs: 1150, descentStartMs: 1200, contactMs: 1250, recoveryEndMs: 1300 } },
    { eventId: "knee:right:drop:drop-2", sourceCandidateId: "drop-2", hands: ["right"], endpointSide: "right", actionType: "knee_drop_right", placement: { kind: "calibrated_upper_reach", side: "right" }, phases: { prepareStartMs: 1449, holdStartMs: 1499, descentStartMs: 1549, contactMs: 1599, recoveryEndMs: 1649 } },
    { eventId: "knee:right:drop:drop-3", sourceCandidateId: "drop-3", hands: ["right"], endpointSide: "right", actionType: "knee_drop_right", placement: { kind: "calibrated_upper_reach", side: "right" }, phases: { prepareStartMs: 1700, holdStartMs: 1750, descentStartMs: 1800, contactMs: 1850, recoveryEndMs: 1900 } },
    { eventId: "knee:right:drop:drop-4", sourceCandidateId: "drop-4", hands: ["right"], endpointSide: "right", actionType: "knee_drop_right", placement: { kind: "calibrated_upper_reach", side: "right" }, phases: { prepareStartMs: 2300, holdStartMs: 2350, descentStartMs: 2400, contactMs: 2450, recoveryEndMs: 2500 } }
  ]);
  for (const cues of [twoHand, left, right]) {
    for (const cue of cues) {
      Object.freeze(cue.hands); Object.freeze(cue.placement); Object.freeze(cue.phases); Object.freeze(cue);
    }
    Object.freeze(cues);
    const bytes = JSON.stringify(cues);
    for (const modifierIds of [[], ["seated"], ["speed_slow"], ["speed_fast"], ["no_bombs"], ["no_obstacles"], ["no_squats"], ["no_weaves"], ["seated", "speed_slow"], ["seated", "speed_fast", "no_obstacles", "no_bombs"]]) {
      const unchanged = await transformMusicalKneeCues(cues, modifierIds);
      assert.equal(unchanged, cues, "default, seated, speed and hazard choices preserve the exact knee array");
      unchanged.forEach((cue, index) => {
        assert.equal(cue, cues[index], "no-op preserves each authored cue object");
        assert.equal(cue.phases, cues[index].phases, "no-op preserves all five exact phase timestamps");
      });
    }
    const mirrored = await transformMusicalKneeCues(cues, ["mirror"]);
    assert.equal(mirrored.length, cues.length);
    mirrored.forEach((cue, index) => {
      const authored = cues[index];
      const side = authored.endpointSide === "left" ? "right" : "left";
      assert.deepEqual(cue, { ...authored, endpointSide: side, actionType: `knee_drop_${side}`,
        placement: { kind: "calibrated_upper_reach", side },
        hands: authored.hands.length === 2 ? ["left", "right"] : [authored.hands[0] === "left" ? "right" : "left"] },
      "mirror reflects canonical placement/hands while preserving eventId, sourceCandidateId and every phase");
      assert.deepEqual(Object.keys(cue).sort(), ["eventId", "sourceCandidateId", "hands", "endpointSide", "actionType", "placement", "phases"].sort(), "no invented start/authoredBeat or chart binding");
    });
    assert.deepEqual(await transformMusicalKneeCues(mirrored, ["mirror"]), cues, "mirror is an involution including source lineage");
    assert.deepEqual(await transformMusicalKneeCues(cues, ["seated", "mirror", "speed_fast"]), mirrored, "seated and speed never alter mirrored phases or calibrated reach");
    for (const hand of ["left", "right"]) {
      const expected = cues === (hand === "left" ? left : right) ? cues : [];
      for (const modifierIds of [[`one_handed_${hand}`], ["seated", `one_handed_${hand}`, "speed_slow"]]) {
        const retained = await transformMusicalKneeCues(cues, modifierIds);
        assert.deepEqual(retained, expected, "only matching authored singletons survive; two-hand/unmatched cues are dropped, never reduced or remapped");
        retained.forEach((cue, index) => assert.equal(cue, cues[index], "singleton filtering never pre-thins or rewrites eligible cues before joint recovery"));
      }
    }
    assert.equal(await transformMusicalKneeCues(cues, []), cues, "defaults remain the original authored array after all transforms");
    assert.equal(JSON.stringify(cues), bytes, "frozen authored cue bytes are never rewritten");
  }
  await verifyCombinedOneHandedRecovery(left);
}

/** @param {Parameters<typeof transformMusicalKneeCues>[0]} denseCues */
async function verifyCombinedOneHandedRecovery(denseCues) {
  // Same actual producer/pin and 50ms durations as above; each joint-* candidate
  // is baked/validated alone, except [11049,11250], also validated as one plan.
  const jointCues = /** @type {const} */ ([
    { eventId: "knee:left:drop:joint-10500", sourceCandidateId: "joint-10500", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 10350, holdStartMs: 10400, descentStartMs: 10450, contactMs: 10500, recoveryEndMs: 10550 } },
    { eventId: "knee:left:drop:joint-10650", sourceCandidateId: "joint-10650", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 10500, holdStartMs: 10550, descentStartMs: 10600, contactMs: 10650, recoveryEndMs: 10700 } },
    { eventId: "knee:left:drop:joint-11049", sourceCandidateId: "joint-11049", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 10899, holdStartMs: 10949, descentStartMs: 10999, contactMs: 11049, recoveryEndMs: 11099 } },
    { eventId: "knee:left:drop:joint-11050", sourceCandidateId: "joint-11050", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 10900, holdStartMs: 10950, descentStartMs: 11000, contactMs: 11050, recoveryEndMs: 11100 } },
    { eventId: "knee:left:drop:joint-11250", sourceCandidateId: "joint-11250", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 11100, holdStartMs: 11150, descentStartMs: 11200, contactMs: 11250, recoveryEndMs: 11300 } },
    { eventId: "knee:left:drop:joint-12051", sourceCandidateId: "joint-12051", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 11901, holdStartMs: 11951, descentStartMs: 12001, contactMs: 12051, recoveryEndMs: 12101 } },
    { eventId: "knee:left:drop:joint-12050", sourceCandidateId: "joint-12050", hands: ["left"], endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" }, phases: { prepareStartMs: 11900, holdStartMs: 11950, descentStartMs: 12000, contactMs: 12050, recoveryEndMs: 12100 } }
  ]);
  for (const cue of jointCues) {
    Object.freeze(cue.hands); Object.freeze(cue.placement); Object.freeze(cue.phases); Object.freeze(cue);
  }
  Object.freeze(jointCues);
  const sourceBytes = JSON.stringify([paired, jointCues, denseCues]);
  const instance = createAeroContentRuntime();
  await instance.loadPackage({ package: paired, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  // Seated places both fixture hooks on the selected side so both recovery anchors survive.
  await instance.selectVariant(noKneeChart.chartId, { modifierIds: ["seated", "one_handed_left"] });
  const snapshot = instance.getSnapshot();
  const snapshotBytes = JSON.stringify(snapshot);
  const note = snapshot.resolvedEvents.find((event) => event.centerTimestampMs === 10500);
  const next = snapshot.resolvedEvents.find((event) => event.centerTimestampMs === 12500);
  assert.ok(note && next, "actual one-handed Boxing loader fixture supplies the unchanged 10500/12500 demands");
  // Project actual producer cues into the documented v3 timed-action record
  // shape, retaining their exact nested data; this tests the public filter only,
  // not composer hashing, transport, or a fabricated authoredBeat.
  /** @param {Parameters<typeof transformMusicalKneeCues>[0][number]} cue */
  const timed = (cue) => Object.freeze({
    schema: "aerobeat/resolved_content_event", version: 3,
    eventId: cue.eventId, sourceCandidateId: cue.sourceCandidateId,
    variantId: snapshot.selectedVariant.variantId, chartId: snapshot.selectedVariant.chartId,
    type: cue.actionType, centerTimestampMs: cue.phases.contactMs,
    endpointSide: cue.endpointSide, placement: cue.placement, hands: cue.hands, phases: cue.phases
  });
  const [overlap, tie, after399, after400, later, before399, before400] = jointCues.map(timed);
  /** @param {readonly Readonly<Record<string, unknown>>[]} input @param {readonly Readonly<Record<string, unknown>>[]} expected @param {string} label */
  function check(input, expected, label) {
    for (const records of [Object.freeze([...input]), Object.freeze([...input].reverse())]) {
      const before = JSON.stringify(records);
      for (const modifierIds of [["one_handed_left"], ["seated", "one_handed_left", "speed_fast"], ["one_handed_right"]]) {
        const actual = retainOneHandedTimedEvents(records, modifierIds);
        assert.deepEqual(actual, expected, label);
        actual.forEach((event, index) => assert.equal(event, expected[index], "retained whole records keep exact input identity"));
      }
      for (const modifierIds of [[], ["seated"], ["speed_slow"], ["knee_drop_upper_body_v1"], ["seated", "speed_fast"]]) {
        assert.equal(retainOneHandedTimedEvents(records, modifierIds), records, "without global one-hand the exact array is unchanged");
      }
      assert.equal(JSON.stringify(records), before, "filter never sorts or mutates its input array/records");
    }
  }
  check([note, overlap, next], [overlap, next], "cue preparation starts before the 10500 ordinary demand, which drops whole");
  check([note, after399, next], [note, next], "399ms from ordinary contact to knee preparation rejects the whole cue");
  check([note, after400, next], [note, after400, next], "exact 400ms from ordinary contact to preparation keeps the cue");
  check([note, before399, next], [note, before399], "399ms from knee recovery to next ordinary contact rejects the note");
  check([note, before400, next], [note, before400, next], "exact 400ms from recovery to next contact keeps the note");
  assert.equal(tie.phases.prepareStartMs, note.centerTimestampMs);
  assert.ok(note.eventId < tie.eventId, "real ordinary event wins lexicographic eventId tie at equal occupied start");
  check([tie, note, next], [note, next], "equal starts use deterministic eventId ordering, not input/contact order");
  const pair = Object.freeze([jointCues[2], jointCues[4]]);
  const eligible = await transformMusicalKneeCues(pair, ["one_handed_left"]);
  assert.deepEqual(eligible, pair, "both actual non-overlapping producer cues reach joint recovery without pre-thinning");
  eligible.forEach((cue, index) => assert.equal(cue, pair[index]));
  const pairEvents = eligible.map(timed);
  check([note, ...pairEvents, next], [note, pairEvents[1], next], "first cue rejected by ordinary note must not suppress the later eligible cue");
  const dense = denseCues.map(timed);
  check(dense, [dense[0], dense[3], dense[4]], "cue-to-cue 400ms recovery runs once in the combined filter");
  assert.equal(dense[2].phases.prepareStartMs - dense[0].phases.recoveryEndMs, 399);
  assert.equal(dense[4].phases.prepareStartMs - dense[3].phases.recoveryEndMs, 400);
  // Real loaded Flow held events exercise only the generic filter's ordinary
  // interval handling; no knee/Flow composer domain is introduced.
  const heldFollower = segmentedRuntime.getSnapshot().resolvedEvents.find((event) => event.centerTimestampMs === 1375);
  assert.ok(heldFollower, "actual segmented loader supplies the ordinary 1375ms demand");
  assert.equal(heldFollower.centerTimestampMs - arcEvent.intervalEndTimestampMs, 175);
  check([arcEvent, heldFollower], [arcEvent], "ordinary held demand reserves through intervalEnd, not its center");
  assert.equal(burstEvent.centerTimestampMs - arcEvent.intervalEndTimestampMs, 400);
  check([arcEvent, burstEvent], [arcEvent, burstEvent], "actual held intervals retain the exact inclusive 400ms recovery boundary");
  assert.equal(JSON.stringify(snapshot), snapshotBytes, "actual selected loader snapshot is never rewritten");
  assert.equal(instance.getSnapshot(), snapshot, "helper never republishes or replaces the loader snapshot");
  assert.equal(JSON.stringify([paired, jointCues, denseCues]), sourceBytes, "source package and frozen authored cue bytes remain exact");
  instance.destroy();
}

async function verifyRuntimeHazardChoices() {
  const fixture = structuredClone(intervalPackage);
  fixture.charts.find((chart) => chart.mode === "flow").beats.push({ start: 5, type: "bomb", placement: 6 });
  rehashFlow(fixture);
  const originalBytes = canonical(fixture);
  const validated = await validateRuntimePackage(fixture);
  const instance = createAeroContentRuntime();
  await instance.loadPackage({ package: fixture, packageHash: `sha256:${hashJson(fixture)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  for (const base of validated.variants) {
    await instance.selectVariant(base.variantId);
    const defaults = instance.getSnapshot();
    const originalChart = canonical(base.chart);
    const choices = base.mode === "flow" ? [["no_obstacles"], ["no_bombs"], ["no_obstacles", "no_bombs"]] : [["no_obstacles"]];
    const identities = new Set([base.scoreIdentityHash.value]);
    for (const modifierIds of choices) {
      const removed = new Set(modifierIds.flatMap((id) => id === "no_bombs" ? ["bomb"] : base.mode === "flow" ? ["obstacle"] : ["squat", "weave_left", "weave_right"]));
      const expected = defaults.resolvedEvents.filter((event) => !removed.has(event.authoredBeat.type));
      assert.ok(expected.length < defaults.resolvedEvents.length, "hazard fixture must exercise actual removal");
      await instance.selectVariant(base.variantId, { modifierIds });
      const selected = instance.getSnapshot();
      assert.deepEqual(selected.resolvedEvents.map((event) => event.authoredBeat), expected.map((event) => event.authoredBeat), "only the selected hazard family is removed; punches/guards/notes and other hazards remain exact");
      assert.deepEqual(selected.resolvedEvents.map((event) => [event.centerTimestampMs, event.intervalEndTimestampMs ?? null]), expected.map((event) => [event.centerTimestampMs, event.intervalEndTimestampMs ?? null]), "hazard choices do not retime surviving targets");
      assert.equal(selected.selectedVariant.ranked, false);
      assert.equal(selected.selectedVariant.localOnly, true);
      assert.deepEqual([...selected.selectedVariant.modifierIds], [...modifierIds].sort());
      assert.deepEqual([...selected.selectedVariant.provenance.requestedModifierIds], [...modifierIds].sort());
      assert.equal(identities.has(selected.selectedVariant.scoreIdentityHash.value), false, "each hazard choice partitions score identity");
      identities.add(selected.selectedVariant.scoreIdentityHash.value);
      await instance.selectVariant(base.variantId, { modifierIds: [...modifierIds].reverse() });
      assert.equal(instance.getSnapshot().selectedVariant.variantId, selected.selectedVariant.variantId, "hazard ID ordering is deterministic");
    }
    for (const hand of ["left", "right"]) for (const speed of ["speed_slow", "speed_fast"]) {
      const hazardIds = base.mode === "flow" ? ["no_obstacles", "no_bombs"] : ["no_obstacles"];
      const rest = ["seated", `one_handed_${hand}`, speed];
      const all = [...hazardIds, ...rest, "mirror"];
      const oneShot = await composeRuntimeVariant(base, all, validated.packageId);
      const mirrored = await composeRuntimeVariant(base, ["mirror"], validated.packageId);
      const hazards = await composeRuntimeVariant(mirrored, hazardIds, validated.packageId);
      const nested = await composeRuntimeVariant(hazards, rest, validated.packageId);
      assert.deepEqual(nested, oneShot, `${base.mode}/${hand}/${speed}: staged hazard/accessibility composition reuses the immutable root`);
      assert.equal(await composeRuntimeVariant(nested, hazardIds, validated.packageId), nested, "repeated hazard modifiers preserve the exact composite");
    }
    await instance.selectVariant(base.variantId);
    const reset = instance.getSnapshot();
    assert.equal(reset.selectedVariant.scoreIdentityHash.value, defaults.selectedVariant.scoreIdentityHash.value);
    reset.resolvedEvents.forEach((event, index) => assert.equal(event.authoredBeat, defaults.resolvedEvents[index].authoredBeat, "reset restores exact authored beat objects, including removed hazards"));
    assert.equal(canonical(base.chart), originalChart, "runtime hazard composition never mutates the validated authored chart");
    if (base.mode === "boxing") {
      for (const modifierIds of [["no_bombs"], ["no_bombs", "no_obstacles", "seated", "mirror"]]) {
        await assert.rejects(() => instance.selectVariant(base.variantId, { modifierIds }), hasCode("modifier_not_applicable"));
        assert.equal(instance.getSnapshot(), reset, "Flow-only hazard choice rejects atomically for Boxing, even with other modifiers");
        await assert.rejects(() => composeRuntimeVariant(base, modifierIds, validated.packageId), hasCode("modifier_not_applicable"));
      }
    }
  }
  const invalidAuthored = structuredClone(fixture);
  invalidAuthored.charts.find((chart) => chart.mode === "boxing").prototype.modifiers = ["no_bombs"];
  await assert.rejects(() => validateRuntimePackage(invalidAuthored, { declaredPackageHash: `sha256:${hashJson(invalidAuthored)}` }), hasCode("modifier_invalid"), "No Bombs is runtime-only, never an authored package/import modifier");
  assert.equal(canonical(fixture), originalBytes, "source package bytes and hashes remain unchanged");
  instance.destroy();
}


async function verifyRuntimeIdentityOnlyModifiers() {
  const instance = createAeroContentRuntime();
  await instance.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  const packageBytes = canonical(basePackage);
  for (const base of instance.getSnapshot().variants) {
    await instance.selectVariant(base.variantId);
    const original = instance.getSnapshot().resolvedEvents;
    const bytes = canonical(original.map((event) => event.authoredBeat));
    const timestamps = original.map((event) => [event.centerTimestampMs, event.intervalEndTimestampMs ?? null]);
    const identities = new Set([base.scoreIdentityHash.value]);
    for (const modifierIds of [["speed_slow"], ["speed_fast"]]) {
      await instance.selectVariant(base.variantId, { modifierIds });
      const snapshot = instance.getSnapshot();
      assert.equal(snapshot.selectedVariant.ranked, false);
      assert.equal(snapshot.selectedVariant.localOnly, true);
      assert.deepEqual([...snapshot.selectedVariant.modifierIds], modifierIds);
      assert.deepEqual([...snapshot.selectedVariant.provenance.requestedModifierIds], modifierIds);
      assert.equal(identities.has(snapshot.selectedVariant.scoreIdentityHash.value), false, "speed choices partition runtime score identity");
      identities.add(snapshot.selectedVariant.scoreIdentityHash.value);
      assert.equal(canonical(snapshot.resolvedEvents.map((event) => event.authoredBeat)), bytes, "identity-only modifiers never change targets, hazards or miss demands");
      assert.deepEqual(snapshot.resolvedEvents.map((event) => [event.centerTimestampMs, event.intervalEndTimestampMs ?? null]), timestamps, "audio speed never retimes chart timestamps or interval ends");
    }
    const before = instance.getSnapshot();
    await assert.rejects(() => instance.selectVariant(base.variantId, { modifierIds: ["no_fail"] }), hasCode("modifier_invalid"), "removed run-failure modifier must not be admitted as a capability");
    assert.equal(instance.getSnapshot(), before, "removed modifier fails without changing runtime identity");
    await assert.rejects(() => instance.selectVariant(base.variantId, { modifierIds: ["speed_slow", "speed_fast"] }), hasCode("modifier_conflict"));
    assert.equal(instance.getSnapshot(), before, "opposite speed choices fail atomically");
    await instance.selectVariant(base.variantId);
    assert.equal(instance.getSnapshot().selectedVariant.scoreIdentityHash.value, base.scoreIdentityHash.value);
    instance.getSnapshot().resolvedEvents.forEach((event, index) => assert.equal(event.authoredBeat, original[index].authoredBeat));
  }
  assert.equal(canonical(basePackage), packageBytes);
  instance.destroy();
}


// Exercise selection and real resolved envelopes, not only the pure transform.
async function verifyRuntimeAccessibility() {
  const fixture = structuredClone(basePackage);
  const flow = fixture.charts.find((chart) => chart.mode === "flow");
  flow.beats = [
    ...Array.from({ length: 12 }, (_, index) => ({ start: index + 1, type: "note", hand: index % 2 ? "right" : "left", placement: index, requiresDirection: index % 9 !== 8, ...(index % 9 === 8 ? {} : { direction: index % 9 }), angleOffset: index % 2 ? 15 : -15 })),
    { start: 13, end: 14, type: "arc", hand: "left", startPlacement: 0, endPlacement: 11, startDirection: 4, endDirection: 7, headCurveMultiplier: 1, tailCurveMultiplier: 1, midAnchorMode: 0 },
    { start: 15, end: 16, type: "burst", hand: "right", placement: 3, tailPlacement: 8, direction: 2, checkpointCount: 3 },
    { start: 17, type: "bomb", placement: 0 },
    { start: 18, end: 19, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask: [1, 5, 9] }
  ];
  rehashFlow(fixture);
  const originalBytes = canonical(fixture);
  for (const modifier of ["seated", "one_handed_left", "one_handed_right", "mirror", "speed_slow", "speed_fast"]) {
    const authored = structuredClone(fixture);
    authored.charts.find((chart) => chart.mode === "boxing").prototype.modifiers = [modifier];
    await assert.rejects(() => validateRuntimePackage(authored, { declaredPackageHash: `sha256:${hashJson(authored)}` }), hasCode("modifier_invalid"), `${modifier} remains runtime-only, not a new authored contract`);
  }
  const validated = await validateRuntimePackage(fixture);
  for (const base of validated.variants) for (const hand of ["left", "right"]) {
    const handModifier = `one_handed_${hand}`;
    const oneShot = await composeRuntimeVariant(base, ["seated", handModifier, "mirror"], validated.packageId);
    for (const stages of [[["mirror"], ["seated", handModifier]], [["mirror"], [handModifier], ["seated", "mirror"]], [[handModifier], ["seated"], ["mirror", handModifier]]]) {
      let nested = base;
      for (const modifiers of stages) nested = await composeRuntimeVariant(nested, modifiers, validated.packageId);
      assert.deepEqual(nested, oneShot, `${base.mode}/${hand}: composite-of-composite equals one-shot sorted union, not repeated mirror/remap`);
      assert.equal(nested.provenance.baseVariantId, base.variantId, "nested provenance remains rooted in the authored base");
      assert.equal(await composeRuntimeVariant(nested, ["mirror"], validated.packageId), nested, "repeated modifier is idempotent with exact composite identity");
    }
    assert.equal(await composeRuntimeVariant(base, [], validated.packageId), base, "empty composition preserves exact default variant identity");
  }
  const instance = createAeroContentRuntime();
  await instance.loadPackage({ package: fixture, packageHash: `sha256:${hashJson(fixture)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  const initial = instance.getSnapshot();
  assert.equal(initial.selectedVariant.chartId, flow.chartId, "accessibility is opt-in; default remains authored Flow");
  for (const base of initial.variants) {
    await instance.selectVariant(base.variantId);
    const defaults = instance.getSnapshot();
    const defaultBytes = canonical(defaults.resolvedEvents.map((event) => event.authoredBeat));
    await instance.selectVariant(base.variantId, { modifierIds: ["mirror"] });
    const mirrored = instance.getSnapshot();
    const identities = new Set([base.scoreIdentityHash.value]);
    for (const modifierIds of [["seated"], ["one_handed_left"], ["one_handed_right"], ["mirror"], ["seated", "one_handed_left"], ["seated", "one_handed_right"], ["mirror", "one_handed_left"], ["mirror", "one_handed_right"], ["mirror", "seated", "one_handed_left"], ["mirror", "seated", "one_handed_right"]]) {
      await instance.selectVariant(base.variantId, { modifierIds });
      const selected = instance.getSnapshot();
      const variant = selected.selectedVariant;
      assert.equal(variant.ranked, false);
      assert.equal(variant.localOnly, true);
      assert.equal(variant.provenance.baseVariantId, base.variantId);
      assert.deepEqual([...variant.provenance.requestedModifierIds], [...modifierIds].sort());
      assert.equal(identities.has(variant.scoreIdentityHash.value), false, "each physical-hand/mirror/seated choice has a distinct score identity");
      identities.add(variant.scoreIdentityHash.value);
      assert.ok(Object.isFrozen(selected.resolvedEvents));
      assert.ok(selected.resolvedEvents.length > 0, "accessibility must retain playable targets");
      for (const event of selected.resolvedEvents) {
        assert.ok(Object.isFrozen(event) && Object.isFrozen(event.authoredBeat));
        assert.equal(event.chartId, variant.chartId);
        assert.equal(event.variantId, variant.variantId);
        assert.equal(event.centerTimestampMs, event.authoredBeat.start * 500);
      }
      const beats = selected.resolvedEvents.map((event) => event.authoredBeat);
      const hand = modifierIds.includes("one_handed_left") ? "left" : modifierIds.includes("one_handed_right") ? "right" : null;
      if (modifierIds.includes("seated") || hand) {
        assert.ok(beats.every((beat) => !["bomb", "obstacle", "squat", "weave_left", "weave_right"].includes(beat.type)), "accessible charts remove avoidance and bombs");
      }
      if (modifierIds.includes("seated")) {
        for (const beat of beats) {
          for (const cell of [beat.placement, beat.startPlacement, beat.endPlacement, beat.tailPlacement, beat.spatialTarget?.targetCell, beat.guardTarget?.leftCell, beat.guardTarget?.rightCell].filter((value) => value !== undefined)) assert.ok([5, 6].includes(cell), "seated targets remain in middle-row inner cells");
          if (beat.spatialTarget) assert.ok(beat.spatialTarget.acceptedSubcells.every((cell) => [18, 19, 20, 21, 26, 27, 28, 29].includes(cell)), "seated accepted subcells stay inside cells 5/6");
        }
      }
      if (hand) {
        assert.equal(variant.modifierIds.includes(`one_handed_${hand}`), true, "mirror preserves the chosen physical controller's runtime modifier ID");
        assert.equal(variant.modifierIds.includes(`one_handed_${hand === "left" ? "right" : "left"}`), false, "mirror must never silently switch the selected controller");
        assert.equal(variant.modifierIds.includes("mirror"), modifierIds.includes("mirror"), "reflection remains explicitly bound in runtime identity");
        assert.ok(beats.every((beat) => !["arc", "burst"].includes(beat.type)), "one hand drops sustained Flow patterns");
        if (base.mode === "boxing") assert.equal(beats.filter((beat) => beat.type === "guard").length, 1, "one hand retains the separated guard");
        for (const beat of beats) {
          if (base.mode === "flow") {
            assert.equal(beat.hand, hand, "mirror must not reverse the final selected physical hand");
            if (modifierIds.includes("seated")) assert.equal(beat.placement % 4, hand === "left" ? 1 : 2);
          } else if (beat.type === "guard") {
            if (modifierIds.includes("seated")) assert.deepEqual([beat.guardTarget.leftCell, beat.guardTarget.rightCell], [5, 6]);
          } else {
            assert.ok(beat.type.endsWith(`_${hand}`), "punch side follows selected physical hand");
            if (modifierIds.includes("seated")) assert.equal(beat.spatialTarget.targetCell % 4, hand === "left" ? 1 : 2);
          }
        }
        if (!modifierIds.includes("seated")) {
          const reference = modifierIds.includes("mirror") ? mirrored : defaults;
          for (const event of selected.resolvedEvents) {
            const original = reference.resolvedEvents.find((entry) => entry.centerTimestampMs === event.centerTimestampMs).authoredBeat;
            const expected = structuredClone(original);
            if (expected.hand !== undefined) expected.hand = hand;
            expected.type = expected.type.replace(/_(left|right)$/u, `_${hand}`);
            assert.equal(canonical(event.authoredBeat), canonical(expected), `${base.mode}/${hand}: only the hand changes, including opposite-hand spatial entry, direction and angle`);
          }
          if (base.mode === "flow") {
            assert.equal(beats.length, 12, "all separated notes survive full-grid reassignment");
            assert.deepEqual([...new Set(beats.map((beat) => beat.placement % 4))].sort(), [0, 1, 2, 3], "both selected hands retain all four columns");
            assert.deepEqual([...new Set(beats.map((beat) => Math.floor(beat.placement / 4)))].sort(), [0, 1, 2], "all authored rows remain available");
          }
        }
        for (let index = 1; index < selected.resolvedEvents.length; index += 1) assert.ok(selected.resolvedEvents[index].centerTimestampMs - selected.resolvedEvents[index - 1].centerTimestampMs >= 400);
      }
      if (modifierIds.length === 1 && modifierIds[0] === "mirror") {
        const reflect = (cell, width) => Math.floor(cell / width) * width + width - 1 - cell % width;
        const directions = [0, 1, 3, 2, 5, 4, 7, 6, 8];
        beats.forEach((beat, index) => {
          const original = defaults.resolvedEvents[index].authoredBeat;
          assert.equal(beat.start, original.start);
          assert.equal(beat.type, original.type.replace(/_(left|right)$/u, (side) => side === "_left" ? "_right" : "_left"));
          if (original.angleOffset !== undefined) assert.equal(beat.angleOffset, original.angleOffset === 0 ? 0 : -original.angleOffset);
          if (original.checkpoint?.noseSafeCells) assert.deepEqual([...beat.checkpoint.noseSafeCells].sort((a, b) => a - b), original.checkpoint.noseSafeCells.map((cell) => reflect(cell, 4)).sort((a, b) => a - b));
          for (const key of ["placement", "startPlacement", "endPlacement", "tailPlacement"]) if (original[key] !== undefined) assert.equal(beat[key], reflect(original[key], 4));
          for (const key of ["direction", "startDirection", "endDirection"]) if (original[key] !== undefined) assert.equal(beat[key], directions[original[key]]);
          if (original.hand) assert.equal(beat.hand, original.hand === "left" ? "right" : "left");
          if (original.spatialTarget) {
            assert.equal(beat.spatialTarget.targetCell, reflect(original.spatialTarget.targetCell, 4));
            if (original.spatialTarget.sourceCell !== undefined) assert.equal(beat.spatialTarget.sourceCell, reflect(original.spatialTarget.sourceCell, 4));
            if (original.spatialTarget.entryDirection !== undefined) assert.equal(beat.spatialTarget.entryDirection, original.spatialTarget.entryDirection.replace(/left|right/gu, (side) => side === "left" ? "right" : "left"));
            assert.deepEqual([...beat.spatialTarget.acceptedSubcells].sort((a, b) => a - b), original.spatialTarget.acceptedSubcells.map((cell) => reflect(cell, 8)).sort((a, b) => a - b));
            assert.equal(beat.type, original.type.replace(/left|right/gu, (side) => side === "left" ? "right" : "left"));
          }
          if (original.guardTarget) assert.deepEqual([beat.guardTarget.leftCell, beat.guardTarget.rightCell], [reflect(original.guardTarget.rightCell, 4), reflect(original.guardTarget.leftCell, 4)]);
          for (const key of ["sourceGeometry", "gameplayGeometry"]) if (original[key]) assert.equal(beat[key].x, 4 - original[key].x - original[key].width);
          for (const key of ["gridMask", "blockedCells"]) if (original[key]) assert.deepEqual([...beat[key]].sort((a, b) => a - b), original[key].map((cell) => reflect(cell, 4)).sort((a, b) => a - b));
        });
      }
      await instance.selectVariant(base.variantId, { modifierIds: [...modifierIds].reverse().concat(modifierIds[0]) });
      assert.equal(instance.getSnapshot().selectedVariant.variantId, variant.variantId, "order and duplicates do not change composite identity");
      assert.equal(instance.getSnapshot().selectedVariant.scoreIdentityHash.value, variant.scoreIdentityHash.value);
    }
    const beforeConflict = instance.getSnapshot();
    await assert.rejects(() => instance.selectVariant(base.variantId, { modifierIds: ["one_handed_left", "one_handed_right"] }), hasCode("modifier_conflict"));
    assert.equal(instance.getSnapshot(), beforeConflict, "conflicting physical hands fail atomically");
    await instance.selectVariant(base.variantId);
    assert.equal(canonical(instance.getSnapshot().resolvedEvents.map((event) => event.authoredBeat)), defaultBytes, "default authored bytes survive all transforms");
    assert.equal(instance.getSnapshot().selectedVariant.scoreIdentityHash.value, base.scoreIdentityHash.value);
    instance.getSnapshot().resolvedEvents.forEach((event, index) => assert.equal(event.authoredBeat, defaults.resolvedEvents[index].authoredBeat, "default immutable beat identity is preserved"));
  }
  assert.equal(canonical(fixture), originalBytes, "runtime choices never rewrite hash-bound package bytes");
  instance.destroy();

  // Musical knee modifier semantics are covered by verifyMusicalKneeCueModifiers
  // using actual phase-plan cues, not the legacy knee_left/right chart schema.

  for (const segmented of [false, true]) {
    const dense = structuredClone(basePackage);
    const starts = segmented ? [1, 1, 1.5, 2, 2.5, 3, 3.5, 4] : [0, 0, 0.2, 0.8, 1, 1.6, 2.4];
    const expectedStarts = segmented ? [1, 2, 3.5, 4] : [0, 0.8, 1.6, 2.4];
    if (segmented) dense.song.timing = { anchorMs: 250, tempoSegments: [{ startBeat: 0, bpm: 120 }, { startBeat: 2, bpm: 240 }, { startBeat: 3, bpm: 60 }], stopSegments: [{ startBeat: 2, durationMs: 200 }], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
    const denseFlow = dense.charts.find((chart) => chart.mode === "flow");
    denseFlow.beats = starts.map((start, index) => ({ start, type: "note", hand: index % 2 ? "left" : "right", placement: index % 12, requiresDirection: true, direction: index % 8, angleOffset: 0 }));
    // Reverse the simultaneous pair so canonical tie-breaking cannot accidentally
    // pass by preserving caller array order.
    [denseFlow.beats[0], denseFlow.beats[1]] = [denseFlow.beats[1], denseFlow.beats[0]];
    rehashFlow(dense);
    const denseBoxing = dense.charts.find((chart) => chart.mode === "boxing");
    const punches = boxingFixtureBeats("dense").filter((beat) => beat.spatialTarget);
    denseBoxing.beats = starts.map((start, index) => ({ ...structuredClone(punches[index % punches.length]), start, eventId: `dense-${index}`, sourceEventIds: [`dense-source-${index}`] }));
    [denseBoxing.beats[0], denseBoxing.beats[1]] = [denseBoxing.beats[1], denseBoxing.beats[0]];
    denseBoxing.prototype.contentHash = `sha256:${hashJson({ beats: denseBoxing.beats, sourceHash: denseBoxing.prototype.sourceHash, rulesetId: denseBoxing.prototype.rulesetId })}`;
    const denseRuntime = createAeroContentRuntime();
    await denseRuntime.loadPackage({ package: dense, packageHash: `sha256:${hashJson(dense)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
    for (const base of denseRuntime.getSnapshot().variants) for (const hand of ["left", "right"]) {
      await denseRuntime.selectVariant(base.variantId, { modifierIds: [`one_handed_${hand}`] });
      const events = denseRuntime.getSnapshot().resolvedEvents;
      // Index 3 is a right-side hook. Left skips it before thinning, freeing index 4.
      const retainedStarts = base.mode === "boxing" && hand === "left" ? (segmented ? [1, 2.5, 3.5, 4] : [0, 1, 2.4]) : expectedStarts;
      assert.deepEqual(events.map((event) => event.authoredBeat.start), retainedStarts, `${base.mode}/${hand}: thinning uses ${segmented ? "anchor, tempo segments and stops" : "exact 400ms inclusive boundary"}`);
      if (base.mode === "boxing") {
        assert.equal(events[0].eventId, "dense-0", "first canonical simultaneous event wins");
        assert.deepEqual([...events[0].authoredBeat.sourceEventIds], ["dense-source-0", "dense-source-1"], "simultaneous Boxing lineage is a sorted union rather than silently lost");
      } else assert.equal(events[0].authoredBeat.direction, 0, "first canonical simultaneous Flow note wins");
      for (let index = 1; index < events.length; index += 1) assert.ok(events[index].centerTimestampMs - events[index - 1].centerTimestampMs >= 400);
    }
    denseRuntime.destroy();
  }

  // Valid no-source sentinel plus enough simultaneous lineage to exceed the
  // authored 64-ID limit after union, without widening any package schema.
  const bounded = structuredClone(basePackage);
  const boundedBoxing = bounded.charts.find((chart) => chart.mode === "boxing");
  const boundedPunch = boxingFixtureBeats("bounded").find((beat) => beat.spatialTarget);
  boundedBoxing.beats = Array.from({ length: 70 }, (_, index) => {
    const suffix = String(index).padStart(3, "0");
    return { ...structuredClone(boundedPunch), start: 1, eventId: `bounded-${suffix}`, sourceEventIds: [`bounded-source-${suffix}`], spatialTarget: { targetCell: 5, acceptedSubcells: [18, 19, 26, 27], sourceCell: -1 } };
  }).reverse();
  boundedBoxing.prototype.contentHash = `sha256:${hashJson({ beats: boundedBoxing.beats, sourceHash: boundedBoxing.prototype.sourceHash, rulesetId: boundedBoxing.prototype.rulesetId })}`;
  const boundedBytes = canonical(bounded);
  const boundedRuntime = createAeroContentRuntime();
  await boundedRuntime.loadPackage({ package: bounded, packageHash: `sha256:${hashJson(bounded)}`, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  for (const modifierIds of [["mirror"], ["seated"], ["one_handed_left"], ["one_handed_right"], ["mirror", "one_handed_left"], ["mirror", "one_handed_right"], ["mirror", "seated", "one_handed_left"], ["mirror", "seated", "one_handed_right"]]) {
    await boundedRuntime.selectVariant(boundedBoxing.chartId, { modifierIds });
    const events = boundedRuntime.getSnapshot().resolvedEvents;
    assert.ok(events.length > 0);
    assert.ok(events.every((event) => event.authoredBeat.spatialTarget.sourceCell === -1), "mirror/remap preserves the no-source sentinel exactly rather than inventing a source cell");
    if (modifierIds.some((id) => id.startsWith("one_handed_"))) {
      assert.equal(events.length, 1, "70 simultaneous demands resolve to one canonical one-hand target");
      assert.equal(events[0].eventId, "bounded-000");
      assert.deepEqual([...events[0].authoredBeat.sourceEventIds], Array.from({ length: 64 }, (_, index) => `bounded-source-${String(index).padStart(3, "0")}`), "merged lineage is unique, sorted and bounded to the authored 64-ID limit");
    }
  }
  await boundedRuntime.selectVariant(boundedBoxing.chartId);
  assert.equal(boundedRuntime.getSnapshot().resolvedEvents.length, 70, "bounded merge never discards immutable authored targets outside its composite");
  assert.equal(canonical(bounded), boundedBytes, "sentinel and lineage transforms never rewrite package bytes");
  boundedRuntime.destroy();

  const held = structuredClone(basePackage);
  const heldBoxing = held.charts.find((chart) => chart.mode === "boxing");
  const punch = boxingFixtureBeats("held").find((beat) => beat.spatialTarget);
  heldBoxing.beats = [3, 3, 4.5, 4.8, 5].map((start, index) => ({ ...structuredClone(punch), start, eventId: `held-${index}`, sourceEventIds: [`held-source-${index}`], ...(index < 2 ? { end: index === 0 ? 4 : 4.2 } : {}) }));
  heldBoxing.prototype.contentHash = `sha256:${hashJson({ beats: heldBoxing.beats, sourceHash: heldBoxing.prototype.sourceHash, rulesetId: heldBoxing.prototype.rulesetId })}`;
  const heldRuntime = createAeroContentRuntime();
  await heldRuntime.loadPackage({ package: held, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  for (const hand of ["left", "right"]) {
    await heldRuntime.selectVariant(heldBoxing.chartId, { modifierIds: [`one_handed_${hand}`] });
    const events = heldRuntime.getSnapshot().resolvedEvents;
    assert.deepEqual(events.map((event) => event.authoredBeat.start), [3, 5], "next one-hand demand waits until longest merged interval end plus 400ms, inclusively");
    assert.equal(events[0].authoredBeat.end, 4.2);
    assert.equal(events[0].intervalEndTimestampMs, 2100);
    assert.deepEqual([...events[0].authoredBeat.sourceEventIds], ["held-source-0", "held-source-1"]);
    assert.equal(events[1].centerTimestampMs - events[0].intervalEndTimestampMs, 400);
  }
  heldRuntime.destroy();

  for (const futureActive of [false, true]) {
    const seam = structuredClone(basePackage);
    const seamFlow = seam.charts.find((chart) => chart.mode === "flow");
    const starts = futureActive ? [1, 4.4, 5, 5.8, 6.6] : [1, 4, 5, 7.8, 8.6];
    seamFlow.beats = starts.map((start) => ({ start, type: "note", hand: "left", placement: 5, requiresDirection: false, angleOffset: 0 }));
    if (!futureActive) seamFlow.beats.splice(1, 0, { start: 3, end: 7, type: "arc", hand: "left", startPlacement: 5, endPlacement: 6, startDirection: 0, endDirection: 0, headCurveMultiplier: 1, tailCurveMultiplier: 1, midAnchorMode: 0 });
    rehashFlow(seam);
    const seamRuntime = createAeroContentRuntime();
    await seamRuntime.loadPackage({ package: seam, assets: [{ path: "song.ogg", bytes: audioBytes }] });
    const before = seamRuntime.getSnapshot();
    const protectedEvent = before.resolvedEvents.find((event) => futureActive ? event.authoredBeat.start === 5 : event.authoredBeat.type === "arc");
    assert.ok(protectedEvent);
    seamRuntime.setPlaybackState({ state: "paused", positionMs: futureActive ? 1000 : 2000, activeEventIds: [protectedEvent.eventId] });
    await seamRuntime.swapFutureVariant(seamFlow.chartId, { modifierIds: ["one_handed_left"] });
    const events = seamRuntime.getSnapshot().resolvedEvents;
    assert.ok(events.includes(protectedEvent), "paused swap preserves exact frozen active/past object even when the derived chart omits it");
    assert.equal(events[0], before.resolvedEvents[0], "paused swap retains past target identity");
    assert.deepEqual(events.map((event) => event.authoredBeat.start), futureActive ? [1, 5, 5.8, 6.6] : [1, 3, 7.8, 8.6], futureActive ? "incoming targets respect 400ms recovery both before and after a future active target" : "incoming one-hand notes wait 400ms after a preserved sustained Flow interval crossing the paused seam");
    assert.equal(events.find((event) => event !== protectedEvent && event.centerTimestampMs > protectedEvent.centerTimestampMs).centerTimestampMs - (protectedEvent.intervalEndTimestampMs ?? protectedEvent.centerTimestampMs), 400, "exact recovery boundary remains playable");
    seamRuntime.destroy();
  }
}

/** @param {string} expected */
function hasCode(expected) { return (error) => Boolean(error && typeof error === "object" && "code" in error && error.code === expected); }
/** @param {Uint8Array} bytes */
/** @param {readonly Record<string, unknown>[]} events @param {string} label */
function assertNoAppearanceColor(events, label) { assert.equal(events.some((event) => Object.hasOwn(event, "appearanceColor")), false, `${label}: note colours come from the theme, never a per-song appearanceColor`); }
function hashBytes(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
/** @param {unknown} value */
function hashJson(value) { return hashBytes(new TextEncoder().encode(canonical(value))); }
/** @param {unknown} value */
function canonical(value) { return JSON.stringify(sort(value)); }
/** @param {unknown} value @returns {unknown} */
function sort(value) { if (Array.isArray(value)) return value.map(sort); if (value && typeof value === "object") { const result = {}; for (const key of Object.keys(value).sort()) result[key] = sort(value[key]); return result; } return value; }
/** @param {Record<string, unknown>} packageRecord @param {string} left @param {string} right */
function withPalette(packageRecord, left, right) {
  const result = structuredClone(packageRecord);
  const base = { schema: "aerobeat/authored_note_palette", version: 1, left, right, colorSpace: "srgb", alpha: 1, provenance: { kind: "difficulty_custom_data", infoFormat: "v2", infoHash: `sha256:${"1".repeat(64)}`, difficultyHash: `sha256:${"2".repeat(64)}`, fieldSet: "v2_custom", schemeIndex: null } };
  result.notePalette = { ...base, paletteHash: `sha256:${hashJson(base)}` };
  result.charts.find((chart) => chart.mode === "flow").notePalette = { source: "package", paletteHash: result.notePalette.paletteHash };
  rehashFlow(result);
  return result;
}
/** @param {Record<string, unknown>} packageRecord */
function rehashFlow(packageRecord) {
  const flow = packageRecord.charts.find((chart) => chart.mode === "flow");
  flow.contentHash = `sha256:${hashJson({ beats: flow.beats, rulesetId: flow.rulesetId, rulesetVariants: flow.rulesetVariants, notePalette: flow.notePalette })}`;
  if (packageRecord.conversionTrace) {
    packageRecord.conversionTrace.notePalette = flow.notePalette;
    if (Array.isArray(packageRecord.conversionTrace.flow) && packageRecord.conversionTrace.flow[0]) {
      packageRecord.conversionTrace.flow[0].notePalette = flow.notePalette;
      packageRecord.conversionTrace.flow[0].contentHash = flow.contentHash;
    }
  }
}
/** @param {Record<string, unknown>} packageRecord @param {number} eventCount */
function packageWithFlowEvents(packageRecord, eventCount) {
  const result = structuredClone(packageRecord);
  const charts = /** @type {Record<string, unknown>[]} */ (result.charts);
  const flow = charts.find((chart) => chart.mode === "flow");
  if (!flow) throw new Error("flow fixture missing");
  flow.beats = Array.from({ length: eventCount }, (_, index) => ({ start: index / 4, type: "note", hand: index % 2 === 0 ? "left" : "right", placement: index % 12, requiresDirection: index % 9 !== 8, angleOffset: 0, ...(index % 9 === 8 ? {} : { direction: index % 9 }) }));
  rehashFlow(result);
  return result;
}
/** @param {string} token @returns {Record<string, unknown>[]} */
function boxingFixtureBeats(token) {
  return [
    { start: 1, end: 2, type: "squat", eventId: `${token}-squat`, sourceEventIds: ["source-squat"], sourceGeometry: { schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v3_obstacle_rect",kind:"v3_rect",x:0,y:2,width:4,height:1 }, gameplayGeometry: { schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"aerobeat_top_left_grid",x:0,y:-3,width:4,height:4.5 }, gridMask: [0, 1, 2, 3], blockedCells: [0, 1, 2, 3], checkpoint: { kind: "instantaneous", freshnessMs: 150, timingWindowMs: 180, noseSafeCells: [4, 5, 6, 7, 8, 9, 10, 11] } },
    { start: 2, type: "guard", eventId: `${token}-guard`, sourceEventIds: ["source-guard"], guardTarget: { leftCell: 0, rightCell: 3 }, checkpoint: { kind: "instantaneous" } },
    ...BOXING_PUNCH_CASES.map(({type,hand},index)=>({ start:3+index,type,eventId:`${token}-${type}`,sourceEventIds:[`source-${type}`],spatialTarget:{targetCell:hand==="left"?5:6,acceptedSubcells:hand==="left"?[20,21]:[26,27],sourceCell:hand==="left"?9:5,...(hand==="left"?{qualificationMs:100}:{entryDirection:"left"})} })),
    { start: 9, end: 10, type: "weave_left", eventId: `${token}-weave-left`, sourceEventIds: ["source-weave-left"], sourceGeometry: { schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v3_obstacle_rect",kind:"v3_rect",x:3,y:0,width:1,height:3 }, gameplayGeometry: { schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"aerobeat_top_left_grid",x:3,y:0,width:1,height:3 }, gridMask: [3,7,11], blockedCells: [3,7,11], checkpoint: { kind: "instantaneous", freshnessMs: 150, timingWindowMs: 180, noseSafeCells: [0,1,2,4,5,6,8,9,10] } },
    { start: 10, end: 11, type: "weave_right", eventId: `${token}-weave-right`, sourceEventIds: ["source-weave-right"], sourceGeometry: { schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v3_obstacle_rect",kind:"v3_rect",x:0,y:0,width:1,height:3 }, gameplayGeometry: { schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"aerobeat_top_left_grid",x:0,y:0,width:1,height:3 }, gridMask: [0,4,8], blockedCells: [0,4,8], checkpoint: { kind: "instantaneous", freshnessMs: 150, timingWindowMs: 180, noseSafeCells: [1,2,3,5,6,7,9,10,11] } }
  ];
}
/** @param {string} declaredAudioHash @param {Readonly<Record<string, unknown>> | null} [converterProfile] */
async function makePackage(declaredAudioHash, converterProfile = null) {
  const sourceHash = `sha256:${hashBytes(new TextEncoder().encode("arbitrary-source"))}`;
  // z7nw — new-import shape: exactly one Boxing collider chart (no recipe identity).
  const colliderToken = "collider";
  const colliderBeats = boxingFixtureBeats(colliderToken);
  const colliderContentHash = hashJson({ beats: colliderBeats, sourceHash, rulesetId: BOXING_COLLIDER_RULESET_ID, ...(converterProfile ? { converterProfile } : {}) });
  const charts = [
    { schemaId: "aerobeat.chart.boxing.v1", schemaVersion: 1, recordVersion: 1, chartId: `chart-row-collider`, chartName: "Collider", mode: "boxing", difficulty: "Expert", prototype: { contractId: "aerobeat.boxing.prototype.v1", recipeVersion: "1.0.0", rulesetId: BOXING_COLLIDER_RULESET_ID, rulesetVersion: "1.0.0", sourceHash, recipeHash: `sha256:${"1".repeat(64)}`, rulesetHash: `sha256:${"2".repeat(64)}`, contentHash: `sha256:${colliderContentHash}`, modifiers: [], ...(converterProfile ? { converterProfile: structuredClone(converterProfile) } : {}), regenerationRequiredFor: [] }, beats: colliderBeats }
  ];
  const flowBeats = [{ start: 1, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 }];
  const flowChart = { schemaId: "aerobeat.chart.flow.v5", schemaVersion: 5, recordVersion: 2, rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], chartId: "chart-flow", chartName: "Flow", mode: "flow", difficulty: "Expert", notePalette: null, contentHash: `sha256:${hashJson({ beats: flowBeats, rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], notePalette: null })}`, beats: flowBeats };
  charts.push(flowChart);
  return {
    schemaId: "aerobeat.song-package.v6", schemaVersion: 6, packageVersion: "6.0.0", packageId: "package-arbitrary-compatible", songId: "song-arbitrary", songName: "Arbitrary Compatible Map", notePalette: null,
    source: { provider: "community", sourceId: "not-an-allowlist-id", sourceVersionHash: "source-version", difficulty: "Expert", sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"1".repeat(64)}`, sourceDifficultyPath: "Expert.dat", sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: `sha256:${"2".repeat(64)}`, sourceHash, spawnTiming: structuredClone(spawnTiming), obstacleContract: "normalized_obstacle_v2", ...(converterProfile ? { converterProfile: structuredClone(converterProfile) } : {}) },
    song: { schemaId: "aerobeat.song.v1", schemaVersion: 1, recordVersion: 1, songId: "song-arbitrary", songName: "Arbitrary Compatible Map", durationSec: 10, audio: { filePath: "song.ogg", contentHash: `sha256:${declaredAudioHash}` }, timing: { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] } },
    charts,
    sets: charts.map((chart, index) => ({ schemaId: "aerobeat.set.v1", schemaVersion: 1, recordVersion: 1, setId: `set-${index}`, setName: chart.chartName, songId: "song-arbitrary", chartId: chart.chartId })),
    recipeDefinitions: [], rulesetDefinitions: [], conversionTrace: { notePalette: null, spawnTiming: structuredClone(spawnTiming), boxing: charts.filter((chart) => chart.mode === "boxing").map((chart) => ({ chartId: chart.chartId, spawnTiming: structuredClone(spawnTiming), ...(converterProfile ? { converterProfile: structuredClone(converterProfile) } : {}) })), flow: [{ difficulty: "Expert", events: [], obstacleContract: "normalized_obstacle_v2", rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], sourceHash, sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"1".repeat(64)}`, sourceDifficultyPath: "Expert.dat", sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: `sha256:${"2".repeat(64)}`, spawnTiming: structuredClone(spawnTiming), notePalette: null, contentHash: flowChart.contentHash }], ...(converterProfile ? { converterProfile: structuredClone(converterProfile) } : {}) }, presentationSuggestion: null
  };
}
/** @param {Uint8Array} bytes @param {(metadata: Record<string, unknown>) => Record<string, unknown>} transform */
function rewriteAeroMetadata(bytes, transform) { const originalLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true); const original = /** @type {Record<string, unknown>} */ (JSON.parse(new TextDecoder().decode(bytes.slice(12, 12 + originalLength)))); const metadata = new TextEncoder().encode(canonical(transform(original))); const payload = bytes.slice(12 + originalLength); const output = new Uint8Array(12 + metadata.byteLength + payload.byteLength); output.set(new TextEncoder().encode("AEROPKG1")); new DataView(output.buffer).setUint32(8, metadata.byteLength, true); output.set(metadata, 12); output.set(payload, 12 + metadata.byteLength); return output; }
/** @param {Record<string, unknown>} packageValue @param {Record<string, unknown>} value */
function replaceSpawnTiming(packageValue,value){packageValue.source.spawnTiming=structuredClone(value);packageValue.conversionTrace.spawnTiming=structuredClone(value);for(const trace of [...packageValue.conversionTrace.boxing,...packageValue.conversionTrace.flow])trace.spawnTiming=structuredClone(value);}
/** @param {Record<string, unknown>} packageRecord @param {Uint8Array} audio @param {string} declaredAudioHash */
async function verifyFlowAdmissionSecurity(packageRecord, audio, declaredAudioHash) {
  const eventPackage = structuredClone(packageRecord);
  const flow = eventPackage.charts.find((chart) => chart.mode === "flow");
  flow.beats = [
    { start: 1, type: "note", hand: "left", placement: 4, requiresDirection: true, angleOffset: 0, direction: 1 },
    { start: 2, type: "bomb", placement: 7 },
    { start: 3, end: 4, type: "arc", hand: "right", startPlacement: 7, endPlacement: 6, startDirection: 1, endDirection: 0, headCurveMultiplier: 1, tailCurveMultiplier: 0.75, midAnchorMode: 1, startNoteRef: "flow-note-start", endNoteRef: "flow-note-end" },
    { start: 5, end: 6, type: "burst", hand: "left", placement: 4, direction: 1, tailPlacement: 5, checkpointCount: 3, spacingBias: 0.5 },
    { start: 7, end: 8, type: "obstacle", sourceGeometry: structuredClone(sourceGeometry), gameplayGeometry: structuredClone(gameplayGeometry), gridMask: [1,5,9] }
  ];
  rehashFlow(eventPackage);
  const validRuntime = createAeroContentRuntime();
  await validRuntime.loadPackage({ package: eventPackage, packageHash: `sha256:${hashJson(eventPackage)}`, assets: [{ path: "song.ogg", bytes: audio }] });
  assert.equal(validRuntime.getSnapshot().variants.length, 2);
  const validFlowVariants = validRuntime.getSnapshot().variants.filter((variant) => variant.mode === "flow");
  assert.equal(validFlowVariants.length, 1);
  assert.equal(validFlowVariants[0].rulesetId, "flow_colliders_v1");
  const gridEvents = validRuntime.getSnapshot().resolvedEvents;
  await validRuntime.selectVariant(validFlowVariants[0].variantId);
  const colliderEvents = validRuntime.getSnapshot().resolvedEvents;
  assert.equal(colliderEvents.every((event, index) => event.authoredBeat === gridEvents[index].authoredBeat), true, "strict Flow admission preserves shared immutable authored event identity");
  for (const snapshot of [validRuntime.getSnapshot(), { resolvedEvents: gridEvents }]) deepScan(snapshot, (key) => assert.equal(["collisionSettings", "colliderRadius", "wristEvidence", "noseEvidence", "trajectory", "segmentEndpoint", "confidence", "calibrationId", "frameId", "sourceContact", "contactEpisode"].includes(key), false, `public snapshot must omit ${key}`));

  const exactAttack = rehashedFlowAttack(eventPackage, (beats) => {
    beats[0].collisionSettings = { colliderRadius: 0.25 };
    beats[0].colliderRadius = 0.5;
    beats[0].wristEvidence = { x: 0.5, y: 0.5 };
    beats[0].frameId = "private-frame";
  });
  const exactAttackEnvelope = makeAeroPackage(exactAttack.package, exactAttack.packageHash, [{ path: "song.ogg", bytes: audio, hash: declaredAudioHash }]);
  const parsedAttack = await parseAeroPackage(exactAttackEnvelope);
  const attackRuntime = createAeroContentRuntime();
  await assert.rejects(() => attackRuntime.loadPackage(parsedAttack), hasCode("flow_event_shape_invalid"), "exact rehashed package/envelope/audio attack must fail at Flow admission");
  assert.equal(attackRuntime.getSnapshot().state, "error");
  assert.equal(JSON.stringify(attackRuntime.getSnapshot()).includes("private-frame"), false);

  const eventAttacks = [
    [0, "collision_settings", { radius: 0.25 }],
    [1, "collider_radius", 0.25],
    [2, "noseEvidence", { frame_id: "arc-private" }],
    [3, "wrist_trajectory", [[0,0],[1,1]]],
    [4, "contactEpisode", "wall-private"]
  ];
  for (const [index, key, value] of eventAttacks) {
    const attack = rehashedFlowAttack(eventPackage, (beats) => { beats[index][key] = value; });
    await assert.rejects(() => validateRuntimePackage(attack.package, { declaredPackageHash: `sha256:${attack.packageHash}` }), hasCode("flow_event_shape_invalid"), `${String(key)} must fail exact ${String(flow.beats[index].type)} admission after attacker rehash`);
  }
  for (const mutate of [
    (value) => { value.charts.find((chart) => chart.mode === "flow").sourceGeometry = { colliderRadius: 1 }; },
    (value) => { value.source.frame_id = "source-private"; },
    (value) => { value.song.noseEvidence = { x: 0.5 }; },
    (value) => { value.conversionTrace.flow[0].contact_episode = "trace-private"; },
    (value) => { value.conversionTrace.flow[0].events = [{ sourceFamily: "note", note: { wristEvidence: { x: 0.5 }, distance: 0.1 } }]; },
    (value) => { value.collisionSettings = { colliderRadius: 1 }; }
  ]) {
    const attack = structuredClone(eventPackage); mutate(attack); rehashFlow(attack);
    const packageHash = hashJson(attack);
    await assert.rejects(() => validateRuntimePackage(attack, { declaredPackageHash: `sha256:${packageHash}` }), (error) => Boolean(error && typeof error === "object" && "code" in error && ["flow_chart_shape_invalid", "source_provenance_invalid", "song_invalid", "flow_trace_invalid", "private_evidence_forbidden", "package_shape_invalid"].includes(String(error.code))), "privacy aliases outside authored beats fail exact admission after rehash");
  }

  let getterCalls = 0;
  const accessorAttack = structuredClone(eventPackage);
  Object.defineProperty(accessorAttack.charts.find((chart) => chart.mode === "flow").beats[0], "wristEvidence", { enumerable: true, get() { getterCalls += 1; return { x: 0.5 }; } });
  await assert.rejects(() => validateRuntimePackage(accessorAttack), hasCode("data_record_invalid"));
  assert.equal(getterCalls, 0, "Flow beat accessors reject without getter invocation");
  const arrayAccessorAttack = structuredClone(eventPackage);
  const arrayBeats = arrayAccessorAttack.charts.find((chart) => chart.mode === "flow").beats;
  const firstBeat = arrayBeats[0];
  Object.defineProperty(arrayBeats, "0", { enumerable: true, get() { getterCalls += 1; return firstBeat; } });
  await assert.rejects(() => validateRuntimePackage(arrayAccessorAttack), hasCode("data_array_invalid"));
  assert.equal(getterCalls, 0, "Flow beats-array accessors reject without getter invocation");
  for (const hostile of [
    (() => { const value = structuredClone(eventPackage); Object.defineProperty(value.charts.find((chart) => chart.mode === "flow").beats[0], "frameId", { enumerable: false, value: "hidden" }); return value; })(),
    (() => { const value = structuredClone(eventPackage); value.charts.find((chart) => chart.mode === "flow").beats[0][Symbol("wristEvidence")] = true; return value; })(),
    (() => { const value = structuredClone(eventPackage); class WristEvidence { constructor() { this.x = 0.5; } } value.charts.find((chart) => chart.mode === "flow").beats[0].wristEvidence = new WristEvidence(); return value; })(),
    (() => { const value = structuredClone(eventPackage); Object.setPrototypeOf(value.charts.find((chart) => chart.mode === "flow").beats[0], { frameId: "prototype-private" }); return value; })(),
    (() => { const value = structuredClone(eventPackage); const shared = { x: 0.5 }; const beat = value.charts.find((chart) => chart.mode === "flow").beats[0]; beat.wristEvidence = shared; beat.noseEvidence = shared; return value; })()
  ]) await assert.rejects(() => validateRuntimePackage(hostile), (error) => Boolean(error && typeof error === "object" && "code" in error && ["data_record_invalid", "flow_event_shape_invalid"].includes(String(error.code))), "hidden, symbol, class, prototype, and aliased evidence must fail before publication");

  const nestedAttacks = [
    (beat) => { beat.sourceGeometry.frameId = "nested-source"; },
    (beat) => { beat.gameplayGeometry.wristEvidence = { x: 0.5 }; },
    (beat) => { beat.gridMask.colliderRadius = 0.25; }
  ];
  for (const mutate of nestedAttacks) {
    const attack = structuredClone(eventPackage); const obstacle = attack.charts.find((chart) => chart.mode === "flow").beats.find((beat) => beat.type === "obstacle"); mutate(obstacle); rehashFlow(attack);
    await assert.rejects(() => validateRuntimePackage(attack, { declaredPackageHash: `sha256:${hashJson(attack)}` }), (error) => Boolean(error && typeof error === "object" && "code" in error && ["data_array_invalid", "flow_obstacle_invalid"].includes(String(error.code))), "nested obstacle evidence smuggling must fail admission");
  }
}

/** @param {Record<string, unknown>} base */
async function verifyBoxingShapeSeparation(base) {
  // z7nw positive coverage (a): a new-shape package validates and exposes exactly two
  // variants; the collider variant is ranked, non-local-only, recipeless.
  const baseValue = structuredClone(base);
  const fresh = await validateRuntimePackage(baseValue);
  assert.equal(fresh.variants.length, 2, "new-shape package exposes exactly Flow + collider");
  const colliderVariant = fresh.variants.find((variant) => variant.mode === "boxing");
  assert.ok(colliderVariant, "collider variant exists");
  assert.deepEqual([colliderVariant.rulesetId, colliderVariant.recipeId, colliderVariant.ranked, colliderVariant.localOnly], [BOXING_COLLIDER_RULESET_ID, null, true, false]);
  assert.equal(Object.hasOwn(colliderVariant.chart.prototype, "recipeId"), false, "collider prototype carries no recipe identity");

  // z7nw positive coverage (b): a legacy four-chart stored package still validates (5 variants).
  const legacyBase = structuredClone(baseValue);
  // Drop the new-shape collider chart; the stored bytes instead carry the four-chart matrix.
  legacyBase.charts = /** @type {Record<string, unknown>[]} */ (legacyBase.charts.filter((chart) => chart.mode === "flow"));
  legacyBase.sets = /** @type {Record<string, unknown>[]} */ (legacyBase.sets.filter((set) => String(set.chartId) !== "chart-row-collider"));
  const legacySourceHash = String(legacyBase.source.sourceHash);
  const recipes = ["row_family_balanced_height_v1", "cut_family_source_height_v1"];
  const rulesets = ["boxing_semantic_track_v1", "boxing_spatial_grid_v1"];
  for (let index = 0; index < recipes.length * rulesets.length; index += 1) {
    const recipeId = recipes[Math.floor(index / rulesets.length)];
    const rulesetId = rulesets[index % rulesets.length];
    const token = `legacy-${index + 1}`;
    const beats = boxingFixtureBeats(token);
    const contentHash = hashJson({ beats, recipeId, rulesetId, sourceHash: legacySourceHash });
    legacyBase.charts.push({ schemaId: "aerobeat.chart.boxing.v1", schemaVersion: 1, recordVersion: 1, chartId: `chart-${token}`, chartName: token, mode: "boxing", difficulty: "Expert", prototype: { contractId: "aerobeat.boxing.prototype.v1", recipeId, recipeVersion: "1.0.0", rulesetId, rulesetVersion: "1.0.0", sourceHash: legacySourceHash, recipeHash: `sha256:${"1".repeat(64)}`, rulesetHash: `sha256:${"2".repeat(64)}`, contentHash: `sha256:${contentHash}`, modifiers: [], regenerationRequiredFor: [] }, beats });
    legacyBase.sets.push({ schemaId: "aerobeat.set.v1", schemaVersion: 1, recordVersion: 1, setId: `set-legacy-${index + 1}`, setName: token, songId: legacyBase.songId, chartId: `chart-${token}` });
  }
  // Keep the trace/chart counts consistent (four legacy boxing traces for the stored matrix shape).
  legacyBase.conversionTrace.boxing.push(.../** @type {Record<string, unknown>[]} */ (legacyBase.charts).filter((chart) => chart.mode === "boxing").slice(1).map((chart) => ({ chartId: chart.chartId, spawnTiming: structuredClone(spawnTiming) })));
  const legacyValidation = await validateRuntimePackage(legacyBase);
  assert.equal(legacyValidation.variants.length, 5, "legacy four-chart matrix remains fully readable");
  const legacyIdentitySet = new Set(legacyValidation.variants.filter((variant) => variant.mode === "boxing").map((variant) => `${String(variant.recipeId)}|${variant.rulesetId}`));
  for (const identity of LEGACY_BOXING_VARIANTS) assert.ok(legacyIdentitySet.has(`${identity[0]}|${identity[1]}`), `legacy matrix retains ${identity[0]} / ${identity[1]}`);

  // z7nw positive coverage (c): collider charts with a wrong content-hash projection are rejected.
  const badColliderRecipe = structuredClone(baseValue);
  const badColliderChart = /** @type {Record<string, unknown>} */ (badColliderRecipe.charts.find((chart) => chart.mode === "boxing"));
  badColliderChart.prototype.contentHash = `sha256:${hashJson({ beats: badColliderChart.beats, recipeId: "row_family_balanced_height_v1", sourceHash: badColliderChart.prototype.sourceHash, rulesetId: BOXING_COLLIDER_RULESET_ID })}`;
  await assert.rejects(() => validateRuntimePackage(badColliderRecipe), hasCode("chart_hash_mismatch"), "collider content hash including a recipe identity fails closed");
  const badColliderSource = structuredClone(baseValue);
  const badColliderSourceChart = /** @type {Record<string, unknown>} */ (badColliderSource.charts.find((chart) => chart.mode === "boxing"));
  badColliderSourceChart.prototype.contentHash = `sha256:${hashJson({ beats: badColliderSourceChart.beats, sourceHash: `sha256:${"9".repeat(64)}`, rulesetId: BOXING_COLLIDER_RULESET_ID })}`;
  await assert.rejects(() => validateRuntimePackage(badColliderSource), hasCode("chart_hash_mismatch"), "collider content hash over a wrong source hash fails closed");
}
/** @param {Record<string, unknown>} packageRecord @param {(beats:Record<string,unknown>[])=>void} mutate */
function rehashedFlowAttack(packageRecord, mutate) { const packageValue = structuredClone(packageRecord); const flow = packageValue.charts.find((chart) => chart.mode === "flow"); mutate(flow.beats); rehashFlow(packageValue); return { package: packageValue, packageHash: hashJson(packageValue) }; }
/** @param {unknown} value @param {(key:string)=>void} visit */
function deepScan(value, visit) { if (!value || typeof value !== "object") return; for (const key of Reflect.ownKeys(value)) { if (typeof key !== "string") continue; visit(key); const descriptor = Object.getOwnPropertyDescriptor(value, key); if (descriptor && "value" in descriptor) deepScan(descriptor.value, visit); } }

/** @param {Record<string, unknown>} profilePackage */
async function verifyProfileRejections(profilePackage) {
  const mutations = [];
  mutations.push((value) => { delete value.source.converterProfile; });
  mutations.push((value) => { delete value.charts[0].prototype.converterProfile; });
  mutations.push((value) => { value.charts[0].prototype.converterProfile.extra = true; });
  mutations.push((value) => { value.charts[0].prototype.converterProfile = structuredClone(reachConverterProfile); });
  mutations.push((value) => { value.source.converterProfile.settings.guardRelocationRadius = 3; });
  mutations.push((value) => { value.source.converterProfile.settings.guardSpacing = 3; });
  mutations.push((value) => { value.source.converterProfile.settings.uppercutOppositeLane = 0; });
  mutations.push((value) => { value.source.converterProfile.settings.anyOppositeLane = "true"; });
  mutations.push((value) => { value.source.converterProfile.settings.unknown = true; });
  mutations.push((value) => { delete value.source.converterProfile.settings.reachAllowanceSubcells; });
  // z7nw — the new-shape package carries a single collider boxing trace at index 0.
  mutations.push((value) => { value.conversionTrace.boxing[0].converterProfile = structuredClone(reachConverterProfile); });
  mutations.push((value) => { value.conversionTrace.flow[0].converterProfile = structuredClone(canonicalConverterProfile); });
  for (const mutate of mutations) {
    const candidate = structuredClone(profilePackage);
    mutate(candidate);
    await assert.rejects(() => validateRuntimePackage(candidate), (error) => Boolean(error && typeof error === "object" && "code" in error && String(error.code).startsWith("converter_profile")));
  }
  let getterCalls = 0;
  const accessor = structuredClone(profilePackage);
  Object.defineProperty(accessor.source.converterProfile, "profileId", { enumerable: true, get() { getterCalls += 1; return "aero.converter.canonical"; } });
  await assert.rejects(() => validateRuntimePackage(accessor), hasCode("data_record_invalid"));
  assert.equal(getterCalls, 0);
  const hidden = structuredClone(profilePackage);
  Object.defineProperty(hidden.source.converterProfile, "hidden", { enumerable: false, value: true });
  await assert.rejects(() => validateRuntimePackage(hidden), hasCode("data_record_invalid"));
  const symbol = structuredClone(profilePackage);
  symbol.source.converterProfile[Symbol("profile")] = true;
  await assert.rejects(() => validateRuntimePackage(symbol), hasCode("data_record_invalid"));
  const classValue = structuredClone(profilePackage);
  class ProfileSettings { constructor() { this.guardRelocationRadius = 1; this.reachAllowanceSubcells = 0; } }
  classValue.source.converterProfile.settings = new ProfileSettings();
  await assert.rejects(() => validateRuntimePackage(classValue), hasCode("data_record_invalid"));
  const typed = structuredClone(profilePackage);
  typed.source.converterProfile.settings = new Uint8Array([1, 0]);
  await assert.rejects(() => validateRuntimePackage(typed), hasCode("data_record_invalid"));
  const rehashedProfile = structuredClone(canonicalConverterProfile);
  rehashedProfile.settings.guardRelocationRadius = 3;
  rehashedProfile.contentHash = hashJson({ schema: "aerobeat/prototype_profile", version: 1, profileId: rehashedProfile.profileId, profileVersion: rehashedProfile.profileVersion, class: rehashedProfile.class, settings: rehashedProfile.settings });
  const stalePackage = structuredClone(profilePackage);
  stalePackage.source.converterProfile = rehashedProfile;
  stalePackage.conversionTrace.converterProfile = structuredClone(rehashedProfile);
  for (const trace of stalePackage.conversionTrace.boxing) trace.converterProfile = structuredClone(rehashedProfile);
  for (const chart of stalePackage.charts.filter((entry) => entry.mode === "boxing")) chart.prototype.converterProfile = structuredClone(rehashedProfile);
  await assert.rejects(() => validateRuntimePackage(stalePackage), hasCode("chart_hash_mismatch"));
  const atomicRuntime = createAeroContentRuntime();
  await atomicRuntime.loadPackage({ package: profilePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
  await assert.rejects(() => atomicRuntime.loadPackage({ package: stalePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] }), hasCode("chart_hash_mismatch"));
  assert.equal(atomicRuntime.getSnapshot().state, "error");
  assert.equal(atomicRuntime.getSnapshot().selectedVariant, null);
  assert.equal(JSON.stringify(atomicRuntime.getSnapshot()).includes(rehashedProfile.contentHash), false);
}

/** @param {Record<string, unknown>} original */
async function verifyCooperativeValidation(original) {
  const large = structuredClone(original);
  large.presentationSuggestion = { rows: Array.from({ length: 12000 }, (_, index) => ({ z: index, a: `row-${index}`, nested: [index, null, true] })) };
  const expectedBytes = canonicalJson(large);
  const expectedHash = await sha256Hex(expectedBytes);
  const cases = [large, { z: undefined, a: [undefined, -0, null, true, false, "\"\\\n\t😀\ud800"], "10": "ten", "2": "two", "01": "one", "4294967295": "not-index", "4294967294": "index", "__proto__": null }, JSON.parse('{"__proto__":{"safe":true},"constructor":2,"a":1}')];
  for (const value of cases) {
    const oldBytes = canonicalJson(value);
    const newBytes = await createValidationScheduler().run(canonicalJsonSteps(value));
    assert.equal(newBytes, oldBytes, "cooperative sorted-copy serialization is byte-identical to the old synchronous native JSON algorithm");
    assert.equal(await sha256Hex(newBytes), await sha256Hex(oldBytes), "sync/async canonical SHA-256 parity");
  }
  let visits = 0, walkDone = false;
  const steps = canonicalJsonSteps(large);
  function* trackedWalk() {
    let step = steps.next();
    while (!step.done) { visits++; yield; step = steps.next(); }
    walkDone = true; return step.value;
  }
  const serialization = createValidationScheduler().run(trackedWalk());
  await validationHostTask(() => {
    assert.ok(visits > 0, "the canonical walk actually started before the host task");
    assert.equal(walkDone, false, "a real host task interleaves INSIDE the recursive walk, not merely after complete serialization");
  });
  assert.equal(await serialization, expectedBytes);

  const result = await validateRuntimePackage(large, { declaredPackageHash: `sha256:${expectedHash}` });
  assert.equal(result.packageHash.value, expectedHash, "actual runtime keeps the pre-fix synchronous package identity");
  // Captured by executing the exact f52a674 pinned synchronous validator against
  // this same 12,000-row successor fixture, not generated by the new algorithm.
  assert.equal(result.packageHash.value, "efd40f2c95d7b14fa761acc829cedfa0cd3efaeafac714734cff5829b3c14a6a");
  assert.equal(result.semanticParityHash.value, "0637aba6f661301289f37c998f46e4fc940c1518032605cd5c7ef2128ad39137");
  assert.equal(canonicalJson(result.package), expectedBytes);
  assert.ok(Object.isFrozen(result.package) && Object.isFrozen(result.package.presentationSuggestion.rows[0].nested));
  const capturedName = large.songName;
  const captured = validateRuntimePackage(large);
  large.songName = "changed after validation entry";
  assert.equal((await captured).package.songName, capturedName, "input capture remains synchronous before the first host yield");
  large.songName = capturedName;
  await assert.rejects(() => validateRuntimePackage(large, { declaredPackageHash: `sha256:${"0".repeat(64)}` }), hasCode("package_hash_mismatch"));
  const privateData = structuredClone(original); privateData.presentationSuggestion = { wristPosition: [1, 2, 3] };
  await assert.rejects(() => validateRuntimePackage(privateData), hasCode("private_evidence_forbidden"));
  let getterCalls = 0;
  const accessor = structuredClone(original); Object.defineProperty(accessor, "songName", { enumerable: true, get() { getterCalls++; return "must not execute"; } });
  await assert.rejects(() => validateRuntimePackage(accessor), hasCode("data_record_invalid"));
  assert.equal(getterCalls, 0);
  const cycle = structuredClone(original); cycle.presentationSuggestion = cycle;
  await assert.rejects(() => validateRuntimePackage(cycle), hasCode("data_cycle"));
  const oversized = structuredClone(original); oversized.presentationSuggestion = Array(500001).fill(0);
  await assert.rejects(() => validateRuntimePackage(oversized), hasCode("data_too_large"));
  const tooDeep = structuredClone(original); let nested = {}; tooDeep.presentationSuggestion = nested;
  for (let index = 0; index < 49; index++) { nested.next = {}; nested = nested.next; }
  await assert.rejects(() => validateRuntimePackage(tooDeep), hasCode("data_too_deep"));
  const tooLong = structuredClone(original); tooLong.presentationSuggestion = "x".repeat(1000001);
  await assert.rejects(() => validateRuntimePackage(tooLong), hasCode("string_too_large"));

  const controller = new AbortController(), reason = new DOMException("cancel validation", "AbortError");
  const pending = validateRuntimePackage(large, { signal: controller.signal });
  const cancelled = assert.rejects(pending, (error) => error === reason);
  await validationHostTask(() => controller.abort(reason));
  await cancelled;
  const wrap = (pkg) => ({ package: pkg, assets: [{ path: "song.ogg", bytes: audioBytes, hash: `sha256:${audioHash}` }] });
  // The canonical golden fixture is validation-only (no audio declaration).
  // Runtime lifecycle rows use the existing playable fixture with hashed audio.
  const playableLarge = { ...basePackage, presentationSuggestion: large.presentationSuggestion };
  const runtime = createAeroContentRuntime();
  const stale = runtime.loadPackage(wrap(playableLarge));
  const staleRejected = assert.rejects(stale, hasCode("operation_aborted"));
  let replacement;
  await validationHostTask(() => { replacement = runtime.loadPackage(wrap(basePackage)); });
  await staleRejected; await replacement;
  assert.equal(runtime.getSnapshot().state, "ready");
  assert.equal(runtime.getSnapshot().packageHash.value, hashJson(basePackage), "yielded stale generation cannot publish over its replacement");
  runtime.destroy();
  const abortRuntime = createAeroContentRuntime(), external = new AbortController();
  const externalRejected = assert.rejects(abortRuntime.loadPackage(wrap(playableLarge), { signal: external.signal }), hasCode("operation_aborted"));
  await validationHostTask(() => external.abort()); await externalRejected;
  assert.notEqual(abortRuntime.getSnapshot().state, "ready"); abortRuntime.destroy();
  const destroyed = createAeroContentRuntime();
  const destroyedRejected = assert.rejects(destroyed.loadPackage(wrap(playableLarge)), hasCode("operation_aborted"));
  await validationHostTask(() => destroyed.destroy()); await destroyedRejected;
}

/** @param {Record<string, unknown>} original */
async function verifyContentWorkDeferral(original) {
  // These latches test the injected callback, not invented XR frames/presentation.
  const latch = () => {
    let release = () => {};
    const promise = new Promise((resolve) => { release = () => resolve(undefined); });
    return { promise, release };
  };
  const bytes = makeAeroPackage(basePackage, packageHash, [{ path: "song.ogg", bytes: audioBytes, hash: audioHash }]);
  const handle = { schema: "aerobeat/persistence_handle", version: 1, storage: "memory", namespace: "test.authored", key: "deferred", packageId: basePackage.packageId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: packageHash } };
  const blocked = latch(), entered = latch();
  let exports = 0, checkpoints = 0;
  /** @type {AbortSignal | undefined} */
  let workSignal;
  /** @param {AbortSignal} signal */
  const beforeContentWork = (signal) => { assert.ok(signal instanceof AbortSignal); workSignal = signal; checkpoints++; entered.release(); return blocked.promise; };
  const runtime = createAeroContentRuntime({
    beforeContentWork,
    persistenceResolver: { async exportPackage(suppliedHandle, options) {
      exports++;
      assert.equal(suppliedHandle.key, handle.key);
      assert.equal(options?.signal, workSignal, "SDK export receives the current load's actual signal");
      assert.equal(options?.beforeContentWork, beforeContentWork, "SDK gets the same optional callback for its own in-flight checkpoints");
      return bytes;
    } }
  });
  const pending = runtime.loadPersistenceHandle(handle);
  await entered.promise;
  assert.equal(exports, 0, "held entry permission prevents the SDK export from being invoked");
  assert.equal(runtime.getSnapshot().state, "loading");
  blocked.release(); await pending;
  assert.equal(exports, 1);
  assert.ok(checkpoints > 1, "permission is rechecked across parser/validation/hash phases");
  assert.equal(runtime.getSnapshot().packageHash.value, packageHash);
  assert.equal(JSON.stringify(runtime.getSnapshot()).includes("beforeContentWork"), false);
  runtime.destroy();
  assert.equal(workSignal?.aborted, true, "SDK-forwarded operation signal is cancelled by runtime destruction");

  for (const action of ["abort", "replace", "destroy"]) {
    const hold = latch(), waiting = latch(), controller = new AbortController();
    /** @type {AbortSignal | undefined} */
    let firstSignal;
    let called = 0;
    const instance = createAeroContentRuntime({
      beforeContentWork(signal) { firstSignal ??= signal; if (signal === firstSignal) { waiting.release(); return hold.promise; } },
      persistenceResolver: { async exportPackage() { called++; return bytes; } }
    });
    const load = instance.loadPersistenceHandle(handle, { signal: controller.signal });
    const rejected = assert.rejects(load, hasCode("operation_aborted"));
    await waiting.promise;
    if (action === "abort") controller.abort();
    else if (action === "destroy") instance.destroy();
    else await instance.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
    await rejected; // Does not depend on root releasing the old callback.
    hold.release();
    await validationHostTask(() => assert.equal(called, 0, "cancelled/stale/destroyed held load cannot later invoke its exporter"));
    if (action === "replace") assert.equal(instance.getSnapshot().state, "ready");
    else assert.notEqual(instance.getSnapshot().state, "ready");
    instance.destroy();
  }
  for (const action of ["siblings", "replace"]) {
    const hold = latch(), waiting = latch();
    let suspended = false;
    const instance = createAeroContentRuntime({ beforeContentWork() { if (suspended) { waiting.release(); return hold.promise; } } });
    await instance.loadPackage({ package: basePackage, assets: [{ path: "song.ogg", bytes: audioBytes }] });
    suspended = true;
    const work = action === "siblings" ? instance.loadSiblingPackages([basePackage]) : instance.replaceBoxingPackage({ package: basePackage });
    const rejected = assert.rejects(work, hasCode("operation_aborted"));
    await waiting.promise; instance.destroy(); await rejected;
    hold.release();
    assert.equal(instance.getSnapshot().state, "destroyed");
  }
  assert.throws(() => createAeroContentRuntime({ beforeContentWork: 1 }), hasCode("content_work_hook_invalid"));
  const denied = createAeroContentRuntime({ beforeContentWork() { throw new Error("callback failure"); }, persistenceResolver: { async exportPackage() { throw new Error("must not invoke export"); } } });
  await assert.rejects(denied.loadPersistenceHandle(handle), /callback failure/);
  assert.equal(denied.getSnapshot().state, "error"); denied.destroy();

  const validationHold = latch(), validationEntered = latch(), input = structuredClone(original), capturedName = input.songName;
  const validation = validateRuntimePackage(input, { beforeContentWork() { validationEntered.release(); return validationHold.promise; } });
  input.songName = "changed while permission is pending";
  await validationEntered.promise; validationHold.release();
  assert.equal((await validation).package.songName, capturedName, "public descriptor-safe capture still completes before permission await");

  const parseHold = latch(), parseEntered = latch();
  const parsed = parseAeroPackage(bytes, { beforeContentWork() { parseEntered.release(); return parseHold.promise; } });
  await parseEntered.promise; parseHold.release();
  const parsedValue = await parsed;
  assert.equal(parsedValue.packageHash, `sha256:${packageHash}`);
  assert.deepEqual(parsedValue.assets[0].bytes, audioBytes);
  const cancelledParse = new AbortController(), parseWaiting = latch(), never = latch();
  const abortedParse = assert.rejects(parseAeroPackage(bytes, { signal: cancelledParse.signal, beforeContentWork() { parseWaiting.release(); return never.promise; } }), (error) => error === cancelledParse.signal.reason);
  await parseWaiting.promise; cancelledParse.abort(); await abortedParse;

  const privateTree = JSON.parse(JSON.stringify({ rows: Array.from({ length: 30000 }, (_, i) => ({ z: [i, null, true], a: i })) }));
  const expected = cloneFrozenData(privateTree, { maximumItems: 500000 });
  const permission = latch();
  let visits = 0, finished = false, held = false;
  const steps = cloneFrozenDataSteps(privateTree, { maximumItems: 500000 });
  function* trackedCapture() {
    let step = steps.next();
    while (!step.done) { visits++; yield; step = steps.next(); }
    finished = true; return step.value;
  }
  const capture = createValidationScheduler(undefined, () => held ? permission.promise : undefined).run(trackedCapture());
  let pausedAt = 0;
  await validationHostTask(() => {
    assert.ok(visits > 0 && !finished, "actual host task interleaves inside private capture");
    held = true; pausedAt = visits;
  });
  await validationHostTask(() => assert.equal(visits, pausedAt, "permission is rechecked after a queued host-task yield"));
  held = false; permission.release();
  assert.deepEqual(await capture, expected, "scheduled private capture retains synchronous clone semantics");
}

/** @param {() => void} action */
function validationHostTask(action) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); try { action(); resolve(undefined); } catch (error) { reject(error); } };
    channel.port2.postMessage(null);
  });
}

/** @param {Record<string, unknown>} packageRecord @param {string} declaredPackageHash @param {readonly {path: string, bytes: Uint8Array, hash: string}[]} entries */
function makeAeroPackage(packageRecord, declaredPackageHash, entries) { let offset = 0; const table = entries.map((entry) => { const row = { path: entry.path, offset, byteLength: entry.bytes.byteLength, sha256: entry.hash }; offset += entry.bytes.byteLength; return row; }); const metadata = new TextEncoder().encode(canonical({ schema: "aerobeat/authored_package_export", version: 1, packageHash: `sha256:${declaredPackageHash}`, package: packageRecord, assets: table })); const bytes = new Uint8Array(12 + metadata.byteLength + offset); bytes.set(new TextEncoder().encode("AEROPKG1")); new DataView(bytes.buffer).setUint32(8, metadata.byteLength, true); bytes.set(metadata, 12); let cursor = 12 + metadata.byteLength; for (const entry of entries) { bytes.set(entry.bytes, cursor); cursor += entry.bytes.byteLength; } return bytes; }
