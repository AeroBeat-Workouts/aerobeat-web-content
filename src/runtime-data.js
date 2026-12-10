// @ts-check

import { sha256Hex as sharedSha256Hex } from "@aerobeat/web-hash";

/** Internal clone limit shared only by canonical song-package boundaries. */
export const runtimePackageDataLimits = Object.freeze({ maximumItems: 500_000 });

/**
 * Return whether a value is a plain enumerable data record.
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainDataRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).every((key) => {
    if (typeof key !== "string") return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && descriptor.enumerable && "value" in descriptor;
  });
}

/**
 * Read one already-narrowed plain-data field without invoking user code.
 *
 * @param {Record<string, unknown>} record
 * @param {string} key
 * @returns {unknown}
 */
export function dataProperty(record, key) {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor && descriptor.enumerable && "value" in descriptor ? descriptor.value : undefined;
}

/** @param {unknown} value @param {readonly string[]} keys @returns {value is Record<string, unknown>} */
export function hasExactDataKeys(value, keys) {
  if (!isPlainDataRecord(value)) return false;
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === "string" && keys.includes(key));
}

/** Locale-independent Unicode code-point ordering for durable identities. @param {string} left @param {string} right */
export function compareCodePoints(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Read an own data-only diagnostic string without invoking accessors. @param {unknown} value @param {string} key */
export function diagnosticString(value, key) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return null;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && "value" in descriptor && typeof descriptor.value === "string" ? descriptor.value : null;
}

/**
 * Narrow untrusted package data into deeply frozen JSON-like data without executing
 * accessors or retaining browser/provider objects.
 *
 * @param {unknown} value
 * @param {{maximumDepth?: number, maximumItems?: number, maximumStringLength?: number}} [limits]
 * @returns {unknown}
 */
