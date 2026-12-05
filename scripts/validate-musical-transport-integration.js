// @ts-check
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createAeroWebContentAuthoringService, exportConvertedPackages } from "@aerobeat/web-content-authoring";
import { bakeMusicalKneePlan, bakeAuthoredStanceActions, bakeAuthoredVariantPlan } from "@aerobeat/web-content-authoring/musical-variant-planner";
import { createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";

// Library transport fixtures, not analyzed music, playable audio or installed gameplay.
const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
const chartIds = fixture.package.charts.map((chart) => chart.chartId).sort();
const annotations = {
  schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs: 28_000,
  policy: { cueLeadMs: 500, recoveryMs: 500, maximumShiftMs: 2_000, minimumSpacingMs: 8_000, beatStep: 0.25 },
  lateJudgementMs: 1_000, activityIntervalsMs: [],
  chartBindings: [{ packageId: fixture.package.packageId, packageHash: fixture.expected.packageHash, chartIds }],
  plans: [{ variant: "mixed", initialState: { mode: "flow" }, transitions: [{ id: "mixed:drop:transport-drop", sourceCandidateId: "transport-drop", sourceCandidateKind: "drop", cueTimeMs: 9_500, cutTimeMs: 10_000, authoredBeat: 20, state: { mode: "boxing" } }] }]
};
const song = new TextEncoder().encode("synthetic transport audio bytes, not playable music");
await verifyTransport(annotations);

/** @type {Array<Array<'left' | 'right'>>} */
const profiles = [["left"], ["left", "right"], ["right"]];
const kneePlans = profiles.map((hands) => bakeMusicalKneePlan({
  analysis: { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: [18.317, 23.317].map((chartSeconds, index) => ({ id: `transport-drop-${index}`, chartSeconds, sourceSeconds: chartSeconds - 0.3, strength: 0.8, confidence: 0.7, reasons: ["sustained_energy_release"] })) },
  durationMs: 28_000, hands,
  durations: { prepareMs: 500, holdMs: 700, descentMs: 300, recoveryMs: 800 },
  handActivityIntervalsMs: []
}));
// Reuse these actually exported and admitted v2 annotation bytes in the HTTP/browser runner.
export const musicalTransportFixture = await verifyTransport({ ...annotations, schemaVersion: 2, plannerVersion: "2.0.0", kneePlans });

const authoredTiming = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const authoredPolicy = { ...annotations.policy, cueLeadMs: 2400, recoveryMs: 0, minimumSpacingMs: 0 };
const authoredMixed = bakeAuthoredVariantPlan({ timing: authoredTiming, durationMs: annotations.durationMs,
  actions: [{ id: "transport-manual-boxing", authoredBeat: 20 }, { id: "transport-manual-flow", authoredBeat: 54.4 }], occupiedIntervalsMs: [], policy: authoredPolicy, variant: "mixed" });
const authoredNinety = bakeAuthoredVariantPlan({ timing: authoredTiming, durationMs: annotations.durationMs,
  actions: [{ id: "transport-manual-left", authoredBeat: 28 }, { id: "transport-manual-right", authoredBeat: 33.3 }], occupiedIntervalsMs: [], policy: { ...authoredPolicy, cueLeadMs: 600 }, variant: "ninety" });
const stanceActions = bakeAuthoredStanceActions({
  timing: authoredTiming,
  durationMs: annotations.durationMs, mixedPlan: authoredMixed, occupiedIntervalsMs: annotations.activityIntervalsMs,
  transitionPlans: [{ plan: authoredMixed, recoveryMs: 0 }, { plan: authoredNinety, recoveryMs: 0 }], kneePlans,
  actions: [{ id: "transport-stance-left", targetStance: "left-front", authoredBeat: 24 }, { id: "transport-stance-right", targetStance: "right-front", authoredBeat: 30 }]
});
assert.deepEqual(stanceActions.map(({ startTimeMs, endTimeMs }) => [startTimeMs, endTimeMs]), [[12000, 13000], [15000, 16000]], "actual canonical baker feeds real byte transport");
await verifyTransport({ ...annotations, policy: authoredPolicy, plans: [authoredMixed, authoredNinety], schemaVersion: 3, plannerVersion: "3.0.0", stanceActions });
await verifyTransport({ ...annotations, policy: authoredPolicy, plans: [authoredMixed, authoredNinety], schemaVersion: 3, plannerVersion: "3.0.0", stanceActions, kneePlans });

// Explicit v4 route is supplied by the producer, not baked by a new planner.
const laneTurns = { variant: "lane-turns", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [1, 3, 6, 3, 1, 12].map((clockPosition, index) => {
  const cutTimeMs = [1000, 2200, 3400, 4600, 5800, 7000][index];
  return { id: `lane-turns:authored:lane-${index}`, sourceCandidateId: `lane-${index}`, sourceCandidateKind: "authored", cueTimeMs: cutTimeMs - [100, 200, 300, 300, 200, 100][index], cutTimeMs, authoredBeat: cutTimeMs / 500, state: { clockPosition, headingDegrees: clockPosition === 12 ? 0 : clockPosition * 30 } };
}) };
const { cueLeadMs: removedLead, ...v4Policy } = authoredPolicy;
const v4 = { ...annotations, schemaVersion: 4, plannerVersion: "4.0.0", policy: v4Policy, plans: [authoredMixed, laneTurns], stanceActions };
await verifyTransport(v4);
await verifyTransport({ ...v4, kneePlans });
await verifyTransport({ ...v4, plans: [laneTurns], stanceActions: [] });
await verifyTransport({ ...v4, plans: [{ ...laneTurns, transitions: [] }], stanceActions: [] });

/** @param {Record<string, unknown>} selectedAnnotations */
async function verifyTransport(selectedAnnotations) {
  const bundle = { schema: "aerobeat/generated-converted-charts", version: 1, songFilename: "transport-fixture.ogg", packages: [{ difficulty: "Easy", packageId: fixture.package.packageId, package: fixture.package, packageHash: fixture.expected.packageHash }], musicalVariants: selectedAnnotations };
  const before = structuredClone(bundle);
  const [exported] = await exportConvertedPackages({ bundle, song });
  assert.deepEqual(bundle, before, "export must not mutate its source bundle or annotations");
  const metadataLength = new DataView(exported.bytes.buffer, exported.bytes.byteOffset, exported.bytes.byteLength).getUint32(8, true);
  const metadata = JSON.parse(new TextDecoder().decode(exported.bytes.slice(12, 12 + metadataLength)));
  assert.equal(metadata.version, 2);
  assert.deepEqual(Object.keys(metadata).sort(), ["schema", "version", "package", "packageHash", "assets", "musicalVariants"].sort());
  assert.deepEqual(metadata.package.charts, fixture.package.charts, "audio attachment must not rewrite charts");
  assert.notEqual(exported.packageHash, fixture.expected.packageHash, "rendered audio must change the package hash");
  assert.equal(metadata.musicalVariants.chartBindings[0].packageHash, exported.packageHash);
  assert.deepEqual(metadata.musicalVariants.plans, selectedAnnotations.plans);
  if (Object.hasOwn(selectedAnnotations, "kneePlans")) assert.deepEqual(metadata.musicalVariants.kneePlans, selectedAnnotations.kneePlans);
  if (selectedAnnotations.schemaVersion === 3) assert.deepEqual(metadata.musicalVariants.stanceActions, selectedAnnotations.stanceActions);
  const authoring = createAeroWebContentAuthoringService();
  const runtime = createAeroContentRuntime({ persistenceResolver: authoring });
  try {
    const imported = await authoring.importPackage(exported.bytes);
    const collections = await authoring.listCollections();
    const selected = await authoring.getCollection(imported.collection.collectionId);
    assert.ok(collections.some((entry) => entry.collectionId === selected?.collectionId));
    const selectedPackage = selected?.packages.find((entry) => entry.packageKey === imported.defaultPackage.handle.key);
    assert.ok(selectedPackage, "imported package must be selected from the actual stored collection");
    const stored = await authoring.loadPackage(selectedPackage.packageKey);
    const handle = stored.handle;
    const validated = await validateRuntimePackage(metadata.package, { declaredPackageHash: exported.packageHash });
    assert.deepEqual(handle.packageHash, validated.packageHash);
    assert.deepEqual(JSON.parse(JSON.stringify(stored.musicalVariants)), metadata.musicalVariants);
    assert.deepEqual((await authoring.exportPackage(handle)).bytes, exported.bytes, "real storage/export retains exact selected bytes");
    await runtime.loadPersistenceHandle(handle);
    assert.equal(runtime.getSnapshot().state, "ready");
    const loaded = runtime.getMusicalVariants();
    assert.deepEqual(JSON.parse(JSON.stringify(loaded)), metadata.musicalVariants);
    assert.ok(Object.isFrozen(loaded) && Object.isFrozen(loaded.plans[0].transitions[0]));
    if (selectedAnnotations.schemaVersion === 3) {
      assert.equal(loaded.plans[0].transitions[0].sourceCandidateKind, "authored", "manual global provenance survives actual transport");
      assert.equal(loaded.plans[0].transitions[0].id, "mixed:authored:transport-manual-boxing");
      assert.deepEqual(loaded.plans.map((plan) => [plan.cueDurationMs, ...plan.transitions.map((cut) => cut.cutTimeMs - cut.cueTimeMs)]), [[2400, 2400, 2400], [600, 600, 600]], "actual byte/store/load preserves per-type windows, not renderer defaults");
      assert.ok(loaded.plans.every(Object.isFrozen));
      assert.throws(() => { loaded.plans[1].cueDurationMs = 2400; }, TypeError);
      assert.deepEqual(JSON.parse(JSON.stringify(loaded.stanceActions)), stanceActions, "every authored stance field survives actual storage/export/load");
      assert.ok(Object.isFrozen(loaded.stanceActions) && loaded.stanceActions.every(Object.isFrozen));
      assert.throws(() => { loaded.stanceActions[0].targetStance = "right-front"; }, TypeError);
      assert.throws(() => { loaded.stanceActions.push(stanceActions[0]); }, TypeError);
      assert.equal(Object.hasOwn(runtime.getSnapshot(), "musicalVariants"), false);
      assert.equal(Object.hasOwn(loaded, "kneePlans"), Object.hasOwn(selectedAnnotations, "kneePlans"), "optional knee plans are not synthesized");
    }
    if (Object.hasOwn(selectedAnnotations, "kneePlans")) {
      assert.equal(loaded.kneePlans.length, 3);
      assert.deepEqual(loaded.kneePlans.map((plan) => plan.cues.length), [2, 2, 2]);
      assert.equal(loaded.kneePlans[1].cues[0].phases.contactMs, 18.317 * 1000, "already-adjusted analyzed drop, no second lead or beat snap");
      assert.ok(Object.isFrozen(loaded.kneePlans[1].cues[0].phases));
      assert.ok(Object.isFrozen(loaded.kneePlans[1].reservations[0].hands));
    }
    if (selectedAnnotations.schemaVersion === 4) {
      assert.equal(Object.hasOwn(loaded.policy, "cueLeadMs"), false);
      assert.deepEqual(JSON.parse(JSON.stringify(loaded.stanceActions)), selectedAnnotations.stanceActions);
      const route = loaded.plans.at(-1);
      assert.equal(route.variant, "lane-turns");
      assert.equal(Object.hasOwn(route, "cueDurationMs"), false);
      assert.deepEqual(JSON.parse(JSON.stringify(loaded.plans)), selectedAnnotations.plans, "getter retains SAME v4 plan with per-cut warning durations");
      if (route.transitions.length) {
        for (const [label, mutate] of [
          ["unknown root", (v) => { v.extra = true; }],
          ["old version disguise", (v) => { v.schemaVersion = 3; v.plannerVersion = "3.0.0"; v.policy.cueLeadMs = 100; }],
          ["global lead forbidden", (v) => { v.policy.cueLeadMs = 100; }],
          ["lane scalar forbidden", (v) => { v.plans.at(-1).cueDurationMs = 100; }],
          ["120degree jump", (v) => { v.plans.at(-1).transitions[0].state = { clockPosition: 4, headingDegrees: 120 }; }],
          ["zero jump", (v) => { v.plans.at(-1).transitions[0].state = { clockPosition: 12, headingDegrees: 0 }; }],
          ["unsafe activity", (v) => { v.activityIntervalsMs = [{ startMs: 1000, endMs: 1001 }]; }],
          ["zero warning", (v) => { const cut = v.plans.at(-1).transitions[0]; cut.cueTimeMs = cut.cutTimeMs; }]
        ]) {
          const bad = structuredClone(selectedAnnotations); mutate(bad);
          await assert.rejects(() => exportConvertedPackages({ bundle: { ...bundle, musicalVariants: bad }, song }), undefined, label);
          await assert.rejects(() => runtime.loadPackage({ package: metadata.package, packageHash: exported.packageHash, assets: [{ path: bundle.songFilename, bytes: song }], musicalVariants: { ...bad, chartBindings: metadata.musicalVariants.chartBindings } }), undefined, label);
          assert.equal(runtime.getMusicalVariants(), null);
          await runtime.loadPersistenceHandle(handle);
        }
      }
    }
    assert.deepEqual(runtime.readAsset(bundle.songFilename), song);
    if (selectedAnnotations.schemaVersion === 3 && Object.hasOwn(selectedAnnotations, "kneePlans")) {
      for (const [label, mutate] of [
        ["closed knee preparation contact", (value) => { const end = value.kneePlans[0].cues[0].phases.prepareStartMs; value.stanceActions[1].startTimeMs = end - 1000; value.stanceActions[1].endTimeMs = end; }],
        ["closed knee recovery contact", (value) => { const start = value.kneePlans[0].cues[0].phases.recoveryEndMs; value.stanceActions[1].startTimeMs = start; value.stanceActions[1].endTimeMs = start + 1000; }],
        ["strict knee phase ordering", (value) => { value.kneePlans[0].cues[0].phases.holdStartMs = value.kneePlans[0].cues[0].phases.prepareStartMs; }],
        ["strict knee unknown fields", (value) => { value.kneePlans[0].cues[0].extra = true; }],
        ["strict knee reservations", (value) => { value.kneePlans[0].reservations[0].endMs++; }]
      ]) {
        const bad = structuredClone(selectedAnnotations); mutate(bad);
        await assert.rejects(() => exportConvertedPackages({ bundle: { ...bundle, musicalVariants: bad }, song }), undefined, label);
        const rebound = { ...bad, chartBindings: metadata.musicalVariants.chartBindings };
        await assert.rejects(() => runtime.loadPackage({ package: metadata.package, packageHash: exported.packageHash, assets: [{ path: bundle.songFilename, bytes: song }], musicalVariants: rebound }), undefined, label);
        assert.equal(runtime.getMusicalVariants(), null, label);
        await runtime.loadPersistenceHandle(handle);
      }
    }
    await runtime.reload();
    assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), metadata.musicalVariants);
    const { musicalVariants: omitted, ...withoutAnnotations } = bundle;
    const [unselected] = await exportConvertedPackages({ bundle: withoutAnnotations, song });
    assert.equal(unselected.packageHash, exported.packageHash, "annotations remain outside strict song-package identity");
    const plainLength = new DataView(unselected.bytes.buffer, unselected.bytes.byteOffset).getUint32(8, true);
    assert.equal(JSON.parse(new TextDecoder().decode(unselected.bytes.slice(12, 12 + plainLength))).version, 1);
    const ordinary = await authoring.importPackage(unselected.bytes);
    assert.deepEqual((await authoring.exportPackage(ordinary.defaultPackage.handle)).bytes, unselected.bytes, "ordinary import/export stays metadata-v1");
    await runtime.loadPersistenceHandle(ordinary.defaultPackage.handle);
    assert.equal(runtime.getMusicalVariants(), null, "plain v1 load clears selected musical plans");
    console.log(JSON.stringify({ boundary: "public export -> real authoring import/collection/storage/export -> content persistence handle/getMusicalVariants", fixtureOnly: true, annotationVersion: selectedAnnotations.schemaVersion, kneeProfiles: loaded.kneePlans?.length ?? 0, finalPackageHash: exported.packageHash, audioSha256: createHash("sha256").update(song).digest("hex"), reload: "pass", cleared: "pass" }));
    return Object.freeze({ bytes: exported.bytes, persistenceHandle: handle, annotations: metadata.musicalVariants, audioByteLength: song.byteLength });
  } finally { runtime.destroy(); authoring.destroy(); }
}
