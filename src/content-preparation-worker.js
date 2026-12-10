// @ts-check
import { prepareContent } from "./content-preparation-core.js";
import { serializePreparedPackage } from "./package-content.js";

let nextId = 0;
/** @type {Map<number, {resolve:(value:unknown)=>void,reject:(error:unknown)=>void}>} */
const requests = new Map();

/** Host functions remain host-owned; only data and asset bytes cross transport.
 * @param {string} kind @param {Record<string,unknown>} data @param {AbortSignal | null} [signal]
 * @returns {Promise<unknown>}
 */
function rpc(kind, data, signal) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const cleanup = () => { requests.delete(id); signal?.removeEventListener("abort", abort); };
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
    self.postMessage({ kind, id, ...data });
  });
}

/** @type {typeof globalThis.fetch} */
const hostFetch = async (input, init = {}) => {
  const { signal, ...options } = init;
  // Headers objects are not structured-cloneable as header lists.
  if (options.headers) options.headers = [...new Headers(options.headers).entries()];
  const response = await rpc("fetch", { url: String(input), options }, signal);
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
  if (data?.kind === "fetch-result" || data?.kind === "checkpoint-result") {
    const request = requests.get(data.id);
    if (!request) return;
    if (data.ok) request.resolve(data.response);
    else request.reject(hostError(data.error));
    return;
  }
  if (data?.kind !== "prepare") return;
  try {
    const result = await prepareContent(data.operation, data.payload, { ...data.options,
      fetch: hostFetch, beforeContentWork: data.options?.hostWorkHook ? () => rpc("checkpoint", {}) : undefined
    });
    /** @type {Set<ArrayBuffer>} */
    const transfers = new Set();
    /** @param {{assets: readonly import('./assets.js').LoadedAsset[], packageResult: Parameters<typeof serializePreparedPackage>[0]}} record */
    const transportRecord = record => {
      for (const asset of record.assets) {
        if (asset.bytes?.buffer instanceof ArrayBuffer) transfers.add(asset.bytes.buffer);
      }
      return { ...record, packageResult: serializePreparedPackage(record.packageResult) };
    };
    const transported = data.operation === "packages"
      ? /** @type {Parameters<typeof serializePreparedPackage>[0][]} */ (result).map(serializePreparedPackage)
      : data.operation === "family" || data.operation === "encoded-family" ? /** @type {Parameters<typeof transportRecord>[0][]} */ (result).map(transportRecord) : transportRecord(/** @type {Parameters<typeof transportRecord>[0]} */ (result));
    self.postMessage({ kind: "result", ok: true, result: transported }, [...transfers]);
  } catch (error) {
    self.postMessage({ kind: "result", ok: false, error: errorData(error) });
  }
};
