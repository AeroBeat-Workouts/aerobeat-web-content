// @ts-check

import {
  backgroundSuggestionPrecedence,
  isBackgroundSuggestion,
  isPersistenceHandle,
  isThemeDescriptor,
  serviceIds
} from "@aerobeat/web-contracts";
import { normalizeAssetPath, publicAssetSnapshots } from "./assets.js";
import { composeRuntimeVariant, validateRuntimePackage } from "./package-content.js";
import { createContentPreparation } from "./content-preparation.js";
import { boundMusicalVariants, captureContentRecord, captureEncodedFamilyInput } from "./content-preparation-core.js";
import { canonicalJson, cloneFrozenData, compareCodePoints, createValidationScheduler, dataError, dataProperty, diagnosticString, isPlainDataRecord, runtimePackageDataLimits } from "./runtime-data.js";

/** @typedef {ReturnType<typeof createAeroContentRuntime>} AeroContentRuntime */
/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/** @typedef {{signal?: AbortSignal, beforeContentWork?: (signal: AbortSignal) => Promise<void> | void}} PersistenceExportOptions */
/** @typedef {import("./package-content.js").RuntimeVariant} RuntimeVariant */
/** @typedef {import("./assets.js").LoadedAsset} LoadedAsset */
/** @typedef {{difficulty: string, packageId: string, packageHash: Readonly<Record<string, unknown>>, variants: readonly RuntimeVariant[], beatToTimelineMs: (beat:number)=>number, composed: Map<string, RuntimeVariant>}} SiblingChart */
/** @typedef {{songId: string, activeDifficulty: string, startDifficulty: string, charts: Map<string, SiblingChart>}} SiblingSet */

const internalRenderProjectionSymbol = Symbol.for("aerobeat.web-content.internal-render-projection");
const internalTimingMapperSymbol = Symbol.for("aerobeat.web-content.internal-timing-mapper");
const internalSpawnTimingSymbol = Symbol.for("aerobeat.web-content.internal-spawn-timing");
/** Canonical difficulty order for sibling listings; unknown difficulties follow by code point. */
const SIBLING_DIFFICULTY_ORDER = Object.freeze(["Easy", "Normal", "Hard", "Expert", "ExpertPlus"]);

/** @type {Readonly<Record<string, unknown>>} */
export const aeroContentRuntimeCapabilities = Object.freeze({
  directPackages: true,
  externalUrls: true,
  persistenceHandles: true,
  aeroPackageV1: true,
  sha256Verification: true,
  corsReadability: true,
  cosmeticFallback: true,
  variantComposition: true,
  pausedFutureSwap: true,
  liveSiblingChartSwap: true,
  playlistAllowlistRequired: false
});

/**
 * Create one content runtime for one connected `aero-game`.
 *
 * @param {{fetch?: typeof globalThis.fetch, preparationWorkerFactory?: () => Worker, persistenceResolver?: {loadPackage?: (handle: DataRecord) => Promise<unknown>, readAsset?: (handle: DataRecord, path: string) => Promise<Uint8Array>, exportPackage?: (handle: DataRecord, options?: PersistenceExportOptions) => Promise<unknown>}, supportedRulesetIds?: readonly string[], supportedRecipeIds?: readonly string[], beforeContentWork?: (signal: AbortSignal) => Promise<void> | void, onListenerError?: (error: unknown) => void}} [options]
 */
