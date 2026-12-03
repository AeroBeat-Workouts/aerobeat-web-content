// Focused private NEXT-family regressions against the production content runtime.
// Run directly: node scripts/validate-next-package-staging.js
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAeroContentRuntime, aeroContentRuntimeCapabilities } from "../src/index.js";

const FAMILY = Symbol.for("aerobeat.web-content.internal-next-package-family");
const SPAWN = Symbol.for("aerobeat.web-content.internal-spawn-timing");
const audioBytes = new TextEncoder().encode("deterministic-sibling-audio");
const audioHash = hashBytes(audioBytes);
const easy = makeSiblingPackage("Easy");
const hard = makeSiblingPackage("Hard");
const family = () => [wrap(easy), wrap(hard)];
const runtime = createAeroContentRuntime();
await runtime.loadPackage(wrap(easy)); // Also checks the copied production fixture before requiring the new seam.
const staging = seam(runtime);
assert.equal(Object.getOwnPropertyDescriptor(runtime, FAMILY)?.enumerable, false);
assert.equal(Object.keys(runtime).some((key) => /prepare|nextPackage|activateSiblings/i.test(key)), false);
assert.equal(Object.keys(aeroContentRuntimeCapabilities).some((key) => /nextPackage|staging/i.test(key)), false);

// Preparing a NEXT family during gameplay cannot touch the active song or siblings.
await runtime.loadSiblingPackages([easy, hard]);
const firstEvent = runtime.getSnapshot().resolvedEvents[0];
runtime.setPlaybackState({ state: "running", positionMs: 500, judgedEventIds: [firstEvent.eventId] });
let emissions = 0;
const unsubscribe = runtime.subscribe(() => { emissions += 1; });
const before = runtime.getSnapshot();
const spawnBefore = runtime[SPAWN](before.generation);
const token = await staging.prepare(family());
assert.equal(runtime.getSnapshot(), before, "prepare must not even replace the public snapshot");
assert.equal(emissions, 1, "only subscribe's initial notification is allowed");
assert.equal(runtime[SPAWN](before.generation), spawnBefore);
assert.equal(runtime.getSnapshot().resolvedEvents[0], firstEvent);
await assert.rejects(async () => staging.activate(token, hard.packageId), "running playback must refuse activation");
assert.equal(runtime.getSnapshot(), before, "a running refusal is atomic");

// Stopped activation follows the real load pipeline and retains exact score/hash identity.
runtime.setPlaybackState({ state: "stopped", positionMs: 500 });
const reference = createAeroContentRuntime();
await reference.loadPackage(wrap(hard));
await staging.activate(token, hard.packageId);
let active = runtime.getSnapshot();
assert.equal(active.state, "ready");
assert.ok(active.generation > before.generation);
assert.equal(runtime[SPAWN](before.generation), null, "old generation cannot read timing");
assert.deepEqual(runtime[SPAWN](active.generation), reference[SPAWN](reference.getSnapshot().generation));
for (const key of ["packageId", "packageHash", "selectedVariant", "variants", "resolvedEvents", "playback", "assets"]) {
  assert.deepEqual(active[key], reference.getSnapshot()[key], `${key} agrees with an ordinary load`);
}
assert.equal(active.siblingCharts, null, "activation does not silently bind siblings");
await staging.activateSiblings(token);
assert.equal(runtime.getSnapshot().siblingCharts.activeDifficulty, "Hard");
assert.deepEqual(runtime.getSnapshot().siblingCharts.charts.map((chart) => chart.difficulty), ["Easy", "Hard"]);
// Selecting a different package of the same family must not stale that family's token.
await staging.activate(token, easy.packageId);
await staging.activateSiblings(token);
assert.equal(runtime.getSnapshot().packageId, easy.packageId);
assert.equal(runtime.getSnapshot().siblingCharts.activeDifficulty, "Easy");
assert.equal((await runtime.getSiblingChartEvents("Hard")).variant.variantId, "chart-flow-hard");
unsubscribe();
reference.destroy();

