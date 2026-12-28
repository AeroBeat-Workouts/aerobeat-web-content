// @ts-check
import { createValidationScheduler } from "./runtime-data.js";

// Private graph transport, not an admission format. Only normally validated,
// SDK-owned output enters here. Every native message has a bounded graph. Small
// objects used once travel whole: one array per property made several times the
// song's size in garbage on the playing thread. Shared objects stay references.
// At most 64Ki UTF-16 metadata code units (~128KiB), plus fixed flat fields.
const maximumOperations = 4096, maximumCharacters = 64 * 1024, stringPartLength = 4096;
const maximumWholeValues = 64;
/** @typedef {[boolean, unknown]} Reference */
/** @typedef {unknown[]} Operation */

/** Plain objects small enough to send whole, used once throughout, with their size.
 * @param {unknown} root @returns {Map<unknown, {values: number, characters: number}>}
 */
function wholeObjects(root) {
  const uses = new Map(), found = root !== null && typeof root === "object" ? [root] : [];
  for (const value of found) {
    const count = uses.get(value) ?? 0;
    uses.set(value, count + 1);
    if (!count && !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value)) for (const key of Object.keys(value)) {
      const child = value[key];
      if (child !== null && typeof child === "object") found.push(child);
    }
  }
  const whole = new Map();
  // A single-use object is found after its parent, so reverse order sizes it first. Shared ones are never whole.
  for (const value of [...uses.keys()].reverse()) {
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value) || uses.get(value) > 1) continue;
    let values = 1, characters = 0;
    for (const key of Object.keys(value)) {
      const child = value[key], nested = child !== null && typeof child === "object";
      const size = nested ? whole.get(child) : undefined;
      values += nested ? size?.values ?? Infinity : 1;
      characters += key.length + (typeof child === "string" ? child.length : size?.characters ?? 0);
      if (values > maximumWholeValues || characters > stringPartLength) break;
    }
    if (values <= maximumWholeValues && characters <= stringPartLength) whole.set(value, { values, characters });
  }
  return whole;
}

/** @param {unknown} root @param {ReturnType<typeof wholeObjects>} whole @returns {Generator<Operation, Reference, unknown>} */
function* graphOperations(root, whole) {
  const ids = new Map(), queue = [], buffers = [];
  let nextId = 0;
  /** @param {unknown} value @returns {Generator<Operation, Reference, unknown>} */
  function* reference(value) {
    if (typeof value === "string" && value.length > stringPartLength) {
      const id = nextId++;
      for (let start = 0; start < value.length; start += stringPartLength) yield ["text", id, value.slice(start, start + stringPartLength)];
      yield ["string", id];
      return [true, id];
    }
    if (value === null || typeof value !== "object" || whole.has(value)) return [false, value];
    if (ids.has(value)) return [true, ids.get(value)];
    const id = nextId++;
    ids.set(value, id);
    if (value instanceof ArrayBuffer) buffers.push([id, value]);
    else if (ArrayBuffer.isView(value)) {
      // Capture view dimensions BEFORE unknown buffer is detached. Buffers are sent
      // only after the graph walk, including all shared views, has completed.
      const buffer = yield* reference(value.buffer);
      yield ["view", id, value.constructor.name, buffer[1], value.byteOffset, value instanceof DataView ? value.byteLength : value.length];
    } else {
      yield ["object", id, Array.isArray(value) ? value.length : -1];
      queue.push([id, value]);
    }
    return [true, id];
  }
  const rootReference = yield* reference(root);
  for (let index = 0; index < queue.length; index++) {
    const [id, value] = queue[index];
    if (Array.isArray(value)) {
      for (let key = 0; key < value.length; key++) yield ["property", id, [false, key], yield* reference(value[key])];
    } else {
      for (const key of Object.keys(value)) yield ["property", id, yield* reference(key), yield* reference(value[key])];
    }
    queue[index] = null;
  }
  for (const [id, buffer] of buffers) yield ["buffer", id, buffer];
  return rootReference;
}

/** Permission clock excludes explicit blocked waits, not outstanding messages.
 * Concurrent normal host waits count once. A pending result ACK alone does not
 * stop this clock while the graph producer is packing its next bounded batch.
 * @param {() => number} [now]
 */