export function createAeroContentRuntime(options = {}) {
  const runtimeOptions = normalizeRuntimeConfiguration(options);
  const preparation = createContentPreparation(runtimeOptions);
  // Only this runtime's completed normal preparations can populate this registry.
  const preparedFamilies = new WeakMap();
  const familyCleanups = new Set();
  let reloadPrepared = null;
  const listeners = new Set();
  let generation = 0;
  let activeAbort = new AbortController();
  let destroyed = false;
  /** @type {LoadedAsset[]} */
  let assets = [];
  /** @type {Map<string, RuntimeVariant>} */
  let variantById = new Map();
  /** @type {Map<string, RuntimeVariant>} */
  let composedVariants = new Map();
  /** @type {RuntimeVariant | null} */
  let selectedVariant = null;
  /** @type {readonly DataRecord[]} */
  let resolvedEvents = Object.freeze([]);
  /** @type {readonly DataRecord[]} */
  let renderEvents = Object.freeze([]);
  let playbackState = "idle";
  let playbackPositionMs = 0;
  let judgedEventIds = new Set();
  let activeEventIds = new Set();
  /** @type {((signal: AbortSignal) => Promise<unknown>) | null} */
  let reloadLoader = null;
  /** @type {RuntimeLoadOptions} */
  let reloadOptions = {};
  /** @type {DataRecord | null} */
  let loadedPackage = null;
  /** @type {DataRecord | null} Package-bound sidecar, deliberately outside shared snapshots. */
  let musicalVariants = null;
  /** @type {((beat:number)=>number) | null} */
  let loadedBeatToTimelineMs = null;
  /** @type {DataRecord | null} */
  let spawnTiming = null;
  let packageId = null;
  let packageHash = null;
  let sourceSnapshot = null;
  let contentLineage = null;
  let themeSnapshot = null;
  let backgroundSnapshot = fallbackBackground();
  /** @type {SiblingSet | null} Same-song sibling difficulty charts held for live swaps. */
  let siblingSet = null;
  /** @type {'camera' | 'xr' | undefined} Frozen while running or paused; retained through mode/difficulty transitions. */
  let selectedInputKind;
  /** @type {readonly import('./runtime-modifiers.js').LaneTurn[]} Turns of the selected run (ppbpj); none unless the selection supplies them. */
  let selectedLaneTurns = Object.freeze([]);
  let snapshot = makeSnapshot("idle", null);

  const serviceValue = {
    /**
     * Load a direct package wrapper. Raw bytes remain private to this service.
     *
     * @param {unknown} input Plain package or `{package, packageHash?, assets, musicalVariants?}` wrapper.
     * @param {RuntimeLoadOptions} [loadOptions]
     */
    loadPackage(input, loadOptions = {}) {
      assertOpen();
      const normalizedOptions = normalizeLoadOptions(loadOptions);
      const wrapper = isPlainDataRecord(input) && Object.hasOwn(input, "package") ? input : { package: input, assets: normalizedOptions.assets ?? [] };
      const loader = async () => ({ package: dataProperty(wrapper, "package"), packageHash: dataProperty(wrapper, "packageHash") ?? normalizedOptions.packageHash ?? null, assets: dataProperty(wrapper, "assets") ?? normalizedOptions.assets ?? [], musicalVariants: dataProperty(wrapper, "musicalVariants"), baseUrl: normalizedOptions.baseUrl });
      return startLoad(loader, Object.freeze({ kind: "direct", id: "direct-package" }), normalizedOptions);
    },
    /** Normally validate and own a reusable direct family without selecting it.
     * @param {readonly unknown[]} inputs @param {RuntimeLoadOptions} [loadOptions]
     */
    async preparePackageFamily(inputs, loadOptions = {}) {
      assertOpen();
      const normalized = normalizeLoadOptions(loadOptions);
      if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 8) throw dataError("sibling_inputs_invalid", "A prepared family needs 1 to 8 packages");
      const controller = new AbortController();
      const abort = () => controller.abort();
      const cleanup = () => { normalized.signal?.removeEventListener("abort", abort); controller.abort(); familyCleanups.delete(cleanup); };
      normalized.signal?.addEventListener("abort", abort, { once: true });
      if (normalized.signal?.aborted) abort();
      familyCleanups.add(cleanup);
      try {
        const captureScheduler = createValidationScheduler(controller.signal, options.beforeContentWork);
        const captured = inputs.map(input => {
          const wrapper = isPlainDataRecord(input) && Object.hasOwn(input, "package") ? input : { package: input };
          return captureContentRecord({ package: dataProperty(wrapper, "package"), packageHash: dataProperty(wrapper, "packageHash") ?? normalized.packageHash ?? null,
            assets: dataProperty(wrapper, "assets") ?? normalized.assets ?? [], musicalVariants: dataProperty(wrapper, "musicalVariants"), baseUrl: normalized.baseUrl });
        });
        // Snapshot stays atomic; don't append native clone/handoff to an elapsed
        // capture turn. This uses the same host-task budget as normal validation.
        await captureScheduler.checkpoint();
        const records = await preparation.prepare("family", captured, controller.signal);
        assertOpen();
        controller.signal.throwIfAborted();
        if (new Set(records.map(record => record.packageResult.packageId)).size !== records.length) throw dataError("prepared_family_duplicate", "Prepared package IDs must be unique");
        const handle = Object.freeze({});
        preparedFamilies.set(handle, { records, signal: controller.signal, cleanup });
        return handle;
      } catch (cause) {
        const aborted = controller.signal.aborted;
        cleanup();
        if (aborted) throw dataError("operation_aborted", "Content preparation was cancelled");
        throw cause;
      }
    },
    /** Prepare immutable JSON wrappers without walking caller package objects.
     * Worker parsing feeds the same complete normal family validation.
     * @param {string} jsonText @param {RuntimeLoadOptions} [loadOptions]
     */
    async prepareEncodedPackageFamily(jsonText, loadOptions = {}) {
      assertOpen();
      const normalized = normalizeLoadOptions(loadOptions);
      if (normalized.packageHash !== undefined || normalized.assetHashes !== undefined) throw dataError("encoded_family_options_invalid", "Declare package hashes in the encoded wrappers and asset hashes in their descriptors");
      const controller = new AbortController();
      const abort = () => controller.abort();
      const cleanup = () => { normalized.signal?.removeEventListener("abort", abort); controller.abort(); familyCleanups.delete(cleanup); };
      normalized.signal?.addEventListener("abort", abort, { once: true });
      if (normalized.signal?.aborted) abort();
      familyCleanups.add(cleanup);
      try {
        controller.signal.throwIfAborted();
        const captured = captureEncodedFamilyInput(jsonText, normalized.assets ?? [], normalized.baseUrl);
        const records = await preparation.prepare("encoded-family", captured, controller.signal);
        assertOpen();
        controller.signal.throwIfAborted();
        if (new Set(records.map(record => record.packageResult.packageId)).size !== records.length) throw dataError("prepared_family_duplicate", "Prepared package IDs must be unique");
        const handle = Object.freeze({});
        preparedFamilies.set(handle, { records, signal: controller.signal, cleanup });
        return handle;
      } catch (cause) {
        const aborted = controller.signal.aborted;
        cleanup();
        if (aborted) throw dataError("operation_aborted", "Content preparation was cancelled");
        throw cause;
      }
    },
    /** Activate only this runtime's completed normal preparation, with normal reset.
     * @param {object} handle @param {string} selectedPackageId @param {RuntimeLoadOptions} [loadOptions]
     */
    loadPreparedPackage(handle, selectedPackageId, loadOptions = {}) {
      assertOpen();
      const family = requirePreparedFamily(handle);
      const normalized = normalizeLoadOptions(loadOptions);
      if (normalized.assets !== undefined || normalized.assetHashes !== undefined || normalized.packageHash !== undefined || normalized.baseUrl !== undefined) throw dataError("prepared_family_options_invalid", "Prepared assets and hashes cannot be overridden");
      const record = family.records.find(entry => entry.packageResult.packageId === selectedPackageId);
      if (!record) throw dataError("prepared_package_missing", "Package is not in this prepared family");
      return startLoad(async () => null, Object.freeze({ kind: "direct", id: "direct-package" }), normalized, { record, signal: family.signal });
    },
    /** Release owned buffers and cancel any in-flight use of this family.
     * @param {object} handle
     */
    releasePreparedPackageFamily(handle) {
      assertOpen();
      const family = requirePreparedFamily(handle);
      family.cleanup(); preparedFamilies.delete(handle);
    },
    /**
     * Load a CORS-readable external package JSON URL.
     *
     * @param {string} url
     * @param {RuntimeLoadOptions} [loadOptions]
     */
    loadExternalPackage(url, loadOptions = {}) {
      assertOpen();
      const normalizedOptions = normalizeLoadOptions(loadOptions);
      const normalizedUrl = normalizeExternalUrl(url);
      const loader = async (/** @type {AbortSignal} */ signal) => {
        const value = await fetchPackageJson(normalizedUrl, signal);
        const wrapper = isPlainDataRecord(value) && Object.hasOwn(value, "package") ? value : { package: value, assets: normalizedOptions.assets ?? [] };
        return { package: dataProperty(wrapper, "package"), packageHash: dataProperty(wrapper, "packageHash") ?? normalizedOptions.packageHash ?? null, assets: dataProperty(wrapper, "assets") ?? normalizedOptions.assets ?? [], musicalVariants: dataProperty(wrapper, "musicalVariants"), baseUrl: normalizedUrl };
      };
      return startLoad(loader, Object.freeze({ kind: "external_url", id: normalizedUrl }), normalizedOptions);
    },
    /**
     * Resolve an authored persistence handle through the injected public resolver.
     *
     * @param {unknown} handleValue
     * @param {RuntimeLoadOptions} [loadOptions]
     */
    loadPersistenceHandle(handleValue, loadOptions = {}) {
      assertOpen();
      const normalizedOptions = normalizeLoadOptions(loadOptions);
      if (!isPersistenceHandle(handleValue)) throw dataError("persistence_handle_invalid", "Persistence handle does not satisfy the public contract");
      const handle = /** @type {DataRecord} */ (cloneFrozenData(handleValue));
      const resolver = runtimeOptions.persistenceResolver;
      if (!resolver) throw dataError("persistence_resolver_unavailable", "No persistence resolver was injected");
      const loader = async (/** @type {AbortSignal} */ signal) => {
        if (resolver.exportPackage) {
          const exported = await resolver.exportPackage(handle, { signal, beforeContentWork: runtimeOptions.beforeContentWork });
          signal.throwIfAborted();
          await createValidationScheduler(signal, runtimeOptions.beforeContentWork).checkpoint();
          const bytes = extractExportBytes(exported);
          // Parse and verify the normal export inside the preparation worker too.
          return bytes;
        }
        if (!resolver.loadPackage || !resolver.readAsset) throw dataError("persistence_resolver_incomplete", "Persistence resolver needs exportPackage or loadPackage/readAsset");
        const loaded = await resolver.loadPackage(handle);
        if (!isPlainDataRecord(loaded)) throw dataError("persistence_record_invalid", "Persistence resolver returned an invalid record");
        const rawPaths = dataProperty(loaded, "assetPaths");
        const paths = rawPaths === undefined ? [] : normalizePathList(rawPaths);
        const declarations = normalizedOptions.assetHashes ?? Object.freeze({});
        const loadedAssets = [];
        for (const path of paths) {
          const bytes = await resolver.readAsset(handle, path);
          if (!(bytes instanceof Uint8Array)) throw dataError("persistence_asset_invalid", "Persistence resolver returned invalid asset bytes");
          loadedAssets.push({ path, hash: dataProperty(declarations, path), bytes });
        }
        return { package: dataProperty(loaded, "package"), packageHash: handle.packageHash, assets: loadedAssets, musicalVariants: dataProperty(loaded, "musicalVariants"), baseUrl: undefined };
      };
      return startLoad(loader, Object.freeze({ kind: "persistence_handle", id: `${handle.namespace}:${handle.key}`, handle }), normalizedOptions);
    },
    /** Revalidate a locally regenerated package against the existing verified audio without reload/fetch. */
    async replaceBoxingPackage(input) {
      assertReady();
      // Rejected regeneration must not leave plans for targets it attempted to replace.
      musicalVariants = null;
      if (playbackState === "running") throw dataError("boxing_reprocess_running", "Pause gameplay before replacing authored Boxing targets");
      if (!isPlainDataRecord(input)) throw dataError("content_source_invalid", "Replacement package wrapper is invalid");
      const localGeneration = generation;
      const previousVariant = selectedVariant;
      const previousModifiers = Array.isArray(previousVariant?.modifierIds) ? previousVariant.modifierIds : [];
      const validated = await validateRuntimePackage(dataProperty(input, "package"), { declaredPackageHash: dataProperty(input, "packageHash") ?? null, supportedRulesetIds: runtimeOptions.supportedRulesetIds, supportedRecipeIds: runtimeOptions.supportedRecipeIds, signal: activeAbort.signal, beforeContentWork: runtimeOptions.beforeContentWork }).catch((cause) => { checkGeneration(localGeneration); throw cause; });
      checkGeneration(localGeneration);
      if (validated.packageId !== packageId || validated.package.source.sourceHash !== loadedPackage.source.sourceHash || validated.song.audio?.contentHash !== loadedPackage.song.audio?.contentHash) throw dataError("boxing_reprocess_source_mismatch", "Replacement package does not match the loaded song and verified audio");
      const oldFlow = loadedPackage.charts.find((chart) => chart.mode === "flow");
      const newFlow = validated.package.charts.find((chart) => chart.mode === "flow");
      if (oldFlow.contentHash !== newFlow.contentHash || oldFlow.chartId !== newFlow.chartId || oldFlow.beats.length !== newFlow.beats.length) throw dataError("boxing_reprocess_flow_changed", "Replacement must preserve the loaded Flow chart");
      const target = validated.variants.find((variant) => variant.variantId === previousVariant?.variantId) ?? validated.variants.find((variant) => variant.rulesetId === previousVariant?.rulesetId) ?? validated.variants[0] ?? null;
      const nextMusicalVariants = boundMusicalVariants(dataProperty(input, "musicalVariants"), validated.package, validated.packageHash);
      const resolved = target ? await composeRuntimeVariant(target, previousModifiers, String(packageId), { inputKind: selectedInputKind, laneTurns: selectedLaneTurns }) : target;
      checkGeneration(localGeneration);
      const nextEvents = resolved ? timelineFor(resolved, validated.beatToTimelineMs) : Object.freeze([]);
      musicalVariants = nextMusicalVariants;
      loadedPackage = validated.package; loadedBeatToTimelineMs = validated.beatToTimelineMs; spawnTiming = validated.spawnTiming; packageHash = validated.packageHash;
      variantById = new Map(validated.variants.map((variant) => [variant.variantId, variant])); composedVariants.clear();
      if (resolved && resolved !== target) composedVariants.set(`${target.variantId}|${[...previousModifiers].sort().join(",")}|${selectedInputKind ?? ""}|${laneTurnsKey(selectedLaneTurns)}`, resolved);
      selectedVariant = resolved;
      siblingSet = null;
      setResolvedEvents(nextEvents, selectedVariant);
      publish();
      return selectedVariant;
    },
    /**
     * Hold same-song sibling difficulty packages for live chart swaps. The loaded
     * package must be one of them; all must share song identity and exact timing.
     *
     * @param {readonly unknown[] | object} inputs Package records, `{package, packageHash}` wrappers, or this runtime's prepared-family handle.
     */
    async loadSiblingPackages(inputs) {
      assertReady();
      const localGeneration = generation;
      const previous = siblingSet;
      try {
        let validatedList;
        if (preparedFamilies.has(inputs)) {
          validatedList = requirePreparedFamily(inputs).records.map(record => record.packageResult);
        } else {
          if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 8) throw dataError("sibling_inputs_invalid", "Sibling packages must be an array of 1 to 8 packages");
          const captured = inputs.map(input => {
            const wrapper = isPlainDataRecord(input) && Object.hasOwn(input, "package") ? input : { package: input };
            return captureContentRecord({ package: dataProperty(wrapper, "package"), packageHash: dataProperty(wrapper, "packageHash") ?? null });
          });
          validatedList = await preparation.prepare("packages", captured, activeAbort.signal).catch(cause => { checkGeneration(localGeneration); throw cause; });
        }
        checkGeneration(localGeneration);
        const loadedHash = String(dataProperty(/** @type {DataRecord} */ (packageHash), "value"));
        if (!validatedList.some((entry) => entry.packageId === packageId && entry.packageHash.value === loadedHash)) throw dataError("sibling_loaded_package_missing", "Sibling packages must include the currently loaded package");
        const loadedSource = /** @type {DataRecord} */ (loadedPackage.source);
        const loadedSong = /** @type {DataRecord} */ (loadedPackage.song);
        const loadedTiming = canonicalJson(loadedSong.timing);
        /** @type {unknown} */
        let declaredAudioHash;
        /** @type {Map<string, SiblingChart>} */
        const charts = new Map();
        for (const entry of validatedList) {
          const source = /** @type {DataRecord} */ (entry.source);
          if (entry.package.songId !== loadedPackage.songId || source.provider !== loadedSource.provider || source.sourceId !== loadedSource.sourceId || source.sourceVersionHash !== loadedSource.sourceVersionHash) throw dataError("sibling_song_mismatch", "Sibling packages must share the loaded song and source identity");
          // durationSec is not compared: bsgen derives it per chart (real siblings differ by a second or two).
          if (canonicalJson(entry.song.timing) !== loadedTiming) throw dataError("sibling_timing_mismatch", "Sibling packages must share identical song timing");
          const audioHash = isPlainDataRecord(entry.song.audio) ? entry.song.audio.contentHash : undefined;
          if (audioHash !== undefined) {
            if (declaredAudioHash !== undefined && audioHash !== declaredAudioHash) throw dataError("sibling_song_mismatch", "Sibling packages must declare the same song audio");
            declaredAudioHash = audioHash;
          }
          const difficulty = String(source.difficulty);
          if (charts.has(difficulty)) throw dataError("sibling_difficulty_duplicate", `Sibling difficulty ${difficulty} is declared more than once`);
          charts.set(difficulty, { difficulty, packageId: entry.packageId, packageHash: entry.packageHash, variants: entry.variants, beatToTimelineMs: entry.beatToTimelineMs, composed: new Map() });
        }
        const startDifficulty = String(loadedSource.difficulty);
        // Re-holding the same song keeps a live-swapped difficulty current.
        const activeDifficulty = previous && previous.songId === loadedPackage.songId && charts.has(previous.activeDifficulty) ? previous.activeDifficulty : startDifficulty;
        siblingSet = { songId: String(loadedPackage.songId), activeDifficulty, startDifficulty, charts };
        publish();
        return snapshot.siblingCharts;
      } catch (cause) {
        // A newer load already cleared the held set; otherwise drop it so no stale set survives a refusal.
        if (localGeneration === generation && siblingSet !== null) { siblingSet = null; if (!destroyed && loadedPackage) publish(); }
        throw cause;
      }
    },
    /**
     * Resolve one held sibling difficulty for the selected mode/ruleset (and its
     * requested runtime modifiers) on the shared song timeline.
     *
     * @param {string} difficulty
     */
    async getSiblingChartEvents(difficulty) {
      assertReady();
      const localGeneration = generation;
      const sibling = requireSibling(difficulty);
      const variant = await siblingVariantFor(sibling, localGeneration);
      return Object.freeze({ difficulty: sibling.difficulty, packageId: sibling.packageId, variant: publicVariant(variant), resolvedEvents: timelineFor(variant, sibling.beatToTimelineMs) });
    },
    /**
     * Live difficulty swap at `switchAtMs`: events before it are retained exactly;
     * events at/after it come from the sibling chart. The song's starting package
     * keeps its assets, timing mapper and spawn timing (one spawn distance per song).
     *
     * @param {string} difficulty
     * @param {{switchAtMs: number, spawnLeadMs?: number}} options
     */
    async swapSiblingChart(difficulty, options) {
      assertReady();
      if (playbackState !== "running" && playbackState !== "paused") throw dataError("sibling_swap_not_playing", "Live sibling swaps require running or paused gameplay");
      if (!isPlainDataRecord(options)) throw dataError("sibling_swap_invalid", "Sibling swap options must be a plain record");
      const switchAtMs = dataProperty(options, "switchAtMs");
      if (typeof switchAtMs !== "number" || !Number.isFinite(switchAtMs) || switchAtMs < 0) throw dataError("sibling_swap_invalid", "switchAtMs must be a finite non-negative number");
      const requestedLead = dataProperty(options, "spawnLeadMs");
      if (requestedLead !== undefined && (typeof requestedLead !== "number" || !Number.isFinite(requestedLead) || requestedLead <= 0)) throw dataError("sibling_swap_invalid", "spawnLeadMs must be a finite positive number");
      const leadMs = requestedLead === undefined ? Number(spawnTiming?.reactionTimeMs) : requestedLead;
      if (!Number.isFinite(leadMs) || leadMs <= 0) throw dataError("sibling_swap_invalid", "Spawn lead time is unavailable");
      const held = siblingSet;
      const sibling = requireSibling(difficulty);
      const assertSwappable = () => {
        if (switchAtMs < playbackPositionMs + leadMs) throw dataError("sibling_swap_inside_lead_window", "Switch time is inside the spawn lead window; already-visible targets cannot change");
        if (held && sibling.difficulty === held.activeDifficulty) throw dataError("sibling_swap_same_chart", "The requested difficulty is already active");
      };
      assertSwappable();
      const localGeneration = generation;
      const variant = await siblingVariantFor(sibling, localGeneration);
      if (siblingSet !== held || !held) throw dataError("operation_aborted", "Sibling charts changed during swap resolution");
      if (playbackState !== "running" && playbackState !== "paused") throw dataError("sibling_swap_not_playing", "Live sibling swaps require running or paused gameplay");
      assertSwappable();
      const retained = resolvedEvents.filter((event) => Number(event.centerTimestampMs) < switchAtMs);
      const replacedIds = new Set(resolvedEvents.filter((event) => Number(event.centerTimestampMs) >= switchAtMs).map((event) => String(event.eventId)));
      for (const eventId of [...judgedEventIds, ...activeEventIds]) if (replacedIds.has(eventId)) throw dataError("sibling_swap_events_in_flight", "A judged or active event lies at or after the switch time");
      const retainedIds = new Set(retained.map((event) => String(event.eventId)));
      const future = recoverableIncoming(retained, timelineFor(variant, sibling.beatToTimelineMs).filter((event) => Number(event.centerTimestampMs) >= switchAtMs), variant);
      const takenIds = new Set([...retainedIds, ...future.map((event) => String(event.eventId))]);
      const incoming = future.map((event) => {
        const eventId = String(event.eventId);
        if (!retainedIds.has(eventId)) return event;
        // Boxing event IDs are recipe/source hashes and repeat across difficulties;
        // envelope and authored beat IDs must stay in agreement for gameplay.
        let renamed = `${eventId}~${variant.chartId}`;
        for (let suffix = 2; takenIds.has(renamed); suffix += 1) renamed = `${eventId}~${variant.chartId}~${suffix}`;
        takenIds.add(renamed);
        const beat = isPlainDataRecord(event.authoredBeat) ? event.authoredBeat : null;
        const authoredBeat = beat && typeof beat.eventId === "string" ? Object.freeze({ ...beat, eventId: renamed }) : event.authoredBeat;
        return Object.freeze({ ...event, eventId: renamed, authoredBeat });
      });
      resolvedEvents = Object.freeze([...retained, ...incoming].sort((left, right) => Number(left.centerTimestampMs) - Number(right.centerTimestampMs) || compareCodePoints(String(left.eventId), String(right.eventId))));
      selectedVariant = variant;
      renderEvents = resolvedEvents;
      held.activeDifficulty = sibling.difficulty;
      publish();
      return publicVariant(variant);
    },
    async reload() {
      assertOpen();
      if (!reloadLoader || !sourceSnapshot) throw dataError("reload_unavailable", "No content source is available to reload");
      return startLoad(reloadLoader, sourceSnapshot, reloadOptions, reloadPrepared);
    },
    /** laneTurns: the run's played left/right turns; omitted means none.
     * @param {string} variantId @param {{modifierIds?: readonly string[], inputKind?: 'camera' | 'xr', laneTurns?: readonly import('./runtime-modifiers.js').LaneTurn[]}} [selection] */
    async selectVariant(variantId, selection = {}) {
      assertReady();
      const localGeneration = generation;
      const inputKind = selectionInputKind(selection), laneTurns = selectionLaneTurns(selection);
      if ((playbackState === "running" || playbackState === "paused") && inputKind !== selectedInputKind) throw dataError("variant_swap_running", "Played input context is frozen for the active or paused run");
      const target = await resolveVariant(requireBoundedString(variantId, "variant_identity_invalid", 256), normalizeModifierSelection(selection), localGeneration, inputKind, laneTurns);
      checkGeneration(localGeneration);
      if ((playbackState === "running" || playbackState === "paused") && inputKind !== selectedInputKind) throw dataError("variant_swap_running", "Played input context is frozen for the active or paused run");
      if (playbackState === "running") {
        // A same-ruleset variant swap to a DIFFERENT variant (difficulty/modifier
        // change) is blocked while running: the run's scoring and event truth are
        // locked to the current variant. Selecting the same variant (no-op) is
        // allowed. A ruleset change (mode switch, Flow <-> Boxing) is allowed
        // because the presentation must track the new mode.
        if (target.rulesetId === selectedVariant?.rulesetId && target.variantId !== selectedVariant?.variantId) throw dataError("variant_swap_running", "Variants may not change while gameplay is running");
        const future = timelineFor(target, requireTimingMapper());
        // A MODE change (Flow <-> Boxing) re-resolves the FULL beat timeline for
        // the new mode: the old mode's events are structurally incompatible with
        // the new mode's evaluation path (flow notes vs boxing punches, different
        // charts), so preserving them would leave the old-mode beats on screen
        // (equipment changes, beats do not). Same-ruleset no-op swaps keep the
        // already-judged/past/active objects so the in-progress score is not
        // corrupted.
        const modeChanged = selectedVariant !== null && selectedVariant.mode !== target.mode;
        const preserved = modeChanged ? [] : resolvedEvents.filter((event) => Number(event.centerTimestampMs) < playbackPositionMs || judgedEventIds.has(String(event.eventId)) || activeEventIds.has(String(event.eventId)));
        const preservedIds = new Set(preserved.map((event) => String(event.eventId)));
        const preservedTargets = new Set(preserved.flatMap(eventTargetKeys));
        const replacement = recoverableIncoming(preserved, future.filter((event) => Number(event.centerTimestampMs) >= playbackPositionMs && !preservedIds.has(String(event.eventId)) && eventTargetKeys(event).every((key) => !preservedTargets.has(key))), target);
        resolvedEvents = Object.freeze([...preserved, ...replacement].sort((left, right) => Number(left.centerTimestampMs) - Number(right.centerTimestampMs) || compareCodePoints(String(left.eventId), String(right.eventId))));
        selectedVariant = target;
        selectedInputKind = inputKind;
        selectedLaneTurns = laneTurns;
        resetActiveSiblingDifficulty();
        renderEvents = resolvedEvents;
        publish();
        return target;
      }
      selectedVariant = target;
      selectedInputKind = inputKind;
      selectedLaneTurns = laneTurns;
      resetActiveSiblingDifficulty();
      setResolvedEvents(timelineFor(target, requireTimingMapper()), target);
      publish();
      return target;
    },
    /**
     * Replace only future targets while paused. Past, judged and active event objects
     * remain the exact frozen objects already observed by gameplay.
     *
     * @param {string} variantId
     * @param {{modifierIds?: readonly string[], inputKind?: 'camera' | 'xr', laneTurns?: readonly import('./runtime-modifiers.js').LaneTurn[]}} [selection]
     */
    async swapFutureVariant(variantId, selection = {}) {
      assertReady();
      if (playbackState !== "paused") throw dataError("variant_swap_not_paused", "Future-target swaps require a paused session");
      const localGeneration = generation;
      const inputKind = selectionInputKind(selection), laneTurns = selectionLaneTurns(selection);
      if (inputKind !== selectedInputKind) throw dataError("variant_swap_running", "Played input context is frozen for the active or paused run");
      const target = await resolveVariant(requireBoundedString(variantId, "variant_identity_invalid", 256), normalizeModifierSelection(selection), localGeneration, inputKind, laneTurns);
      checkGeneration(localGeneration);
      if (playbackState !== "paused") throw dataError("variant_swap_not_paused", "Future-target swaps require a paused session");
      if (inputKind !== selectedInputKind) throw dataError("variant_swap_running", "Played input context is frozen for the active or paused run");
      const future = timelineFor(target, requireTimingMapper());
      // A MODE change (Flow <-> Boxing) re-resolves the FULL beat timeline for
      // the new mode: the old mode's events are structurally incompatible with
      // the new mode's evaluation path, so preserving them would leave the old
      // mode's beats on screen (equipment changes, beats do not). Same-ruleset
      // swaps keep the already-judged/past/active objects so the in-progress
      // score is not corrupted.
      const modeChanged = selectedVariant !== null && selectedVariant.mode !== target.mode;
      const preserved = modeChanged ? [] : resolvedEvents.filter((event) => Number(event.centerTimestampMs) < playbackPositionMs || judgedEventIds.has(String(event.eventId)) || activeEventIds.has(String(event.eventId)));
      const preservedIds = new Set(preserved.map((event) => String(event.eventId)));
      const preservedTargets = new Set(preserved.flatMap(eventTargetKeys));
      const replacement = recoverableIncoming(preserved, future.filter((event) => Number(event.centerTimestampMs) >= playbackPositionMs && !preservedIds.has(String(event.eventId)) && eventTargetKeys(event).every((key) => !preservedTargets.has(key))), target);
      resolvedEvents = Object.freeze([...preserved, ...replacement].sort((left, right) => Number(left.centerTimestampMs) - Number(right.centerTimestampMs) || compareCodePoints(String(left.eventId), String(right.eventId))));
      selectedVariant = target;
      selectedInputKind = inputKind;
      selectedLaneTurns = laneTurns;
      resetActiveSiblingDifficulty();
      renderEvents = resolvedEvents;
      publish();
      return target;
    },
    /** @param {{state: "idle" | "running" | "paused" | "stopped", positionMs: number, judgedEventIds?: readonly string[], activeEventIds?: readonly string[]}} state */
    setPlaybackState(state) {
      assertReady();
      const narrowed = normalizePlaybackState(state);
      const nextJudgedEventIds = new Set(narrowed.judgedEventIds); const nextActiveEventIds = new Set(narrowed.activeEventIds);
      if (playbackState === narrowed.state && playbackPositionMs === narrowed.positionMs && equalStringSets(judgedEventIds, nextJudgedEventIds) && equalStringSets(activeEventIds, nextActiveEventIds)) return;
      playbackState = narrowed.state; playbackPositionMs = narrowed.positionMs;
      judgedEventIds = nextJudgedEventIds; activeEventIds = nextActiveEventIds;
      publish();
    },
    /** @param {string} path */
    readAsset(path) {
      assertReady();
      const normalized = normalizeAssetPath(path);
      const asset = assets.find((entry) => entry.path.toLowerCase() === normalized.toLowerCase());
      if (!asset?.bytes) throw dataError("asset_not_found", "Verified asset is unavailable");
      return Uint8Array.from(asset.bytes);
    },
    getSnapshot() { return snapshot; },
    /** Return deeply frozen, validated package-bound plans, or null outside readiness. */
    getMusicalVariants() { return snapshot.state === "ready" ? musicalVariants : null; },
    getCapabilities() { return aeroContentRuntimeCapabilities; },
    /** @param {(value: typeof snapshot) => void} listener */
    subscribe(listener) {
      assertOpen(); if (typeof listener !== "function") throw dataError("listener_invalid", "Listener must be a function");
      listeners.add(listener); notify(listener); return () => listeners.delete(listener);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true; generation += 1; activeAbort.abort(); preparation.destroy();
      for (const cleanup of [...familyCleanups]) cleanup();
      clearLoaded(); sourceSnapshot = null; reloadLoader = null; reloadOptions = {}; reloadPrepared = null; listeners.clear();
      snapshot = makeSnapshot("destroyed", Object.freeze({ code: "service_destroyed", message: "Content runtime is destroyed" }));
    }
  };
  Object.defineProperty(serviceValue, internalRenderProjectionSymbol, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: Object.freeze(() => renderEvents)
  });
  Object.defineProperty(serviceValue, internalTimingMapperSymbol, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: Object.freeze((/** @type {number} */ expectedGeneration) => !destroyed && snapshot.state === "ready" && expectedGeneration === generation && loadedPackage && loadedBeatToTimelineMs ? loadedBeatToTimelineMs : null)
  });
  Object.defineProperty(serviceValue, internalSpawnTimingSymbol, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: Object.freeze((/** @type {number} */ expectedGeneration) => !destroyed && snapshot.state === "ready" && expectedGeneration === generation && loadedPackage && spawnTiming ? spawnTiming : null)
  });
  const service = Object.freeze(serviceValue);
  return service;

  /** @param {(signal: AbortSignal) => Promise<unknown>} loader @param {DataRecord} publicSource @param {RuntimeLoadOptions} loadOptions */
  async function startLoad(loader, publicSource, loadOptions, prepared = null) {
    assertOpen();
    activeAbort.abort(); activeAbort = new AbortController(); const localAbort = activeAbort; const localGeneration = ++generation;
    const externalAbort = () => localAbort.abort(); loadOptions.signal?.addEventListener("abort", externalAbort, { once: true });
    prepared?.signal.addEventListener("abort", externalAbort, { once: true });
    if (loadOptions.signal?.aborted || prepared?.signal.aborted) localAbort.abort();
    clearLoaded(); reloadLoader = null; reloadOptions = {}; reloadPrepared = null; sourceSnapshot = publicSource; snapshot = makeSnapshot("loading", null); notifyAll();
    try {
      localAbort.signal.throwIfAborted();
      // Direct input keeps its existing synchronous validation capture before waiting.
      // Persistence export/URL loaders may do expensive work, so wait before invoking them.
      if (runtimeOptions.beforeContentWork && publicSource.kind !== "direct") {
        await createValidationScheduler(localAbort.signal, runtimeOptions.beforeContentWork).checkpoint();
        checkCurrent(localGeneration, localAbort.signal);
      }
      let ready = prepared?.record;
      if (!ready) {
        const raw = await raceAbort(loader(localAbort.signal), localAbort.signal); checkCurrent(localGeneration, localAbort.signal);
        if (raw instanceof Uint8Array) {
          ready = await preparation.prepare("archive", raw, localAbort.signal);
        } else {
          if (!isPlainDataRecord(raw)) throw dataError("content_source_invalid", "Content source loader returned an invalid record");
          ready = await preparation.prepare("record", captureContentRecord(raw), localAbort.signal);
        }
      }
      checkCurrent(localGeneration, localAbort.signal);
      const { packageResult, assets: loadedAssets, songSuggestion } = ready;
      musicalVariants = ready.musicalVariants;
      loadedPackage = packageResult.package; loadedBeatToTimelineMs = packageResult.beatToTimelineMs; spawnTiming = packageResult.spawnTiming; packageId = packageResult.packageId; packageHash = packageResult.packageHash; contentLineage = publicContentLineage(packageResult.source); assets = loadedAssets;
      variantById = new Map(packageResult.variants.map((variant) => [variant.variantId, variant])); composedVariants.clear();
      selectedVariant = packageResult.variants.find((variant) => variant.mode === "flow") ?? packageResult.variants[0] ?? null;
      setResolvedEvents(selectedVariant ? timelineFor(selectedVariant, requireTimingMapper()) : Object.freeze([]), selectedVariant);
      playbackState = "idle"; playbackPositionMs = 0; judgedEventIds.clear(); activeEventIds.clear();
      themeSnapshot = resolveTheme(songSuggestion, loadOptions);
      backgroundSnapshot = resolveBackground(songSuggestion, loadOptions, loadedAssets);
      reloadLoader = loader;
      reloadOptions = { ...loadOptions, signal: undefined };
      reloadPrepared = prepared;
      snapshot = makeSnapshot("ready", null); notifyAll();
      return snapshot;
    } catch (cause) {
      if (localGeneration !== generation || localAbort.signal.aborted) throw dataError("operation_aborted", "Content load was cancelled");
      clearLoaded(); const failure = publicError(cause); snapshot = makeSnapshot("error", failure); notifyAll(); throw cause;
    } finally { loadOptions.signal?.removeEventListener("abort", externalAbort); prepared?.signal.removeEventListener("abort", externalAbort); }
  }

  /** @param {unknown} selection @returns {'camera' | 'xr' | undefined} */
  function selectionInputKind(selection) {
    if (!isPlainDataRecord(selection)) throw dataError("selection_invalid", "Variant selection must be a plain record");
    const inputKind = dataProperty(selection, "inputKind");
    if (inputKind === undefined) return selectedInputKind;
    if (inputKind !== "camera" && inputKind !== "xr") throw dataError("selection_invalid", "Input kind must be camera or xr");
    return inputKind;
  }
  /** Played lane turns, validated and frozen; omitted means the run has none. @param {unknown} selection @returns {readonly import('./runtime-modifiers.js').LaneTurn[]} */
  function selectionLaneTurns(selection) {
    if (!isPlainDataRecord(selection)) throw dataError("selection_invalid", "Variant selection must be a plain record");
    const value = dataProperty(selection, "laneTurns");
    if (value === undefined) return Object.freeze([]);
    if (!Array.isArray(value) || value.length > 1024) throw dataError("selection_invalid", "Lane turns must be a bounded list");
    return Object.freeze(value.map((cue) => {
      const turn = isPlainDataRecord(cue) ? dataProperty(cue, "turn") : undefined, startMs = isPlainDataRecord(cue) ? dataProperty(cue, "startMs") : undefined, endMs = isPlainDataRecord(cue) ? dataProperty(cue, "endMs") : undefined;
      if ((turn !== "left" && turn !== "right") || typeof startMs !== "number" || typeof endMs !== "number" || !Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs < startMs) throw dataError("selection_invalid", "Lane turn must be left/right with a finite cue-to-cut window");
      return Object.freeze({ turn, startMs, endMs });
    }).sort((a, b) => a.startMs - b.startMs));
  }
  /** @param {string} variantId @param {readonly string[]} modifiers @param {number} expectedGeneration @param {'camera' | 'xr'} [inputKind] @param {readonly import('./runtime-modifiers.js').LaneTurn[]} [laneTurns] */
  async function resolveVariant(variantId, modifiers, expectedGeneration, inputKind, laneTurns = Object.freeze([])) {
    checkGeneration(expectedGeneration);
    const base = variantById.get(variantId);
    if (!base) throw dataError("variant_not_found", "Content variant was not found");
    const key = `${variantId}|${[...modifiers].sort().join(",")}|${inputKind ?? ""}|${laneTurnsKey(laneTurns)}`;
    const cached = composedVariants.get(key); if (cached) return cached;
    if (runtimeOptions.beforeContentWork) {
      await createValidationScheduler(activeAbort.signal, runtimeOptions.beforeContentWork).checkpoint().catch((cause) => { checkGeneration(expectedGeneration); throw cause; });
      checkGeneration(expectedGeneration);
    }
    const composed = await composeRuntimeVariant(base, modifiers, String(packageId), { inputKind, laneTurns });
    checkGeneration(expectedGeneration);
    composedVariants.set(key, composed);
    return composed;
  }
  /** @param {unknown} difficulty */
  function requireSibling(difficulty) {
    if (!siblingSet) throw dataError("sibling_charts_unavailable", "No sibling difficulty charts are held");
    const sibling = typeof difficulty === "string" ? siblingSet.charts.get(difficulty) : undefined;
    if (!sibling) throw dataError("sibling_difficulty_unknown", "Sibling difficulty is not held");
    return sibling;
  }
  /** @param {SiblingChart} sibling @param {number} expectedGeneration */
  async function siblingVariantFor(sibling, expectedGeneration) {
    const current = selectedVariant;
    const base = current ? sibling.variants.find((variant) => variant.mode === current.mode && variant.rulesetId === current.rulesetId) : undefined;
    if (!current || !base) throw dataError("sibling_variant_unavailable", "Sibling difficulty has no chart for the selected mode and ruleset");
    if (current.provenance.kind !== "runtime_composite" && selectedInputKind !== "camera" && !selectedLaneTurns.length) return base;
    const requested = Array.isArray(current.provenance.requestedModifierIds) ? /** @type {readonly string[]} */ (current.provenance.requestedModifierIds) : [];
    const key = `${base.variantId}|${[...requested].sort().join(",")}|${selectedInputKind ?? ""}|${laneTurnsKey(selectedLaneTurns)}`;
    const cached = sibling.composed.get(key); if (cached) return cached;
    const composed = await composeRuntimeVariant(base, requested, sibling.packageId, { inputKind: selectedInputKind, laneTurns: selectedLaneTurns });
    checkGeneration(expectedGeneration);
    sibling.composed.set(key, composed);
    return composed;
  }
  function resetActiveSiblingDifficulty() { if (siblingSet) siblingSet.activeDifficulty = siblingSet.startDifficulty; }
  function publicSiblingCharts() {
    if (!siblingSet) return null;
    const rank = (/** @type {string} */ value) => { const index = SIBLING_DIFFICULTY_ORDER.indexOf(value); return index < 0 ? SIBLING_DIFFICULTY_ORDER.length : index; };
    const charts = [...siblingSet.charts.values()].sort((left, right) => rank(left.difficulty) - rank(right.difficulty) || compareCodePoints(left.difficulty, right.difficulty));
    return Object.freeze({ songId: siblingSet.songId, activeDifficulty: siblingSet.activeDifficulty, charts: Object.freeze(charts.map((chart) => Object.freeze({ difficulty: chart.difficulty, packageId: chart.packageId, packageHash: chart.packageHash, variants: Object.freeze(chart.variants.map(publicVariant)) }))) });
  }
  function clearLoaded() { selectedInputKind = undefined; selectedLaneTurns = Object.freeze([]); musicalVariants = null; siblingSet = null; assets = []; variantById.clear(); composedVariants.clear(); selectedVariant = null; resolvedEvents = Object.freeze([]); renderEvents = Object.freeze([]); loadedPackage = null; loadedBeatToTimelineMs = null; spawnTiming = null; packageId = null; packageHash = null; contentLineage = null; themeSnapshot = null; backgroundSnapshot = fallbackBackground(); playbackState = "idle"; playbackPositionMs = 0; judgedEventIds.clear(); activeEventIds.clear(); }
  /** @param {readonly DataRecord[]} events @param {RuntimeVariant | null} variant */
  function setResolvedEvents(events, variant) { resolvedEvents = events; renderEvents = variant ? events : Object.freeze([]); }
  function requireTimingMapper() { if (!loadedBeatToTimelineMs) throw dataError("song_timing_invalid", "Validated song timing is unavailable"); return loadedBeatToTimelineMs; }
  function publish() { snapshot = makeSnapshot("ready", null); notifyAll(); }
  function notifyAll() { for (const listener of [...listeners]) notify(listener); }
  /** @param {(value: typeof snapshot) => void} listener */
  function notify(listener) { try { listener(snapshot); } catch (error) { try { runtimeOptions.onListenerError?.(error); } catch { /* listener diagnostics cannot break content */ } } }
  /** @param {object} handle */
  function requirePreparedFamily(handle) {
    const family = preparedFamilies.get(handle);
    if (!family) throw dataError("prepared_family_invalid", "Prepared family belongs to another runtime or was released");
    if (family.signal.aborted) throw dataError("operation_aborted", "Prepared family was cancelled");
    return family;
  }
  function assertOpen() { if (destroyed) throw dataError("service_destroyed", "Content runtime is destroyed"); }
  function assertReady() { assertOpen(); if (!loadedPackage || snapshot.state !== "ready") throw dataError("content_not_ready", "Content is not ready"); }
  /** @param {number} currentGeneration */
  function checkGeneration(currentGeneration) { if (destroyed || currentGeneration !== generation || !loadedPackage) throw dataError("operation_aborted", "Content generation changed during variant resolution"); }
  /** @param {number} currentGeneration @param {AbortSignal} signal */
  function checkCurrent(currentGeneration, signal) { if (destroyed || currentGeneration !== generation || signal.aborted) throw dataError("operation_aborted", "Content load was cancelled"); }
  /** @param {"idle" | "loading" | "ready" | "error" | "destroyed"} state @param {Readonly<{code: string, message: string}> | null} error */
  function makeSnapshot(state, error) {
    return Object.freeze({
      schema: "aerobeat/content_runtime_snapshot", version: 1, serviceId: serviceIds.contentLibrary, state, generation,
      source: sourceSnapshot, lineage: contentLineage, packageId, packageHash, song: loadedPackage?.song ?? null,
      variants: Object.freeze([...variantById.values()].map(publicVariant)), selectedVariant: selectedVariant ? publicVariant(selectedVariant) : null,
      siblingCharts: publicSiblingCharts(),
      resolvedEvents, playback: Object.freeze({ state: playbackState, positionMs: playbackPositionMs, judgedEventIds: Object.freeze([...judgedEventIds]), activeEventIds: Object.freeze([...activeEventIds]) }),
      assets: publicAssetSnapshots(assets), theme: themeSnapshot, background: backgroundSnapshot,
      capabilities: aeroContentRuntimeCapabilities, error
    });
  }

  /** @param {string} url @param {AbortSignal} signal */
  async function fetchPackageJson(url, signal) {
    const fetchFunction = runtimeOptions.fetch ?? globalThis.fetch;
    if (!fetchFunction) throw dataError("fetch_unavailable", "Fetch is unavailable");
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    let timeoutId;
    try {
      const request = Promise.resolve().then(() => fetchFunction(url, { mode: "cors", credentials: "omit", redirect: "follow", signal: controller.signal }));
      const timeoutFailure = new Promise((_, reject) => { timeoutId = setTimeout(() => { controller.abort(); reject(dataError("fetch_timeout", "External package request timed out")); }, runtimeOptions.timeoutMs); });
      const response = /** @type {Response} */ (await Promise.race([raceAbort(request, controller.signal), timeoutFailure]));
      if (!response.ok) throw dataError("package_http_failed", `External package returned HTTP ${response.status}`);
      if (response.url) normalizeExternalUrl(response.url);
      const declared = response.headers?.get?.("content-length");
      if (declared !== null && declared !== undefined && declared !== "") {
        if (!/^(0|[1-9][0-9]*)$/u.test(declared) || !Number.isSafeInteger(Number(declared))) throw dataError("package_length_invalid", "External package Content-Length is invalid");
        if (Number(declared) > runtimeOptions.maximumPackageBytes) throw dataError("package_too_large", "External package exceeds the byte limit");
      }
      const text = /** @type {string} */ (await raceAbort(response.text(), controller.signal));
      if (new TextEncoder().encode(text).byteLength > runtimeOptions.maximumPackageBytes) throw dataError("package_too_large", "External package exceeds the byte limit");
      try { return JSON.parse(text); } catch { throw dataError("package_json_invalid", "External package response is not valid JSON"); }
    } catch (cause) {
      if (signal.aborted) throw dataError("operation_aborted", "Content load was cancelled");
      if (cause && typeof cause === "object" && "code" in cause) throw cause;
      throw dataError("cors_unreadable", diagnosticString(cause, "message") ?? "External package was not CORS-readable");
    } finally {
      clearTimeout(timeoutId);
      signal.removeEventListener("abort", abort);
    }
  }
}


