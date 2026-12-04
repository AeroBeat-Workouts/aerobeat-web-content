// @ts-check
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";
import { parseAeroPackage } from "../src/assets.js";
import { canonicalJson } from "../src/runtime-data.js";

const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
const audio = new TextEncoder().encode("musical-sidecar-audio");
const audioHash = createHash("sha256").update(audio).digest("hex");
const pkg = structuredClone(fixture.package);
pkg.song.audio = { filePath: "song.ogg", contentHash: `sha256:${audioHash}` };
const validated = await validateRuntimePackage(pkg);
const packageHash = `sha256:${validated.packageHash.value}`;
const musicalVariants = {
  schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs: 10000,
  policy: { cueLeadMs: 100, recoveryMs: 100, maximumShiftMs: 200, minimumSpacingMs: 200, beatStep: 1 },
  lateJudgementMs: 100, activityIntervalsMs: [],
  chartBindings: [{ packageId: pkg.packageId, packageHash, chartIds: pkg.charts.map((chart) => chart.chartId).sort() }],
  plans: [{ variant: "mixed", initialState: { mode: "flow" }, transitions: [{ id: "mixed:section:test", sourceCandidateId: "test", sourceCandidateKind: "section", cueTimeMs: 4900, cutTimeMs: 5000, authoredBeat: 10, state: { mode: "boxing" } }] }]
};
const wrapper = { package: pkg, packageHash, assets: [{ path: "song.ogg", bytes: audio, hash: audioHash }], musicalVariants };
const before = canonicalJson(musicalVariants);
const runtime = createAeroContentRuntime();
assert.equal(runtime.getMusicalVariants(), null);
await runtime.loadPackage(wrapper);
assert.equal(canonicalJson(runtime.getMusicalVariants()), canonicalJson(musicalVariants));
assert.notEqual(runtime.getMusicalVariants(), musicalVariants);
assertDeepFrozen(runtime.getMusicalVariants());
assert.equal(Object.hasOwn(runtime.getSnapshot(), "musicalVariants"), false, "shared snapshot schema is unchanged");
assert.equal(canonicalJson(musicalVariants), before, "input is unchanged");
const held = runtime.getMusicalVariants();
musicalVariants.plans[0].transitions[0].state.mode = "flow";
assert.equal(held.plans[0].transitions[0].state.mode, "boxing", "caller mutation cannot alter retained plans");
musicalVariants.plans[0].transitions[0].state.mode = "boxing";
const reload = runtime.reload();
assert.equal(runtime.getMusicalVariants(), null, "loading clears plans synchronously");
await reload;
assert.equal(canonicalJson(runtime.getMusicalVariants()), canonicalJson(musicalVariants));

for (const mutate of [
  (value) => { value.extra = true; },
  (value) => { value.plans[0].extra = true; },
  (value) => { value.chartBindings[0].packageHash = `sha256:${"0".repeat(64)}`; },
  (value) => { value.chartBindings[0].packageId = "other-package"; },
  (value) => { value.chartBindings[0].chartIds.pop(); },
  (value) => { value.chartBindings[0].chartIds.push("zz-other-chart"); }
]) {
  const bad = structuredClone(musicalVariants); mutate(bad);
  await assert.rejects(() => runtime.loadPackage({ ...wrapper, musicalVariants: bad }));
  assert.equal(runtime.getMusicalVariants(), null);
  assert.equal(runtime.getSnapshot().state, "error");
}
await assert.rejects(() => runtime.loadPackage({ ...wrapper, musicalVariants: null }));
await runtime.loadPackage(wrapper);
await assert.rejects(() => runtime.loadPackage({ ...wrapper, assets: [{ ...wrapper.assets[0], bytes: new Uint8Array([0]) }] }), { code: "asset_hash_mismatch" });
assert.equal(runtime.getMusicalVariants(), null, "valid sidecar cannot publish before assets pass");
await runtime.loadPackage(wrapper);
await assert.rejects(() => runtime.replaceBoxingPackage({ package: {} }));
assert.equal(runtime.getMusicalVariants(), null, "rejected replacement cannot expose stale plans");
await runtime.loadPackage(wrapper);
await runtime.replaceBoxingPackage({ package: pkg, packageHash });
assert.equal(runtime.getMusicalVariants(), null, "unannotated regenerated targets clear plans");
await runtime.replaceBoxingPackage(wrapper);
assert.equal(canonicalJson(runtime.getMusicalVariants()), canonicalJson(musicalVariants));
const wrongBinding = structuredClone(musicalVariants);
wrongBinding.chartBindings[0].packageHash = `sha256:${"0".repeat(64)}`;
await assert.rejects(() => runtime.replaceBoxingPackage({ ...wrapper, musicalVariants: wrongBinding }));
assert.equal(runtime.getMusicalVariants(), null, "replacement binding refusal clears old plans without replacing package");
assert.equal(runtime.getSnapshot().state, "ready");
await runtime.loadPackage({ package: pkg, assets: wrapper.assets });
assert.equal(runtime.getMusicalVariants(), null, "unrelated unannotated load clears plans");

