// @ts-check

import { isObstacleGameplayGeometry, isObstacleGridMask, isObstacleSourceGeometry, maximumObstaclesPerChart } from "@aerobeat/web-contracts/obstacle-contracts";
import {
  conversionRecipeIds,
  createAuthoredBeatToTimelineMs,
  defaultNotePalette,
  isAuthoredNotePalette,
  isEffectiveNotePalette,
  mapModifierIds,
  rulesetIds
} from "@aerobeat/web-contracts";
import { canonicalJson, canonicalJsonSteps, cloneFrozenData, createValidationScheduler, dataError, hasExactDataKeys, isPlainDataRecord, runtimePackageDataLimits, sha256Hex } from "./runtime-data.js";
import { validateSpawnTiming } from "./spawn-timing.js";
import { runtimeOnlyModifierIds, transformRuntimeBeats } from "./runtime-modifiers.js";

/** Private timing and root references never enter authored bytes or snapshots. */
const variantTiming = new WeakMap();
const compositeRoots = new WeakMap();
/** Exact chart occurrences of selected musical choreography; never raw schema. */
const variantNearHandExemptions = new WeakMap();
const runtimeModifierIds = Object.freeze([...mapModifierIds, ...runtimeOnlyModifierIds]);

const FLOW_COLLIDERS_RULESET_ID = "flow_colliders_v1";
/** Retired Flow Grid ruleset, recognized only in historical stored bytes. */
const FLOW_GRID_RULESET_ID = "flow_grid_v2";
/** Keep old no-knee collider identity for stored packages and score history. */
const BOXING_COLLIDER_RULESET_ID = "boxing_collider_v1";
/** Newly imported knee-enabled charts have an independent score/ruleset identity. */
const BOXING_COLLIDER_KNEE_RULESET_ID = "boxing_collider_knee_v1";
// 0.1.1 (m5ix.25): VR controllers get their own collider chart (200 ms event floor; webcam keeps 250 ms).
const BOXING_COLLIDER_VR_RULESET_ID = "boxing_collider_vr_v1";
/** Current sole variant; the two-variant legacy bind remains accepted for historical reads. */
const FLOW_RULESET_VARIANTS = Object.freeze([FLOW_COLLIDERS_RULESET_ID]);

/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/** @typedef {import("@aerobeat/web-contracts").AeroEffectiveNotePalette} AeroEffectiveNotePalette */
/** @typedef {Readonly<{variantId: string, chartId: string, mode: "flow" | "boxing", rulesetId: string, recipeId: string | null, modifierIds: readonly string[], ranked: boolean, localOnly: boolean, mapHash: Readonly<Record<string, unknown>>, scoreIdentityHash: Readonly<Record<string, unknown>>, provenance: Readonly<Record<string, unknown>>, chart: DataRecord}>} RuntimeVariant */

/**
 * Narrow and verify one canonical package and return its immutable variant catalog.
 *
 * @param {unknown} packageValue
 * @param {{declaredPackageHash?: string | Readonly<Record<string, unknown>> | null, supportedRulesetIds?: readonly string[], supportedRecipeIds?: readonly string[], signal?: AbortSignal, beforeContentWork?: (signal: AbortSignal) => Promise<void> | void}} [options]
 */
