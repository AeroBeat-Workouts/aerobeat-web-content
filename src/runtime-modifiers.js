// @ts-check

import { canonicalJson, compareCodePoints, dataError, isPlainDataRecord } from "./runtime-data.js";

/** Runtime selection only: never use this list to admit authored packages. */
export const runtimeOnlyModifierIds = Object.freeze(["seated", "one_handed_left", "one_handed_right", "mirror", "speed_slow", "speed_fast", "no_bombs"]);

/** @typedef {'left' | 'right'} KneeHand */
/** @typedef {{prepareStartMs: number, holdStartMs: number, descentStartMs: number, contactMs: number, recoveryEndMs: number}} KneePhases */
/** @typedef {{eventId: string, sourceCandidateId: string, actionType: 'knee_drop_left' | 'knee_drop_right', endpointSide: KneeHand, placement: {kind: 'calibrated_upper_reach', side: KneeHand}, hands: readonly KneeHand[], phases: KneePhases}} MusicalKneeCue */

/**
 * Transform already validated canonical musical-sidecar cues BEFORE timed-action
 * composition, so its derived identity binds the transformed plan. This is not
 * beat admission or a planner: Seated and speed leave song-ms phases/placement
 * unchanged. Caller owns modifier conflict checks. Apply joint recovery only
 * after merging with ordinary events, via retainOneHandedTimedEvents.
 * @param {readonly MusicalKneeCue[]} cues
 * @param {readonly string[]} modifiers
 * @returns {readonly MusicalKneeCue[]}
 */
export function transformMusicalKneeCues(cues, modifiers) {
  const reflected = modifiers.includes("mirror") ? cues.map((cue) => {
    const side = cue.endpointSide === "left" ? "right" : "left";
    return {
      ...cue,
      endpointSide: /** @type {KneeHand} */ (side),
      actionType: /** @type {MusicalKneeCue['actionType']} */ (`knee_drop_${side}`),
      placement: { ...cue.placement, side: /** @type {KneeHand} */ (side) },
      hands: cue.hands.map((hand) => /** @type {KneeHand} */ (hand === "left" ? "right" : "left")).sort(),
      phases: { ...cue.phases }
    };
  }) : cues;
  const hand = modifiers.includes("one_handed_left") ? "left" : modifiers.includes("one_handed_right") ? "right" : null;
  return hand ? reflected.filter((cue) => cue.hands.length === 1 && cue.hands[0] === hand) : reflected;
}

/**
 * Retain whole validated v3 demands from the merged ordinary/timed-action stream.
 * Global One-handed uses occupied start, then eventId, with 400 song-ms after
 * each retained end. Do this BEFORE the composer binds the retained plan/hash.
 * Never rewrite records; no global One-handed preserves the exact input array.
 * @template {Readonly<Record<string, unknown>>} T
 * @param {readonly T[]} resolvedEvents
 * @param {readonly string[]} modifierIds
 * @returns {readonly T[]}
 */
export function retainOneHandedTimedEvents(resolvedEvents, modifierIds) {
  if (!modifierIds.includes("one_handed_left") && !modifierIds.includes("one_handed_right")) return resolvedEvents;
  const occupied = resolvedEvents.map((event) => {
    const knee = event.type === "knee_drop_left" || event.type === "knee_drop_right";
    const phases = /** @type {KneePhases} */ (event.phases);
    return {
      event,
      start: knee ? phases.prepareStartMs : Number(event.intervalStartTimestampMs ?? event.centerTimestampMs),
      end: knee ? phases.recoveryEndMs : Number(event.intervalEndTimestampMs ?? event.centerTimestampMs)
    };
  }).sort((a, b) => a.start - b.start || compareCodePoints(String(a.event.eventId), String(b.event.eventId)));
  const retained = [];
  let availableAt = -Infinity;
  for (const { event, start, end } of occupied) {
    if (start < availableAt) continue;
    retained.push(event);
    availableAt = end + 400;
  }
  return retained;
}

/** @typedef {Record<string, unknown>} Beat */