export function createPreparationWorkClock(now = () => performance.now()) {
  let waited = 0, waiting = 0, waitingAt = 0;
  return {
    now: () => now() - waited - (waiting ? now() - waitingAt : 0),
    /** @template T @param {Promise<T>} pending @returns {Promise<T>} */
    async wait(pending) {
      if (!waiting++) waitingAt = now();
      try { return await pending; }
      finally { if (!--waiting) waited += now() - waitingAt; }
    }
  };
}

/** Two credits; ACK means complete cooperative acceptance. Drain before root.
 * @param {unknown} value
 * @param {(operations: Operation[], transfers: ArrayBuffer[]) => Promise<void>} send
 * @param {{beforeSend?: () => Promise<void> | void, waitForAcknowledgement?: (pending: Promise<void>) => Promise<void>}} [options]
 */
export async function sendPreparedGraph(value, send, options = {}) {
  const whole = wholeObjects(value), steps = graphOperations(value, whole);
  /** @type {Promise<void>[]} */
  const pending = [];
  const wait = options.waitForAcknowledgement ?? (accepted => accepted);
  let operations = [], transfers = [], characters = 0, values = 0;
  async function flush() {
    await options.beforeSend?.();
    const accepted = send(operations, transfers);
    // Observe a later rejection even while the producer awaits the older ACK.
    void accepted.catch(() => {});
    pending.push(accepted);
    operations = []; transfers = []; characters = 0; values = 0;
    if (pending.length === 2) await wait(pending.shift());
  }
  let step = steps.next();
  while (!step.done) {
    const operation = step.value;
    // Only string leaves contribute variable-sized metadata. Buffers transfer
    // without copying; views travel as dimensions, never cloned backing stores.
    let size = 0, count = 1;
    for (const item of operation) {
      const inner = Array.isArray(item) ? item[1] : item, object = whole.get(inner);
      if (typeof inner === "string") size += inner.length;
      else if (object) { size += object.characters; count += object.values; }
    }
    if (operations.length && (values + count > maximumOperations || characters + size > maximumCharacters || operation[0] === "buffer")) {
      await flush();
    }
    operations.push(operation); characters += size; values += count;
    if (operation[0] === "buffer") {
      transfers.push(operation[2]);
      await flush();
    }
    step = steps.next();
  }
  if (operations.length) await flush();
  while (pending.length) await wait(pending.shift());
  return step.value;
}

/** Incremental owned receiver. References may precede transferred backing buffers.
 * @param {AbortSignal} signal
 * @param {(signal: AbortSignal) => Promise<void> | void} [beforeContentWork]
 */
export function createPreparedGraphReceiver(signal, beforeContentWork) {
  const values = new Map(), waiting = new Map(), text = new Map();
  const scheduler = createValidationScheduler(signal, beforeContentWork);
  /** @param {Reference} reference @param {(value:unknown)=>void} apply */
  function read(reference, apply) {
    if (!reference[0]) apply(reference[1]);
    else if (values.has(reference[1])) apply(values.get(reference[1]));
    else {
      const callbacks = waiting.get(reference[1]) ?? [];
      callbacks.push(apply); waiting.set(reference[1], callbacks);
    }
  }
  /** @param {number} id @param {unknown} value */
  function store(id, value) {
    values.set(id, value);
    for (const apply of waiting.get(id) ?? []) apply(value);
    waiting.delete(id);
  }
  /** @param {Operation[]} operations @returns {Generator<void, void, unknown>} */
  function* applyOperations(operations) {
    for (const [kind, id, a, b, c, d] of operations) {
      if (kind === "object") store(id, a < 0 ? {} : new Array(a));
      else if (kind === "buffer") store(id, a);
      else if (kind === "view") read([true, b], buffer => store(id, a === "DataView" ? new DataView(buffer, c, d) : new globalThis[a](buffer, c, d)));
      else if (kind === "text") { const parts = text.get(id) ?? []; parts.push(a); text.set(id, parts); }
      else if (kind === "string") { store(id, text.get(id).join("")); text.delete(id); }
      else if (kind === "property") read(a, key => read(b, value => Object.defineProperty(values.get(id), key, { value, enumerable: true, configurable: true, writable: true })));
      yield;
    }
  }
  return {
    /** @param {Operation[]} operations */
    async accept(operations) { await scheduler.run(applyOperations(operations)); },
    /** @param {Reference} root */
    finish(root) {
      signal.throwIfAborted();
      if (waiting.size || text.size) throw new Error("Incomplete content preparation graph");
      return root[0] ? values.get(root[1]) : root[1];
    }
  };
}