// Prepared packages AND private asset bytes are owned, not aliases of caller data.
const owned = family();
const ownedToken = await staging.prepare(owned);
owned[1].package.song.songName = "mutated after prepare";
owned[1].package.charts[1].beats[0].start = 999;
owned[1].assets[0].bytes.fill(0);
owned[1].assets[0].path = "changed.ogg";
await staging.activate(ownedToken, hard.packageId);
assert.equal(runtime.getSnapshot().packageHash.value, hashJson(hard));
assert.equal(runtime.getSnapshot().resolvedEvents[0].centerTimestampMs, 500);
assert.deepEqual(runtime.readAsset("song.ogg"), audioBytes);
await staging.activateSiblings(ownedToken);
assert.equal((await runtime.getSiblingChartEvents("Hard")).resolvedEvents[0].centerTimestampMs, 500);

// No bypass of package/chart checks or the ordinary sibling-family contract.
for (const [change, code] of [
  [(inputs) => { inputs[1].packageHash = `sha256:${"0".repeat(64)}`; }, "package_hash_mismatch"],
  [(inputs) => { inputs[1].package.charts[1].beats[0].start = 999; delete inputs[1].packageHash; }, "flow_content_hash_mismatch"],
  [(inputs) => { inputs[1].package.song.timing.anchorMs = 25; delete inputs[1].packageHash; }, "sibling_timing_mismatch"],
  [(inputs) => { inputs[1].package.source.sourceId = "another-song"; delete inputs[1].packageHash; }, "sibling_song_mismatch"],
  [(inputs) => { inputs[1] = wrap(makeSiblingPackage("Easy", "easy-copy")); }, "sibling_difficulty_duplicate"]
]) {
  const inputs = family(); change(inputs);
  const unchanged = runtime.getSnapshot();
  await assert.rejects(async () => staging.prepare(inputs), hasCode(code));
  assert.equal(runtime.getSnapshot(), unchanged, `refused preparation (${code}) leaves current content intact`);
}
const longer = family(); longer[1].package.song.durationSec = 11; delete longer[1].packageHash;
const longerToken = await staging.prepare(longer);
await staging.activate(longerToken, hard.packageId);
await staging.activateSiblings(longerToken); // Per-chart duration is not the family timing contract.

// Tokens are opaque, runtime-local, and must match the active package AND its hash.
const outsider = createAeroContentRuntime();
await assert.rejects(async () => seam(outsider).activate(longerToken, easy.packageId));
await assert.rejects(async () => staging.activate({}, easy.packageId));
await assert.rejects(async () => staging.activate(longerToken, "not-in-family"));
const otherFamily = await staging.prepare([wrap(makeSiblingPackage("Easy", "other-package"))]);
const unchanged = runtime.getSnapshot();
await assert.rejects(async () => staging.activateSiblings(otherFamily), hasCode("sibling_loaded_package_missing"));
assert.equal(runtime.getSnapshot(), unchanged);
// Same package ID but changed valid package bytes is still an unrelated load.
const changed = structuredClone(easy); changed.song.durationSec = 12;
await runtime.loadPackage(wrap(changed));
await assert.rejects(async () => staging.activate(otherFamily, "other-package"));
await assert.rejects(async () => staging.activateSiblings(otherFamily));
assert.equal(runtime.getSnapshot().siblingCharts, null);
const sameIdToken = await staging.prepare(family());
const differentHash = runtime.getSnapshot();
await assert.rejects(async () => staging.activateSiblings(sameIdToken), hasCode("sibling_loaded_package_missing"));
assert.equal(runtime.getSnapshot(), differentHash, "matching package ID alone cannot bind a different hash");
outsider.destroy();

// Asset verification remains on the normal pipeline even for a prevalidated package.
const badAudioRuntime = createAeroContentRuntime();
const badAudio = family(); badAudio[0].assets[0].bytes.fill(0);
await assert.rejects(async () => {
  const badToken = await seam(badAudioRuntime).prepare(badAudio);
  await seam(badAudioRuntime).activate(badToken, easy.packageId);
}, hasCode("asset_hash_mismatch"));
badAudioRuntime.destroy();