/** @typedef {{signal?: AbortSignal, assets?: readonly unknown[], assetHashes?: Readonly<Record<string, unknown>>, packageHash?: unknown, baseUrl?: string, defaultTheme?: unknown, playlistTheme?: unknown, athleteTheme?: unknown, hostTheme?: unknown, defaultBackground?: unknown, playlistBackground?: unknown, athleteBackground?: unknown, hostBackground?: unknown}} RuntimeLoadOptions */

/** @param {unknown} value */
function normalizeRuntimeConfiguration(value) {
  if (!isPlainDataRecord(value)) throw dataError("runtime_options_invalid", "Runtime options must be a plain data record");
  const fetchValue = dataProperty(value, "fetch");
  const preparationWorkerFactory = dataProperty(value, "preparationWorkerFactory");
  if (preparationWorkerFactory !== undefined && typeof preparationWorkerFactory !== "function") throw dataError("runtime_worker_invalid", "Preparation worker factory must be a function");
  const listenerError = dataProperty(value, "onListenerError");
  const beforeContentWork = dataProperty(value, "beforeContentWork");
  if (beforeContentWork !== undefined && typeof beforeContentWork !== "function") throw dataError("content_work_hook_invalid", "Content work callback must be a function");
  const resolverValue = dataProperty(value, "persistenceResolver");
  if (fetchValue !== undefined && typeof fetchValue !== "function") throw dataError("runtime_fetch_invalid", "Injected fetch must be a function");
  if (listenerError !== undefined && typeof listenerError !== "function") throw dataError("runtime_listener_invalid", "Listener error handler must be a function");
  const supportedRulesetIds = normalizeOptionalStringArray(dataProperty(value, "supportedRulesetIds"), 16, "runtime_rulesets_invalid");
  const supportedRecipeIds = normalizeOptionalStringArray(dataProperty(value, "supportedRecipeIds"), 16, "runtime_recipes_invalid");
  return Object.freeze({
    fetch: /** @type {typeof globalThis.fetch | undefined} */ (fetchValue),
    preparationWorkerFactory: /** @type {(() => Worker) | undefined} */ (preparationWorkerFactory),
    onListenerError: /** @type {((error: unknown) => void) | undefined} */ (listenerError),
    beforeContentWork: /** @type {((signal: AbortSignal) => Promise<void> | void) | undefined} */ (beforeContentWork),
    persistenceResolver: normalizePersistenceResolver(resolverValue),
    supportedRulesetIds,
    supportedRecipeIds,
    timeoutMs: positiveSafeInteger(dataProperty(value, "timeoutMs"), 15_000, "runtime_timeout_invalid"),
    maximumPackageBytes: positiveSafeInteger(dataProperty(value, "maximumPackageBytes"), 16 * 1024 * 1024, "runtime_package_limit_invalid"),
    maximumAssetBytes: positiveSafeInteger(dataProperty(value, "maximumAssetBytes"), 128 * 1024 * 1024, "runtime_asset_limit_invalid")
  });
}
/** @param {unknown} value */
function normalizePersistenceResolver(value) {
  if (value === undefined) return undefined;
  if (!isPlainDataRecord(value)) throw dataError("persistence_resolver_invalid", "Persistence resolver must be a plain record");
  const loadPackage = dataProperty(value, "loadPackage"); const readAsset = dataProperty(value, "readAsset"); const exportPackage = dataProperty(value, "exportPackage");
  if ([loadPackage, readAsset, exportPackage].some((entry) => entry !== undefined && typeof entry !== "function")) throw dataError("persistence_resolver_invalid", "Persistence resolver operations must be functions");
  return Object.freeze({ loadPackage: /** @type {((handle: DataRecord) => Promise<unknown>) | undefined} */ (loadPackage), readAsset: /** @type {((handle: DataRecord, path: string) => Promise<Uint8Array>) | undefined} */ (readAsset), exportPackage: /** @type {((handle: DataRecord, options?: PersistenceExportOptions) => Promise<unknown>) | undefined} */ (exportPackage) });
}
/** @param {unknown} value @returns {RuntimeLoadOptions} */
function normalizeLoadOptions(value) {
  if (!isPlainDataRecord(value)) throw dataError("load_options_invalid", "Load options must be a plain data record");
  const signal = dataProperty(value, "signal");
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw dataError("abort_signal_invalid", "Load signal must be an AbortSignal");
  const assets = dataProperty(value, "assets"); if (assets !== undefined && !Array.isArray(assets)) throw dataError("assets_invalid", "Load assets must be an array");
  const hashes = dataProperty(value, "assetHashes");
  if (hashes !== undefined && !isPlainDataRecord(hashes)) throw dataError("asset_hashes_invalid", "Asset hashes must be a plain record");
  const baseUrl = dataProperty(value, "baseUrl"); if (baseUrl !== undefined && typeof baseUrl !== "string") throw dataError("base_url_invalid", "Base URL must be a string");
  const result = Object.create(null);
  for (const key of ["packageHash", "defaultTheme", "playlistTheme", "athleteTheme", "hostTheme", "defaultBackground", "playlistBackground", "athleteBackground", "hostBackground"]) result[key] = dataProperty(value, key);
  Object.assign(result, { signal, assets, assetHashes: hashes, baseUrl });
  return Object.freeze(result);
}
/** @param {unknown} value */
/** @param {readonly import('./runtime-modifiers.js').LaneTurn[]} laneTurns */
function laneTurnsKey(laneTurns) { return laneTurns.map((cue) => `${cue.turn}:${cue.startMs}:${cue.endMs}`).join(","); }
function normalizeModifierSelection(value) { if (!isPlainDataRecord(value)) throw dataError("selection_invalid", "Variant selection must be a plain record"); return normalizeOptionalStringArray(dataProperty(value, "modifierIds"), 13, "modifiers_invalid") ?? Object.freeze([]); }
/** @param {unknown} value */
function normalizePlaybackState(value) {
  if (!isPlainDataRecord(value)) throw dataError("playback_state_invalid", "Playback state must be a plain record");
  const state = dataProperty(value, "state"); const positionMs = dataProperty(value, "positionMs");
  if (typeof state !== "string" || !["idle", "running", "paused", "stopped"].includes(state) || typeof positionMs !== "number" || !Number.isFinite(positionMs) || positionMs < 0) throw dataError("playback_state_invalid", "Playback state is invalid");
  return Object.freeze({ state: /** @type {"idle" | "running" | "paused" | "stopped"} */ (state), positionMs, judgedEventIds: normalizeOptionalStringArray(dataProperty(value, "judgedEventIds"), 100_000, "event_ids_invalid") ?? Object.freeze([]), activeEventIds: normalizeOptionalStringArray(dataProperty(value, "activeEventIds"), 100_000, "event_ids_invalid") ?? Object.freeze([]) });
}
/** @param {Set<string>} left @param {Set<string>} right */
function equalStringSets(left, right) { return left.size === right.size && [...left].every((value) => right.has(value)); }
/** @param {unknown} value @param {number} maximum @param {string} code */
function normalizeOptionalStringArray(value, maximum, code) { if (value === undefined) return undefined; if (!Array.isArray(value) || value.length > maximum || value.some((entry) => typeof entry !== "string" || entry.length === 0 || entry.length > 512)) throw dataError(code, "Expected a bounded string array"); return Object.freeze([...new Set(value)]); }
/** @param {unknown} value @param {string} code @param {number} maximum */
function requireBoundedString(value, code, maximum) { if (typeof value !== "string" || value.length === 0 || value.length > maximum) throw dataError(code, "Expected a bounded string"); return value; }
/** @param {unknown} value @param {number} fallback @param {string} code */
function positiveSafeInteger(value, fallback, code) { if (value === undefined) return fallback; if (!Number.isSafeInteger(value) || Number(value) <= 0) throw dataError(code, "Expected a positive safe integer"); return Number(value); }
/** @param {unknown} value */
function normalizePathList(value) { if (!Array.isArray(value) || value.length > 2048) throw dataError("persistence_paths_invalid", "Persistence asset paths must be a bounded array"); const paths = value.map((entry) => normalizeAssetPath(entry)); if (new Set(paths.map((entry) => entry.toLowerCase())).size !== paths.length) throw dataError("asset_duplicate", "Persistence asset paths must be unique"); return paths; }
/** @param {Promise<unknown>} promise @param {AbortSignal} signal */
async function raceAbort(promise, signal) { if (signal.aborted) throw dataError("operation_aborted", "Content load was cancelled"); return new Promise((resolve, reject) => { const aborted = () => { cleanup(); reject(dataError("operation_aborted", "Content load was cancelled")); }; const cleanup = () => signal.removeEventListener("abort", aborted); signal.addEventListener("abort", aborted, { once: true }); promise.then((value) => { cleanup(); resolve(value); }, (cause) => { cleanup(); reject(cause); }); }); }