const v1 = metadata(1);
const parsedV1 = await parseAeroPackage(envelope(v1));
assert.equal(Object.hasOwn(parsedV1, "musicalVariants"), false, "version1 return shape remains unchanged");
const v2 = metadata(2);
assertJson((await parseAeroPackage(envelope(v2))).musicalVariants, musicalVariants);
for (const bad of [ { ...v1, musicalVariants }, { ...v2, extra: true }, { ...v2, version: 3 } ]) {
  await assert.rejects(() => parseAeroPackage(envelope(bad)), { code: "aeropkg_schema_invalid" });
}
const missing = { ...v2 }; delete missing.musicalVariants;
await assert.rejects(() => parseAeroPackage(envelope(missing)), { code: "aeropkg_schema_invalid" });
await assert.rejects(() => parseAeroPackage(envelope({ ...v2, musicalVariants: { ...musicalVariants, extra: true } })));

const handle = { schema: "aerobeat/persistence_handle", version: 1, storage: "memory", namespace: "test.musical", key: "plans", packageId: pkg.packageId, packageHash: validated.packageHash };
let exists = true;
const persisted = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { if (!exists) throw new Error("deleted"); return envelope(v2); } } });
await persisted.loadPersistenceHandle(handle);
assertJson(persisted.getMusicalVariants(), musicalVariants);
await persisted.reload();
assertJson(persisted.getMusicalVariants(), musicalVariants);
exists = false;
await assert.rejects(() => persisted.reload());
assert.equal(persisted.getMusicalVariants(), null);
const fallback = createAeroContentRuntime({ persistenceResolver: { async loadPackage() { return { package: pkg, assetPaths: ["song.ogg"], musicalVariants }; }, async readAsset() { return audio; } } });
await fallback.loadPersistenceHandle(handle, { assetHashes: { "song.ogg": audioHash } });
assertJson(fallback.getMusicalVariants(), musicalVariants);
await fallback.reload();
assertJson(fallback.getMusicalVariants(), musicalVariants);

const external = createAeroContentRuntime({ fetch: async (url) => new Response(String(url).endsWith("song.ogg") ? audio : JSON.stringify({ ...wrapper, assets: [{ path: "song.ogg", hash: audioHash, url: "https://content.example/song.ogg" }] })) });
await external.loadExternalPackage("https://content.example/package.json");
assertJson(external.getMusicalVariants(), musicalVariants);
await external.reload();
assertJson(external.getMusicalVariants(), musicalVariants);

let release;
const delayed = new Promise((resolve) => { release = resolve; });
const racing = createAeroContentRuntime({ persistenceResolver: { async exportPackage() { await delayed; return envelope(v2); } } });
const old = racing.loadPersistenceHandle(handle);
const rejectedOld = assert.rejects(() => old, { code: "operation_aborted" });
await racing.loadPackage({ package: pkg, assets: wrapper.assets });
release(); await rejectedOld;
assert.equal(racing.getMusicalVariants(), null, "obsolete generation cannot republish plans");
// v3 uses the same wrapper and metadata-v2 envelope, without touching chart events.
const stanceV3 = { ...structuredClone(musicalVariants), schemaVersion: 3, plannerVersion: "3.0.0", stanceActions: [
  { id: "stance-left", actionType: "stance_switch", targetStance: "left-front", authoredBeat: 12, startTimeMs: 6000, endTimeMs: 7000 },
  { id: "stance-right", actionType: "stance_switch", targetStance: "right-front", authoredBeat: 16, startTimeMs: 8000, endTimeMs: 9000 }
] };
await runtime.loadPackage({ ...wrapper, musicalVariants: stanceV3 });
assertJson(runtime.getMusicalVariants(), stanceV3);
assertDeepFrozen(runtime.getMusicalVariants());
assert.throws(() => { runtime.getMusicalVariants().stanceActions[0].startTimeMs = 0; }, TypeError);
const ordinaryEvents = runtime.getSnapshot().resolvedEvents;
await runtime.loadPackage(wrapper);
assertJson(runtime.getSnapshot().resolvedEvents, ordinaryEvents);
const stanceMetadata = { ...v2, musicalVariants: stanceV3 };
assertJson((await parseAeroPackage(envelope(stanceMetadata))).musicalVariants, stanceV3);