export function cloneFrozenData(value, limits = {}) {
  // Caller-owned values must be captured completely before any async boundary.
  const steps = cloneFrozenDataSteps(value, limits, false);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * Internal capture walk. Schedule only fresh private JSON.parse data; draining
 * caller-owned input asynchronously would allow mutation during capture.
 * @param {unknown} value
 * @param {{maximumDepth?: number, maximumItems?: number, maximumStringLength?: number}} [limits]
 * @param {boolean} [cooperative] Internal atomic capture disables suspension, not checks.
 * @returns {Generator<void, unknown, unknown>}
 */
export function* cloneFrozenDataSteps(value, limits = {}, cooperative = true) {
  const maximumDepth = limits.maximumDepth ?? 48;
  const maximumItems = limits.maximumItems ?? 100_000;
  const maximumStringLength = limits.maximumStringLength ?? 1_000_000;
  const seen = new Set();
  /** @typedef {{value: unknown, depth: number, parent: Record<string, unknown>, key: string, keys: (string | symbol)[] | null, values: unknown[] | null, index: number, result: Record<string, unknown> | null, array: boolean}} CaptureFrame */
  /** @type {Record<string, unknown>} */
  const holder = {};
  /** @param {unknown} current @param {number} depth @param {Record<string, unknown>} parent @param {string} key @returns {CaptureFrame} */
  const frame = (current, depth, parent, key) => ({ value: current, depth, parent, key, keys: null, values: null, index: 0, result: null, array: false });
  const stack = [frame(value, 0, holder, "value")];
  let items = 0;
  /** Every value, including direct primitive children, consumes the same limits.
   * @param {unknown} current @param {number} depth
   */
  const checkedValue = (current, depth) => {
    items += 1;
    if (items > maximumItems) throw dataError("data_too_large", "Content data exceeds the item limit");
    if (depth > maximumDepth) throw dataError("data_too_deep", "Content data exceeds the nesting limit");
    if (current === null || typeof current === "boolean") return current;
    if (typeof current === "string") {
      if (current.length > maximumStringLength) throw dataError("string_too_large", "Content string exceeds the length limit");
      return current;
    }
    if (typeof current === "number") {
      if (!Number.isFinite(current)) throw dataError("number_invalid", "Content numbers must be finite");
      return current === 0 ? 0 : current;
    }
    if (typeof current !== "object") throw dataError("data_type_invalid", "Content data must be JSON-like");
    return current;
  };
  // One traversal for both modes. No recursive generators/delegation or per-value
  // suspension allocation when an atomic caller snapshot must finish before await.
  while (stack.length) {
    const entry = stack[stack.length - 1], current = entry.value;
    if (entry.keys === null) {
      if (cooperative) yield;
      const checked = checkedValue(current, entry.depth);
      if (current === null || typeof current !== "object") {
        entry.parent[entry.key] = checked;
        stack.pop(); continue;
      }
      if (seen.has(current)) throw dataError("data_cycle", "Content data must not contain cycles");
      seen.add(current);
      entry.array = Array.isArray(current);
      if (entry.array) {
        if (Object.getPrototypeOf(current) !== Array.prototype) throw dataError("data_array_invalid", "Content arrays must use the ordinary Array prototype");
        const keys = Reflect.ownKeys(current), length = Object.getOwnPropertyDescriptor(current, "length");
        if (!length || !("value" in length) || length.enumerable || keys.length !== length.value + 1) throw dataError("data_array_invalid", "Content arrays must be dense ordinary data arrays");
        entry.keys = keys; // Includes length; consume only the numeric entries below.
        entry.result = [];
      } else {
        const prototype = Object.getPrototypeOf(current);
        if (prototype !== Object.prototype && prototype !== null) throw dataError("data_record_invalid", "Content records must be plain enumerable data");
        // Check the whole record before descending, preserving refusal order.
        // Retain checked values, not a native map of allocated descriptors.
        entry.keys = Reflect.ownKeys(current);
        entry.values = [];
        for (const key of entry.keys) {
          if (typeof key !== "string") throw dataError("data_record_invalid", "Content records must be plain enumerable data");
          const descriptor = Object.getOwnPropertyDescriptor(current, key);
          if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw dataError("data_record_invalid", "Content records must be plain enumerable data");
          entry.values.push(descriptor.value);
        }
        entry.result = Object.create(null);
      }
    }
    const count = entry.keys.length - (entry.array ? 1 : 0);
    if (entry.index === count) {
      entry.parent[entry.key] = Object.freeze(entry.result);
      seen.delete(current); stack.pop(); continue;
    }
    const index = entry.index++;
    const key = entry.array ? String(index) : entry.keys[index];
    if (typeof key !== "string") throw dataError("data_key_invalid", "Content keys must be strings");
    let child;
    if (entry.array) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw dataError("data_array_invalid", "Content entries must be enumerable data properties");
      child = descriptor.value;
    } else {
      child = entry.values[index];
    }
    if (child === null || typeof child !== "object") {
      if (cooperative) yield;
      entry.result[key] = checkedValue(child, entry.depth + 1);
    } else {
      stack.push(frame(child, entry.depth + 1, entry.result, key));
    }
  }
  return holder.value;
}

/** @param {unknown} value @returns {string} */
export function canonicalJson(value) {
  return JSON.stringify(sortValue(value));
}

/** @param {unknown} value @returns {unknown} */
function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (isPlainDataRecord(value)) {
    const result = Object.create(null);
    for (const key of Object.keys(value).sort()) result[key] = sortValue(value[key]);
    return result;
  }
  return value;
}

// Set only by the SDK worker entry, in its separate module realm. Public/main
// callers keep the small host budget; no caller option selects worker policy.
let validationSliceMs = 4;
/** Dedicated workers can process larger slices without blocking host rendering. */
export function configureWorkerValidationScheduling() { validationSliceMs = 32; }

/**
 * One budget shared by the walks/phases of an async package validation. Native
 * clone/stringify/hash operations remain atomic; recursive walks yield to host
 * tasks, never just promise continuations. No work is published by this helper.
 * @param {AbortSignal} [signal]
 * @param {(signal: AbortSignal) => Promise<void> | void} [beforeContentWork]
 */