/** @param {DataRecord} source */
function publicContentLineage(source){const result=Object.create(null);for(const key of Reflect.ownKeys(source)){if(key==="spawnTiming")continue;const descriptor=Object.getOwnPropertyDescriptor(source,key);if(typeof key==="string"&&descriptor&&"value" in descriptor&&descriptor.enumerable)result[key]=descriptor.value;}return Object.freeze(result);}
/** @param {RuntimeVariant} variant */
function publicVariant(variant) { return Object.freeze({ variantId: variant.variantId, chartId: variant.chartId, mode: variant.mode, rulesetId: variant.rulesetId, recipeId: variant.recipeId, modifierIds: variant.modifierIds, ranked: variant.ranked, localOnly: variant.localOnly, mapHash: variant.mapHash, scoreIdentityHash: variant.scoreIdentityHash, provenance: variant.provenance }); }
/** @param {RuntimeVariant} variant @param {(beat:number)=>number} beatToTimelineMs @returns {readonly DataRecord[]} */
function timelineFor(variant, beatToTimelineMs) {
  const beats = Array.isArray(variant.chart.beats) ? variant.chart.beats : [];
  return Object.freeze(beats.map((beatValue, index) => {
    const beat = /** @type {DataRecord} */ (beatValue);
    for (const forbidden of ["centerTimestampMs", "intervalStartTimestampMs", "intervalEndTimestampMs", "endTimestampMs"]) if (Object.hasOwn(beat, forbidden)) throw dataError("resolved_event_shadow_invalid", `Authored beat cannot own resolved field ${forbidden}`);
    const eventId = typeof beat.eventId === "string" ? beat.eventId : `${variant.chartId}:event:${index}`;
    const centerTimestampMs = beatToTimelineMs(Number(beat.start));
    const intervalEndTimestampMs = Object.hasOwn(beat, "end") ? beatToTimelineMs(Number(beat.end)) : undefined;
    return Object.freeze({
      schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: variant.variantId, chartId: variant.chartId, centerTimestampMs,
      ...(intervalEndTimestampMs === undefined ? {} : { intervalStartTimestampMs: centerTimestampMs, intervalEndTimestampMs }),
      authoredBeat: beat
    });
  }).sort((left, right) => left.centerTimestampMs - right.centerTimestampMs || compareCodePoints(left.eventId, right.eventId)));
}
/**
 * Keep existing frozen targets, but never introduce a one-hand demand inside
 * their recovery windows (including a sustained target crossing a swap seam).
 * @param {readonly DataRecord[]} preserved
 * @param {readonly DataRecord[]} incoming
 * @param {RuntimeVariant} variant
 * @returns {readonly DataRecord[]}
 */
