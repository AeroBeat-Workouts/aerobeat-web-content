// @ts-check
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { exportConvertedPackages } from "@aerobeat/web-content-authoring";
import { createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";

// This is a library transport fixture, not analyzed music or installed gameplay.
const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
const chartIds = fixture.package.charts.map((chart) => chart.chartId).sort();
const annotations = {
  schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs: 28_000,
  policy: { cueLeadMs: 500, recoveryMs: 500, maximumShiftMs: 2_000, minimumSpacingMs: 8_000, beatStep: 0.25 },
  lateJudgementMs: 1_000, activityIntervalsMs: [],
  chartBindings: [{ packageId: fixture.package.packageId, packageHash: fixture.expected.packageHash, chartIds }],
  plans: [{ variant: "mixed", initialState: { mode: "flow" }, transitions: [{ id: "mixed:drop:transport-drop", sourceCandidateId: "transport-drop", sourceCandidateKind: "drop", cueTimeMs: 9_500, cutTimeMs: 10_000, authoredBeat: 20, state: { mode: "boxing" } }] }]
};
const bundle = { schema: "aerobeat/generated-converted-charts", version: 1, songFilename: "transport-fixture.ogg", packages: [{ difficulty: "Easy", packageId: fixture.package.packageId, package: fixture.package, packageHash: fixture.expected.packageHash }], musicalVariants: annotations };
const before = structuredClone(bundle);
const song = new TextEncoder().encode("synthetic transport audio bytes, not playable music");
const [exported] = await exportConvertedPackages({ bundle, song });
assert.deepEqual(bundle, before, "export must not mutate its source bundle or annotations");
const metadataLength = new DataView(exported.bytes.buffer, exported.bytes.byteOffset, exported.bytes.byteLength).getUint32(8, true);
const metadata = JSON.parse(new TextDecoder().decode(exported.bytes.slice(12, 12 + metadataLength)));
assert.equal(metadata.version, 2);
assert.deepEqual(Object.keys(metadata).sort(), ["schema", "version", "package", "packageHash", "assets", "musicalVariants"].sort());
assert.deepEqual(metadata.package.charts, fixture.package.charts, "existing audio attachment must not rewrite charts");
assert.notEqual(exported.packageHash, fixture.expected.packageHash, "rendered audio must change the package hash");
assert.equal(metadata.musicalVariants.chartBindings[0].packageHash, exported.packageHash);
assert.deepEqual(metadata.musicalVariants.plans, annotations.plans);
let responseBytes = exported.bytes;
const runtime = createAeroContentRuntime({ persistenceResolver: { exportPackage: async () => ({ bytes: responseBytes }) } });
const validated = await validateRuntimePackage(metadata.package, { declaredPackageHash: exported.packageHash });
const handle = { schema: "aerobeat/persistence_handle", version: 1, storage: "memory", namespace: "test.musical.transport", key: "selected", packageId: fixture.package.packageId, packageHash: validated.packageHash };
try {
  await runtime.loadPersistenceHandle(handle);
  assert.equal(runtime.getSnapshot().state, "ready");
  const loaded = runtime.getMusicalVariants();
  assert.deepEqual(JSON.parse(JSON.stringify(loaded)), metadata.musicalVariants);
  assert.ok(Object.isFrozen(loaded) && Object.isFrozen(loaded.plans[0].transitions[0]));
  assert.deepEqual(await runtime.readAsset(bundle.songFilename), song);
  await runtime.reload();
  assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), metadata.musicalVariants);
  const { musicalVariants: omitted, ...withoutAnnotations } = bundle;
  const [unselected] = await exportConvertedPackages({ bundle: withoutAnnotations, song });
  assert.equal(unselected.packageHash, exported.packageHash, "annotations must remain outside strict song-package identity");
  const plainLength = new DataView(unselected.bytes.buffer, unselected.bytes.byteOffset).getUint32(8, true);
  assert.equal(JSON.parse(new TextDecoder().decode(unselected.bytes.slice(12, 12 + plainLength))).version, 1);
  responseBytes = unselected.bytes;
  await runtime.loadPersistenceHandle({ ...handle, key: "unselected" });
  assert.equal(runtime.getMusicalVariants(), null, "unrelated plain load clears selected musical plans");
  console.log(JSON.stringify({ boundary: "actual public exportConvertedPackages -> AEROPKG1 v2 -> content loader/getMusicalVariants", fixtureOnly: true, transitions: loaded.plans[0].transitions.length, finalPackageHash: exported.packageHash, audioSha256: createHash("sha256").update(song).digest("hex"), reload: "pass", cleared: "pass" }));
} finally { runtime.destroy(); }

// Reuse these actually exported bytes in the existing HTTP/browser runner.
export const musicalTransportFixture = Object.freeze({ bytes: exported.bytes, persistenceHandle: handle, annotations: metadata.musicalVariants, audioByteLength: song.byteLength });