// Clear also invalidates the ACTIVE family cache, without unloading current content.
const activeClearToken = await staging.prepare(family());
await staging.activate(activeClearToken, hard.packageId);
await staging.activateSiblings(activeClearToken);
const beforeClear = runtime.getSnapshot();
staging.clear();
await assert.rejects(async () => staging.activateSiblings(activeClearToken));
await assert.rejects(async () => staging.activate(activeClearToken, easy.packageId));
assert.equal(runtime.getSnapshot(), beforeClear);

// One bounded NEXT slot: replacement, explicit clear, abort, load and destroy cancel work.
const replaced = await staging.prepare(family());
const replacement = await staging.prepare(family());
await assert.rejects(async () => staging.activate(replaced, easy.packageId));
staging.clear();
await assert.rejects(async () => staging.activate(replacement, easy.packageId));
const aborted = new AbortController(); aborted.abort();
await assert.rejects(async () => staging.prepare(family(), { signal: aborted.signal }));

for (const action of ["abort", "replace", "clear", "load", "destroy"]) {
  const subject = createAeroContentRuntime();
  await subject.loadPackage(wrap(easy));
  const api = seam(subject);
  const controller = new AbortController();
  const gate = deferred();
  const entered = deferred();
  const pending = api.prepare(family(), { signal: controller.signal, checkpoint: async () => { entered.resolve(); await gate.promise; } });
  // Attach rejection handling immediately, including implementations that cancel eagerly.
  const refused = assert.rejects(async () => pending, `${action} must cancel an in-flight preparation`);
  await entered.promise;
  const current = subject.getSnapshot();
  let next;
  if (action === "abort") controller.abort();
  if (action === "replace") next = await api.prepare(family());
  if (action === "clear") api.clear();
  if (action === "load") await subject.loadPackage(wrap(hard));
  if (action === "destroy") subject.destroy();
  gate.resolve();
  await refused;
  if (["abort", "replace", "clear"].includes(action)) assert.equal(subject.getSnapshot(), current);
  if (action === "load") assert.equal(subject.getSnapshot().packageId, hard.packageId);
  if (action === "destroy") assert.equal(subject.getSnapshot().state, "destroyed");
  if (next) { await api.activate(next, hard.packageId); await api.activateSiblings(next); }
  subject.destroy();
}
const destroyedToken = await staging.prepare(family());
runtime.destroy();
await assert.rejects(async () => staging.activate(destroyedToken, easy.packageId));
await assert.rejects(async () => staging.activateSiblings(destroyedToken));
console.log("NEXT package staging checks passed.");

