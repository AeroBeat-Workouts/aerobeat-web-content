// @ts-check
import { prepareContent } from "./content-preparation-core.js";
import { serializePreparedPackage } from "./package-content.js";
import { configureWorkerValidationScheduling } from "./runtime-data.js";
import { createPreparationWorkClock, sendPreparedGraph } from "./content-preparation-wire.js";

configureWorkerValidationScheduling();

let nextId = 0;
const workClock = createPreparationWorkClock();
/** @type {Map<number, {resolve:(value:unknown)=>void,reject:(error:unknown)=>void}>} */
const requests = new Map();

/** Host functions remain host-owned; only data and asset bytes cross transport.
 * @param {string} kind @param {Record<string,unknown>} data @param {AbortSignal | null} [signal]
 * @param {ArrayBuffer[]} [transfers] @returns {Promise<unknown>}
 */
function rpc(kind, data, signal, transfers = []) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      requests.delete(id);
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      self.postMessage({ kind: "fetch-cancel", id });
      reject(signal?.reason);
    };
    requests.set(id, {
      resolve: value => { cleanup(); resolve(value); },
      reject: error => { cleanup(); reject(error); }
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    self.postMessage({ kind, id, ...data }, transfers);
  });
}

/** @type {typeof globalThis.fetch} */
const hostFetch = async (input, init = {}) => {
  const { signal, ...options } = init;
  // Headers objects are not structured-cloneable as header lists.
  if (options.headers) options.headers = [...new Headers(options.headers).entries()];
  const response = await workClock.wait(rpc("fetch", { url: String(input), options }, signal));
  return /** @type {Response} */ (/** @type {unknown} */ ({
    ok: response.ok, status: response.status, url: response.url,
    headers: new Headers(response.headers),
    arrayBuffer: async () => { if (response.bodyError) throw hostError(response.bodyError); return response.bytes; }
  }));
};

/** @param {unknown} error */
function errorData(error) {
  return { message: error instanceof Error ? error.message : String(error), code: error && typeof error === "object" && "code" in error ? error.code : undefined };
}

/** Preserve absence of code too: normal asset loading wraps uncoded fetch errors.
 * @param {{message?:string,code?:unknown}} data
 */
function hostError(data) {
  const error = new Error(data?.message ?? "Content preparation host request failed");
  if (data?.code !== undefined) Object.assign(error, { code: data.code });
  return error;
}

self.onmessage = async ({ data }) => {
  if (data?.kind === "fetch-result" || data?.kind === "checkpoint-result" || data?.kind === "result-chunk-result") {
    const request = requests.get(data.id);
    if (!request) return;
    if (data.ok) request.resolve(data.response);
    else request.reject(hostError(data.error));
    return;
  }
  if (data?.kind !== "prepare") return;
  try {
    // Do not turn every validator checkpoint into a host round trip. Exclude
    // time waiting on permission from the next 32ms active-work interval.
    let permissionAt = -Infinity;
    const beforeContentWork = data.options?.hostWorkHook ? async () => {
      if (workClock.now() - permissionAt < 32) return;
      await workClock.wait(rpc("checkpoint", {}));
      permissionAt = workClock.now();
    } : undefined;
    await beforeContentWork?.();
    const result = await prepareContent(data.operation, data.payload, { ...data.options,
      fetch: hostFetch, beforeContentWork
    });
    /** @param {{assets: readonly import('./assets.js').LoadedAsset[], packageResult: Parameters<typeof serializePreparedPackage>[0]}} record */
    const transportRecord = record => ({ ...record, packageResult: serializePreparedPackage(record.packageResult) });
    const transported = data.operation === "packages"
      ? /** @type {Parameters<typeof serializePreparedPackage>[0][]} */ (result).map(serializePreparedPackage)
      : data.operation === "family" || data.operation === "encoded-family" ? /** @type {Parameters<typeof transportRecord>[0][]} */ (result).map(transportRecord) : transportRecord(/** @type {Parameters<typeof transportRecord>[0]} */ (result));
    const root = await sendPreparedGraph(transported,
      async (operations, transfers) => { await rpc("result-chunk", { operations }, undefined, transfers); },
      { beforeSend: beforeContentWork, waitForAcknowledgement: pending => workClock.wait(pending) });
    self.postMessage({ kind: "result", ok: true, root });
  } catch (error) {
    self.postMessage({ kind: "result", ok: false, error: errorData(error) });
  }
};