export async function validateRuntimePackage(packageValue, options = {}) {
  const scheduler = createValidationScheduler(options.signal, options.beforeContentWork);
  options.signal?.throwIfAborted();
  // Capture synchronously before the first yield: callers cannot mutate the input
  // between scheduled walks, and getter/descriptor rejection stays unchanged.
  const packageRecord = /** @type {DataRecord} */ (cloneFrozenData(packageValue, runtimePackageDataLimits));
  await scheduler.checkpoint();
  /** @param {unknown} value */
  const serialize = (value) => scheduler.run(canonicalJsonSteps(value));
  requireString(packageRecord.schemaId, "package_schema_invalid");
  if ([1,2,3,4].some((version)=>packageRecord.schemaId===`aerobeat.song-package.v${version}`&&packageRecord.schemaVersion===version)) throw dataError("spawn_timing_reimport_required", "Prior package versions require reimport for hash-bound source spawn timing");
  if (packageRecord.schemaId === "aerobeat.song-package.v5" && packageRecord.schemaVersion === 5 && packageRecord.packageVersion === "5.0.0") throw dataError("flow_colliders_reimport_required", "Package predates explicit flow_colliders_v1 authoring and must be reimported");
  if (packageRecord.schemaId !== "aerobeat.song-package.v6" || packageRecord.schemaVersion !== 6 || packageRecord.packageVersion !== "6.0.0") throw dataError("package_schema_invalid", "Song package schema/version is unsupported");
  if (!hasExactDataKeys(packageRecord, ["schemaId", "schemaVersion", "packageVersion", "packageId", "songId", "songName", "source", "notePalette", "song", "charts", "sets", "recipeDefinitions", "rulesetDefinitions", "conversionTrace", "presentationSuggestion"])) throw dataError("package_shape_invalid", "Successor package must contain only exact authored fields");
  const packageId = requireString(packageRecord.packageId, "package_identity_invalid");
  const songId = requireString(packageRecord.songId, "package_identity_invalid");
  const song = requireRecord(packageRecord.song, "song_invalid");
  if (["notePalette", "paletteHash", "appearanceColor", "provenance"].some((key) => Object.hasOwn(song, key))) throw dataError("song_palette_forbidden", "Public song metadata cannot carry private palette fields");
  if (!hasExactOptionalDataKeys(song, ["schemaId", "schemaVersion", "recordVersion", "songId", "songName", "durationSec", "timing"], ["audio"])) throw dataError("song_invalid", "Song metadata must contain only exact authored fields");
  if (song.songId !== songId) throw dataError("song_identity_mismatch", "Package and song identities do not match");
  const packageSource = validateSource(packageRecord.source);
  const converterProfile = await validatePackageConverterProfile(packageRecord);
  const beatToTimelineMs = readTimingMapper(song);
  const notePalette = await validateAuthoredPalette(packageRecord.notePalette);
  validatePaletteSourceBinding(notePalette, packageSource);
  const effectiveNotePalette = await createEffectivePalette(notePalette);
  const bpm = readBpm(song);
  const spawnTiming = validateSpawnTiming(packageSource.spawnTiming, bpm);
  validateSpawnTimingTrace(packageRecord.conversionTrace, spawnTiming);
  const charts = requireArray(packageRecord.charts, "charts_invalid");
  // New imports carry Flow plus distinct no-knee/knee collider charts. Older
  // single-collider and four-recipe matrix packages remain readable as-is.
  if (charts.length < 2 || charts.length > 5) throw dataError("chart_count_invalid", "Package must contain Flow plus one to three collider (no-knee, knee, VR), or four legacy Boxing charts");
  const chartIds = new Set();
  /** @type {RuntimeVariant[]} */
  const variants = [];
  const matrix = new Set();
  let flowCount = 0;
  let flowContentHash = "";
  for (let index = 0; index < charts.length; index += 1) {
    const chart = requireRecord(charts[index], "chart_invalid");
    const chartId = requireString(chart.chartId, "chart_identity_invalid");
    if (chartIds.has(chartId)) throw dataError("chart_identity_duplicate", "Chart IDs must be unique");
    chartIds.add(chartId);
    const beats = requireArray(chart.beats, "chart_beats_invalid");
    validateEvents(beats, chart.mode === "boxing", beatToTimelineMs);
    await scheduler.checkpoint();
    let rulesetId = FLOW_COLLIDERS_RULESET_ID;
    let recipeId = null;
    /** @type {string[]} */
    let modifierIds = [];
    let declaredChartHash = "";
    let scoringChartHash = "";
    /** @type {readonly Readonly<{rulesetId:string, variantId:string, ranked:boolean, localOnly:boolean}>[]} */
    let runtimeIdentities = Object.freeze([]);
    if (chart.mode === "flow") {
      flowCount += 1;
      const legacyFlowGridAccepted = chart.rulesetId === FLOW_GRID_RULESET_ID && hasExactLegacyFlowRulesetVariants(chart.rulesetVariants);
      if (chart.schemaId !== "aerobeat.chart.flow.v5" || chart.schemaVersion !== 5 || (chart.rulesetId !== FLOW_COLLIDERS_RULESET_ID && !legacyFlowGridAccepted) || !hasExactFlowRulesetVariants(chart.rulesetVariants)) throw dataError("flow_chart_schema_invalid", "Flow chart must bind the sole Flow (colliders) ruleset identity; historical two-variant Flow Grid binds require reimport");
      if (!hasExactDataKeys(chart, ["schemaId", "schemaVersion", "recordVersion", "rulesetId", "rulesetVariants", "chartId", "chartName", "mode", "difficulty", "notePalette", "contentHash", "beats"])) throw dataError("flow_chart_shape_invalid", "Flow chart must contain only the exact successor fields and one shared beats array");
      validateFlowPaletteReference(chart.notePalette, notePalette);
      const expectedFlowContentHash = `sha256:${await sha256Hex(await serialize({ beats, rulesetId: chart.rulesetId, rulesetVariants: chart.rulesetVariants, notePalette: chart.notePalette }))}`;
      if (requireHashString(chart.contentHash, "flow_content_hash_invalid") !== expectedFlowContentHash) throw dataError("flow_content_hash_mismatch", `Flow chart ${chartId} failed successor content-hash verification`);
      flowContentHash = expectedFlowContentHash;
      declaredChartHash = expectedFlowContentHash.slice(7);
      scoringChartHash = await sha256Hex(await serialize(flowScoringProjection(chart)));
      // Sole Flow runtime variant: the colliders ruleset bound to the authored chart ID,
      // even for legacy two-variant Flow Grid reads (historical readability).
      runtimeIdentities = Object.freeze([
        Object.freeze({ rulesetId: FLOW_COLLIDERS_RULESET_ID, variantId: chartId, ranked: true, localOnly: false })
      ]);
    } else if (chart.mode === "boxing") {
      if (Object.hasOwn(chart, "notePalette") || Object.hasOwn(chart, "paletteHash")) throw dataError("boxing_palette_forbidden", "Boxing charts cannot carry Flow note-palette fields");
      const prototype = requireRecord(chart.prototype, "prototype_invalid");
      await validateChartConverterProfile(prototype, converterProfile);
      if (prototype.contractId !== "aerobeat.boxing.prototype.v1") throw dataError("prototype_contract_invalid", "Boxing prototype contract is unsupported");
      requireString(prototype.recipeVersion, "recipe_version_invalid");
      requireString(prototype.rulesetVersion, "ruleset_version_invalid");
      requireHashString(prototype.recipeHash, "recipe_hash_invalid");
      requireHashString(prototype.rulesetHash, "ruleset_hash_invalid");
      rulesetId = requireString(prototype.rulesetId, "ruleset_invalid");
      validateKneeEvents(beats, rulesetId);
      const colliderVariant = rulesetId === BOXING_COLLIDER_RULESET_ID || rulesetId === BOXING_COLLIDER_KNEE_RULESET_ID || rulesetId === BOXING_COLLIDER_VR_RULESET_ID;
      if (colliderVariant) {
        // z7nw — the single collider variant carries no conversion recipe identity at all.
        if (Object.hasOwn(prototype, "recipeId")) throw dataError("recipe_invalid", "Collider Boxing chart must carry no conversion recipe identity");
      } else {
        recipeId = requireString(prototype.recipeId, "recipe_invalid");
        if (!conversionRecipeIds.includes(/** @type {"row_family_balanced_height_v1" | "cut_family_source_height_v1"} */ (recipeId))) throw dataError("recipe_invalid", "Conversion recipe is unsupported");
      }
      if (!rulesetIds.includes(/** @type {"flow_grid_v1" | "flow_colliders_v1" | "boxing_semantic_track_v1" | "boxing_spatial_grid_v1" | "boxing_collider_v1" | "boxing_collider_knee_v1" | "boxing_collider_vr_v1"} */ (rulesetId))) throw dataError("ruleset_invalid", "Boxing ruleset is unsupported");
      if (options.supportedRulesetIds && !options.supportedRulesetIds.includes(rulesetId)) throw dataError("ruleset_unavailable", `Ruleset ${rulesetId} is unavailable`);
      if (options.supportedRecipeIds && !colliderVariant && !options.supportedRecipeIds.includes(/** @type {string} */ (recipeId))) throw dataError("recipe_unavailable", `Recipe ${recipeId} is unavailable`);
      modifierIds = normalizeModifiers(prototype.modifiers, true);
      validateEventModifierIdentity(beats, modifierIds, true);
      const sourceHash = requireHashString(prototype.sourceHash, "source_hash_invalid");
      declaredChartHash = requireHashString(prototype.contentHash, "chart_hash_invalid").slice(7);
      // z7nw — the collider content projection omits the recipeId key ENTIRELY, matching authoring exactly.
      const projected = colliderVariant
        ? { beats, sourceHash: `sha256:${sourceHash.slice(7)}`, rulesetId, ...(converterProfile ? { converterProfile } : {}) }
        : chartHashProjection(beats, /** @type {string} */ (recipeId), rulesetId, `sha256:${sourceHash.slice(7)}`, converterProfile);
      const actualChartHash = await sha256Hex(await serialize(projected));
      if (actualChartHash !== declaredChartHash) throw dataError("chart_hash_mismatch", `Chart ${chartId} failed content-hash verification`);
      scoringChartHash = declaredChartHash;
      if (!colliderVariant) matrix.add(`${recipeId}|${rulesetId}`);
      runtimeIdentities = Object.freeze([Object.freeze({ rulesetId, variantId: chartId, ranked: true, localOnly: false })]);
    } else {
      throw dataError("chart_mode_invalid", "Only Flow and Boxing charts are supported");
    }
    const mapHash = contentHash(declaredChartHash);
    for (const identity of runtimeIdentities) {
      const scoreValue = await sha256Hex(canonicalJson({ packageId, chartId, rulesetId: identity.rulesetId, recipeId, modifierIds, mapHash: scoringChartHash, ranked: identity.ranked }));
      variants.push(Object.freeze({
        variantId: identity.variantId,
        chartId,
        mode: chart.mode,
        rulesetId: identity.rulesetId,
        recipeId,
        modifierIds: Object.freeze([...modifierIds]),
        ranked: identity.ranked,
        localOnly: identity.localOnly,
        mapHash,
        scoreIdentityHash: contentHash(scoreValue),
        provenance: Object.freeze({ schema: "aerobeat/runtime_variant_provenance", version: 1, kind: "authored", baseVariantId: null, requestedModifierIds: Object.freeze([]), effectiveModifierIds: Object.freeze([...modifierIds]) }),
        chart
      }));
      variantTiming.set(variants[variants.length - 1], beatToTimelineMs);
    }
  }
  if (flowCount !== 1) throw dataError("flow_variant_invalid", "Package must contain exactly one Flow chart");
  validateFlowTraceBinding(packageRecord.conversionTrace, notePalette, flowContentHash, packageSource);
  // Exactly one no-knee collider remains valid for stored packages; imports
  // add exactly one knee-enabled collider, and 0.1.1 imports also one VR collider. The old four-recipe matrix stays separate.
  const boxingCharts = /** @type {DataRecord[]} */ (charts.filter((chartValue) => isPlainDataRecord(chartValue) && chartValue.mode === "boxing"));
  const noKnee = boxingCharts.filter((chartValue) => isPlainDataRecord(chartValue.prototype) && chartValue.prototype.rulesetId === BOXING_COLLIDER_RULESET_ID);
  const withKnee = boxingCharts.filter((chartValue) => isPlainDataRecord(chartValue.prototype) && chartValue.prototype.rulesetId === BOXING_COLLIDER_KNEE_RULESET_ID);
  const vr = boxingCharts.filter((chartValue) => isPlainDataRecord(chartValue.prototype) && chartValue.prototype.rulesetId === BOXING_COLLIDER_VR_RULESET_ID);
  if (charts.length === 4 && noKnee.length === 1 && withKnee.length === 1 && vr.length === 1 && boxingCharts.length === 3 && matrix.size === 0) {
    validatePairedBoxingTraceBinding(packageRecord.conversionTrace, [noKnee[0], withKnee[0], vr[0]]);
  } else if (charts.length === 3 && noKnee.length === 1 && withKnee.length === 1 && vr.length === 0 && boxingCharts.length === 2 && matrix.size === 0) {
    validatePairedBoxingTraceBinding(packageRecord.conversionTrace, [noKnee[0], withKnee[0]]);
  } else if (charts.length === 2 && noKnee.length === 1 && withKnee.length === 0 && vr.length === 0 && boxingCharts.length === 1 && matrix.size === 0) { /* stored single-collider shape */ }
  else if (charts.length === 5 && noKnee.length === 0 && withKnee.length === 0 && vr.length === 0 && boxingCharts.length === 4) {
    const expectedMatrix = conversionRecipeIds.flatMap((recipe) => ["boxing_semantic_track_v1", "boxing_spatial_grid_v1"].map((ruleset) => `${recipe}|${ruleset}`));
    if (matrix.size !== 4 || !expectedMatrix.every((identity) => matrix.has(identity))) throw dataError("boxing_matrix_incomplete", "Legacy package does not contain all four Boxing prototype variants");
  } else throw dataError("boxing_shape_mixed", "Boxing charts mix collider and legacy variants; each package shape must be consistent");
  validateSets(packageRecord.sets, chartIds);
  await scheduler.run(rejectPrivateEvidenceSteps(packageRecord));
  const packageHashValue = await sha256Hex(await serialize(packageRecord));
  const expectedPackageHash = normalizeDeclaredHash(options.declaredPackageHash);
  if (expectedPackageHash && expectedPackageHash !== packageHashValue) throw dataError("package_hash_mismatch", "Song package failed declared hash verification");
  rejectLegacyCrossedGuards(charts);
  const semanticParityHashValue = await sha256Hex(await serialize(semanticParityProjection(packageRecord)));
  await scheduler.checkpoint();
  const flowTrace = requireRecord(requireArray(requireRecord(packageRecord.conversionTrace, "flow_trace_invalid").flow, "flow_trace_invalid")[0], "flow_trace_invalid");
  for (const variant of variants) if (variant.mode === "flow") {
    // Consume full canonical beat occurrences, not event IDs or time alone.
    const counts = new Map();
    let visited = 0;
    for (const event of requireArray(flowTrace.events, "flow_trace_invalid")) {
      if (++visited % 128 === 0) await scheduler.checkpoint();
      if (!isPlainDataRecord(event) || !isPlainDataRecord(event.result)) continue;
      const result = event.result;
      if (result.action !== "emit" || result.reason !== "selected-v1 derived song-modifier choreography" || !isPlainDataRecord(result.beat)) continue;
      const key = await serialize(result.beat);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (!counts.size) continue;
    const exempt = [];
    for (const beat of requireArray(variant.chart.beats, "chart_beats_invalid")) {
      const key = await serialize(beat), count = counts.get(key) ?? 0;
      if (count) counts.set(key, count - 1);
      exempt.push(count > 0);
    }
    variantNearHandExemptions.set(variant, Object.freeze(exempt));
  }
  return Object.freeze({
    package: packageRecord,
    packageId,
    packageHash: contentHash(packageHashValue),
    semanticParityHash: contentHash(semanticParityHashValue),
    song,
    bpm,
    beatToTimelineMs,
    effectiveNotePalette,
    spawnTiming,
    variants: Object.freeze(variants),
    source: isPlainDataRecord(packageRecord.source) ? packageRecord.source : Object.freeze(Object.create(null))
  });
}

/** @typedef {Awaited<ReturnType<typeof validateRuntimePackage>>} ValidatedPackage */
/** @typedef {Omit<ValidatedPackage, "beatToTimelineMs"> & {nearHandExemptionFlags?: readonly (readonly boolean[] | null)[]}} PreparedPackageTransport */

/** Internal transport only: retain aliases and private choreography occurrence flags.
 * @param {ValidatedPackage} result @returns {PreparedPackageTransport}
 */
export function serializePreparedPackage(result) {
  const { beatToTimelineMs: _mapper, ...data } = result;
  return { ...data, nearHandExemptionFlags: result.variants.map(variant => variantNearHandExemptions.get(variant) ?? null) };
}

/** Restore SDK-owned worker data, not a caller-supplied validation marker.
 * @param {PreparedPackageTransport} transported
 * @param {{signal?: AbortSignal, beforeContentWork?: (signal: AbortSignal) => Promise<void> | void}} [options]
 * @returns {Promise<ValidatedPackage>}
 */
export async function hydratePreparedPackage(transported, options = {}) {
  options.signal?.throwIfAborted();
  const { nearHandExemptionFlags, ...data } = transported;
  const beatToTimelineMs = readTimingMapper(data.song);
  const result = { ...data, beatToTimelineMs };
  for (let index = 0; index < result.variants.length; index++) {
    const variant = result.variants[index];
    variantTiming.set(variant, beatToTimelineMs);
    const flags = nearHandExemptionFlags?.[index];
    if (flags) variantNearHandExemptions.set(variant, Object.freeze(flags));
    // Validated catalogs contain base variants only; no composite root is set.
  }
  await freezePreparedData(result, options);
  return result;
}

/** Freeze private received objects in place, preserving shared charts and asset bytes.
 * Typed arrays remain byte capabilities, as at the ordinary asset boundary.
 * @template T @param {T} value
 * @param {{signal?: AbortSignal, beforeContentWork?: (signal: AbortSignal) => Promise<void> | void}} [options]
 * @returns {Promise<T>}
 */
export async function freezePreparedData(value, options = {}) {
  const seen = new WeakSet();
  /** @param {unknown} current @returns {Generator<void, void, unknown>} */
  function* freeze(current) {
    if (!current || typeof current !== "object" || seen.has(current) || Object.isFrozen(current)
      || ArrayBuffer.isView(current) || current instanceof ArrayBuffer) return;
    yield;
    seen.add(current);
    let visited = 0;
    for (const child of Object.values(current)) {
      if (++visited % 64 === 0) yield;
      // Primitive values need no freezing or nested generator frame. Still
      // checkpoint flat primitive/repeated-reference arrays in bounded groups.
      if (child && typeof child === "object") yield* freeze(child);
    }
    Object.freeze(current);
  }
  await createValidationScheduler(options.signal, options.beforeContentWork).run(freeze(value));
  return value;
}

/**
 * Enforce the playback reimport boundary for the retired Flow Grid ruleset.
 *
 * Historical two-variant Flow Grid bytes remain readable by {@link validateRuntimePackage}
 * (list/export/management), but stored packages bound to `flow_grid_v2` must be
 * reimported before playback. Authoring/persistence layers call this before any
 * playback admission.
 *
 * @param {unknown} packageValue
 */
export function assertCurrentFlowRulesetBinding(packageValue) {
  const charts = isPlainDataRecord(packageValue) ? packageValue.charts : undefined;
  if (Array.isArray(charts) && charts.some((chartValue) => isPlainDataRecord(chartValue) && chartValue.mode === "flow" && chartValue.rulesetId === FLOW_GRID_RULESET_ID)) throw dataError("flow_grid_reimport_required", "Stored package binds the retired Flow Grid ruleset and must be reimported for playback");
}

/**
 * Compose modifiers without changing the immutable base variant.
 *
 * @param {RuntimeVariant} base
 * @param {readonly string[]} requestedModifiers
 * @param {string} packageId
 * @param {{inputKind?: 'camera' | 'xr', laneTurns?: readonly import('./runtime-modifiers.js').LaneTurn[]}} [context] laneTurns: the run's played lane turns (ppbpj).
 * @returns {Promise<RuntimeVariant>}
 */
export async function composeRuntimeVariant(base, requestedModifiers, packageId, context = {}) {
  const inputKind = context.inputKind ?? base.provenance.playedInputKind;
  if (inputKind !== undefined && inputKind !== "camera" && inputKind !== "xr") throw dataError("selection_invalid", "Input kind must be camera or xr");
  const cameraFlow = base.mode === "flow" && inputKind === "camera";
  let requested = normalizeModifiers(requestedModifiers);
  const modifiers = normalizeModifiers([...new Set([...base.modifierIds, ...requested])]);
  if (modifiers.includes("no_obstacles") && modifiers.includes("obstacle_visual_only")) throw dataError("modifier_conflict", "Obstacle accessibility modes are mutually exclusive");
  if (modifiers.includes("one_handed_left") && modifiers.includes("one_handed_right")) throw dataError("modifier_conflict", "Choose exactly one physical hand");
  if (modifiers.includes("speed_slow") && modifiers.includes("speed_fast")) throw dataError("modifier_conflict", "Choose exactly one playback speed");
  if (base.mode !== "flow" && modifiers.includes("no_bombs")) throw dataError("modifier_not_applicable", "No Bombs is available only for Flow");
  const sameModifiers = modifiers.every((entry, index) => entry === base.modifierIds[index]) && modifiers.length === base.modifierIds.length;
  // Played lane turns may change lane-change finals even with no modifier (ppbpj + 9yzke).
  const laneTurns = context.laneTurns?.length ? context.laneTurns : undefined;
  if (sameModifiers && !laneTurns && base.provenance.playedInputKind === (cameraFlow ? "camera" : undefined)) return base;
  const root = compositeRoots.get(base);
  if (root) {
    requested = normalizeModifiers([...new Set([...base.provenance.requestedModifierIds, ...requested])]);
    base = root;
  }
  const chartCopy = /** @type {Record<string, unknown>} */ (cloneMutable(base.chart));
  let beats = /** @type {Record<string, unknown>[]} */ (requireArray(chartCopy.beats, "chart_beats_invalid").map((beat) => /** @type {Record<string, unknown>} */ (cloneMutable(beat))));
  const exemptFlags = variantNearHandExemptions.get(base) ?? [];
  const nearHandExempt = new Set(beats.filter((beat, index) => exemptFlags[index]));
  if (modifiers.includes("no_squats")) beats = beats.filter((beat) => beat.type !== "squat");
  if (modifiers.includes("no_weaves")) beats = beats.filter((beat) => beat.type !== "weave_left" && beat.type !== "weave_right");
  if (modifiers.includes("no_obstacles")) beats = beats.filter((beat) => base.mode === "flow" ? beat.type !== "obstacle" : !["squat", "weave_left", "weave_right"].includes(String(beat.type)));
  if (modifiers.includes("no_bombs")) beats = beats.filter((beat) => beat.type !== "bomb");
  for (const beat of beats) {
    const type = String(beat.type ?? "");
    if (/^(straight|hook|uppercut)_/u.test(type)) {
      const punchModifiers = modifiers.filter((entry) => entry === "any_punch" || entry === "cross_body");
      if (punchModifiers.length > 0) {
        beat.runtimeModifiers = punchModifiers;
        beat.modifier = punchModifiers[0];
      }
    }
  }
  const nearHandApplied = cameraFlow && !modifiers.some((id) => id === "one_handed_left" || id === "one_handed_right") && beats.some((beat) => beat.type === "note" && !nearHandExempt.has(beat) && ((beat.hand === "left" && Number(beat.placement) % 4 === 3) || (beat.hand === "right" && Number(beat.placement) % 4 === 0)));
  const unmodified = !nearHandApplied && modifiers.length === base.modifierIds.length && modifiers.every((id, index) => id === base.modifierIds[index]);
  if (unmodified && !laneTurns) return base;
  const playedContext = nearHandApplied ? { playedInputKind: "camera" } : {};
  /** @type {string[]} */
  const laneChangeFinals = [];
  beats = transformRuntimeBeats(beats, modifiers, variantTiming.get(base), { cameraFlow, nearHandExempt, laneTurns, laneChangeFinals });
  // Turns that change no final leave an unmodified chart as it was.
  if (unmodified && !laneChangeFinals.length) return base;
  // Changed lane-change finals change the played chart, so they bind the composite identity.
  const turnContext = laneChangeFinals.length ? { laneChangeFinals: laneChangeFinals.sort() } : {};
  chartCopy.beats = beats;
  const chartSuffixSeed = await sha256Hex(canonicalJson({ baseChartId: base.chartId, modifiers, ...playedContext, ...turnContext }));
  const chartId = `${base.chartId}~mods-${chartSuffixSeed.slice(0, 12)}`;
  const variantId = base.mode === "flow"
    ? `${base.variantId}~mods-${(await sha256Hex(canonicalJson({ baseVariantId: base.variantId, rulesetId: base.rulesetId, modifiers, ...playedContext, ...turnContext }))).slice(0, 12)}`
    : chartId;
  chartCopy.chartId = chartId;
  if (base.mode === "boxing") {
    const prototype = /** @type {Record<string, unknown>} */ (cloneMutable(requireRecord(chartCopy.prototype, "prototype_invalid")));
    const converterProfile = prototype.converterProfile === undefined ? null : await normalizeConverterProfile(prototype.converterProfile);
    prototype.modifiers = [...modifiers];
    if (converterProfile) prototype.converterProfile = cloneMutable(converterProfile);
    const sourceHash = requireHashString(prototype.sourceHash, "source_hash_invalid");
    // z7nw — collider composites keep the recipeId-absent projection; legacy composites keep recipe identity.
    const projected = Object.hasOwn(prototype, "recipeId")
      ? chartHashProjection(beats, /** @type {string} */ (base.recipeId), base.rulesetId, sourceHash, converterProfile)
      : { beats, sourceHash, rulesetId: base.rulesetId, ...(converterProfile ? { converterProfile } : {}) };
    prototype.contentHash = `sha256:${await sha256Hex(canonicalJson(projected))}`;
    chartCopy.prototype = prototype;
  } else {
    chartCopy.contentHash = `sha256:${await sha256Hex(canonicalJson({ beats, rulesetId: chartCopy.rulesetId, rulesetVariants: chartCopy.rulesetVariants, notePalette: chartCopy.notePalette }))}`;
  }
  const frozenChart = /** @type {DataRecord} */ (cloneFrozenData(chartCopy));
  const mapHashValue = base.mode === "flow" ? requireHashString(frozenChart.contentHash, "flow_content_hash_invalid").slice(7) : await sha256Hex(canonicalJson(frozenChart));
  const scoringMapHashValue = base.mode === "flow" ? await sha256Hex(canonicalJson(flowScoringProjection(frozenChart))) : mapHashValue;
  // A lane-final-only change (9yzke, no modifier) is the run's own chart, not an assist: keep the base rank.
  const ranked = unmodified ? base.ranked : false, localOnly = unmodified ? base.localOnly : true;
  const scoreValue = await sha256Hex(canonicalJson({ packageId, chartId, rulesetId: base.rulesetId, recipeId: base.recipeId, modifiers, mapHashValue: scoringMapHashValue, ranked }));
  const composite = Object.freeze({
    variantId,
    chartId,
    mode: base.mode,
    rulesetId: base.rulesetId,
    recipeId: base.recipeId,
    modifierIds: Object.freeze(modifiers),
    ranked,
    localOnly,
    mapHash: contentHash(mapHashValue),
    scoreIdentityHash: contentHash(scoreValue),
    provenance: Object.freeze({ schema: "aerobeat/runtime_variant_provenance", version: 1, kind: "runtime_composite", baseVariantId: base.variantId, requestedModifierIds: Object.freeze(requested), effectiveModifierIds: Object.freeze([...modifiers]), ...playedContext }),
    chart: frozenChart
  });
  variantTiming.set(composite, variantTiming.get(base));
  compositeRoots.set(composite, base);
  return composite;
}

/** @param {DataRecord} packageRecord @returns {Promise<Readonly<Record<string, unknown>> | null>} */
async function validatePackageConverterProfile(packageRecord) {
  const source = requireRecord(packageRecord.source, "source_provenance_invalid");
  const sourceValue = source.converterProfile;
  const traceValue = packageRecord.conversionTrace;
  const trace = isPlainDataRecord(traceValue) ? traceValue : null;
  if (sourceValue === undefined) {
    if (trace && trace.converterProfile !== undefined) throw dataError("converter_profile_unbound", "Conversion trace profile requires package source provenance");
    validateUnboundTraceProfiles(trace);
    return null;
  }
  const profile = await normalizeConverterProfile(sourceValue);
  if (!trace) throw dataError("converter_profile_trace_mismatch", "Profile-authored packages require conversion trace provenance");
  const traceProfile = await normalizeConverterProfile(trace.converterProfile);
  if (!sameProfile(profile, traceProfile)) throw dataError("converter_profile_trace_mismatch", "Conversion trace profile must exactly match package source provenance");
  const boxing = requireArray(trace.boxing, "converter_profile_boxing_trace_mismatch");
  // New paired collider imports, prior single-collider packages and legacy
  // four-chart matrix packages all carry matching profile-authored traces.
  if (boxing.length < 1 || boxing.length > 4) throw dataError("converter_profile_boxing_trace_mismatch", "Profile-authored packages require one to three collider or four legacy Boxing trace profiles");
  for (const value of boxing) {
    const boxingTrace = requireRecord(value, "converter_profile_boxing_trace_mismatch");
    const boxingProfile = await normalizeConverterProfile(boxingTrace.converterProfile);
    if (!sameProfile(profile, boxingProfile)) throw dataError("converter_profile_boxing_trace_mismatch", "Every Boxing trace profile must match package source provenance");
  }
  const flow = requireArray(trace.flow, "converter_profile_flow_trace_forbidden");
  for (const value of flow) {
    const flowTrace = requireRecord(value, "converter_profile_flow_trace_forbidden");
    if (flowTrace.converterProfile !== undefined) throw dataError("converter_profile_flow_trace_forbidden", "Flow traces must not carry Boxing converter profile provenance");
  }
  return profile;
}

/** @param {DataRecord | null} trace */
function validateUnboundTraceProfiles(trace) {
  if (!trace) return;
  for (const key of ["boxing", "flow"]) {
    const traces = trace[key];
    if (traces === undefined) continue;
    const values = requireArray(traces, "converter_profile_unbound");
    for (const value of values) if (requireRecord(value, "converter_profile_unbound").converterProfile !== undefined) throw dataError("converter_profile_unbound", "Trace converter profile requires package source provenance");
  }
}

/** @param {DataRecord} prototype @param {Readonly<Record<string, unknown>> | null} expected */
async function validateChartConverterProfile(prototype, expected) {
  if (!expected) {
    if (prototype.converterProfile !== undefined) throw dataError("converter_profile_unbound", "Chart converter profile requires package source provenance");
    return;
  }
  const actual = await normalizeConverterProfile(prototype.converterProfile);
  if (!sameProfile(expected, actual)) throw dataError("converter_profile_chart_mismatch", "Chart converter profile must exactly match package source provenance");
}

/** @param {unknown} value @returns {Promise<Readonly<Record<string, unknown>>>} */
async function normalizeConverterProfile(value) {
  const keys = ["schema", "version", "profileId", "profileVersion", "class", "label", "experimental", "settings", "contentHash"];
  if (!hasExactDataKeys(value, keys)) throw dataError("converter_profile_invalid", "Converter profile must contain the exact bounded profile fields");
  const record = /** @type {DataRecord} */ (value);
  if (record.schema !== "aerobeat/prototype_profile" || record.version !== 1 || record.class !== "converter_regeneration" || record.experimental !== true) throw dataError("converter_profile_invalid", "Converter profile schema, version, class and experimental truth are required");
  const profileId = boundedProfileString(record.profileId, 128);
  const profileVersion = boundedProfileString(record.profileVersion, 64);
  const label = boundedProfileString(record.label, 256);
  if (!hasExactOptionalDataKeys(record.settings, ["guardRelocationRadius", "reachAllowanceSubcells"], ["guardSpacing", "uppercutOppositeLane", "anyOppositeLane"])) throw dataError("converter_profile_settings_invalid", "Converter profile settings must contain only supported fields");
  const settingsValue = /** @type {DataRecord} */ (record.settings);
  const settings = Object.freeze({
    guardRelocationRadius: boundedProfileInteger(settingsValue.guardRelocationRadius),
    reachAllowanceSubcells: boundedProfileInteger(settingsValue.reachAllowanceSubcells),
    ...(Object.hasOwn(settingsValue, "guardSpacing") ? { guardSpacing: boundedProfileGuardSpacing(settingsValue.guardSpacing) } : {}),
    ...(Object.hasOwn(settingsValue, "uppercutOppositeLane") ? { uppercutOppositeLane: boundedProfileBoolean(settingsValue.uppercutOppositeLane) } : {}),
    ...(Object.hasOwn(settingsValue, "anyOppositeLane") ? { anyOppositeLane: boundedProfileBoolean(settingsValue.anyOppositeLane) } : {})
  });
  const hashBody = Object.freeze({ schema: "aerobeat/prototype_profile", version: 1, profileId, profileVersion, class: "converter_regeneration", settings });
  const contentHash = await sha256Hex(canonicalJson(hashBody));
  if (record.contentHash !== contentHash) throw dataError("converter_profile_hash_mismatch", "Converter profile content hash does not match its canonical identity and settings");
  return Object.freeze({ ...hashBody, label, experimental: true, contentHash });
}

/** @param {unknown} value @param {number} maximum */
function boundedProfileString(value, maximum) { if (typeof value !== "string" || !value || value.length > maximum) throw dataError("converter_profile_invalid", "Converter profile strings must be bounded and non-empty"); return value; }
/** @param {unknown} value */
function boundedProfileInteger(value) { if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 8) throw dataError("converter_profile_settings_invalid", "Converter profile settings must be integers from 0 through 8"); return Number(value); }
/** @param {unknown} value */
function boundedProfileGuardSpacing(value) { if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 2) throw dataError("converter_profile_settings_invalid", "guardSpacing must be an integer from 0 through 2"); return Number(value); }
/** @param {unknown} value */
function boundedProfileBoolean(value) { if (typeof value !== "boolean") throw dataError("converter_profile_settings_invalid", "Converter profile lane settings must be booleans"); return value; }
/** @param {Readonly<Record<string, unknown>>} left @param {Readonly<Record<string, unknown>>} right */
function sameProfile(left, right) { return canonicalJson(left) === canonicalJson(right); }
/** @param {readonly unknown[]} beats @param {string | null} recipeId @param {string} rulesetId @param {string} sourceHash @param {Readonly<Record<string, unknown>> | null} converterProfile */
function chartHashProjection(beats, recipeId, rulesetId, sourceHash, converterProfile) { return { beats, recipeId, rulesetId, sourceHash, ...(converterProfile ? { converterProfile } : {}) }; }

