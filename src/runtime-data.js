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
  const steps = cloneFrozenDataSteps(value, limits);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * Internal capture walk. Schedule only fresh private JSON.parse data; draining
 * caller-owned input asynchronously would allow mutation during capture.
 * @param {unknown} value
 * @param {{maximumDepth?: number, maximumItems?: number, maximumStringLength?: number}} [limits]
 * @returns {Generator<void, unknown, unknown>}
 */
export function* cloneFrozenDataSteps(value, limits = {}) {
  const maximumDepth = limits.maximumDepth ?? 48;
  const maximumItems = limits.maximumItems ?? 100_000;
  const maximumStringLength = limits.maximumStringLength ?? 1_000_000;
  const seen = new Set();
  let items = 0;
  return yield* visit(value, 0);

  /** @param {unknown} current @param {number} depth @returns {Generator<void, unknown, unknown>} */
  function* visit(current, depth) {
    yield;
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
      return Object.is(current, -0) ? 0 : current;
    }
    if (typeof current !== "object") throw dataError("data_type_invalid", "Content data must be JSON-like");
    if (seen.has(current)) throw dataError("data_cycle", "Content data must not contain cycles");
    seen.add(current);
    try {
      if (Array.isArray(current)) {
        if (Object.getPrototypeOf(current) !== Array.prototype) throw dataError("data_array_invalid", "Content arrays must use the ordinary Array prototype");
        const keys = Reflect.ownKeys(current);
        const lengthDescriptor = Object.getOwnPropertyDescriptor(current, "length");
        if (!lengthDescriptor || !("value" in lengthDescriptor) || lengthDescriptor.enumerable || keys.length !== current.length + 1) throw dataError("data_array_invalid", "Content arrays must be dense ordinary data arrays");
        const result = [];
        for (let index = 0; index < current.length; index += 1) {
          const descriptor = Object.getOwnPropertyDescriptor(current, String(index));
          if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw dataError("data_array_invalid", "Content array entries must be enumerable data properties");
          result.push(yield* visit(descriptor.value, depth + 1));
        }
        return Object.freeze(result);
      }
      if (!isPlainDataRecord(current)) throw dataError("data_record_invalid", "Content records must be plain enumerable data");
      const result = Object.create(null);
      for (const key of Reflect.ownKeys(current)) {
        if (typeof key !== "string") throw dataError("data_key_invalid", "Content keys must be strings");
        const descriptor = Object.getOwnPropertyDescriptor(current, key);
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw dataError("data_descriptor_invalid", "Content accessors and hidden fields are not allowed");
        result[key] = yield* visit(descriptor.value, depth + 1);
      }
      return Object.freeze(result);
    } finally {
      seen.delete(current);
    }
  }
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
    if (performance.now() - resumedAt < 8) return;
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
        if (performance.now() - resumedAt >= 8) await checkpoint();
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
  yield;
  if (Array.isArray(value)) {
    const result = new Array(value.length);
    for (let index = 0; index < value.length; index += 1) {
      if (index in value) result[index] = yield* sortValueSteps(value[index]);
    }
    return result;
  }
  if (isPlainDataRecord(value)) {
    const result = Object.create(null);
    for (const key of Object.keys(value).sort()) result[key] = yield* sortValueSteps(value[key]);
    return result;
  }
  return value;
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
