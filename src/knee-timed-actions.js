// @ts-check

import { maximumAuthoredTimelineMs } from "@aerobeat/web-contracts";
import { contentHash } from "./package-content.js";
import { retainOneHandedTimedEvents } from "./runtime-modifiers.js";
import { canonicalJson, cloneFrozenData, compareCodePoints, dataError, hasExactDataKeys, sha256Hex } from "./runtime-data.js";

const modifierId = "knee_drop_upper_body_v1";
const phaseKeys = ["prepareStartMs", "holdStartMs", "descentStartMs", "contactMs", "recoveryEndMs"];

/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/** @typedef {Readonly<{eventId:string, sourceCandidateId:string, actionType:"knee_drop_left"|"knee_drop_right", endpointSide:"left"|"right", placement:Readonly<{kind:"calibrated_upper_reach",side:"left"|"right"}>, hands:readonly ("left"|"right")[], phases:Readonly<{prepareStartMs:number,holdStartMs:number,descentStartMs:number,contactMs:number,recoveryEndMs:number}>}>} KneeTimedCue */
/** @typedef {Readonly<{packageId:string, selectedVariant:DataRecord, resolvedEvents:readonly DataRecord[], renderEvents?:readonly DataRecord[]}>} SelectedSnapshot */

/**
 * Add already validated and accessibility-transformed chart-clock actions to a
 * normal selected snapshot. This is not a loader or an accessibility transform.
 * Compose once from the ordinary selected snapshot, after chart selection.
 * Empty actions preserve the exact ordinary snapshot and score identity.
 *
 * @param {SelectedSnapshot} snapshot
 * @param {readonly KneeTimedCue[]} cues
 * @returns {Promise<SelectedSnapshot>}
 */