/** @param {unknown} sourceValue @returns {DataRecord} */
function validateSource(sourceValue) {
  const source = requireRecord(sourceValue, "source_provenance_invalid");
  if (["notePalette", "paletteHash", "appearanceColor"].some((key) => Object.hasOwn(source, key))) throw dataError("source_palette_forbidden", "Package source cannot carry runtime palette fields");
  if (!hasExactOptionalDataKeys(source, ["provider", "sourceId", "sourceVersionHash", "difficulty", "sourceInfoFormat", "sourceInfoVersion", "sourceInfoHash", "sourceDifficultyPath", "sourceBeatmapFormat", "sourceBeatmapVersion", "sourceDifficultyHash", "sourceHash", "spawnTiming", "obstacleContract"], ["converterProfile"])) throw dataError("source_provenance_invalid", "Package source must contain only exact authored provenance fields");
  for (const key of ["provider", "sourceId", "sourceVersionHash", "difficulty", "sourceDifficultyPath"]) requireString(source[key], "source_provenance_invalid");
  for (const key of ["sourceHash", "sourceInfoHash", "sourceDifficultyHash"]) requireHashString(source[key], "source_hash_invalid");
  if (source.sourceInfoFormat !== "v2" && source.sourceInfoFormat !== "v4") throw dataError("source_format_provenance_invalid", "Source Info format must be v2 or v4");
  if (source.sourceBeatmapFormat !== "v2" && source.sourceBeatmapFormat !== "v3" && source.sourceBeatmapFormat !== "v4") throw dataError("source_format_provenance_invalid", "Source beatmap format must be v2, v3, or v4");
  if ((source.sourceInfoFormat === "v2" && source.sourceBeatmapFormat === "v4") || (source.sourceInfoFormat === "v4" && source.sourceBeatmapFormat !== "v4")) throw dataError("source_format_provenance_invalid", "Info v2 supports beatmap v2/v3 only; Info v4 requires beatmap v4");
  for (const key of ["sourceInfoVersion", "sourceBeatmapVersion"]) if (source[key] !== null && (typeof source[key] !== "string" || !/^\d+\.\d+\.\d+$/u.test(String(source[key])))) throw dataError("source_format_provenance_invalid", "Source format versions must be null or exact semantic versions");
  if (source.obstacleContract !== "normalized_obstacle_v2") throw dataError("obstacle_contract_invalid", "Package source must bind normalized_obstacle_v2");
  return source;
}

