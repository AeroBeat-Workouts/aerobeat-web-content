// @ts-check
import { prepareContent } from "./content-preparation-core.js";
import { freezePreparedData, hydratePreparedPackage } from "./package-content.js";
import { dataError } from "./runtime-data.js";
import { createPreparedGraphReceiver } from "./content-preparation-wire.js";

/** @typedef {"record" | "archive" | "family" | "encoded-family" | "packages"} PreparationOperation */
/** @typedef {{preparationWorkerFactory?: () => Worker, fetch?: typeof globalThis.fetch, beforeContentWork?: (signal: AbortSignal) => Promise<void> | void, supportedRulesetIds?: readonly string[], supportedRecipeIds?: readonly string[], timeoutMs?: number, maximumAssetBytes?: number}} PreparationOptions */

/** Runtime-private preparation owner. Browser failures never fall back to host work.
 * @param {PreparationOptions} [options]
 */
export function createContentPreparation(options = {}) {
  let destroyed = false;
  /** @type {Set<AbortController>} */
  const active = new Set();
  return {
    /** @param {PreparationOperation} operation @param {unknown} payload @param {AbortSignal} [signal] */
    async prepare(operation, payload, signal) {
      if (destroyed) throw dataError("service_destroyed", "Content preparation is destroyed");
      signal?.throwIfAborted();
      const controller = new AbortController(), workSignal = controller.signal;
      const cancelled = () => controller.abort(signal?.reason);
      signal?.addEventListener("abort", cancelled, { once: true });
      active.add(controller);
      /** @type {Worker | undefined} */
      let worker;
      /** @type {Map<number, AbortController>} */
      const fetches = new Map();
      try {
        if (options.beforeContentWork) await waitForPreparation(Promise.resolve().then(() => options.beforeContentWork?.(workSignal)), workSignal);
        workSignal.throwIfAborted();
        if (!options.preparationWorkerFactory && typeof window === "undefined") {
          return await waitForPreparation(prepareContent(operation, payload, { ...options, signal: workSignal }), workSignal);
        }
        if (!options.preparationWorkerFactory && typeof Worker === "undefined") throw dataError("content_worker_unavailable", "Content preparation requires a browser Worker");
        worker = options.preparationWorkerFactory ? options.preparationWorkerFactory()
          : new Worker(new URL("./content-preparation-worker.js", import.meta.url), { type: "module", name: "aerobeat-content-preparation" });
        const target = worker;
        const receiver = createPreparedGraphReceiver(workSignal, options.beforeContentWork);
        /** @type {Promise<unknown>} Worker data is private transport, not public admission. */
        const pending = new Promise((resolve, reject) => {
          target.onerror = event => { event.preventDefault?.(); reject(dataError(event.error?.code ?? "content_worker_failed", event.message || "Content preparation worker failed")); };
          target.onmessageerror = () => reject(dataError("content_worker_message_invalid", "Content preparation worker response could not be read"));
          // A second credit may arrive while the first part is yielding at the
          // host/XR gate. Only this chain mutates the receiver, in delivery order.
          let reconstruction = Promise.resolve();
          target.onmessage = ({ data }) => {
            if (workSignal.aborted) return;
            if (data?.kind === "fetch-cancel") {
              fetches.get(data.id)?.abort();
            } else if (data?.kind === "fetch" || data?.kind === "checkpoint") {
              void hostRequest(data, target, workSignal, fetches).catch(error => reject(error));
            } else if (data?.kind === "result-chunk") {
              reconstruction = reconstruction.then(async () => {
                workSignal.throwIfAborted();
                await receiver.accept(data.operations);
                workSignal.throwIfAborted();
                target.postMessage({ kind: "result-chunk-result", id: data.id, ok: true });
              });
              void reconstruction.catch(reject);
            } else if (data?.kind === "result") {
              if (!data.ok) reject(preparationError(data.error));
              else void reconstruction.then(async () => {
                // Entry may have begun after the last chunk acknowledgement.
                if (options.beforeContentWork) await waitForPreparation(Promise.resolve().then(() => options.beforeContentWork?.(workSignal)), workSignal);
                workSignal.throwIfAborted();
                resolve(receiver.finish(data.root));
              }).catch(reject);
            }
          };
          const { supportedRulesetIds, supportedRecipeIds, timeoutMs, maximumAssetBytes } = options;
          // Encoded-family bytes are fresh private copies captured before the
          // first await, not retained reload inputs. Transfer those copies only;
          // never detach caller buffers or change the existing object path.
          /** @type {Set<ArrayBuffer>} */
          const transfers = new Set();
          if (operation === "encoded-family") {
            for (const asset of /** @type {{assets: {bytes?: Uint8Array}[]}} */ (payload).assets) {
              if (asset.bytes?.buffer instanceof ArrayBuffer) transfers.add(asset.bytes.buffer);
            }
          }
          target.postMessage({ kind: "prepare", operation, payload, options: { supportedRulesetIds, supportedRecipeIds, timeoutMs, maximumAssetBytes, hostWorkHook: Boolean(options.beforeContentWork) } }, [...transfers]);
        });
        const result = await waitForPreparation(pending, workSignal);
        workSignal.throwIfAborted();
        if (operation === "packages") {
          const packages = [];
          for (const item of result) packages.push(await hydratePreparedPackage(item, { signal: workSignal, beforeContentWork: options.beforeContentWork }));
          return Object.freeze(packages);
        }
        const records = operation === "family" || operation === "encoded-family" ? result : [result];
        for (const record of records) record.packageResult = await hydratePreparedPackage(record.packageResult, { signal: workSignal, beforeContentWork: options.beforeContentWork });
        return await freezePreparedData(result, { signal: workSignal, beforeContentWork: options.beforeContentWork });
      } finally {
        signal?.removeEventListener("abort", cancelled);
        active.delete(controller);
        controller.abort(); // Also cancel any linked host fetch still in flight.
        worker?.terminate();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const controller of active) controller.abort(dataError("service_destroyed", "Content preparation is destroyed"));
    }
  };

  /** Injected fetch and host work gates never cross structured clone.
   * @param {{kind:string,id:number,url?:string,options?:RequestInit}} request
   * @param {Worker} worker @param {AbortSignal} operationSignal @param {Map<number, AbortController>} fetches
   */
  async function hostRequest(request, worker, operationSignal, fetches) {
    const controller = new AbortController(), signal = controller.signal;
    const cancel = () => controller.abort(operationSignal.reason);
    operationSignal.addEventListener("abort", cancel, { once: true });
    if (operationSignal.aborted) cancel();
    fetches.set(request.id, controller);
    try {
      signal.throwIfAborted();
      if (request.kind === "checkpoint") {
        if (options.beforeContentWork) await waitForPreparation(Promise.resolve().then(() => options.beforeContentWork?.(signal)), signal);
        signal.throwIfAborted();
        worker.postMessage({ kind: "checkpoint-result", id: request.id, ok: true });
        return;
      }
      const fetchFunction = options.fetch ?? globalThis.fetch;
      if (!fetchFunction) throw dataError("fetch_unavailable", "Fetch is unavailable");
      const response = await waitForPreparation(fetchFunction(/** @type {string} */ (request.url), { ...request.options, signal }), signal);
      let bytes = new ArrayBuffer(0), bodyError;
      // Let normal worker-side HTTP/URL/length checks run before surfacing a body
      // read failure. HTTP refusals do not need or consume a response body.
      if (response.ok) {
        try { bytes = await waitForPreparation(response.arrayBuffer(), signal); }
        catch (error) { bodyError = errorData(error); }
      }
      signal.throwIfAborted();
      const length = response.headers?.get?.("content-length");
      const headers = response.headers?.entries ? [...response.headers.entries()] : length == null ? [] : [["content-length", length]];
      worker.postMessage({ kind: "fetch-result", id: request.id, ok: true,
        response: { ok: response.ok, status: response.status, url: response.url, headers, bytes, bodyError }
      }, [bytes]);
    } catch (error) {
      if (signal.aborted) return;
      worker.postMessage({ kind: `${request.kind}-result`, id: request.id, ok: false, error: errorData(error) });
    } finally {
      operationSignal.removeEventListener("abort", cancel);
      fetches.delete(request.id);
    }
  }
}

/** @template T @param {Promise<T>} pending @param {AbortSignal} signal @returns {Promise<T>} */
function waitForPreparation(pending, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", abort);
    const abort = () => { cleanup(); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    pending.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (signal.aborted) abort();
  });
}

/** @param {unknown} error */
function errorData(error) {
  return { message: error instanceof Error ? error.message : String(error), code: error && typeof error === "object" && "code" in error ? error.code : undefined };
}
/** @param {{message?:string,code?:string}} error */
function preparationError(error) {
  return dataError(error?.code ?? "content_preparation_failed", error?.message ?? "Content preparation failed");
}