export async function composeKneeTimedActions(snapshot, cues) {
  const actions = /** @type {readonly KneeTimedCue[]} */ (cloneFrozenData(cues));
  if (!Array.isArray(actions)) throw invalid("Expected a cue array");
  if (actions.length === 0) return snapshot;
  const base = snapshot.selectedVariant;
  if (!snapshot.packageId || !base || typeof base.variantId !== "string" || typeof base.chartId !== "string" || !base.scoreIdentityHash || !Array.isArray(base.modifierIds) || !Array.isArray(snapshot.resolvedEvents)) throw invalid("An ordinary selected snapshot is required");
  if (!(base.mode === "flow" && base.rulesetId === "flow_colliders_v1") && !(base.mode === "boxing" && ["boxing_collider_v1", "boxing_collider_vr_v1"].includes(String(base.rulesetId)))) throw invalid("Knee drops require an ordinary Flow collider or Boxing collider variant");
  if (base.modifierIds.includes(modifierId)) throw invalid("Compose from the ordinary selected snapshot, not an earlier knee composition");
  const eventIds = new Set(snapshot.resolvedEvents.map((event) => event.eventId));
  const candidateIds = new Set();
  for (const cue of actions) {
    validateCue(cue);
    if (eventIds.has(cue.eventId) || candidateIds.has(cue.sourceCandidateId)) throw dataError("knee_timed_action_duplicate", "Timed actions must have unique event and candidate IDs, disjoint from ordinary events");
    eventIds.add(cue.eventId);
    candidateIds.add(cue.sourceCandidateId);
  }
  for (const event of snapshot.resolvedEvents) {
    if (event.variantId !== base.variantId || event.chartId !== base.chartId) throw invalid("Ordinary events must bind the actual selected variant and chart");
  }
  const timed = actions.map((cue) => Object.freeze({
    schema: "aerobeat/resolved_content_event", version: 3,
    eventId: cue.eventId, sourceCandidateId: cue.sourceCandidateId,
    variantId: base.variantId, chartId: base.chartId, type: cue.actionType,
    centerTimestampMs: cue.phases.contactMs, endpointSide: cue.endpointSide,
    placement: cue.placement, hands: cue.hands, phases: cue.phases
  }));
  const retained = retainOneHandedTimedEvents([...snapshot.resolvedEvents, ...timed], base.modifierIds);
  const retainedIds = new Set(retained.map((event) => event.eventId));
  const ordered = actions.filter((cue) => retainedIds.has(cue.eventId)).sort((a, b) => a.phases.contactMs - b.phases.contactMs || compareCodePoints(a.eventId, b.eventId));
  if (ordered.length === 0) return snapshot;
  const retainedOrdinaryEventIds = snapshot.resolvedEvents.filter((event) => retainedIds.has(event.eventId)).map((event) => String(event.eventId)).sort(compareCodePoints);
  const modifiers = Object.freeze([...new Set([...base.modifierIds, modifierId])].sort(compareCodePoints));
  const planHash = contentHash(await sha256Hex(canonicalJson({ packageId: snapshot.packageId, chartId: base.chartId, retainedOrdinaryEventIds, actions: ordered })));
  const scoreHash = contentHash(await sha256Hex(canonicalJson({ packageId: snapshot.packageId, chartId: base.chartId, baseVariantId: base.variantId, baseScoreIdentityHash: base.scoreIdentityHash, modifiers, timedActionPlanHash: planHash, ranked: false })));
  const variantId = `${base.variantId}~knee-${scoreHash.value.slice(0, 12)}`;
  const priorProvenance = /** @type {DataRecord} */ (base.provenance ?? {});
  const selectedVariant = Object.freeze({
    ...base, variantId, modifierIds: modifiers, ranked: false, localOnly: true,
    scoreIdentityHash: scoreHash,
    provenance: Object.freeze({
      ...priorProvenance, schema: "aerobeat/runtime_variant_provenance", version: 1,
      kind: "runtime_composite", baseVariantId: base.variantId,
      requestedModifierIds: Object.freeze([...new Set([...(Array.isArray(priorProvenance.requestedModifierIds) ? priorProvenance.requestedModifierIds : []), modifierId])].sort(compareCodePoints)),
      effectiveModifierIds: modifiers, timedActionPlanHash: planHash
    })
  });
  const resolvedEvents = Object.freeze(retained.map((event) => Object.freeze({ ...event, variantId })).sort((a, b) => Number(a.centerTimestampMs) - Number(b.centerTimestampMs) || compareCodePoints(String(a.eventId), String(b.eventId))));
  return Object.freeze({ ...snapshot, selectedVariant, resolvedEvents, ...(snapshot.renderEvents === undefined ? {} : { renderEvents: resolvedEvents }) });
}

/** @param {KneeTimedCue} cue */
function validateCue(cue) {
  if (!hasExactDataKeys(cue, ["eventId", "sourceCandidateId", "actionType", "endpointSide", "placement", "hands", "phases"]) || !validId(cue.eventId) || !validId(cue.sourceCandidateId)) throw invalid("Expected canonical cue fields and IDs");
  if (!["left", "right"].includes(cue.endpointSide) || cue.actionType !== `knee_drop_${cue.endpointSide}` || !hasExactDataKeys(cue.placement, ["kind", "side"]) || cue.placement.kind !== "calibrated_upper_reach" || cue.placement.side !== cue.endpointSide) throw invalid("Expected a matching calibrated upper-reach side and action");
  if (!Array.isArray(cue.hands) || !cue.hands.every((hand) => hand === "left" || hand === "right") || !["left", "right", "left,right"].includes(cue.hands.join(","))) throw invalid("Expected canonical one-hand or two-hand action");
  if (!hasExactDataKeys(cue.phases, phaseKeys)) throw invalid("Expected canonical phases");
  let previous = -1;
  for (const key of phaseKeys) {
    const time = cue.phases[key];
    if (typeof time !== "number" || !Number.isFinite(time) || time < 0 || time > maximumAuthoredTimelineMs || time <= previous) throw invalid("Phases must be finite, bounded and strictly ordered chart milliseconds");
    previous = time;
  }
}
/** @param {unknown} value */
function validId(value) { return typeof value === "string" && value.length > 0 && value.length <= 512; }
/** @param {string} message */
function invalid(message) { return dataError("knee_timed_action_invalid", message); }