/** @param {unknown} setsValue @param {Set<string>} chartIds */
function validateSets(setsValue, chartIds) {
  const sets = requireArray(setsValue, "sets_invalid");
  const setIds = new Set();
  const linkedCharts = new Set();
  for (const item of sets) {
    const set = requireRecord(item, "set_invalid");
    const setId = requireString(set.setId, "set_identity_invalid");
    const chartId = requireString(set.chartId, "set_chart_invalid");
    if (setIds.has(setId) || !chartIds.has(chartId)) throw dataError("set_reference_invalid", "Set identities and chart references must be unique and valid");
    setIds.add(setId); linkedCharts.add(chartId);
  }
  if ([...chartIds].some((chartId) => !linkedCharts.has(chartId))) throw dataError("set_reference_missing", "Every chart must have a set reference");
}

/** Every collider chart (no-knee, knee, and since 0.1.1 VR) binds exactly one trace. @param {unknown} traceValue @param {readonly DataRecord[]} colliderCharts */
function validatePairedBoxingTraceBinding(traceValue, colliderCharts) {
  const trace = requireRecord(traceValue, "boxing_trace_invalid");
  const boxing = requireArray(trace.boxing, "boxing_trace_invalid");
  if (boxing.length !== colliderCharts.length) throw dataError("boxing_trace_invalid", "Each collider Boxing chart requires exactly one bound trace");
  const expected = new Map(colliderCharts.map((chart) => [chart.chartId, chart]));
  for (const entry of boxing) {
    const row = requireRecord(entry, "boxing_trace_invalid");
    const chartId = requireString(row.chartId, "boxing_trace_invalid");
    const chart = expected.get(chartId);
    if (!chart) throw dataError("boxing_trace_invalid", "Each Boxing trace must bind exactly one distinct chart");
    const prototype = requireRecord(chart.prototype, "boxing_trace_invalid");
    if (row.rulesetId !== prototype.rulesetId || row.contentHash !== prototype.contentHash || row.sourceHash !== prototype.sourceHash || row.difficulty !== chart.difficulty) throw dataError("boxing_trace_invalid", "Paired Boxing trace identity must match the authored chart");
    expected.delete(chartId);
  }
  if (expected.size !== 0) throw dataError("boxing_trace_invalid", "Every paired Boxing chart requires one trace");
}