export function createValidationScheduler(signal, beforeContentWork) {
  if (beforeContentWork !== undefined && typeof beforeContentWork !== "function") throw dataError("content_work_hook_invalid", "Content work callback must be a function");
  const workSignal = signal ?? new AbortController().signal;
  const sliceMs = validationSliceMs;
  let resumedAt = performance.now();
  const awaitPermission = async () => {
    workSignal.throwIfAborted();
    if (!beforeContentWork) return;
    await new Promise((resolve, reject) => {
      const cleanup = () => workSignal.removeEventListener("abort", aborted);
      const aborted = () => { cleanup(); reject(workSignal.reason); };
      workSignal.addEventListener("abort", aborted, { once: true });
      Promise.resolve().then(() => { workSignal.throwIfAborted(); return beforeContentWork(workSignal); }).then(
        () => { cleanup(); resolve(undefined); },
        (cause) => { cleanup(); reject(cause); }
      );
    });
    workSignal.throwIfAborted();
  };
  const checkpoint = async () => {
    workSignal.throwIfAborted();
    if (beforeContentWork) await awaitPermission();
    if (performance.now() - resumedAt < sliceMs) return;
    await new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(undefined); };
      channel.port2.postMessage(null);
    });
    workSignal.throwIfAborted();
    // Entry may have started while the host task was queued.
    if (beforeContentWork) await awaitPermission();
    resumedAt = performance.now();
  };
  /** @template T @param {Generator<void, T, unknown>} steps @returns {Promise<T>} */
  const run = async (steps) => {
    await checkpoint();
    let count = 0, step = steps.next();
    while (!step.done) {
      if (++count % 64 === 0) {
        signal?.throwIfAborted();
        if (performance.now() - resumedAt >= sliceMs) await checkpoint();
      }
      step = steps.next();
    }
    await checkpoint();
    return step.value;
  };
  return { checkpoint, run };
}

/**
 * Same sorted-copy/native-stringify algorithm as canonicalJson. Keep native JSON
 * property ordering (including integer keys), escaping and omission semantics.
 * Call only with the validation's captured immutable data/projections.
 * @param {unknown} value @returns {Generator<void, string, unknown>}
 */
export function* canonicalJsonSteps(value) {
  const sorted = yield* sortValueSteps(value);
  yield;
  return JSON.stringify(sorted);
}

/** @param {unknown} value @returns {Generator<void, unknown, unknown>} */
function* sortValueSteps(value) {
  /** @type {Record<string, unknown>} */
  const holder = { value: undefined };
  /** @type {Record<string, unknown> | unknown[]} */
  let target = holder;
  /** @type {string | number} */
  let key = "value";
  let current = value;
  /** @type {({ source: unknown[], result: unknown[], keys: null, index: number } | { source: Record<string, unknown>, result: Record<string, unknown>, keys: string[], index: number })[]} */
  const stack = [];
  for (;;) {
    // Exactly one suspension per visited value, including primitive leaves.
    yield;
    let sorted = current;
    if (Array.isArray(current)) {
      const result = new Array(current.length);
      stack.push({ source: current, result, keys: null, index: 0 });
      sorted = result;
    } else if (isPlainDataRecord(current)) {
      const result = Object.create(null);
      stack.push({ source: current, result, keys: Object.keys(current).sort(), index: 0 });
      sorted = result;
    }
    if (Array.isArray(target)) target[Number(key)] = sorted;
    else target[key] = sorted;

    // Only containers need frames; each primitive returns to this same loop.
    let frame = stack[stack.length - 1];
    while (frame) {
      if (frame.keys === null) {
        while (frame.index < frame.source.length && !(frame.index in frame.source)) frame.index++;
        if (frame.index < frame.source.length) {
          key = frame.index++;
          current = frame.source[key]; target = frame.result;
          break;
        }
      } else if (frame.index < frame.keys.length) {
        key = frame.keys[frame.index++];
        current = frame.source[key]; target = frame.result;
        break;
      }
      stack.pop(); frame = stack[stack.length - 1];
    }
    if (!frame) return holder.value;
  }
}

/** @param {Uint8Array | string} value @returns {Promise<string>} */
export async function sha256Hex(value) {
  try {
    return await sharedSha256Hex(value);
  } catch {
    throw dataError("hash_unavailable", "SHA-256 is unavailable in this environment");
  }
}

/** @param {unknown} value @returns {value is Uint8Array} */
export function isByteArray(value) { return value instanceof Uint8Array; }

/** @param {string} code @param {string} message @returns {Error & {code: string}} */
export function dataError(code, message) {
  const error = /** @type {Error & {code: string}} */ (new Error(message));
  error.name = "AeroContentRuntimeError";
  error.code = code;
  return error;
}