const invalidStances = [
  ["required stance array", (value) => { delete value.stanceActions; }],
  ["planner version", (value) => { value.plannerVersion = "2.0.0"; }],
  ["unknown top-level field", (value) => { value.extra = true; }],
  ["unknown action field", (value) => { value.stanceActions[0].extra = true; }],
  ["unknown action type", (value) => { value.stanceActions[0].actionType = "knee_drop_left"; }],
  ["unknown stance", (value) => { value.stanceActions[0].targetStance = "southpaw"; }],
  ["missing authored beat", (value) => { delete value.stanceActions[0].authoredBeat; }],
  ["nonfinite authored beat", (value) => { value.stanceActions[0].authoredBeat = NaN; }],
  ["fixed duration", (value) => { value.stanceActions[0].endTimeMs++; }],
  ["duration bound", (value) => { value.stanceActions[1].startTimeMs = 9500; value.stanceActions[1].endTimeMs = 10500; }],
  ["duplicate IDs", (value) => { value.stanceActions[1].id = value.stanceActions[0].id; }],
  ["closed stance overlap", (value) => { value.stanceActions[1].startTimeMs = 7000; value.stanceActions[1].endTimeMs = 8000; }],
  ["closed ordinary overlap", (value) => { value.activityIntervalsMs = [{ startMs: 7000, endMs: 7100 }]; }],
  ["initial Flow", (value) => { value.stanceActions[0].startTimeMs = 3000; value.stanceActions[0].endTimeMs = 4000; }],
  ["cue recovery endpoint", (value) => { value.stanceActions[0].startTimeMs = 5100; value.stanceActions[0].endTimeMs = 6100; }],
  ["Flow at closed end", (value) => { value.plans[0].transitions.push({ ...value.plans[0].transitions[0], id: "mixed:section:flow-again", sourceCandidateId: "flow-again", cueTimeMs: 6900, cutTimeMs: 7000, authoredBeat: 14, state: { mode: "flow" } }); }],
  ["other plan cue window", (value) => { value.plans.push({ variant: "ninety", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [1, 2, 1, 12].map((clockPosition, index) => ({ ...value.plans[0].transitions[0], id: `ninety:section:other-plan-${index}`, sourceCandidateId: `other-plan-${index}`, cueTimeMs: 7000 + index * 400, cutTimeMs: 7100 + index * 400, authoredBeat: 14.2 + index, state: { clockPosition, headingDegrees: clockPosition === 12 ? 0 : clockPosition * 30 } })) }); }],
  ["malformed optional knee plans", (value) => { value.kneePlans = [{}]; }]
];
for (const [label, mutate] of invalidStances) {
  const bad = structuredClone(stanceV3); mutate(bad);
  if (["closed ordinary overlap", "other plan cue window", "Flow at closed end"].includes(label)) {
    await runtime.loadPackage({ ...wrapper, musicalVariants: { ...bad, stanceActions: [] } });
    assert.equal(runtime.getSnapshot().state, "ready", "the surrounding plan is valid without the conflicting stance");
  }
  await runtime.loadPackage({ ...wrapper, musicalVariants: stanceV3 });
  await assert.rejects(() => runtime.loadPackage({ ...wrapper, musicalVariants: bad }), undefined, label);
  assert.equal(runtime.getMusicalVariants(), null, label);
  assert.equal(runtime.getSnapshot().state, "error", label);
  await assert.rejects(() => parseAeroPackage(envelope({ ...stanceMetadata, musicalVariants: bad })), undefined, label);
}
await runtime.loadPackage(wrapper);
runtime.destroy();
assert.equal(runtime.getMusicalVariants(), null);
for (const instance of [persisted, fallback, external, racing]) instance.destroy();
console.log("Musical sidecar transport, binding, immutability and lifecycle checks passed.");

/** @param {unknown} actual @param {unknown} expected */
function assertJson(actual, expected) { assert.equal(canonicalJson(actual), canonicalJson(expected)); }
/** @param {unknown} value */
function assertDeepFrozen(value) { if (value && typeof value === "object") { assert.equal(Object.isFrozen(value), true); for (const entry of Object.values(value)) assertDeepFrozen(entry); } }
/** @param {number} version */
function metadata(version) { return { schema: "aerobeat/authored_package_export", version, packageHash, package: pkg, assets: [{ path: "song.ogg", offset: 0, byteLength: audio.length, sha256: audioHash }], ...(version === 2 ? { musicalVariants } : {}) }; }
/** @param {unknown} value */
function envelope(value) { const json = new TextEncoder().encode(canonicalJson(value)); const bytes = new Uint8Array(12 + json.length + audio.length); bytes.set(new TextEncoder().encode("AEROPKG1")); new DataView(bytes.buffer).setUint32(8, json.length, true); bytes.set(json, 12); bytes.set(audio, 12 + json.length); return bytes; }