/** @param {readonly unknown[]} beats @param {string} rulesetId */
function validateKneeEvents(beats, rulesetId) {
  for (const event of beats) {
    const beat = requireRecord(event, "event_invalid");
    if (beat.type !== "knee_left" && beat.type !== "knee_right") continue;
    if (rulesetId !== BOXING_COLLIDER_KNEE_RULESET_ID) throw dataError("knee_ruleset_invalid", "Only the knee-enabled collider ruleset may author knee events");
    if (!hasExactDataKeys(beat, ["start", "type", "eventId", "sourceEventIds", "spatialTarget", "timingWindowMs", "evidenceFreshnessMs"])) throw dataError("knee_event_invalid", "Knee event must contain only exact authored gameplay fields");
    const target = requireRecord(beat.spatialTarget, "knee_event_invalid");
    const cell = beat.type === "knee_left" ? 9 : 10;
    const column = cell % 4;
    const expected = [4, 5].flatMap((row) => [row * 8 + column * 2, row * 8 + column * 2 + 1, row * 8 + (beat.type === "knee_left" ? column * 2 + 2 : column * 2 - 1)]);
    if (!hasExactDataKeys(target, ["targetCell", "acceptedSubcells"]) || target.targetCell !== cell || !Array.isArray(target.acceptedSubcells) || target.acceptedSubcells.length === 0 || target.acceptedSubcells.length > expected.length || target.acceptedSubcells.some((subcell) => !Number.isInteger(subcell) || !expected.includes(subcell)) || new Set(target.acceptedSubcells).size !== target.acceptedSubcells.length || typeof beat.timingWindowMs !== "number" || !Number.isFinite(beat.timingWindowMs) || beat.timingWindowMs <= 0 || typeof beat.evidenceFreshnessMs !== "number" || !Number.isFinite(beat.evidenceFreshnessMs) || beat.evidenceFreshnessMs <= 0) throw dataError("knee_event_invalid", "Knee event must target the matching lowest-row side with valid measured timing");
  }
}