/**
 * Operates only on mutable copies of already validated beats. Mirror is applied
 * first; the selected physical hand wins after reflection. Accessibility removes
 * avoidance hazards rather than inventing new collision or body-evidence rules.
 * @param {Beat[]} beats
 * @param {readonly string[]} modifiers
 * @param {(beat: number) => number} [beatToTimelineMs]
 * @param {{cameraFlow?: boolean, nearHandExempt?: ReadonlySet<Beat>, laneTurns?: readonly LaneTurn[]}} [context]
 * @returns {Beat[]}
 */
export function transformRuntimeBeats(beats, modifiers, beatToTimelineMs, context = {}) {
  if (modifiers.includes("mirror")) for (const beat of beats) mirrorBeat(beat);
  const seated = modifiers.includes("seated");
  const hand = modifiers.includes("one_handed_left") ? "left" : modifiers.includes("one_handed_right") ? "right" : null;
  // Physical One-handed always wins. This changes only the hand, never the
  // authored cell, direction or timing. No blanket simultaneous-pair exemption:
  // intentional musical swings are identified by exact retained trace beats.
  if (context.cameraFlow && !hand) for (const beat of beats) {
    if (beat.type !== "note" || context.nearHandExempt?.has(beat)) continue;
    const column = Number(beat.placement) % 4;
    if (beat.hand === "left" && column === 3) beat.hand = "right";
    else if (beat.hand === "right" && column === 0) beat.hand = "left";
  }
  if (seated || hand) {
    // Upper-body knee cues live outside beats; do not reinterpret old leg beats.
    beats = beats.filter((beat) => !/^(knee_|squat$|weave_|obstacle$|bomb$)/u.test(String(beat.type)));
    if (hand) beats = beats.filter((beat) => !["guard", "arc", "burst"].includes(String(beat.type)));
    for (const beat of beats) {
      if (hand) {
        const oldHand = beat.hand ?? (String(beat.type).endsWith("_left") ? "left" : "right");
        // ppbpj fallback when no lane plan is known: mirroring a bsgen turn hook
        // would swing it away from the turn, so it becomes a jab instead.
        if (oldHand !== hand && !context.laneTurns?.length && isLaneTurnHook(beat)) turnHookToJab(beat);
        else if (oldHand !== hand) mirrorBeat(beat);
        if (beat.hand !== undefined) beat.hand = hand;
        beat.type = String(beat.type).replace(/_(left|right)$/u, `_${hand}`);
      }
      const mapCell = (/** @type {number} */ cell) => (seated ? 4 : Math.floor(cell / 4) * 4) + (hand ? (hand === "left" ? 1 : 2) : cell % 4 < 2 ? 1 : 2);
      remapTargets(beat, mapCell);
    }
  }
  if (!hand) return beats;
  if (!beatToTimelineMs) throw dataError("runtime_modifier_timing_required", "One-handed composition requires the original validated variant with song timing");
  // Canonical tie-breaking is independent of input event order. Simultaneous
  // Boxing lineage becomes one target, not two hits at the same location.
  const ordered = beats.map((beat) => ({ beat, key: canonicalJson(beat), time: beatToTimelineMs(Number(beat.start)) }))
    .sort((a, b) => a.time - b.time || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const merged = [];
  for (const item of ordered) {
    const previous = merged[merged.length - 1];
    if (previous && previous.time === item.time) {
      // Keep the authored per-event lineage bound; excess sources are dropped
      // along with their extra simultaneous demands, not sent to gameplay.
      if (Array.isArray(previous.beat.sourceEventIds) && Array.isArray(item.beat.sourceEventIds)) previous.beat.sourceEventIds = [...new Set([...previous.beat.sourceEventIds, ...item.beat.sourceEventIds])].sort().slice(0, 64);
      if (typeof item.beat.end === "number") previous.beat.end = Math.max(Number(previous.beat.end ?? previous.beat.start), item.beat.end);
    } else merged.push(item);
  }
  const result = [];
  let availableAt = -Infinity;
  for (const { beat, time } of merged) {
    if (time < availableAt) continue;
    result.push(beat);
    availableAt = beatToTimelineMs(Number(beat.end ?? beat.start)) + 400;
  }
  // ppbpj: a lane-change final hook must swing toward its turn. One-handed
  // mirroring (or a chart hook) can point it away; make that one a jab of the
  // chosen hand at the same time with the same eventId/lineage. Same final
  // selection as the assembly's laneChangeFinalMarks, on the played beats.
  let previousCutMs = -Infinity;
  for (const cue of context.laneTurns ?? []) {
    const fromMs = Math.max(previousCutMs, cue.startMs - 6000);
    previousCutMs = cue.endMs;
    let last = -Infinity;
    for (const beat of result) {
      const time = beatToTimelineMs(Number(beat.start));
      if (isPunchOrFlow(beat) && time >= fromMs && time < cue.endMs && time > last) last = time;
    }
    if (last === -Infinity) continue;
    for (const beat of result) {
      if (!/^hook_(left|right)$/u.test(String(beat.type)) || beatToTimelineMs(Number(beat.start)) !== last || !isPlainDataRecord(beat.spatialTarget)) continue;
      const entry = beat.spatialTarget.entryDirection;
      if ((entry === "left" || entry === "right") && entry !== cue.turn) turnHookToJab(beat);
    }
  }
  return result;
}

/** @typedef {{turn: 'left' | 'right', startMs: number, endMs: number}} LaneTurn */

/**
 * Left/right lane turns, in song ms, from validated musical annotations: the
 * lane-turns plan, else a single heading plan. Matches the assembly's authored
 * timeline cues (cue -> cut window, clockwise heading delta sign).
 * @param {unknown} annotations
 * @returns {readonly LaneTurn[]}
 */
export function laneTurnWindows(annotations) {
  if (!isPlainDataRecord(annotations) || !Array.isArray(annotations.plans)) return Object.freeze([]);
  const headingPlans = annotations.plans.filter((plan) => isPlainDataRecord(plan) && plan.variant !== "mixed");
  const plan = headingPlans.find((entry) => entry.variant === "lane-turns") ?? (headingPlans.length === 1 ? headingPlans[0] : null);
  if (!plan || !Array.isArray(plan.transitions)) return Object.freeze([]);
  /** @type {LaneTurn[]} */
  const turns = [];
  let heading = Number(isPlainDataRecord(plan.initialState) ? plan.initialState.headingDegrees ?? 0 : 0);
  for (const cut of plan.transitions) {
    if (!isPlainDataRecord(cut) || !isPlainDataRecord(cut.state)) continue;
    const next = Number(cut.state.headingDegrees);
    const delta = (next - heading + 540) % 360 - 180;
    heading = next;
    if (delta !== 0 && Number.isFinite(delta)) turns.push(Object.freeze({ turn: delta < 0 ? "left" : "right", startMs: Number(cut.cueTimeMs), endMs: Number(cut.cutTimeMs) }));
  }
  return Object.freeze(turns.sort((a, b) => a.startMs - b.startMs));
}
/** @param {Beat} beat */
function isPunchOrFlow(beat) { return beat.type === "note" || /^(straight|hook|uppercut)_(left|right)$/u.test(String(beat.type)); }

/**
 * bsgen lane-turn hooks carry `rulebook-turn:<ordinal>:<chartId>:<left|right>`
 * (older bakes: `selected-turn:<chart>:<ordinal>:<left|right>`) as eventId.
 * @param {Beat} beat
 */
function isLaneTurnHook(beat) {
  return /^hook_(left|right)$/u.test(String(beat.type)) && typeof beat.eventId === "string" && /^(rulebook-turn|selected-turn):.*:(left|right)$/u.test(beat.eventId);
}
/**
 * Hook -> straight of the same hand, keeping its cell (the one-handed pass
 * moves it to the chosen hand's column). A straight has no inward swing
 * direction and qualifies semantically.
 * @param {Beat} beat
 */
function turnHookToJab(beat) {
  beat.type = String(beat.type).replace(/^hook_/u, "straight_");
  if (isPlainDataRecord(beat.spatialTarget)) {
    const target = beat.spatialTarget;
    delete target.entryDirection;
    target.sourceCell = -1;
    target.qualificationMs = 100;
    target.semanticQualification = "straight";
  }
}
/** @param {number} cell @param {number} [width] */
function reflectedCell(cell, width = 4) { return Math.floor(cell / width) * width + width - 1 - cell % width; }
/** @param {unknown} direction */
function reflectedDirection(direction) {
  if (typeof direction === "number") return [0, 1, 3, 2, 5, 4, 7, 6, 8][direction];
  if (typeof direction === "string") return direction.replace(/left|right/gu, (side) => side === "left" ? "right" : "left");
  return direction;
}
/** @param {Beat} beat */
function mirrorBeat(beat) {
  if (beat.hand === "left" || beat.hand === "right") beat.hand = beat.hand === "left" ? "right" : "left";
  beat.type = String(beat.type).replace(/_(left|right)$/u, (side) => side === "_left" ? "_right" : "_left");
  for (const key of ["placement", "startPlacement", "endPlacement", "tailPlacement"]) if (typeof beat[key] === "number") beat[key] = reflectedCell(beat[key]);
  for (const key of ["direction", "startDirection", "endDirection"]) if (beat[key] !== undefined) beat[key] = reflectedDirection(beat[key]);
  if (typeof beat.angleOffset === "number") beat.angleOffset = beat.angleOffset === 0 ? 0 : -beat.angleOffset;
  if (isPlainDataRecord(beat.spatialTarget)) {
    const target = beat.spatialTarget;
    for (const key of ["targetCell", "sourceCell"]) if (typeof target[key] === "number" && target[key] >= 0) target[key] = reflectedCell(target[key]);
    if (Array.isArray(target.acceptedSubcells)) target.acceptedSubcells = target.acceptedSubcells.map((cell) => reflectedCell(Number(cell), 8)).sort((a, b) => a - b);
    if (target.entryDirection !== undefined) target.entryDirection = reflectedDirection(target.entryDirection);
  }
  if (isPlainDataRecord(beat.guardTarget)) {
    const target = beat.guardTarget;
    const left = target.leftCell;
    target.leftCell = reflectedCell(Number(target.rightCell));
    target.rightCell = reflectedCell(Number(left));
  }
  for (const key of ["sourceGeometry", "gameplayGeometry"]) if (isPlainDataRecord(beat[key])) {
    const geometry = beat[key];
    geometry.x = 4 - Number(geometry.x) - Number(geometry.width);
  }
  for (const key of ["gridMask", "blockedCells"]) if (Array.isArray(beat[key])) beat[key] = beat[key].map((cell) => reflectedCell(Number(cell))).sort((a, b) => a - b);
  if (isPlainDataRecord(beat.checkpoint) && Array.isArray(beat.checkpoint.noseSafeCells)) beat.checkpoint.noseSafeCells = beat.checkpoint.noseSafeCells.map((cell) => reflectedCell(Number(cell))).sort((a, b) => a - b);
}

/** @param {Beat} beat @param {(cell: number) => number} mapCell */
function remapTargets(beat, mapCell) {
  for (const key of ["placement", "startPlacement", "endPlacement", "tailPlacement"]) if (typeof beat[key] === "number") beat[key] = mapCell(beat[key]);
  if (isPlainDataRecord(beat.spatialTarget)) {
    const target = beat.spatialTarget;
    const oldCell = Number(target.targetCell);
    const newCell = mapCell(oldCell);
    target.targetCell = newCell;
    if (Array.isArray(target.acceptedSubcells)) target.acceptedSubcells = target.acceptedSubcells.map((value) => {
      const subcell = Number(value);
      return (Math.floor(newCell / 4) * 2 + Math.floor(subcell / 8) % 2) * 8 + newCell % 4 * 2 + subcell % 2;
    }).sort((a, b) => a - b);
    if (typeof target.sourceCell === "number" && target.sourceCell >= 0) target.sourceCell = mapCell(target.sourceCell);
    // Collapsed entry paths cannot demand movement out of and into one cell.
    if (target.sourceCell === newCell) { delete target.sourceCell; delete target.entryDirection; }
  }
  if (isPlainDataRecord(beat.guardTarget)) {
    beat.guardTarget.leftCell = mapCell(Number(beat.guardTarget.leftCell));
    beat.guardTarget.rightCell = mapCell(Number(beat.guardTarget.rightCell));
  }
}
