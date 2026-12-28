// @ts-check
// Real production-worker transport through the public runtime. Source-only SDK
// evidence: these synthetic assets are not browser, CSP or physical acceptance.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { canonicalJson, prefixedSha256, convertDifficulty, deriveBeatSaberSpawnTiming, exportConvertedPackages } from "@aerobeat/web-content-authoring";
import { createAeroContentRuntime } from "../src/index.js";
import { cloneFrozenData, cloneFrozenDataSteps, createValidationScheduler } from "../src/runtime-data.js";
import { createPreparedGraphReceiver, createPreparationWorkClock, sendPreparedGraph } from "../src/content-preparation-wire.js";

const audio = new TextEncoder().encode("worker preparation synthetic audio");
const hash = bytes => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const source = { colorNotes: [2, 4, 14, 54].map((start, sourceIndex) => ({ cell: 11, hand: "left", start, sourceIndex, direction: 2, angleOffset: 0 })), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const converterOptions = { songToken: "worker-preparation", songName: "Worker preparation fixture", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 0), sourceProvider: "synthetic", sourceId: "worker-preparation", sourceVersionHash: "0".repeat(40), sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"0".repeat(64)}`, sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: `sha256:${"0".repeat(64)}`, notePalette: null, audioPath: "song.ogg", audioContentHash: hash(audio) };
const converted = await Promise.all(["Easy", "Normal"].map(difficulty => convertDifficulty(source, { ...converterOptions, difficulty, sourceDifficultyPath: `${difficulty}.dat` })));
const wrappers = converted.map(result => ({ package: result.package, assets: [{ path: "song.ogg", bytes: audio.slice(), hash: hash(audio) }] }));
const musicalVariants = {
  schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs: 28_000,
  policy: { cueLeadMs: 500, recoveryMs: 500, maximumShiftMs: 2_000, minimumSpacingMs: 8_000, beatStep: 0.25 },
  lateJudgementMs: 1_000, activityIntervalsMs: [],
  chartBindings: await Promise.all(wrappers.map(async wrapper => ({ packageId: wrapper.package.packageId, packageHash: await prefixedSha256(canonicalJson(wrapper.package)), chartIds: wrapper.package.charts.map(chart => chart.chartId).sort() }))),
  plans: [{ variant: "mixed", initialState: { mode: "flow" }, transitions: [{ id: "mixed:drop:worker-drop", sourceCandidateId: "worker-drop", sourceCandidateKind: "drop", cueTimeMs: 9_500, cutTimeMs: 10_000, authoredBeat: 20, state: { mode: "boxing" } }] }]
};
for (const wrapper of wrappers) wrapper.musicalVariants = musicalVariants;
const easyId = wrappers[0].package.packageId;
const normalId = wrappers[1].package.packageId;
const liveRuntimes = new Set();
const adapters = [];
let checks = 0;

// Only shim the browser transport. All parsing, validation, hashing, asset and
// musical binding work is imported from the actual production worker module.
function workerAdapter(control = {}) {
  const workerUrl = new URL("../src/content-preparation-worker.js", import.meta.url).href;
  const bootstrap = `const { parentPort } = require('node:worker_threads');
    globalThis.self = globalThis;
    let exercisedPendingClock = false;
    self.postMessage = (message, transfer) => {
      parentPort.postMessage(message, transfer);
      if (${JSON.stringify(Boolean(control.exercisePendingClock))} && !exercisedPendingClock && message.kind === 'result-chunk') {
        exercisedPendingClock = true;
        // Deliberate active transport-shim work with the first ACK held. This
        // is a clock invariant test, never a performance measurement.
        const until = performance.now() + 40;
        while (performance.now() < until) {}
      }
    };
    self.addEventListener = (type, listener) => { if (type === 'message') self.onmessage = listener; };
    const waiting = [];
    parentPort.on('message', data => { if (self.onmessage) self.onmessage({ data }); else waiting.push(data); });
    import(${JSON.stringify(workerUrl)}).then(() => { for (const data of waiting) self.onmessage({ data }); });`;
  const node = new Worker(bootstrap, { eval: true });
  const listeners = new Map();
  // Observe the actual streamed wire with the production incremental receiver,
  // not a second test codec. Raw messages remain untouched in received.
  const diagnosticController = new AbortController();
  const diagnosticReceiver = createPreparedGraphReceiver(diagnosticController.signal);
  let reconstruction = Promise.resolve(), chunkCount = 0;
  const adapter = {
    sent: [], received: [], results: [], held: [], pendingChunkIds: [], terminated: false, onmessage: null, onerror: null,
    postMessage(message, transfer) {
      control.beforePost?.(message);
      if (message.kind === "result-chunk-result") assert.equal(message.id, this.pendingChunkIds.shift(), "actual Main ACKs whole parts in FIFO order");
      this.sent.push(message); node.postMessage(message, transfer);
    },
    addEventListener(type, listener) { const set = listeners.get(type) ?? new Set(); set.add(listener); listeners.set(type, set); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    terminate() { this.terminated = true; diagnosticController.abort(); return node.terminate(); },
    deliver(type, event) {
      const dispatch = () => { this[`on${type}`]?.(event); for (const listener of listeners.get(type) ?? []) listener(event); };
      if (type === "message" && event.data?.kind === "result-chunk") {
        reconstruction = reconstruction.then(() => diagnosticReceiver.accept(event.data.operations)).catch(error => {
          if (!this.terminated) this.deliver("error", { error, message: error.message, preventDefault() {} });
        });
      }
      if (type === "message" && event.data?.kind === "result" && event.data.ok) {
        void reconstruction.then(() => {
          if (!this.terminated) this.results.push({ ...event.data, result: diagnosticReceiver.finish(event.data.root) });
          dispatch();
        }).catch(error => { if (!this.terminated) this.deliver("error", { error, message: error.message, preventDefault() {} }); });
      } else dispatch();
    },
    flush() { for (const event of this.held.splice(0)) this.deliver("message", event); }
  };
  node.on("message", data => {
    adapter.received.push(data);
    if (data?.kind === "result-chunk" && adapter.firstChunkAt === undefined) adapter.firstChunkAt = performance.now();
    if (data?.kind === "result" && data.ok) adapter.finalResultAt = performance.now();
    const event = { data };
    if (data?.kind === "result-chunk") {
      chunkCount++;
      adapter.pendingChunkIds.push(data.id);
      assert.ok(adapter.pendingChunkIds.length <= 2, "actual Worker never exceeds TWO unacknowledged result parts");
    }
    if (data?.kind === "result" && data.ok) assert.equal(adapter.pendingChunkIds.length, 0, "actual Worker drains every ACK before terminal root");
    if ((control.hold && data?.kind === "result") || (data?.kind === "result-chunk" && control.holdChunk && chunkCount >= control.holdChunk)) {
      adapter.held.push(event); control.arrived?.(chunkCount);
    } else adapter.deliver("message", event);
    if (data?.kind === "result-chunk") control.onChunk?.(chunkCount);
  });
  node.on("error", error => adapter.deliver("error", { error, message: error.message, preventDefault() {} }));
  adapters.push(adapter);
  return adapter;
}
function runtime(options = {}, control = {}) {
  const instance = createAeroContentRuntime({ preparationWorkerFactory: () => workerAdapter(control), ...options });
  liveRuntimes.add(instance);
  return instance;
}
const count = () => adapters.reduce((total, adapter) => total + adapter.sent.filter(message => message.kind === "prepare").length, 0);
const copy = value => structuredClone(value);
const json = value => JSON.parse(JSON.stringify(value));
function frozen(value) {
  if (!value || typeof value !== "object") return;
  assert.ok(Object.isFrozen(value), "public snapshot nested records are frozen");
  for (const child of Object.values(value)) frozen(child);
}
async function rejects(action, code) {
  await assert.rejects(async () => action(), error => code ? error.code === code : error instanceof Error);
  checks++;
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
async function bounded(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("worker regression did not settle within 10 seconds")), 10_000); })]); }
  finally { clearTimeout(timer); }
}

try {
  {
  // Production pump mechanics, not a speed benchmark. Two credits, then wait
  // for the oldest whole-part ACK; terminal root must drain the last credit too.
  const acks = [], two = deferred(), three = deferred();
  let finished = false;
  const root = sendPreparedGraph(Array.from({ length: 8500 }, (_, index) => index), operations => {
    assert.ok(operations.length <= 4096);
    const ack = deferred(); acks.push(ack);
    if (acks.length === 2) two.resolve();
    if (acks.length === 3) three.resolve();
    return ack.promise;
  });
  void root.then(() => { finished = true; });
  await bounded(two.promise);
  assert.equal(acks.length, 2, "producer uses both credits before awaiting the first ACK");
  assert.equal(finished, false);
  acks[0].resolve(); await bounded(three.promise);
  assert.equal(acks.length, 3);
  acks[1].resolve(); await Promise.resolve();
  assert.equal(finished, false, "last unaccepted part prevents final root publication");
  acks[2].resolve(); assert.deepEqual(await bounded(root), [true, 0]);
  checks++;

  // Small single-use objects travel whole; shared objects, buffers and odd keys survive exactly.
  {
    const shared = { cell: 3, tags: ["a", "b"] }, bytes = new Uint8Array([1, 2, 3, 4]);
    const graph = { beats: Array.from({ length: 300 }, (_, start) => ({ start, zero: -0, at: { lane: start % 4 } })), left: shared, right: [shared],
      text: { note: "y".repeat(4090), more: "z".repeat(50) }, filler: Array.from({ length: 9000 }, (_, index) => index), late: { shared, view: bytes.subarray(1, 3) },
      view: bytes.subarray(1, 3), all: bytes, long: "x".repeat(9000), odd: JSON.parse('{"__proto__":{"kept":true}}'), empty: {}, none: [], gone: undefined };
    const receiver = createPreparedGraphReceiver(new AbortController().signal);
    let sent = 0, parts = 0;
    const reference = await sendPreparedGraph(graph, async (operations, transfers) => {
      sent += operations.length; parts++;
      for (const operation of operations) for (const item of operation) if (Array.isArray(item) && item[1] !== null && typeof item[1] === "object") assert.ok(JSON.stringify(item[1]).length < 4096, "long text never travels inside a whole object");
      await receiver.accept(structuredClone(operations, { transfer: transfers })); });
    const copy = receiver.finish(structuredClone(reference));
    assert.ok(parts > 2, "shared uses are in different messages");
    assert.equal(copy.late.shared, copy.left, "a shared object stays one object across messages");
    assert.equal(copy.late.view.buffer, copy.all.buffer);
    assert.deepEqual(copy.text, graph.text);
    assert.ok(sent < 9500, `beats are not split into properties (${sent} operations)`);
    assert.equal(copy.left, copy.right[0], "a shared object stays one object");
    assert.equal(copy.view.buffer, copy.all.buffer);
    assert.deepEqual([...copy.view], [2, 3]);
    assert.ok(Object.hasOwn(copy.odd, "__proto__") && Object.getPrototypeOf(copy.odd) === Object.prototype);
    assert.ok(Object.is(copy.beats[7].zero, -0));
    assert.ok(Object.hasOwn(copy, "gone"));
    assert.deepEqual([copy.beats, copy.left, copy.long, copy.empty, copy.none], [graph.beats, graph.left, graph.long, graph.empty, graph.none]);
    checks++;
  }

  // The actual Worker uses this clock around explicit waits only. A still
  // pending ACK does not erase active packing or defer the next32ms permission.
  let time = 0;
  const clock = createPreparationWorkClock(() => time), ack = deferred();
  time = 33; assert.equal(clock.now(), 33, "packing counts while an ACK is outstanding");
  const blocked = clock.wait(ack.promise);
  time = 133; assert.equal(clock.now(), 33, "credit-exhausted time is excluded");
  ack.resolve(); await blocked;
  time = 134; assert.equal(clock.now(), 34, "active packing resumes after blocked wait");
  const left = deferred(), right = deferred();
  const both = [clock.wait(left.promise), clock.wait(right.promise)];
  time = 144; left.resolve(); await both[0];
  time = 154; right.resolve(); await both[1];
  assert.equal(clock.now(), 34, "overlapping host waits count once, not twice");
  time = 155; assert.equal(clock.now(), 35);
  const rejected = clock.wait(Promise.reject(new Error("host refusal")));
  time = 165; await assert.rejects(rejected, /host refusal/);
  time = 166; assert.equal(clock.now(), 36, "rejected waits restore the active clock too");
  checks++;
  }
  {
  // Atomic and scheduled capture share exactly the same descriptor/limit rules.
  const shared = { finite: -0, text: "plain" };
  const captureInput = { left: shared, right: shared, array: [null, true, 3] };
  const captured = cloneFrozenData(captureInput);
  assert.deepEqual(captured, await createValidationScheduler().run(cloneFrozenDataSteps(captureInput)));
  assert.notEqual(captured.left, captured.right, "repeated aliases are copied, not mistaken for cycles");
  frozen(captured);
  let getterCalls = 0;
  const accessor = {}; Object.defineProperty(accessor, "bad", { enumerable: true, get() { getterCalls++; return 1; } });
  const hidden = {}; Object.defineProperty(hidden, "hidden", { value: 1 });
  const cycle = {}; cycle.self = cycle;
  const cases = [[accessor, {}, "data_record_invalid"], [hidden, {}, "data_record_invalid"],
    [Object.create({ inherited: true }), {}, "data_record_invalid"], [new Array(2), {}, "data_array_invalid"],
    [Object.assign([], { extra: 1 }), {}, "data_array_invalid"], [cycle, {}, "data_cycle"],
    [{ value: Infinity }, {}, "number_invalid"], [undefined, {}, "data_type_invalid"],
    [{ x: 1 }, { maximumItems: 1 }, "data_too_large"], [{ x: {} }, { maximumDepth: 0 }, "data_too_deep"],
    ["long", { maximumStringLength: 2 }, "string_too_large"]];
  for (const [value, limits, code] of cases) {
    assert.throws(() => cloneFrozenData(value, limits), error => error.code === code);
    await assert.rejects(createValidationScheduler().run(cloneFrozenDataSteps(value, limits)), error => error.code === code);
  }
  assert.equal(getterCalls, 0); checks++;

  // Each plain-record descriptor is captured once, never read as a property.
  // Both traversal modes still count primitive values and reject unsafe shapes.
  const descriptorReads = new Map();
  const observedRecord = new Proxy({ zero: -0, finite: 4, text: "data", child: { boolean: true } }, {
    get() { throw new Error("capture must not invoke property reads"); },
    getOwnPropertyDescriptor(target, key) {
      descriptorReads.set(key, (descriptorReads.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  for (const scheduled of [false, true]) {
    descriptorReads.clear();
    const result = scheduled ? await createValidationScheduler().run(cloneFrozenDataSteps(observedRecord)) : cloneFrozenData(observedRecord);
    assert.equal(Object.is(result.zero, -0), false);
    assert.equal(result.child.boolean, true); frozen(result);
    assert.deepEqual([...descriptorReads.values()], [1, 1, 1, 1], "no second descriptor enumeration/read pass");
  }
  const arrayAccessor = [];
  Object.defineProperty(arrayAccessor, "0", { enumerable: true, get() { getterCalls++; return 1; } });
  const symbolRecord = { [Symbol("hidden")]: 1 };
  const symbolArray = []; symbolArray[Symbol("hidden")] = 1;
  const customArray = []; Object.setPrototypeOf(customArray, null);
  const errorOrder = { cycle }; Object.defineProperty(errorOrder, "bad", { enumerable: true, get() { getterCalls++; return 1; } });
  for (const [value, limits, code] of [
    [symbolRecord, {}, "data_record_invalid"], [symbolArray, {}, "data_array_invalid"],
    [customArray, {}, "data_array_invalid"], [arrayAccessor, {}, "data_array_invalid"],
    [errorOrder, {}, "data_record_invalid"], // Reject whole-record accessor before descending into cycle.
    [[1, 2, 3], { maximumItems: 3 }, "data_too_large"],
    [{ scalar: 1 }, { maximumDepth: 0 }, "data_too_deep"],
    [["long"], { maximumStringLength: 2 }, "string_too_large"],
    [[undefined], {}, "data_type_invalid"], [[NaN], {}, "number_invalid"]
  ]) {
    assert.throws(() => cloneFrozenData(value, limits), error => error.code === code);
    await assert.rejects(createValidationScheduler().run(cloneFrozenDataSteps(value, limits)), error => error.code === code);
  }
  const protoKey = JSON.parse('{"__proto__":{"retained":true},"constructor":1}');
  const protoCopy = cloneFrozenData(protoKey);
  assert.equal(Object.getPrototypeOf(protoCopy), null);
  assert.equal(protoCopy.__proto__.retained, true);
  assert.equal(protoCopy.constructor, 1);
  assert.equal(getterCalls, 0); checks++;

  // Genuine queued host task must run after atomic snapshot but before the next
  // native worker clone. No fake clock, timer threshold or replacement worker.
  const largeSource = { ...source, colorNotes: Array.from({ length: 512 }, (_, sourceIndex) => ({ cell: 11, hand: "left", start: 2 + sourceIndex * 4, sourceIndex, direction: 2, angleOffset: 0 })) };
  const large = await Promise.all(["Easy", "Normal", "Hard", "Expert", "ExpertPlus"].map(async difficulty => {
    const result = await convertDifficulty(largeSource, { ...converterOptions, difficulty, sourceDifficultyPath: `${difficulty}.dat` });
    return { package: copy(result.package), assets: [{ path: "song.ogg", bytes: audio, hash: hash(audio) }] };
  }));
  const channel = new MessageChannel(); let hostTurn = false;
  channel.port1.onmessage = () => { hostTurn = true; channel.port1.close(); channel.port2.close(); };
  channel.port2.postMessage(null);
  const interleaved = runtime({}, { beforePost(message) {
    if (message.kind === "prepare") assert.equal(hostTurn, true, "host task must interleave before family worker handoff");
  } });
  try {
    const originalName = large[0].package.song.songName;
    const familyPending = interleaved.preparePackageFamily(large);
    large[0].package.song.songName = "mutated immediately after prepare returned";
    const familyHandle = await bounded(familyPending);
    await interleaved.loadPreparedPackage(familyHandle, large[0].package.packageId);
    assert.equal(interleaved.getSnapshot().song.songName, originalName, "snapshot still finishes before the first await");
    assert.deepEqual(await interleaved.readAsset("song.ogg"), audio);
    assert.ok(audio.byteLength > 0, "handoff must not transfer caller audio");
    interleaved.releasePreparedPackageFamily(familyHandle);
    checks++;
  } finally { channel.port1.close(); channel.port2.close(); }

  // R10: the normal five-member/512-note result crosses bounded flat chunks,
  // then the actual incremental receiver restores owned aliases and semantics.
  large[0].package.song.songName = wrappers[0].package.song.songName;
  const largeAnnotations = { ...copy(musicalVariants), durationMs: large[0].package.song.durationSec * 1000,
    chartBindings: await Promise.all(large.map(async wrapper => ({ packageId: wrapper.package.packageId,
      packageHash: await prefixedSha256(canonicalJson(wrapper.package)), chartIds: wrapper.package.charts.map(chart => chart.chartId).sort() }))) };
  largeAnnotations.chartBindings.sort((left, right) => left.packageId < right.packageId ? -1 : left.packageId > right.packageId ? 1 : 0);
  for (const wrapper of large) wrapper.musicalVariants = largeAnnotations;
  const start = adapters.length;
  const streamed = runtime();
  const preparationAt = performance.now();
  const streamFamily = await bounded(streamed.preparePackageFamily(large));
  const preparationMs = performance.now() - preparationAt;
  const transport = adapters[start];
  const chunks = transport.received.filter(message => message.kind === "result-chunk");
  assert.ok(chunks.length > 1, "large normal preparation uses multiple bounded parts");
  for (const chunk of chunks) {
    assert.ok(chunk.operations.length > 0 && chunk.operations.length <= 4096, "bounded flat operation count");
    // Small whole objects count every value and character they carry.
    let values = 0, characters = 0;
    const measure = value => {
      let own = 1;
      if (typeof value === "string") characters += value.length;
      else if (value !== null && typeof value === "object" && !(value instanceof ArrayBuffer)) for (const [key, child] of Object.entries(value)) { if (!Array.isArray(value)) characters += key.length; own += measure(child); }
      return own;
    };
    for (const operation of chunk.operations) {
      values += 1;
      for (const value of operation) {
        const reference = Array.isArray(value);
        if (reference) assert.ok(value.length === 2 && typeof value[0] === "boolean", "wire items are primitives, buffers or references");
        else assert.ok(value === null || typeof value !== "object" || value instanceof ArrayBuffer, "wire items are primitives, buffers or references");
        const inner = reference ? value[1] : value;
        if (inner !== null && typeof inner === "object" && !(inner instanceof ArrayBuffer)) {
          const size = measure(inner); values += size;
          assert.ok(size <= 64, "only small objects travel whole, never package graphs");
        } else if (typeof inner === "string") characters += inner.length;
      }
    }
    assert.ok(values <= 4096, "bounded values per part");
    assert.ok(characters <= 64 * 1024, "bounded UTF-16 metadata; audio backing stores transfer separately");
    assert.ok(transport.sent.some(message => message.kind === "result-chunk-result" && message.id === chunk.id && message.ok));
  }
  const final = transport.received.find(message => message.kind === "result" && message.ok);
  assert.ok(final);
  assert.deepEqual(Object.keys(final).sort(), ["kind", "ok", "root"], "terminal success carries only a root reference, never the full graph");
  assert.equal(final.root.length, 2);
  assert.equal(final.root[0], true);
  assert.equal(typeof final.root[1], "number");
  const records = transport.results[0].result;
  for (const record of records) {
    assert.equal(record.assets[0].bytes, records[0].assets[0].bytes, "one shared transferred audio view across every member");
    assert.equal(record.assets[0].bytes.buffer, records[0].assets[0].bytes.buffer);
    assert.equal(record.packageResult.song, record.packageResult.package.song, "song graph alias survives cross-batch references");
    for (const variant of record.packageResult.variants) assert.equal(variant.chart, record.packageResult.package.charts.find(chart => chart.chartId === variant.chartId));
    assert.equal(record.packageResult.nearHandExemptionFlags.length, record.packageResult.variants.length, "private choreography occurrence flags remain present");
  }
  assert.notEqual(records[0].assets[0].bytes.buffer, audio.buffer);
  assert.deepEqual(records[0].assets[0].bytes, audio);
  const inlineOwner = runtime({ preparationWorkerFactory: undefined });
  const inlineFamily = await bounded(inlineOwner.preparePackageFamily(large));
  const reuseCount = count();
  for (const wrapper of large) {
    const id = wrapper.package.packageId;
    assert.deepEqual(json(await streamed.loadPreparedPackage(streamFamily, id)), json(await inlineOwner.loadPreparedPackage(inlineFamily, id)));
    assert.deepEqual(json(streamed.getMusicalVariants()), largeAnnotations);
    frozen(streamed.getMusicalVariants());
    assert.deepEqual(await streamed.readAsset("song.ogg"), audio);
    await streamed.loadSiblingPackages(streamFamily); await inlineOwner.loadSiblingPackages(inlineFamily);
    assert.deepEqual(json(streamed.getSnapshot().siblingCharts), json(inlineOwner.getSnapshot().siblingCharts));
  }
  assert.equal(count(), reuseCount);
  streamed.releasePreparedPackageFamily(streamFamily); inlineOwner.releasePreparedPackageFamily(inlineFamily);
  const refused = promise => assert.rejects(() => bounded(promise), error => error.code === "operation_aborted");
  const arrived = deferred(); const heldControl = { holdChunk: 1, exercisePendingClock: true, arrived: count => { if (count === 2) arrived.resolve(); } };
  const midstream = runtime({ beforeContentWork: () => {} }, heldControl); const abort = new AbortController();
  const pending = midstream.preparePackageFamily(large, { signal: abort.signal });
  const rejection = refused(pending);
  await bounded(arrived.promise);
  const heldAdapter = adapters.at(-1);
  assert.equal(heldAdapter.received.filter(message => message.kind === "result-chunk").length, 2, "both credits fill while the first ACK is held");
  assert.equal(heldAdapter.sent.some(message => message.kind === "result-chunk-result"), false, "neither held part has been accepted");
  const firstPart = heldAdapter.received.findIndex(message => message.kind === "result-chunk");
  assert.ok(heldAdapter.received.slice(firstPart + 1, -1).some(message => message.kind === "checkpoint"),
    "actual Worker must request32ms permission after active work with first result ACK outstanding");
  assert.equal(heldAdapter.received.some(message => message.kind === "result" && message.ok), false);
  abort.abort(); await rejection;
  heldControl.holdChunk = 0; heldAdapter.flush();
  assert.equal(midstream.getSnapshot().state, "idle", "late held raw parts cannot publish a family after cancellation");
  const gate = deferred(); const entered = deferred(); const twoArrived = deferred(); const gateStart = adapters.length;
  let mainSignal, receiverGateCalls = 0;
  const gated = runtime({ beforeContentWork: signal => {
    // Encoded/atomic capture may have an earlier controller. The last hook
    // before the real Worker factory runs belongs to preparation itself.
    if (adapters.length === gateStart) mainSignal = signal;
    // Worker permission RPCs use child signals. Hold only actual Main decoding,
    // so both real parts can arrive without conflating two different XR gates.
    if (signal === mainSignal && adapters.slice(gateStart).some(adapter => adapter.received.some(message => message.kind === "result-chunk"))) {
      receiverGateCalls++; entered.resolve(); return gate.promise;
    }
  } }, { onChunk: count => { if (count === 2) twoArrived.resolve(); } });
  const gateAbort = new AbortController();
  const gatePending = gated.preparePackageFamily(large, { signal: gateAbort.signal });
  const gateRejection = refused(gatePending);
  try {
    await bounded(entered.promise); await bounded(twoArrived.promise);
    const gateAdapter = adapters[gateStart];
    assert.equal(receiverGateCalls, 1, "one FIFO consumer: second actual part must not enter its gate while first is held");
    assert.equal(gateAdapter.pendingChunkIds.length, 2);
    assert.equal(gateAdapter.sent.some(message => message.kind === "result-chunk-result"), false, "actual receiver gate holds first chunk acknowledgement");
    gateAbort.abort(); await gateRejection;
  } finally { gate.resolve(); }
  assert.equal(gated.getSnapshot().state, "idle", "held main reconstruction cancels before gate release");
  console.log(`Streamed five-member512-note family: ${chunks.length} bounded chunks (caps4096 operations/65536 UTF-16 metadata characters); no timing acceptance claimed.`);
  console.log(`Source fixture diagnostic: prepare=${preparationMs.toFixed(3)}ms first-chunk-to-terminal=${(transport.finalResultAt - transport.firstChunkAt).toFixed(3)}ms. Includes normal validation, transport and concurrent production diagnostic reconstruction; NOT Quest evidence or a timing gate.`);
  checks++;
  }

  // Normal worker and inline loads must have exactly the same public content.
  const inline = runtime({ preparationWorkerFactory: undefined });
  const expected = await inline.loadPackage(copy(wrappers[0]));
  const direct = runtime();
  const input = copy(wrappers[0]);
  const bytesBefore = input.assets[0].bytes.slice();
  const before = count();
  const actual = await bounded(direct.loadPackage(input));
  assert.ok(count() > before, "normal loadPackage uses the injected real worker");
  assert.deepEqual(json(actual), json(expected));
  assert.deepEqual(input.assets[0].bytes, bytesBefore, "caller asset buffer was not detached");
  frozen(actual);
  assert.deepEqual(json(direct.getMusicalVariants()), musicalVariants);
  frozen(direct.getMusicalVariants());
  assert.throws(() => { actual.resolvedEvents[0].authoredBeat.hand = "right"; }, TypeError);
  const read = await direct.readAsset("song.ogg");
  assert.deepEqual(read, audio);
  read.fill(0);
  input.assets[0].bytes.fill(0);
  input.package.song.title = "caller mutation";
  assert.deepEqual(await direct.readAsset("song.ogg"), audio, "read and caller byte aliases cannot mutate owned audio");
  checks++;

  const familyRuntime = runtime();
  const familyInputs = copy(wrappers);
  const familyBefore = count();
  const family = await bounded(familyRuntime.preparePackageFamily(familyInputs));
  assert.equal(count() - familyBefore, 1, "one family batch, not one worker validation message per member");
  const familyCount = count();
  familyInputs[0].assets[0].bytes.fill(0);
  familyInputs[0].package.charts[0].beats[0].start = 999;
  familyInputs[0].musicalVariants.plans[0].transitions[0].cutTimeMs = 1;
  const first = await familyRuntime.loadPreparedPackage(family, easyId);
  assert.equal(first.packageId, easyId);
  assert.deepEqual(json(familyRuntime.getMusicalVariants()), musicalVariants);
  frozen(familyRuntime.getMusicalVariants());
  assert.deepEqual(await familyRuntime.readAsset("song.ogg"), audio);
  assert.deepEqual(json(first.resolvedEvents), json(expected.resolvedEvents));
  const flow = first.variants.find(variant => variant.mode === "flow");
  assert.ok(flow);
  const camera = await familyRuntime.selectVariant(flow.variantId, { inputKind: "camera", modifierIds: ["one_handed_left"] });
  assert.ok(familyRuntime.getSnapshot().resolvedEvents.every(event => event.authoredBeat.hand === "left"), "restored worker variants retain timing/accessibility context");
  await familyRuntime.selectVariant(flow.variantId, { inputKind: "camera" });
  assert.equal(familyRuntime.getSnapshot().resolvedEvents.find(event => event.authoredBeat.start === 2).authoredBeat.hand, "right", "camera near-hand context survives worker reconstruction");
  await familyRuntime.loadSiblingPackages(family);
  assert.equal((await familyRuntime.getSiblingChartEvents("Normal")).resolvedEvents.find(event => event.authoredBeat.start === 2).authoredBeat.hand, "right");
  familyRuntime.setPlaybackState({ state: "paused", positionMs: 1000, judgedEventIds: [String(first.resolvedEvents[0].eventId)] });
  const repeated = await familyRuntime.loadPreparedPackage(family, easyId);
  assert.equal(repeated.playback.state, "idle");
  assert.equal(repeated.playback.positionMs, 0);
  assert.deepEqual(repeated.playback.judgedEventIds, []);
  assert.equal(repeated.siblingCharts, null);
  assert.equal(repeated.selectedVariant.variantId, first.selectedVariant.variantId);
  assert.deepEqual(json(repeated.variants), json(first.variants));
  assert.deepEqual(json(repeated.resolvedEvents), json(first.resolvedEvents), "fresh activation resets modifiers and input context");
  await familyRuntime.loadPreparedPackage(family, normalId);
  await familyRuntime.loadSiblingPackages(family);
  assert.equal(count(), familyCount, "activation and sibling reuse never send another validation request");
  frozen(familyRuntime.getSnapshot());
  assert.ok(camera.variantId);
  checks++;

  // Encoded family v1: immutable text reaches the actual normal worker, then
  // uses the same validators and owned-handle lifecycle as the object API.
  {
    const encodedWrappers = wrappers.map((wrapper, index) => ({ package: copy(wrapper.package),
      packageHash: musicalVariants.chartBindings[index].packageHash, musicalVariants: copy(musicalVariants) }));
    const originalText = JSON.stringify(encodedWrappers);
    const sharedAssets = [{ path: "song.ogg", bytes: audio.slice(), hash: hash(audio) }];
    const baseUrl = "https://encoded-family.invalid/";
    let capturedMessages = 0;
    const adapterStart = adapters.length;
    const encodedOwner = runtime({}, { beforePost(message) {
      if (message.kind !== "prepare") return;
      capturedMessages++;
      assert.equal(message.operation, "encoded-family");
      assert.equal(message.payload.jsonText, originalText, "post receives the exact original primitive string");
      assert.deepEqual(Object.keys(message.payload).sort(), ["assets", "baseUrl", "jsonText"]);
      assert.equal(message.payload.baseUrl, baseUrl);
      assert.equal(typeof message.payload.jsonText, "string");
      assert.equal(Object.hasOwn(message.payload, "package"), false, "no parsed package or sidecar graph crosses from the host");
      assert.deepEqual(message.payload.assets[0].bytes, audio);
      assert.equal(message.payload.assets[0].hash, hash(audio));
      assert.equal(message.payload.assets[0].path, "song.ogg");
    } });
    let callerText = originalText;
    const before = count();
    const pending = encodedOwner.prepareEncodedPackageFamily(callerText, { assets: sharedAssets, baseUrl });
    callerText = "[null]";
    sharedAssets[0].bytes.fill(0);
    sharedAssets[0].path = "mutated.ogg";
    sharedAssets[0].hash = `sha256:${"f".repeat(64)}`;
    const encodedFamily = await bounded(pending);
    assert.equal(callerText, "[null]");
    assert.equal(capturedMessages, 1);
    assert.equal(count() - before, 1);
    assert.deepEqual(encodedOwner.getSnapshot().state, "idle", "preparation does not activate content");
    frozen(encodedFamily);
    assert.deepEqual(Object.keys(encodedFamily), [], "same empty opaque owned handle");
    const reply = adapters.slice(adapterStart).flatMap(adapter => adapter.results).find(message => message.kind === "result" && message.ok);
    assert.ok(reply);
    const returnedAudio = reply.result.map(record => record.assets.find(asset => asset.path === "song.ogg").bytes);
    assert.equal(returnedAudio[0], returnedAudio[1], "inherited audio remains shared across prepared members");
    assert.notEqual(returnedAudio[0].buffer, sharedAssets[0].bytes.buffer);
    assert.equal(sharedAssets[0].bytes.byteLength, audio.byteLength, "caller audio is not detached");
    assert.deepEqual(sharedAssets[0].bytes, new Uint8Array(audio.length), "immediate caller byte mutation is isolated");

    const objectOwner = runtime();
    const objectFamily = await bounded(objectOwner.preparePackageFamily(copy(encodedWrappers), { assets: [{ path: "song.ogg", bytes: audio, hash: hash(audio) }], baseUrl }));
    const reuseCount = count();
    for (const id of [easyId, normalId]) {
      const encodedSnapshot = await encodedOwner.loadPreparedPackage(encodedFamily, id);
      const objectSnapshot = await objectOwner.loadPreparedPackage(objectFamily, id);
      assert.deepEqual(json(encodedSnapshot), json(objectSnapshot), "object/encoded activation, package/chart/audio hashes and events agree");
      frozen(encodedSnapshot);
      assert.deepEqual(json(encodedOwner.getMusicalVariants()), json(objectOwner.getMusicalVariants()));
      frozen(encodedOwner.getMusicalVariants());
      const ownedRead = await encodedOwner.readAsset("song.ogg");
      assert.deepEqual(ownedRead, audio);
      ownedRead.fill(0);
      assert.deepEqual(await encodedOwner.readAsset("song.ogg"), audio);
      await encodedOwner.loadSiblingPackages(encodedFamily);
      await objectOwner.loadSiblingPackages(objectFamily);
      assert.deepEqual(json(encodedOwner.getSnapshot().siblingCharts), json(objectOwner.getSnapshot().siblingCharts));
      const otherDifficulty = id === easyId ? "Normal" : "Easy";
      assert.deepEqual(json(await encodedOwner.getSiblingChartEvents(otherDifficulty)), json(await objectOwner.getSiblingChartEvents(otherDifficulty)));
    }
    await encodedOwner.reload();
    assert.equal(count(), reuseCount, "activation, siblings and reload reuse normal owned validation");
    assert.deepEqual(await encodedOwner.readAsset("song.ogg"), audio);
    const refused = async (action, code) => assert.rejects(async () => bounded(Promise.resolve().then(action)),
      error => code ? error.code === code : error instanceof Error && !error.message.includes("worker regression did not settle"));
    await refused(() => objectOwner.loadPreparedPackage(encodedFamily, easyId));
    await refused(() => encodedOwner.loadPreparedPackage(copy(encodedFamily), easyId));
    await encodedOwner.loadSiblingPackages(encodedFamily);
    const retainedSnapshot = encodedOwner.getSnapshot();
    encodedOwner.releasePreparedPackageFamily(encodedFamily);
    assert.equal(encodedOwner.getSnapshot(), retainedSnapshot, "release leaves activated content and held siblings intact");
    assert.deepEqual(await encodedOwner.readAsset("song.ogg"), audio);
    await refused(() => encodedOwner.loadPreparedPackage(encodedFamily, easyId));
    await refused(() => encodedOwner.loadSiblingPackages(encodedFamily));
    objectOwner.releasePreparedPackageFamily(objectFamily);

    const invalidOwner = runtime();
    const assets = [{ path: "song.ogg", bytes: audio, hash: hash(audio) }];
    for (const overrides of [{ packageHash: musicalVariants.chartBindings[0].packageHash }, { assetHashes: {} }]) {
      const sent = count();
      await refused(() => invalidOwner.prepareEncodedPackageFamily(originalText, { assets, ...overrides }), "encoded_family_options_invalid");
      assert.equal(count(), sent);
    }
    for (const location of ["bytes", "hash", "array-index"]) {
      let getterCalls = 0;
      const hostileAssets = [{ path: "song.ogg", bytes: audio, hash: hash(audio) }];
      Object.defineProperty(location === "array-index" ? hostileAssets : hostileAssets[0], location === "array-index" ? "0" : location,
        { enumerable: true, get() { getterCalls++; throw new Error("asset accessor must never run"); } });
      const sent = count();
      await refused(() => invalidOwner.prepareEncodedPackageFamily(originalText, { assets: hostileAssets }), "asset_invalid");
      assert.equal(getterCalls, 0);
      assert.equal(count(), sent, "asset getter refusal precedes transport");
    }
    const bufferOwner = runtime();
    const callerBuffer = audio.slice().buffer;
    const bufferPending = bufferOwner.prepareEncodedPackageFamily(JSON.stringify([encodedWrappers[0]]), { assets: [{ path: "song.ogg", bytes: callerBuffer, hash: hash(audio) }] });
    new Uint8Array(callerBuffer).fill(0);
    const bufferFamily = await bounded(bufferPending);
    await bufferOwner.loadPreparedPackage(bufferFamily, easyId);
    assert.deepEqual(await bufferOwner.readAsset("song.ogg"), audio, "ArrayBuffer bytes are captured before the first await too");
    assert.equal(callerBuffer.byteLength, audio.byteLength);
    bufferOwner.releasePreparedPackageFamily(bufferFamily);
    for (const invalidText of [undefined, null, 3, {}, new String(originalText), new Uint8Array([91, 93]), "", " ".repeat(64 * 1024 * 1024 + 1)]) {
      const sent = count();
      await refused(() => invalidOwner.prepareEncodedPackageFamily(invalidText, { assets }), "encoded_family_invalid");
      assert.equal(count(), sent, "invalid primitive inputs fail before worker submission");
    }
    await refused(() => invalidOwner.prepareEncodedPackageFamily("[{", { assets }), "encoded_family_json_invalid");
    for (const decoded of [null, {}, [], Array(9).fill(encodedWrappers[0]), [null], [[]], [{}], [encodedWrappers[0].package]]) {
      await refused(() => invalidOwner.prepareEncodedPackageFamily(JSON.stringify(decoded), { assets }), "encoded_family_invalid");
    }
    await refused(() => invalidOwner.prepareEncodedPackageFamily(JSON.stringify([encodedWrappers[0], encodedWrappers[0]]), { assets }), "prepared_family_duplicate");
    const badPackageHash = copy(encodedWrappers); badPackageHash[0].packageHash = `sha256:${"f".repeat(64)}`;
    await refused(() => invalidOwner.prepareEncodedPackageFamily(JSON.stringify(badPackageHash), { assets }), "package_hash_mismatch");
    const badChart = copy(encodedWrappers); badChart[0].package.charts[0].beats[0].start += 1;
    delete badChart[0].packageHash; // Exercise normal chart validation, not only the declared package SHA.
    await refused(() => invalidOwner.prepareEncodedPackageFamily(JSON.stringify(badChart), { assets }));
    const badAnnotation = copy(encodedWrappers); badAnnotation[0].musicalVariants.chartBindings[0].packageHash = `sha256:${"f".repeat(64)}`;
    await refused(() => invalidOwner.prepareEncodedPackageFamily(JSON.stringify(badAnnotation), { assets }));
    const badAudio = audio.slice(); badAudio[0] ^= 1;
    await refused(() => invalidOwner.prepareEncodedPackageFamily(originalText, { assets: [{ path: "song.ogg", bytes: badAudio, hash: hash(audio) }] }), "asset_hash_mismatch");
    assert.equal(invalidOwner.getSnapshot().state, "idle", "refused preparation publishes no content");

    const preAborted = new AbortController(); preAborted.abort();
    const sent = count();
    await refused(() => invalidOwner.prepareEncodedPackageFamily(originalText, { assets, signal: preAborted.signal }), "operation_aborted");
    assert.equal(count(), sent);
    const gate = deferred(); const entered = deferred();
    const heldOwner = runtime({ beforeContentWork: () => { entered.resolve(); return gate.promise; } });
    const controller = new AbortController();
    const heldPending = heldOwner.prepareEncodedPackageFamily(originalText, { assets, signal: controller.signal });
    const heldRejection = refused(() => heldPending, "operation_aborted");
    try {
      await bounded(entered.promise); controller.abort(); await heldRejection;
    } finally { gate.resolve(); }
    assert.equal(heldOwner.getSnapshot().state, "idle");

    const arrived = deferred(); const control = { hold: true, arrived: arrived.resolve };
    const lateOwner = runtime({}, control);
    const lateController = new AbortController();
    const latePending = lateOwner.prepareEncodedPackageFamily(originalText, { assets, signal: lateController.signal });
    const lateRejection = refused(() => latePending, "operation_aborted");
    await bounded(arrived.promise); lateController.abort(); await lateRejection;
    control.hold = false;
    for (const adapter of adapters) adapter.flush();
    const staleController = new AbortController();
    const staleFamily = await bounded(lateOwner.prepareEncodedPackageFamily(originalText, { assets, signal: staleController.signal }));
    staleController.abort();
    await refused(() => lateOwner.loadPreparedPackage(staleFamily, easyId));
    await refused(() => lateOwner.loadSiblingPackages(staleFamily));
    assert.equal(lateOwner.getSnapshot().state, "idle", "late replies and stale handles cannot activate content");
    checks++;
  }

  // Native /package container compatibility stays worker-only and uses the
  // same shared annotation/assets mapping as the existing host counterpart.
  {
    const container = { schema: "aerobeat/generated-converted-charts", version: 1,
      packages: wrappers.map((wrapper, index) => ({ packageId: wrapper.package.packageId, difficulty: ["Easy", "Normal"][index],
        packageHash: musicalVariants.chartBindings[index].packageHash, package: copy(wrapper.package),
        musicalVariants: { schemaVersion: 999 }, assets: [] })),
      musicalVariants: copy(musicalVariants), audioManifest: [{ path: "song.ogg", hash: hash(audio) }], songFilename: "song.ogg" };
    const originalText = JSON.stringify(container);
    const assets = [{ path: "song.ogg", bytes: audio.slice(), hash: hash(audio) }];
    let posts = 0;
    const adapterStart = adapters.length;
    const containerOwner = runtime({}, { beforePost(message) {
      if (message.kind !== "prepare") return;
      posts++;
      assert.equal(message.operation, "encoded-family");
      assert.equal(message.payload.jsonText, originalText, "full original container text reaches the normal worker unchanged");
      assert.deepEqual(Object.keys(message.payload).sort(), ["assets", "baseUrl", "jsonText"]);
    } });
    const sent = count();
    const containerFamily = await bounded(containerOwner.prepareEncodedPackageFamily(originalText, { assets }));
    assert.equal(posts, 1);
    assert.equal(count() - sent, 1, "one worker request prepares the entire container");
    const reply = adapters.slice(adapterStart).flatMap(adapter => adapter.results).find(message => message.kind === "result" && message.ok);
    assert.ok(reply);
    const returnedAudio = reply.result.map(record => record.assets.find(asset => asset.path === "song.ogg").bytes);
    assert.equal(returnedAudio[0], returnedAudio[1], "container entries share verified options audio despite irrelevant local assets");
    assert.notEqual(returnedAudio[0].buffer, assets[0].bytes.buffer);
    assert.deepEqual(returnedAudio[0], audio);
    assert.deepEqual(assets[0].bytes, audio);
    const arrayOwner = runtime();
    const arrayText = JSON.stringify(container.packages.map(entry => ({ package: entry.package, packageHash: entry.packageHash, musicalVariants: container.musicalVariants })));
    const arrayBefore = count();
    const arrayFamily = await bounded(arrayOwner.prepareEncodedPackageFamily(arrayText, { assets }));
    assert.equal(count() - arrayBefore, 1, "array and container each dispatch once");
    const reuseCount = count();
    for (const id of [easyId, normalId]) {
      const actual = await containerOwner.loadPreparedPackage(containerFamily, id);
      const expected = await arrayOwner.loadPreparedPackage(arrayFamily, id);
      assert.deepEqual(json(actual), json(expected), "container preserves normal package/asset hashes, activation and events");
      frozen(actual);
      assert.deepEqual(json(containerOwner.getMusicalVariants()), musicalVariants, "shared top-level sidecar wins over irrelevant entry-local data");
      assert.deepEqual(json(containerOwner.getMusicalVariants()), json(arrayOwner.getMusicalVariants()));
      frozen(containerOwner.getMusicalVariants());
      assert.deepEqual(await containerOwner.readAsset("song.ogg"), audio);
      await containerOwner.loadSiblingPackages(containerFamily);
      await arrayOwner.loadSiblingPackages(arrayFamily);
      assert.deepEqual(json(containerOwner.getSnapshot().siblingCharts), json(arrayOwner.getSnapshot().siblingCharts));
    }
    assert.equal(count(), reuseCount);
    containerOwner.releasePreparedPackageFamily(containerFamily);
    arrayOwner.releasePreparedPackageFamily(arrayFamily);

    const otherOwner = runtime();
    const refused = async (value, code) => assert.rejects(() => bounded(otherOwner.prepareEncodedPackageFamily(JSON.stringify(value), { assets })),
      error => code ? error.code === code : error instanceof Error && !error.message.includes("worker regression did not settle"));
    const badSharedHash = copy(container);
    badSharedHash.musicalVariants.chartBindings[1].packageHash = `sha256:${"f".repeat(64)}`;
    await refused(badSharedHash); // First member still binds; the second must independently fail.
    const missingSecondBinding = copy(container);
    missingSecondBinding.musicalVariants.chartBindings.splice(1, 1);
    await refused(missingSecondBinding);
    const wrongDeclaredHash = copy(container);
    wrongDeclaredHash.packages[1].packageHash = `sha256:${"f".repeat(64)}`;
    await refused(wrongDeclaredHash, "package_hash_mismatch");
    const changedPackage = copy(container);
    changedPackage.packages[1].package.song.songName = "changed without rebinding declared SHA";
    await refused(changedPackage, "package_hash_mismatch");
    for (const invalid of [
      { ...container, schema: "wrong-container" }, { ...container, version: 2 }, { ...container, version: "1" },
      { ...container, packages: undefined }, { ...container, packages: {} }, { ...container, packages: [] },
      { ...container, packages: [null] }, { ...container, packages: [{}] }, { ...container, packages: Array(9).fill(container.packages[0]) }
    ]) await refused(invalid, "encoded_family_invalid");
    const unannotated = copy(container); delete unannotated.musicalVariants;
    for (const entry of unannotated.packages) entry.musicalVariants = copy(musicalVariants);
    const unannotatedFamily = await bounded(otherOwner.prepareEncodedPackageFamily(JSON.stringify(unannotated), { assets }));
    for (const id of [easyId, normalId]) {
      await otherOwner.loadPreparedPackage(unannotatedFamily, id);
      assert.equal(otherOwner.getMusicalVariants(), null, "absent shared annotations never fall back to an entry-local sidecar");
      assert.deepEqual(await otherOwner.readAsset("song.ogg"), audio);
    }
    otherOwner.releasePreparedPackageFamily(unannotatedFamily);
    checks++;
  }

  // Shared caller audio remains one verified owned copy across the genuine
  // worker family result, without detaching or borrowing the caller's buffer.
  const sharedInputs = copy(wrappers);
  const sharedAudio = audio.slice();
  for (const wrapper of sharedInputs) wrapper.assets[0].bytes = sharedAudio;
  const sharedOwner = runtime();
  const adapterStart = adapters.length;
  const sharedFamily = await bounded(sharedOwner.preparePackageFamily(sharedInputs));
  const sharedAdapter = adapters.slice(adapterStart).find(adapter => adapter.sent.some(message => message.kind === "prepare" && message.operation === "family"));
  assert.ok(sharedAdapter);
  const sharedResult = sharedAdapter.results.find(message => message.kind === "result" && message.ok);
  assert.ok(sharedResult);
  const returnedAudio = sharedResult.result.map(record => record.assets.find(asset => asset.path === "song.ogg").bytes);
  assert.equal(returnedAudio.length, 2);
  assert.equal(returnedAudio[0], returnedAudio[1], "family members share the same verified returned byte object");
  assert.equal(returnedAudio[0].buffer, returnedAudio[1].buffer, "real worker transport retains one shared audio buffer");
  assert.notEqual(returnedAudio[0].buffer, sharedAudio.buffer, "owned worker bytes never alias caller storage");
  assert.deepEqual(returnedAudio[0], audio);
  assert.deepEqual(sharedAudio, audio, "shared caller input remains intact and non-detached");
  sharedOwner.releasePreparedPackageFamily(sharedFamily);
  checks++;

  const sharedBadHash = copy(wrappers);
  for (const wrapper of sharedBadHash) wrapper.assets[0].bytes = sharedAudio;
  sharedBadHash[1].assets[0].hash = `sha256:${"f".repeat(64)}`;
  await rejects(() => bounded(sharedOwner.preparePackageFamily(sharedBadHash)), "asset_hash_mismatch");

  const foreign = runtime();
  await rejects(() => foreign.loadPreparedPackage(family, easyId));
  await rejects(() => familyRuntime.loadPreparedPackage({}, easyId));
  await rejects(() => familyRuntime.loadPreparedPackage(json(family), easyId));
  await rejects(() => familyRuntime.loadPreparedPackage(copy(family), easyId));
  await rejects(() => familyRuntime.loadPreparedPackage(family, "missing-package"));
  familyRuntime.releasePreparedPackageFamily(family);
  await rejects(() => familyRuntime.loadPreparedPackage(family, easyId));
  await rejects(() => familyRuntime.loadSiblingPackages(family));
  const aborted = new AbortController(); aborted.abort();
  await rejects(() => familyRuntime.preparePackageFamily(copy(wrappers), { signal: aborted.signal }));
  const abortOwner = new AbortController();
  const abortFamily = await familyRuntime.preparePackageFamily(copy(wrappers), { signal: abortOwner.signal });
  abortOwner.abort();
  await rejects(() => familyRuntime.loadPreparedPackage(abortFamily, easyId));

  // Ordinary sibling arrays still take the normal worker validation path.
  await direct.loadPackage(copy(wrappers[0]));
  const siblingBefore = count();
  await direct.loadSiblingPackages(wrappers.map(wrapper => wrapper.package));
  assert.ok(count() > siblingBefore);
  checks++;

  for (const mutate of [
    wrapper => { wrapper.packageHash = `sha256:${"0".repeat(64)}`; },
    wrapper => { wrapper.package.charts[0].beats[0].start += 1; },
    wrapper => { wrapper.assets[0].bytes[0] ^= 1; },
    wrapper => { wrapper.musicalVariants = { schema: "aerobeat.musical-variants", schemaVersion: 999 }; },
    wrapper => { wrapper.musicalVariants.chartBindings[0].packageHash = `sha256:${"f".repeat(64)}`; }
  ]) {
    const bad = copy(wrappers[0]); mutate(bad);
    await rejects(() => direct.loadPackage(bad));
    assert.notEqual(direct.getSnapshot().state, "ready", "failure clears stale playable state");
    await rejects(() => familyRuntime.preparePackageFamily([bad]));
  }
  // Accessors/hidden fields must be rejected BEFORE structured clone sanitizes
  // them. In particular, a getter must never execute in a transport adapter.
  for (const location of ["package", "asset"]) {
    const bad = copy(wrappers[0]);
    let getterCalls = 0;
    Object.defineProperty(location === "package" ? bad.package : bad.assets[0], "hostile", { enumerable: true, get() { getterCalls++; return 1; } });
    const sent = count();
    await rejects(() => direct.loadPackage(bad));
    assert.equal(getterCalls, 0);
    assert.equal(count(), sent, "descriptor refusal happens before worker postMessage");
  }
  const hidden = copy(wrappers[0]); Object.defineProperty(hidden.package, "hidden", { value: 1 });
  await rejects(() => direct.loadPackage(hidden));
  const badSecond = copy(wrappers); badSecond[1].assets[0].bytes[0] ^= 1;
  await rejects(() => familyRuntime.preparePackageFamily(badSecond), "asset_hash_mismatch");

  // Use the real public archive exporter, not a second binary test codec.
  const bundle = { schema: "aerobeat/generated-converted-charts", version: 1, songFilename: "song.ogg", musicalVariants, packages: converted.map((result, index) => ({ difficulty: ["Easy", "Normal"][index], packageId: result.package.packageId, package: result.package, packageHash: musicalVariants.chartBindings[index].packageHash })) };
  const exported = await exportConvertedPackages({ bundle, song: audio });
  const metadataLength = new DataView(exported[0].bytes.buffer, exported[0].bytes.byteOffset).getUint32(8, true);
  const metadata = JSON.parse(new TextDecoder().decode(exported[0].bytes.subarray(12, 12 + metadataLength)));
  const handle = { schema: "aerobeat/persistence_handle", version: 1, storage: "memory", namespace: "worker-test", key: easyId, packageId: easyId, packageHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: metadata.packageHash.replace(/^sha256:/, "") } };
  let exportCalls = 0;
  let exportError = null;
  let archive = exported[0].bytes;
  const persisted = runtime({ persistenceResolver: { async exportPackage(_handle, options) { exportCalls++; assert.ok(options.signal instanceof AbortSignal); if (exportError) throw exportError; return { bytes: archive }; } } });
  const persistenceBefore = count();
  await persisted.loadPersistenceHandle(handle);
  assert.ok(count() > persistenceBefore, "normal persistence export parses/prepares in real worker");
  assert.equal(exportCalls, 1);
  await persisted.reload(); assert.equal(exportCalls, 2, "reload re-exports instead of silently retaining prepared content");
  archive = exported[0].bytes.slice(); archive[archive.length - 1] ^= 1;
  await rejects(() => persisted.reload()); assert.equal(exportCalls, 3);
  assert.notEqual(persisted.getSnapshot().state, "ready");
  exportError = new Error("deleted persistence handle");
  await rejects(() => persisted.loadPersistenceHandle(handle));
  archive = exported[0].bytes; exportError = null;
  await persisted.loadPersistenceHandle(handle); assert.equal(persisted.getSnapshot().state, "ready");
  const restoredExports = exportCalls;
  await persisted.reload(); assert.equal(exportCalls, restoredExports + 1);
  checks++;

  // Cancellation while an injected host callback is pending must settle without
  // waiting for that callback, then suppress its eventual stale continuation.
  const gate = deferred(); const entered = deferred();
  const held = runtime({ beforeContentWork: () => { entered.resolve(); return gate.promise; } });
  const cancel = new AbortController();
  const pending = held.loadPackage(copy(wrappers[0]), { signal: cancel.signal });
  const rejected = rejects(() => bounded(pending));
  await bounded(entered.promise); cancel.abort(); await rejected;
  gate.resolve();
  assert.notEqual(held.getSnapshot().state, "ready");

  // Hold an actual worker reply, replace the generation, and deliver that reply
  // late. No fabricated validated result is ever injected.
  const arrived = deferred(); const control = { hold: true, arrived: arrived.resolve };
  const late = runtime({}, control);
  const firstLoad = late.loadPackage(copy(wrappers[0]));
  const firstRejection = rejects(() => bounded(firstLoad));
  await bounded(arrived.promise);
  control.hold = false;
  const replacement = late.loadPackage(copy(wrappers[1]));
  for (const adapter of adapters) adapter.flush();
  await firstRejection;
  await bounded(replacement);
  assert.equal(late.getSnapshot().packageId, normalId);
  const destroyArrived = deferred(); const destroyControl = { hold: true, arrived: destroyArrived.resolve };
  const dying = runtime({}, destroyControl);
  const destroyedLoad = dying.loadPackage(copy(wrappers[0]));
  const destroyedRejection = rejects(() => bounded(destroyedLoad));
  await bounded(destroyArrived.promise); dying.destroy(); await destroyedRejection;
  for (const adapter of adapters) adapter.flush();
  assert.notEqual(dying.getSnapshot().state, "ready");

  // Exercise real worker -> injected host fetch -> worker RPC without network.
  const assetUrl = "https://worker-fixture.invalid/song.ogg";
  const urlWrapper = () => ({ ...copy(wrappers[0]), assets: [{ path: "song.ogg", url: assetUrl, hash: hash(audio) }] });
  for (const getOnly of [false, true]) {
    let requests = 0;
    const fetched = runtime({ fetch: async (url, options) => {
      requests++;
      assert.equal(url, assetUrl);
      assert.equal(options.mode, "cors");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "follow");
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(options.signal.aborted, false);
      return { ok: true, status: 200, url: assetUrl,
        headers: getOnly ? { get: name => name === "content-length" ? String(audio.length) : null } : new Headers({ "content-length": String(audio.length) }),
        arrayBuffer: async () => audio.slice().buffer };
    } });
    const sent = count();
    await bounded(fetched.loadPackage(urlWrapper()));
    assert.equal(count() - sent, 1);
    assert.equal(requests, 1);
    assert.deepEqual(await fetched.readAsset("song.ogg"), audio);
    assert.equal(fetched.getSnapshot().assets.find(asset => asset.path === "song.ogg").hash, hash(audio).slice(7));
    assert.ok(adapters.some(adapter => adapter.received.some(message => message.kind === "fetch" && message.url === assetUrl)), "the genuine production worker issued asset fetch RPC");
    checks++;
  }
  for (const scenario of [
    { status: 503, length: "bad", code: "asset_http_failed", reads: 0 },
    { status: 200, length: "bad", code: "asset_length_invalid", reads: 1 },
    { status: 200, length: "999999999", code: "asset_too_large", reads: 1 },
    { status: 200, length: String(audio.length), code: "cors_unreadable", reads: 1 }
  ]) {
    let reads = 0;
    const failedFetch = runtime({ fetch: async () => ({ ok: scenario.status === 200, status: scenario.status, url: assetUrl,
      headers: new Headers({ "content-length": scenario.length }),
      async arrayBuffer() { reads++; throw new TypeError("body read refused"); } }) });
    await rejects(() => bounded(failedFetch.loadPackage(urlWrapper())), scenario.code);
    assert.equal(reads, scenario.reads, "HTTP failure skips body; HTTP/length refusal takes precedence over body failure");
    assert.notEqual(failedFetch.getSnapshot().state, "ready");
  }
  const corsFailure = runtime({ fetch: async () => { throw new TypeError("synthetic CORS rejection without code"); } });
  await rejects(() => bounded(corsFailure.loadPackage(urlWrapper())), "cors_unreadable");

  const fetchEntered = deferred(); const fetchAborted = deferred();
  let inflightSignal;
  const cancelledFetch = runtime({ fetch: async (_url, options) => {
    inflightSignal = options.signal;
    inflightSignal.addEventListener("abort", () => fetchAborted.resolve(), { once: true });
    fetchEntered.resolve();
    // Deliberately ignore cancellation at the response promise: SDK ownership
    // must still settle the load and propagate abort to this real host request.
    return new Promise(() => {});
  } });
  const fetchController = new AbortController();
  const fetchLoad = cancelledFetch.loadPackage(urlWrapper(), { signal: fetchController.signal });
  const fetchRejection = rejects(() => bounded(fetchLoad));
  await bounded(fetchEntered.promise);
  fetchController.abort();
  await bounded(fetchAborted.promise);
  await fetchRejection;
  assert.equal(inflightSignal.aborted, true);
  assert.notEqual(cancelledFetch.getSnapshot().state, "ready");

  // A browser-worker/CSP construction or transport failure is explicit. An
  // injected failure must never turn into a successful inline fallback.
  const denied = runtime({ preparationWorkerFactory() { throw new DOMException("Worker denied by CSP", "SecurityError"); } });
  await rejects(() => denied.loadPackage(copy(wrappers[0])));
  assert.notEqual(denied.getSnapshot().state, "ready");
  const broken = runtime({ preparationWorkerFactory: () => ({ postMessage() { throw new Error("worker transport failed"); }, addEventListener() {}, removeEventListener() {}, terminate() {} }) });
  await rejects(() => broken.loadPackage(copy(wrappers[0])));
  assert.notEqual(broken.getSnapshot().state, "ready");
  console.log(`Worker preparation regression passed (${checks} assertion groups; ${adapters.length} genuine Node workers).`);
} finally {
  for (const instance of liveRuntimes) instance.destroy();
  await Promise.all(adapters.map(adapter => adapter.terminate()));
}