/** @param {readonly unknown[]} beats @param {boolean} boxing @param {(beat:number)=>number} beatToTimelineMs */
function validateEvents(beats, boxing, beatToTimelineMs) {
  const ids = new Set();
  const lineageOwners = new Set();
  let obstacleCount = 0;
  for (let index = 0; index < beats.length; index += 1) {
    const beat = requireRecord(beats[index], "event_invalid");
    if (["appearanceColor", "notePalette", "paletteHash"].some((key) => Object.hasOwn(beat, key))) throw dataError(boxing ? "boxing_palette_forbidden" : "authored_appearance_forbidden", `Event ${index} cannot carry runtime palette appearance fields`);
    if (!Number.isFinite(beat.start) || Number(beat.start) < 0 || typeof beat.type !== "string" || beat.type.length === 0) throw dataError("event_shape_invalid", `Event ${index} is invalid`);
    if (!boxing) validateFlowEvent(beat, index);
    requireBoundedEventTimestamp(beat.start, beatToTimelineMs, index, "start");
    if (Object.hasOwn(beat, "end") && (!Number.isFinite(beat.end) || Number(beat.end) < Number(beat.start))) throw dataError("event_interval_invalid", `Event ${index} interval is invalid`);
    if (Object.hasOwn(beat, "end")) requireBoundedEventTimestamp(beat.end, beatToTimelineMs, index, "end");
    if (!boxing && beat.type === "obstacle") {
      obstacleCount += 1;
      const keys = ["start", "end", "type", "sourceGeometry", "gameplayGeometry", "gridMask"];
      if (!hasExactDataKeys(beat, keys) || Number(beat.end) <= Number(beat.start) || !isObstacleSourceGeometry(beat.sourceGeometry) || !isObstacleGameplayGeometry(beat.gameplayGeometry) || !isObstacleGridMask(beat.gridMask, /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (beat.gameplayGeometry))) throw dataError("flow_obstacle_invalid", `Event ${index} obstacle source/gameplay geometry, mask, or interval is invalid`);
      if (obstacleCount > maximumObstaclesPerChart) throw dataError("flow_obstacle_limit_exceeded", "Flow chart exceeds the obstacle limit");
    }
    if (!boxing) continue;
    const eventId = requireString(beat.eventId, "event_identity_invalid");
    if (ids.has(eventId)) throw dataError("event_identity_duplicate", "Boxing event IDs must be unique");
    ids.add(eventId);
    if (!Array.isArray(beat.sourceEventIds) || beat.sourceEventIds.length === 0 || beat.sourceEventIds.length > 64 || beat.sourceEventIds.some((entry) => typeof entry !== "string" || entry.length === 0 || entry.length > 512) || new Set(beat.sourceEventIds).size !== beat.sourceEventIds.length) throw dataError("event_lineage_invalid", "Boxing event lineage is required and must be unique");
    if (beat.sourceEventIds.some((entry) => lineageOwners.has(entry))) throw dataError("event_lineage_duplicate", "Source event lineage cannot identify multiple authored targets");
    for (const entry of beat.sourceEventIds) lineageOwners.add(entry);
    if (/^(squat|weave_)/u.test(String(beat.type))) {
      obstacleCount += 1;
      if (obstacleCount > maximumObstaclesPerChart) throw dataError("boxing_obstacle_limit_exceeded", "Boxing chart exceeds the obstacle limit");
      if (!Object.hasOwn(beat, "end") || Number(beat.end) <= Number(beat.start) || !isObstacleSourceGeometry(beat.sourceGeometry) || !isObstacleGameplayGeometry(beat.gameplayGeometry) || !isObstacleGridMask(beat.gridMask, /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (beat.gameplayGeometry))) throw dataError("boxing_obstacle_invalid", `Event ${index} obstacle source/gameplay geometry, mask, or interval is invalid`);
      if (canonicalJson(beat.blockedCells) !== canonicalJson(beat.gridMask) || obstacleActionForCells(/** @type {readonly number[]} */ (beat.gridMask)) !== beat.type) throw dataError("boxing_obstacle_invalid", `Event ${index} action and blocked cells must exactly match the normalized grid mask`);
      const checkpoint = requireRecord(beat.checkpoint, "boxing_obstacle_invalid");
      const expectedSafeCells = Array.from({ length: 12 }, (_, cell) => cell).filter((cell) => !/** @type {readonly number[]} */ (beat.gridMask).includes(cell));
      if (checkpoint.kind !== "instantaneous" || canonicalJson(checkpoint.noseSafeCells) !== canonicalJson(expectedSafeCells)) throw dataError("boxing_obstacle_invalid", `Event ${index} checkpoint must retain the exact instantaneous normalized safe-cell complement`);
    }
  }
}

/** @param {DataRecord} beat @param {number} index */
function validateFlowEvent(beat, index) {
  const invalid = () => dataError("flow_event_shape_invalid", `Flow event ${index} must match its exact authored ${String(beat.type)} schema`);
  if (beat.type === "note") {
    const keys = beat.requiresDirection === true
      ? ["start", "type", "hand", "placement", "requiresDirection", "angleOffset", "direction"]
      : ["start", "type", "hand", "placement", "requiresDirection", "angleOffset"];
    if (!hasExactDataKeys(beat, keys) || (beat.hand !== "left" && beat.hand !== "right") || !integerInRange(beat.placement, 0, 11) || typeof beat.requiresDirection !== "boolean" || !Number.isFinite(beat.angleOffset) || (beat.requiresDirection === true && !integerInRange(beat.direction, 0, 7))) throw invalid();
    return;
  }
  if (beat.type === "bomb") {
    if (!hasExactDataKeys(beat, ["start", "type", "placement"]) || !integerInRange(beat.placement, 0, 11)) throw invalid();
    return;
  }
  if (beat.type === "obstacle") {
    if (!hasExactDataKeys(beat, ["start", "end", "type", "sourceGeometry", "gameplayGeometry", "gridMask"])) throw invalid();
    return;
  }
  if (beat.type === "arc") {
    if (!hasExactOptionalDataKeys(beat, ["start", "end", "type", "hand", "startPlacement", "endPlacement", "startDirection", "endDirection", "headCurveMultiplier", "tailCurveMultiplier", "midAnchorMode"], ["startNoteRef", "endNoteRef"]) || (beat.hand !== "left" && beat.hand !== "right") || !integerInRange(beat.startPlacement, 0, 11) || !integerInRange(beat.endPlacement, 0, 11) || !integerInRange(beat.startDirection, 0, 8) || !integerInRange(beat.endDirection, 0, 8) || !Number.isFinite(beat.headCurveMultiplier) || !Number.isFinite(beat.tailCurveMultiplier) || !Number.isInteger(beat.midAnchorMode) || (Object.hasOwn(beat, "startNoteRef") && !boundedNonEmptyString(beat.startNoteRef, 512)) || (Object.hasOwn(beat, "endNoteRef") && !boundedNonEmptyString(beat.endNoteRef, 512))) throw invalid();
    return;
  }
  if (beat.type === "burst") {
    if (!hasExactOptionalDataKeys(beat, ["start", "end", "type", "hand", "placement", "direction", "tailPlacement", "checkpointCount"], ["spacingBias"]) || (beat.hand !== "left" && beat.hand !== "right") || !integerInRange(beat.placement, 0, 11) || !integerInRange(beat.tailPlacement, 0, 11) || !integerInRange(beat.direction, 0, 8) || !Number.isInteger(beat.checkpointCount) || Number(beat.checkpointCount) < 1 || (Object.hasOwn(beat, "spacingBias") && !Number.isFinite(beat.spacingBias))) throw invalid();
    return;
  }
  throw invalid();
}

/** @param {readonly number[]} cells */
function obstacleActionForCells(cells) { let left=0,right=0; for(const cell of cells) cell%4<=1?left+=1:right+=1; return left>right?"weave_right":right>left?"weave_left":"squat"; }

/** @param {unknown} beatValue @param {(beat:number)=>number} beatToTimelineMs @param {number} index @param {"start"|"end"} field */
function requireBoundedEventTimestamp(beatValue, beatToTimelineMs, index, field) {
  try { return beatToTimelineMs(Number(beatValue)); }
  catch { throw dataError("event_timeline_invalid", `Event ${index} ${field} exceeds the 24-hour runtime timeline`); }
}

/** @param {DataRecord} song */
function readTimingMapper(song) {
  try {
    const timing = plainRecordForContract(song.timing, "song_timing_invalid");
    timing.tempoSegments = requireArray(timing.tempoSegments, "song_timing_invalid").map((value) => plainRecordForContract(value, "song_timing_invalid"));
    timing.stopSegments = requireArray(timing.stopSegments, "song_timing_invalid").map((value) => plainRecordForContract(value, "song_timing_invalid"));
    timing.timeSignatureSegments = requireArray(timing.timeSignatureSegments, "song_timing_invalid").map((value) => plainRecordForContract(value, "song_timing_invalid"));
    return createAuthoredBeatToTimelineMs(timing);
  } catch { throw dataError("song_timing_invalid", "Song timing must be exact, ordered, finite, and bounded to 24 hours"); }
}

/** @param {DataRecord} song */
function readBpm(song) {
  const timing = requireRecord(song.timing, "song_timing_invalid");
  const tempos = requireArray(timing.tempoSegments, "song_timing_invalid");
  const first = requireRecord(tempos[0], "song_timing_invalid");
  if (!Number.isFinite(first.bpm) || Number(first.bpm) <= 0) throw dataError("song_bpm_invalid", "Song BPM must be positive");
  return Number(first.bpm);
}

/** @param {unknown} value @returns {Promise<import("@aerobeat/web-contracts").AeroAuthoredNotePalette | null>} */
async function validateAuthoredPalette(value) {
  if (value === null) return null;
  const normalized = plainRecordForContract(value, "note_palette_invalid");
  normalized.provenance = plainRecordForContract(normalized.provenance, "note_palette_invalid");
  if (!isAuthoredNotePalette(normalized)) throw dataError("note_palette_invalid", "Authored note palette has an invalid shape");
  const palette = /** @type {import("@aerobeat/web-contracts").AeroAuthoredNotePalette} */ (normalized);
  const base = { schema: palette.schema, version: palette.version, left: palette.left, right: palette.right, colorSpace: palette.colorSpace, alpha: palette.alpha, provenance: palette.provenance };
  const actualHash = `sha256:${await sha256Hex(canonicalJson(base))}`;
  if (palette.paletteHash !== actualHash) throw dataError("note_palette_hash_mismatch", "Authored note palette failed canonical hash verification");
  return Object.freeze({ ...palette, provenance: Object.freeze({ ...palette.provenance }) });
}

