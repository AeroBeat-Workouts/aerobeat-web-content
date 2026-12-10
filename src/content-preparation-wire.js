// @ts-check
import { createValidationScheduler } from "./runtime-data.js";

// Private graph transport, not an admission format. Only normally validated,
// SDK-owned output enters here. Every native message has a flat bounded graph.
// At most 64Ki UTF-16 metadata code units (~128KiB), plus fixed flat fields.
const maximumOperations = 4096, maximumCharacters = 64 * 1024, stringPartLength = 4096;
/** @typedef {[boolean, unknown]} Reference */
/** @typedef {unknown[]} Operation */

/** @param {unknown} root @returns {Generator<Operation, Reference, unknown>} */
function* graphOperations(root) {
  const ids = new Map(), queue = [], buffers = [];
  let nextId = 0;
  // Most edges are small primitive leaves or already allocated aliases. Avoid
  // allocating/resuming a generator merely to return their two-field reference.
  /** @param {unknown} value @returns {Reference | undefined} */
  function knownReference(value) {
    if (value !== null && typeof value === "object") {
      const id = ids.get(value);
      return id === undefined ? undefined : [true, id];
    }
    return typeof value === "string" && value.length > stringPartLength ? undefined : [false, value];
  }
  /** @param {unknown} value @returns {Generator<Operation, Reference, unknown>} */
  function* reference(value) {
    if (typeof value === "string" && value.length > stringPartLength) {
      const id = nextId++;
      for (let start = 0; start < value.length; start += stringPartLength) yield ["text", id, value.slice(start, start + stringPartLength)];
      yield ["string", id];
      return [true, id];
    }
    if (value === null || typeof value !== "object") return [false, value];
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
      for (let key = 0; key < value.length; key++) {
        const child = value[key];
        yield ["property", id, [false, key], knownReference(child) ?? (yield* reference(child))];
      }
    } else {
      for (const key of Object.keys(value)) {
        const child = value[key];
        yield ["property", id, key.length <= stringPartLength ? [false, key] : yield* reference(key),
          knownReference(child) ?? (yield* reference(child))];
      }
    }
    queue[index] = null;
  }
  for (const [id, buffer] of buffers) yield ["buffer", id, buffer];
  return rootReference;
}

/** Send one batch at a time. Acknowledgement follows cooperative reconstruction.
 * @param {unknown} value
 * @param {(operations: Operation[], transfers: ArrayBuffer[]) => Promise<void>} send
 */
export async function sendPreparedGraph(value, send) {
  const steps = graphOperations(value);
  let operations = [], transfers = [], characters = 0;
  let step = steps.next();
  while (!step.done) {
    const operation = step.value;
    // Only string leaves contribute variable-sized metadata. Buffers transfer
    // without copying; views travel as dimensions, never cloned backing stores.
    const kind = operation[0];
    let size = kind.length;
    if (kind === "property") {
      if (typeof operation[2][1] === "string") size += operation[2][1].length;
      if (typeof operation[3][1] === "string") size += operation[3][1].length;
    } else if (kind === "text" || kind === "view") size += operation[2].length;
    if (operations.length && (operations.length >= maximumOperations || characters + size > maximumCharacters || operation[0] === "buffer")) {
      await send(operations, transfers);
      operations = []; transfers = []; characters = 0;
    }
    operations.push(operation); characters += size;
    if (operation[0] === "buffer") {
      transfers.push(operation[2]);
      await send(operations, transfers);
      operations = []; transfers = []; characters = 0;
    }
    step = steps.next();
  }
  if (operations.length) await send(operations, transfers);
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
      else if (kind === "property") {
        if ((!a[0] || values.has(a[1])) && (!b[0] || values.has(b[1]))) {
          // Object/string IDs normally precede their properties. Only forward
          // references (notably deferred transferred views) need callbacks.
          const key = a[0] ? values.get(a[1]) : a[1];
          const value = b[0] ? values.get(b[1]) : b[1];
          Object.defineProperty(values.get(id), key, { value, enumerable: true, configurable: true, writable: true });
        } else read(a, key => read(b, value => Object.defineProperty(values.get(id), key, { value, enumerable: true, configurable: true, writable: true })));
      }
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
