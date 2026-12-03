// @ts-check

// Source-only scheduling regression. Reuses the real successor fixture and the
// refusal cases from validate-content-runtime.js / validate-sibling-charts.js.
// Fake document/clock force the budget, but yields use actual native host timers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createAeroContentRuntime, validateRuntimePackage } from "../src/index.js";
import { canonicalJson } from "../src/runtime-data.js";

const fixture = JSON.parse(await readFile(new URL("../fixtures/flow-colliders-3c9d-successor-v1.json", import.meta.url), "utf8"));
const declaredPackageHash = fixture.expected.packageHash;

/** Temporarily emulate a document or document-free host without replacing task scheduling.
 * @param {boolean} browser
 * @param {(stats: {scheduled: number, completed: number}) => Promise<unknown>} run
 * @param {() => void} [firstYield]
 */
async function withHost(browser, run, firstYield = () => {}) {
  const saved = new Map(["document", "performance", "setTimeout"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const nativeSetTimeout = globalThis.setTimeout;
  const stats = { scheduled: 0, completed: 0 };
  let clock = 0;
  try {
    if (browser) Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: {} });
    else Reflect.deleteProperty(globalThis, "document");
    Object.defineProperty(globalThis, "performance", { configurable: true, writable: true, value: { now: () => { clock += 10; return clock; } } });
    Object.defineProperty(globalThis, "setTimeout", { configurable: true, writable: true, value: (callback, delay, ...args) => {
      stats.scheduled += 1;
      assert.equal(delay, 0, "validation scheduling must be a zero-delay host task");
      return nativeSetTimeout(() => {
        stats.completed += 1;
        if (stats.completed === 1) firstYield();
        callback(...args);
      }, delay);
    } });
    return await run(stats);
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

/** @param {Awaited<ReturnType<typeof validateRuntimePackage>>} result */
function identities(result) {
  return {
    packageHash: result.packageHash,
    semanticParityHash: result.semanticParityHash,
    variants: result.variants.map(({ variantId, mapHash, scoreIdentityHash }) => ({ variantId, mapHash, scoreIdentityHash }))
  };
}
/** @param {unknown} value */
function hashJson(value) { return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`; }
/** @param {string} code */
function hasCode(code) { return (error) => error?.code === code; }

const baseline = await withHost(false, async (stats) => {
  const result = await validateRuntimePackage(fixture.package, { declaredPackageHash });
  assert.equal(stats.scheduled, 0, "Node/worker document-free validation must not schedule host timers even over budget");
  assert.equal(stats.completed, 0);
  return result;
});
assert.equal(`sha256:${baseline.packageHash.value}`, fixture.expected.packageHash);
assert.equal(`sha256:${baseline.semanticParityHash.value}`, fixture.expected.semanticParityHash);
let browserYields = 0;
await withHost(true, async (stats) => {
  const result = await validateRuntimePackage(fixture.package, { declaredPackageHash });
  assert.ok(stats.completed > 0, "browser validation must actually execute a host timer callback");
  assert.equal(stats.completed, stats.scheduled);
  browserYields = stats.completed;
  assert.deepEqual(identities(result), identities(baseline), "yielding must preserve every package/parity/map/scoring identity");
  assert.deepEqual(result.package, baseline.package, "yielding must preserve exact admitted package data");
});

const mutable = structuredClone(fixture.package);
let mutated = false;
await withHost(true, async (stats) => {
  const result = await validateRuntimePackage(mutable, { declaredPackageHash });
  assert.ok(mutated && stats.completed > 0, "source mutation must run during a genuine first host yield");
  assert.notEqual(mutable.songName, fixture.package.songName);
  assert.deepEqual(identities(result), identities(baseline));
  assert.deepEqual(result.package, baseline.package, "all caller data must be snapshotted before yielding");
  assert.equal(Object.isFrozen(result.package), true);
  assert.equal(Object.isFrozen(result.package.charts[0].beats[0]), true);
}, () => {
  mutated = true;
  mutable.songName = "changed during yield";
  mutable.source.sourceId = "changed-source";
  mutable.song.timing.tempoSegments[0].bpm = 1;
  mutable.charts[0].beats[0].start += 100;
  mutable.charts.length = 0;
});

// Admission rules must reject independently of whether the caller has a document.
for (const browser of [false, true]) {
  await withHost(browser, async () => {
    await assert.rejects(() => validateRuntimePackage(fixture.package, { declaredPackageHash: `sha256:${"0".repeat(64)}` }), hasCode("package_hash_mismatch"));
    const badChart = structuredClone(fixture.package);
    badChart.charts.find((chart) => chart.mode === "flow").contentHash = `sha256:${"0".repeat(64)}`;
    await assert.rejects(() => validateRuntimePackage(badChart, { declaredPackageHash: hashJson(badChart) }), hasCode("flow_content_hash_mismatch"));
    const privateEvidence = structuredClone(fixture.package);
    privateEvidence.presentationSuggestion = { frameId: "private-frame" };
    await assert.rejects(() => validateRuntimePackage(privateEvidence, { declaredPackageHash: hashJson(privateEvidence) }), hasCode("private_evidence_forbidden"));
  });
}

// Derive a second difficulty from the already-valid successor, preserving chart
// contents. As in validate-sibling-charts.js, source/timing/audio mismatches must
// refuse the entire held sibling set, not leave an earlier successful set live.
const audio = new TextEncoder().encode("cooperative-sibling-audio");
const audioHash = `sha256:${createHash("sha256").update(audio).digest("hex")}`;
const easy = structuredClone(fixture.package);
easy.song.audio = { filePath: "song.ogg", contentHash: audioHash };
const normal = structuredClone(easy);
normal.packageId += "-normal";
normal.source.difficulty = "Normal";
for (const chart of normal.charts) chart.difficulty = "Normal";
for (const trace of normal.conversionTrace.flow) trace.difficulty = "Normal";
for (const browser of [false, true]) {
  await withHost(browser, async () => {
    const runtime = createAeroContentRuntime();
    try {
      await runtime.loadPackage({ package: easy, packageHash: hashJson(easy), assets: [{ path: "song.ogg", bytes: audio }] });
      assert.equal(runtime.getSnapshot().state, "ready");
      assert.equal((await runtime.loadSiblingPackages([easy, normal])).charts.length, 2);
      for (const [mutate, code] of [
        [(value) => { value.song.timing.anchorMs = 25; }, "sibling_timing_mismatch"],
        [(value) => { value.source.sourceId = "another-map"; }, "sibling_song_mismatch"],
        [(value) => { value.song.audio.contentHash = `sha256:${"7".repeat(64)}`; }, "sibling_song_mismatch"]
      ]) {
        await runtime.loadSiblingPackages([easy, normal]);
        const tampered = structuredClone(normal);
        mutate(tampered);
        await assert.rejects(() => runtime.loadSiblingPackages([easy, tampered]), hasCode(code));
        assert.equal(runtime.getSnapshot().siblingCharts, null, "refused siblings must clear the held set");
      }
      await assert.rejects(() => runtime.loadSiblingPackages([{ package: easy, packageHash: `sha256:${"0".repeat(64)}` }]), hasCode("package_hash_mismatch"));
      assert.equal(runtime.getSnapshot().siblingCharts, null);
    } finally { runtime.destroy(); }
  });
}

// Cancellation during a newly introduced host gap must not publish held siblings
// into a destroyed generation. getSnapshot() remains readable after destroy();
// methods requiring readiness/subscription must not be called on that runtime.
const interrupted = createAeroContentRuntime();
try {
  await interrupted.loadPackage({ package: easy, packageHash: hashJson(easy), assets: [{ path: "song.ogg", bytes: audio }] });
  await interrupted.loadSiblingPackages([easy, normal]);
  const readySnapshot = interrupted.getSnapshot();
  assert.equal(readySnapshot.state, "ready");
  assert.equal(readySnapshot.siblingCharts.charts.length, 2);
  let destroyedSnapshot;
  await withHost(true, async (stats) => {
    await assert.rejects(() => interrupted.loadSiblingPackages([easy, normal]), hasCode("operation_aborted"));
    assert.ok(stats.completed > 0, "destroy must occur inside an executed host timer callback");
    assert.ok(destroyedSnapshot, "first host yield must have destroyed the runtime");
    assert.equal(interrupted.getSnapshot(), destroyedSnapshot, "aborted sibling validation must not publish over the destroyed snapshot");
    assert.equal(destroyedSnapshot.state, "destroyed");
    assert.equal(destroyedSnapshot.siblingCharts, null, "destroy clears even the previously held sibling set");
    assert.equal(destroyedSnapshot.packageId, null);
    assert.equal(destroyedSnapshot.variants.length, 0);
    assert.ok(destroyedSnapshot.generation > readySnapshot.generation);
  }, () => {
    interrupted.destroy();
    destroyedSnapshot = interrupted.getSnapshot();
  });
} finally { interrupted.destroy(); }

console.log(`Cooperative package validation checks passed (${browserYields} real host yields; exact identities, immutable input, integrity/privacy and sibling refusals, destroy-during-yield cancellation; Node validation uses zero timers).`);