/** @param {import("@aerobeat/web-contracts").AeroAuthoredNotePalette | null} palette @param {DataRecord} source */
function validatePaletteSourceBinding(palette, source) {
  if (palette === null) return;
  if (palette.provenance.infoFormat !== source.sourceInfoFormat || palette.provenance.infoHash !== source.sourceInfoHash || palette.provenance.difficultyHash !== source.sourceDifficultyHash) throw dataError("note_palette_provenance_mismatch", "Authored note palette must bind the exact package source Info and difficulty hashes");
}

/** @param {import("@aerobeat/web-contracts").AeroAuthoredNotePalette | null} palette @returns {Promise<AeroEffectiveNotePalette>} */
async function createEffectivePalette(palette) {
  const body = palette === null
    ? { schema: /** @type {const} */ ("aerobeat/effective_note_palette"), version: /** @type {const} */ (1), left: defaultNotePalette.left, right: defaultNotePalette.right, colorSpace: /** @type {const} */ ("srgb"), source: /** @type {const} */ ("aerobeat_default") }
    : { schema: /** @type {const} */ ("aerobeat/effective_note_palette"), version: /** @type {const} */ (1), left: palette.left, right: palette.right, colorSpace: /** @type {const} */ ("srgb"), source: /** @type {const} */ ("song") };
  const result = /** @type {AeroEffectiveNotePalette} */ (Object.freeze({ ...body, paletteHash: `sha256:${await sha256Hex(canonicalJson(body))}` }));
  if (!isEffectiveNotePalette(result)) throw dataError("effective_note_palette_invalid", "Effective note palette could not be constructed");
  return result;
}

/** @param {unknown} referenceValue @param {import("@aerobeat/web-contracts").AeroAuthoredNotePalette | null} palette */
function validateFlowPaletteReference(referenceValue, palette) {
  if (palette === null) {
    if (referenceValue !== null) throw dataError("flow_note_palette_mismatch", "Flow palette reference must match the package palette");
    return;
  }
  if (!hasExactDataKeys(referenceValue, ["source", "paletteHash"])) throw dataError("flow_note_palette_mismatch", "Flow palette reference has an invalid shape");
  const reference = /** @type {DataRecord} */ (referenceValue);
  if (reference.source !== "package" || reference.paletteHash !== palette.paletteHash) throw dataError("flow_note_palette_mismatch", "Flow palette reference must bind the exact package palette hash");
}

/** @param {unknown} traceValue @param {Readonly<Record<string, unknown>>} spawnTiming */
function validateSpawnTimingTrace(traceValue,spawnTiming){const trace=requireRecord(traceValue,"spawn_timing_trace_mismatch");if(canonicalJson(trace.spawnTiming)!==canonicalJson(spawnTiming))throw dataError("spawn_timing_trace_mismatch","Top conversion trace must bind exact source spawn timing");for(const key of ["boxing","flow"]){const values=requireArray(trace[key],"spawn_timing_trace_mismatch");for(const value of values)if(canonicalJson(requireRecord(value,"spawn_timing_trace_mismatch").spawnTiming)!==canonicalJson(spawnTiming))throw dataError("spawn_timing_trace_mismatch","Every conversion trace must bind exact source spawn timing");}}

/** @param {unknown} traceValue @param {import("@aerobeat/web-contracts").AeroAuthoredNotePalette | null} palette @param {string} flowContentHash @param {DataRecord} source */
function validateFlowTraceBinding(traceValue, palette, flowContentHash, source) {
  const trace = requireRecord(traceValue, "note_palette_trace_mismatch");
  try { validateFlowPaletteReference(trace.notePalette, palette); }
  catch { throw dataError("note_palette_trace_mismatch", "Top conversion trace must bind the package note palette reference"); }
  const flowTraces = requireArray(trace.flow, "flow_trace_invalid");
  if (flowTraces.length !== 1) throw dataError("flow_trace_invalid", "Package must carry exactly one Flow conversion trace");
  const flowTrace = requireRecord(flowTraces[0], "flow_trace_invalid");
  if (!hasExactDataKeys(flowTrace, ["difficulty", "events", "obstacleContract", "sourceHash", "sourceInfoFormat", "sourceInfoVersion", "sourceInfoHash", "sourceDifficultyPath", "sourceBeatmapFormat", "sourceBeatmapVersion", "sourceDifficultyHash", "spawnTiming", "rulesetId", "rulesetVariants", "notePalette", "contentHash"])) throw dataError("flow_trace_invalid", "Flow conversion trace must contain only exact authored successor fields");
  try { validateFlowPaletteReference(flowTrace.notePalette, palette); }
  catch { throw dataError("flow_trace_invalid", "Flow conversion trace must bind the package note palette reference"); }
  if ((flowTrace.rulesetId !== FLOW_COLLIDERS_RULESET_ID && flowTrace.rulesetId !== FLOW_GRID_RULESET_ID) || !hasExactFlowRulesetVariants(flowTrace.rulesetVariants) || flowTrace.obstacleContract !== "normalized_obstacle_v2") throw dataError("flow_trace_invalid", "Flow conversion trace must bind the sole Flow (colliders) ruleset variant, or the exact historical two-variant Flow Grid bind, and obstacle contract");
  for (const key of ["sourceHash", "sourceInfoFormat", "sourceInfoVersion", "sourceInfoHash", "sourceDifficultyPath", "sourceBeatmapFormat", "sourceBeatmapVersion", "sourceDifficultyHash"]) if (flowTrace[key] !== source[key]) throw dataError("flow_trace_invalid", "Flow conversion trace must bind exact package source provenance");
  if (flowTrace.contentHash !== flowContentHash) throw dataError("flow_trace_content_hash_mismatch", "Flow conversion trace must bind the exact Flow content hash");
}

/** @param {unknown} value */
function hasExactFlowRulesetVariants(value) { return Array.isArray(value) && ((value.length === 1 && value[0] === FLOW_COLLIDERS_RULESET_ID) || hasExactLegacyFlowRulesetVariants(value)); }
/** @param {unknown} value */
function hasExactLegacyFlowRulesetVariants(value) { return Array.isArray(value) && value.length === 2 && value[0] === FLOW_GRID_RULESET_ID && value[1] === FLOW_COLLIDERS_RULESET_ID; }

/** @param {DataRecord} packageValue */
function semanticParityProjection(packageValue) {
  const charts = requireArray(packageValue.charts, "semantic_parity_invalid");
  return {
    packageSchema: packageValue.schemaId,
    packageSchemaVersion: packageValue.schemaVersion,
    packageVersion: packageValue.packageVersion,
    packageId: packageValue.packageId,
    songId: packageValue.songId,
    source: isPlainDataRecord(packageValue.source) ? pick(packageValue.source, ["provider", "sourceId", "sourceVersionHash", "difficulty", "sourceInfoFormat", "sourceInfoVersion", "sourceInfoHash", "sourceDifficultyPath", "sourceBeatmapFormat", "sourceBeatmapVersion", "sourceDifficultyHash", "spawnTiming", "obstacleContract", "converterProfile"]) : null,
    notePalette: Object.hasOwn(packageValue, "notePalette") ? packageValue.notePalette : null,
    song: isPlainDataRecord(packageValue.song) ? pick(packageValue.song, ["schemaId", "schemaVersion", "recordVersion", "songId", "songName", "durationSec", "audio", "timing"]) : null,
    sets: Array.isArray(packageValue.sets) ? packageValue.sets.map((set) => isPlainDataRecord(set) ? pick(set, ["schemaId", "schemaVersion", "recordVersion", "setId", "setName", "songId", "chartId"]) : null) : [],
    recipeDefinitions: Array.isArray(packageValue.recipeDefinitions) ? packageValue.recipeDefinitions.map(projectDefinition) : [],
    rulesetDefinitions: Array.isArray(packageValue.rulesetDefinitions) ? packageValue.rulesetDefinitions.map(projectDefinition) : [],
    presentationSuggestion: Object.hasOwn(packageValue, "presentationSuggestion") ? packageValue.presentationSuggestion : null,
    charts: charts.map((chartValue) => {
      if (!isPlainDataRecord(chartValue)) return null;
      const prototype = isPlainDataRecord(chartValue.prototype) ? chartValue.prototype : null;
      return {
        schemaId: chartValue.schemaId, schemaVersion: chartValue.schemaVersion, recordVersion: chartValue.recordVersion, chartId: chartValue.chartId, chartName: chartValue.chartName, mode: chartValue.mode, difficulty: chartValue.difficulty,
        ...(Object.hasOwn(chartValue, "rulesetId") ? { rulesetId: chartValue.rulesetId } : {}),
        ...(chartValue.mode === "flow" ? { ...(Object.hasOwn(chartValue, "rulesetVariants") ? { rulesetVariants: chartValue.rulesetVariants } : {}), notePalette: chartValue.notePalette, contentHash: chartValue.contentHash } : {}),
        prototype: prototype ? pick(prototype, ["contractId", "recipeId", "recipeVersion", "rulesetId", "rulesetVersion", "modifiers", "converterProfile", "regenerationRequiredFor"]) : null,
        presentationSuggestion: Object.hasOwn(chartValue, "presentationSuggestion") ? chartValue.presentationSuggestion : null,
        beats: Array.isArray(chartValue.beats) ? chartValue.beats.map(projectParityBeat) : []
      };
    }),
    traces: projectTraces(packageValue.conversionTrace)
  };
}
/** @param {unknown} value */
function projectDefinition(value) { if (!isPlainDataRecord(value)) return null; const result = {}; for (const key of Reflect.ownKeys(value)) { if (typeof key !== "string" || /hash/iu.test(key)) continue; const descriptor = Object.getOwnPropertyDescriptor(value, key); if (descriptor && "value" in descriptor && descriptor.enumerable) result[key] = descriptor.value; } return result; }
/** @param {unknown} value */
function projectTraces(value) { if (!isPlainDataRecord(value)) return null; const boxing = Array.isArray(value.boxing) ? value.boxing.map((trace) => isPlainDataRecord(trace) ? { ...pick(trace, ["chartId", "difficulty", "bpm", "recipeId", "rulesetId", "sourceInfoFormat", "sourceInfoVersion", "sourceInfoHash", "sourceDifficultyPath", "sourceBeatmapFormat", "sourceBeatmapVersion", "sourceDifficultyHash", "spawnTiming", "converterProfile"]), optimizer: trace.optimizer, events: trace.events } : null) : []; const flow = Array.isArray(value.flow) ? value.flow : null; return { boxing, flow, spawnTiming: value.spawnTiming, ...(value.converterProfile ? { converterProfile: value.converterProfile } : {}) }; }
/** @param {DataRecord} value @param {readonly string[]} keys */
function pick(value, keys) { const result = {}; for (const key of keys) { const descriptor = Object.getOwnPropertyDescriptor(value, key); if (descriptor && "value" in descriptor && descriptor.enumerable) result[key] = descriptor.value; } return result; }
/** @param {unknown} beat */
function projectParityBeat(beat) { return isPlainDataRecord(beat) ? pick(beat, ["start", "end", "type", "eventId", "sourceEventIds", "hand", "placement", "direction", "angleOffset", "requiresDirection", "sourceGeometry", "gameplayGeometry", "gridMask", "startPlacement", "endPlacement", "startDirection", "endDirection", "tailPlacement", "checkpointCount", "modifier", "spatialTarget", "guardTarget", "checkpoint", "blockedCells"]) : null; }