function seam(subject) {
  const value = subject[FAMILY];
  assert.ok(value && ["prepare", "activate", "activateSiblings", "clear"].every((key) => typeof value[key] === "function"), "private NEXT-family seam is required");
  return value;
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve: () => resolve() };
}
function wrap(pkg) { return { package: structuredClone(pkg), packageHash: `sha256:${hashJson(pkg)}`, assets: [{ path: "song.ogg", bytes: Uint8Array.from(audioBytes) }] }; }
function hasCode(expected) { return (error) => Boolean(error && typeof error === "object" && error.code === expected); }
function hashBytes(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function hashJson(value) { return hashBytes(new TextEncoder().encode(JSON.stringify(sortKeys(value)))); }
function sortKeys(value) { if (Array.isArray(value)) return value.map(sortKeys); if (value && typeof value === "object") { const result = {}; for (const key of Object.keys(value).sort()) result[key] = sortKeys(value[key]); return result; } return value; }

// Same v6 production fixture pattern as validate-sibling-charts.js (no alternate validator).
function makeSiblingPackage(difficulty, id = difficulty.toLowerCase()) {
  const lower = difficulty.toLowerCase();
  const spawnTiming = { schema: "aerobeat/beatsaber_spawn_timing", version: 1, algorithm: "beatsaber_core_hjd_v1", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, maxHalfJumpDistance: 17.999, startHalfJumpDurationBeats: 4, minimumHalfJumpDurationBeats: 0.25, halfJumpDurationBeats: 3, reactionTimeMs: 1500, jumpDistanceMeters: 30 };
  const sourceHash = `sha256:${hashBytes(new TextEncoder().encode(`sibling-source-${lower}`))}`;
  const difficultyHash = `sha256:${hashBytes(new TextEncoder().encode(`sibling-difficulty-${lower}`))}`;
  const boxingBeats = [{ start: 2, type: "straight_left", eventId: `punch-${lower}`, sourceEventIds: [`source-${lower}`], spatialTarget: { targetCell: 5, acceptedSubcells: [20, 21], sourceCell: 9, qualificationMs: 100 } }];
  const boxingChart = { schemaId: "aerobeat.chart.boxing.v1", schemaVersion: 1, recordVersion: 1, chartId: `chart-boxing-${lower}`, chartName: `Boxing ${difficulty}`, mode: "boxing", difficulty, prototype: { contractId: "aerobeat.boxing.prototype.v1", recipeVersion: "1.0.0", rulesetId: "boxing_collider_v1", rulesetVersion: "1.0.0", sourceHash, recipeHash: `sha256:${"1".repeat(64)}`, rulesetHash: `sha256:${"2".repeat(64)}`, contentHash: `sha256:${hashJson({ beats: boxingBeats, sourceHash, rulesetId: "boxing_collider_v1" })}`, modifiers: [], regenerationRequiredFor: [] }, beats: boxingBeats };
  const flowBeats = [1, 3, 5].map((start, index) => ({ start, type: "note", hand: index % 2 === 0 ? "left" : "right", placement: index, requiresDirection: true, angleOffset: 0, direction: index }));
  const flowContentHash = `sha256:${hashJson({ beats: flowBeats, rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], notePalette: null })}`;
  const flowChart = { schemaId: "aerobeat.chart.flow.v5", schemaVersion: 5, recordVersion: 2, rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], chartId: `chart-flow-${lower}`, chartName: `Flow ${difficulty}`, mode: "flow", difficulty, notePalette: null, contentHash: flowContentHash, beats: flowBeats };
  const charts = [boxingChart, flowChart];
  const provenance = { sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"1".repeat(64)}`, sourceDifficultyPath: `${difficulty}.dat`, sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: difficultyHash };
  return {
    schemaId: "aerobeat.song-package.v6", schemaVersion: 6, packageVersion: "6.0.0", packageId: `package-sibling-${id}`, songId: "song-sibling", songName: "Sibling Song", notePalette: null,
    source: { provider: "community", sourceId: "sibling-map", sourceVersionHash: "sibling-version", difficulty, ...provenance, sourceHash, spawnTiming: structuredClone(spawnTiming), obstacleContract: "normalized_obstacle_v2" },
    song: { schemaId: "aerobeat.song.v1", schemaVersion: 1, recordVersion: 1, songId: "song-sibling", songName: "Sibling Song", durationSec: 10, audio: { filePath: "song.ogg", contentHash: `sha256:${audioHash}` }, timing: { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] } },
    charts,
    sets: charts.map((chart, index) => ({ schemaId: "aerobeat.set.v1", schemaVersion: 1, recordVersion: 1, setId: `set-${lower}-${index}`, setName: chart.chartName, songId: "song-sibling", chartId: chart.chartId })),
    recipeDefinitions: [], rulesetDefinitions: [],
    conversionTrace: { notePalette: null, spawnTiming: structuredClone(spawnTiming), boxing: [{ chartId: boxingChart.chartId, spawnTiming: structuredClone(spawnTiming) }], flow: [{ difficulty, events: [], obstacleContract: "normalized_obstacle_v2", rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], sourceHash, ...provenance, spawnTiming: structuredClone(spawnTiming), notePalette: null, contentHash: flowContentHash }] },
    presentationSuggestion: null
  };
}