function recoverableIncoming(preserved, incoming, variant) {
  if (!variant.modifierIds.some((id) => id === "one_handed_left" || id === "one_handed_right")) return incoming;
  const held = [...preserved].sort((a, b) => Number(a.centerTimestampMs) - Number(b.centerTimestampMs));
  let cursor = 0;
  let availableAt = -Infinity;
  return incoming.filter((event) => {
    const start = Number(event.centerTimestampMs);
    const end = Number(event.intervalEndTimestampMs ?? start);
    while (cursor < held.length && Number(held[cursor].centerTimestampMs) <= start) {
      availableAt = Math.max(availableAt, Number(held[cursor].intervalEndTimestampMs ?? held[cursor].centerTimestampMs) + 400);
      cursor += 1;
    }
    if (start < availableAt || (cursor < held.length && end + 400 > Number(held[cursor].centerTimestampMs))) return false;
    availableAt = end + 400;
    return true;
  });
}

/** @param {DataRecord} event @returns {string[]} */
function eventTargetKeys(event) { const beat = isPlainDataRecord(event.authoredBeat) ? event.authoredBeat : null; const lineage = beat && Array.isArray(beat.sourceEventIds) ? beat.sourceEventIds.filter((entry) => typeof entry === "string").map((entry) => `source:${entry}`) : []; return lineage.length > 0 ? lineage : [`target:${String(event.centerTimestampMs)}:${String(beat?.type ?? "")}`]; }
/** @param {readonly string[]} values */
function stringSet(values) { if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) throw dataError("event_ids_invalid", "Event IDs must be strings"); return new Set(values); }
/** @param {unknown} value */
function extractExportBytes(value) { if (value instanceof Uint8Array) return Uint8Array.from(value); if (isPlainDataRecord(value) && value.bytes instanceof Uint8Array) return Uint8Array.from(value.bytes); throw dataError("aeropkg_export_invalid", "Persistence export did not provide AEROPKG1 bytes"); }
/** @param {unknown} packageValue */
function audioDeclaration(packageValue) { if (!isPlainDataRecord(packageValue) || !isPlainDataRecord(packageValue.song) || !isPlainDataRecord(packageValue.song.audio)) return null; const audio = packageValue.song.audio; return typeof audio.filePath === "string" && typeof audio.contentHash === "string" ? { path: audio.filePath, hash: audio.contentHash } : null; }
/** @param {DataRecord | null} suggestion */
function backgroundFromSuggestion(suggestion) { if (!suggestion) return null; if (isBackgroundSuggestion(suggestion.background)) return suggestion.background; if (isBackgroundSuggestion(suggestion)) return suggestion; return null; }
/** @param {DataRecord | null} suggestion @param {RuntimeLoadOptions} options */
function resolveTheme(suggestion, options) { const songTheme = suggestion && isThemeDescriptor(suggestion.theme) ? suggestion.theme : null; const candidates = [options.defaultTheme, options.playlistTheme, songTheme, options.athleteTheme, options.hostTheme]; let selected = null; for (const candidate of candidates) if (isThemeDescriptor(candidate)) selected = cloneFrozenData(candidate); return selected; }
/** @param {DataRecord | null} suggestion @param {RuntimeLoadOptions} options @param {readonly LoadedAsset[]} loadedAssets */
function resolveBackground(suggestion, options, loadedAssets) { const songBackground = backgroundFromSuggestion(suggestion); const candidates = [{ value: options.defaultBackground, packageOwned: false }, { value: options.playlistBackground, packageOwned: false }, { value: songBackground, packageOwned: true }, { value: options.athleteBackground, packageOwned: false }, { value: options.hostBackground, packageOwned: false }]; let selected = fallbackBackground(); let packageOwned = false; for (const candidate of candidates) if (isBackgroundSuggestion(candidate.value)) { selected = /** @type {DataRecord} */ (cloneFrozenData(candidate.value)); packageOwned = candidate.packageOwned; } if (packageOwned && (selected.kind === "image" || selected.kind === "video") && selected.url) { const matching = loadedAssets.find((entry) => entry.url === selected.url || entry.path === pathFromUrl(String(selected.url))); if (!matching || matching.status === "fallback") return Object.freeze({ ...fallbackBackground(), degradedFrom: selected, degradationReason: matching?.errorCode ?? "background_unreadable" }); } return selected; }
function fallbackBackground() { return Object.freeze({ schema: "aerobeat/background_suggestion", version: 1, source: backgroundSuggestionPrecedence[0], kind: "css", url: null, hash: null, themeId: null }); }
/** @param {string} value */
function normalizeExternalUrl(value) { if (typeof value !== "string") throw dataError("package_url_invalid", "Package URL must be a string"); let url; try { url = new URL(value); } catch { throw dataError("package_url_invalid", "Package URL is invalid"); } if (url.protocol !== "https:" && !(url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost"))) throw dataError("package_url_insecure", "External packages require HTTPS or localhost HTTP"); return url.href; }
/** @param {string} url */
function pathFromUrl(url) { try { const path = new URL(url, "https://aerobeat.invalid/").pathname.split("/").filter(Boolean).at(-1); return path || "background.asset"; } catch { return "background.asset"; } }
/** @param {unknown} cause */
function publicError(cause) { return Object.freeze({ code: diagnosticString(cause, "code") ?? "content_load_failed", message: diagnosticString(cause, "message") ?? "Content load failed" }); }