/** @param {DataRecord} chart */
function flowScoringProjection(chart) {
  const result = Object.create(null);
  for (const key of Object.keys(chart)) if (key !== "notePalette" && key !== "contentHash" && key !== "rulesetVariants") result[key] = chart[key];
  // The successor declaration changes package/chart integrity, not the existing Flow Grid score partition.
  result.schemaId = "aerobeat.chart.flow.v4";
  result.schemaVersion = 4;
  return result;
}

/** @param {unknown} value @param {string} code @returns {Record<string, unknown>} */
function plainRecordForContract(value, code) {
  const record = requireRecord(value, code);
  const result = {};
  for (const key of Reflect.ownKeys(record)) Object.defineProperty(result, key, { configurable: true, enumerable: true, writable: true, value: record[key] });
  return result;
}
/** @param {unknown} value @returns {Generator<void, void, unknown>} */
function* rejectPrivateEvidenceSteps(value) {
  if (!value || typeof value !== "object") return;
  for (const key of Reflect.ownKeys(value)) {
    yield;
    if (typeof key !== "string") throw dataError("private_evidence_forbidden", "Private evidence keys must never enter package data");
    const normalized = key.toLowerCase().replaceAll(/[^a-z0-9]/gu, "");
    const forbidden = normalized.includes("collision") || normalized.includes("collider") || normalized.startsWith("wrist") || (normalized.startsWith("nose") && normalized !== "nosesafecells") || normalized.includes("landmark") || normalized.includes("trajectory") || normalized.includes("segmentendpoint") || normalized === "distance" || normalized.includes("contactdistance") || normalized.includes("velocityvector") || normalized.startsWith("confidence") || normalized.startsWith("calibration") || normalized === "frameid" || normalized.startsWith("sourcecontact") || normalized.startsWith("contactepisode");
    if (forbidden) throw dataError("private_evidence_forbidden", `Private collision/body evidence field ${key} is forbidden`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) throw dataError("private_evidence_forbidden", "Private evidence accessors are forbidden");
    yield* rejectPrivateEvidenceSteps(descriptor.value);
  }
}
/** @param {unknown} value @param {readonly string[]} required @param {readonly string[]} optional */
function hasExactOptionalDataKeys(value, required, optional) { if (!isPlainDataRecord(value)) return false; const keys = Reflect.ownKeys(value); return required.every((key) => keys.includes(key)) && keys.every((key) => typeof key === "string" && (required.includes(key) || optional.includes(key))); }
/** @param {unknown} value @param {number} minimum @param {number} maximum */
function integerInRange(value, minimum, maximum) { return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum; }
/** @param {unknown} value @param {number} maximum */
function boundedNonEmptyString(value, maximum) { return typeof value === "string" && value.length > 0 && value.length <= maximum; }
/** @param {unknown} value @param {string} code @returns {DataRecord} */
function requireRecord(value, code) { if (!isPlainDataRecord(value)) throw dataError(code, "Expected a plain content record"); return value; }
/** @param {unknown} value @param {string} code @returns {readonly unknown[]} */
function requireArray(value, code) { if (!Array.isArray(value)) throw dataError(code, "Expected a content array"); return value; }
/** @param {unknown} value @param {string} code @returns {string} */
function requireString(value, code) { if (typeof value !== "string" || value.length === 0) throw dataError(code, "Expected a non-empty content string"); return value; }
/** @param {unknown} value @param {string} code @returns {string} */
function requireHashString(value, code) { if (typeof value !== "string" || !/^sha256:[0-9a-f]{64}$/u.test(value)) throw dataError(code, "Expected a lowercase SHA-256 hash"); return value; }
/** @param {unknown} value @returns {string} */
function normalizeDeclaredHash(value) { if (value === null || value === undefined) return ""; if (typeof value === "string") { if (!/^sha256:[0-9a-f]{64}$/u.test(value)) throw dataError("package_hash_invalid", "Declared package hash is invalid"); return value.slice(7); } if (hasExactDataKeys(value, ["schema", "version", "algorithm", "value"]) && value.schema === "aerobeat/content_hash" && value.version === 1 && value.algorithm === "sha256" && typeof value.value === "string" && /^[0-9a-f]{64}$/u.test(value.value)) return value.value; throw dataError("package_hash_invalid", "Declared package hash is invalid"); }
/** @param {unknown} value @param {boolean} [authored] @returns {string[]} */
function normalizeModifiers(value, authored = false) {
  const allowed = authored ? mapModifierIds : runtimeModifierIds;
  if (!Array.isArray(value) || value.length > allowed.length || value.some((entry) => typeof entry !== "string")) throw dataError("modifiers_invalid", "Modifiers must be a bounded string array");
  const result = [...new Set(value)].sort();
  if (!authored && result.includes("crossed_guard")) throw crossedGuardReimportRequired();
  if (result.some((entry) => !(authored && entry === "crossed_guard") && !allowed.includes(entry))) throw dataError("modifier_invalid", "Modifier is unsupported");
  return result;
}
/** A signed historical cross requires fresh same-side authoring; never rewrite hash-bound beats. */
function crossedGuardReimportRequired() { return dataError("crossed_guard_reimport_required", "Crossed guards are retired; reimport the song to generate same-side guard targets before playback"); }

/** @param {readonly unknown[]} charts */
function rejectLegacyCrossedGuards(charts) {
  for (const chartValue of charts) {
    const chart = requireRecord(chartValue, "chart_invalid");
    if (chart.mode !== "boxing") continue;
    const prototype = requireRecord(chart.prototype, "prototype_invalid");
    if (Array.isArray(prototype.modifiers) && prototype.modifiers.includes("crossed_guard")) throw crossedGuardReimportRequired();
    const beats = requireArray(chart.beats, "chart_beats_invalid");
    for (const value of beats) {
      const beat = requireRecord(value, "event_invalid");
      const target = beat.guardTarget;
      if (beat.type === "crossed_guard" || beat.modifier === "crossed_guard" || (Array.isArray(beat.runtimeModifiers) && beat.runtimeModifiers.includes("crossed_guard")) ||
          (beat.type === "guard" && isPlainDataRecord(target) && (target.crossed === true || (Number.isInteger(target.leftCell) && Number(target.leftCell) % 4 > 1) || (Number.isInteger(target.rightCell) && Number(target.rightCell) % 4 < 2)))) throw crossedGuardReimportRequired();
    }
  }
}

/** @param {readonly unknown[]} beats @param {readonly string[]} identity @param {boolean} authored */
function validateEventModifierIdentity(beats, identity, authored) {
  for (const value of beats) {
    const beat = requireRecord(value, "event_invalid");
    const emitted = [];
    if (beat.modifier !== undefined && beat.modifier !== null) emitted.push(beat.modifier);
    if (beat.runtimeModifiers !== undefined) {
      if (!Array.isArray(beat.runtimeModifiers)) throw dataError("event_modifier_invalid", "Event runtimeModifiers must be an array");
      emitted.push(...beat.runtimeModifiers);
    }
    if (emitted.some((entry) => typeof entry !== "string" || (!identity.includes(entry) && !(authored && entry === "crossed_guard")))) throw dataError("event_modifier_not_in_identity", "Every emitted event modifier must be declared in chart identity");
  }
}
/** @param {string} value */
export function contentHash(value) { return Object.freeze({ schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value }); }
/** @param {unknown} value @returns {unknown} */
function cloneMutable(value) { if (Array.isArray(value)) return value.map(cloneMutable); if (isPlainDataRecord(value)) { const result = {}; for (const key of Object.keys(value)) result[key] = cloneMutable(value[key]); return result; } return value; }
