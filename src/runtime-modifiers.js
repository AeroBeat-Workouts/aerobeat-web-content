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

// Grid rows increase downwards. Dots constrain the path but not its direction.
const CUT_STEPS = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];

/** @param {Beat[]} notes */
function oneSwing(notes) {
  if (notes.length < 2) return true;
  const first = Number(notes[0].placement);
  const arrow = notes.find(note => note.requiresDirection);
  const next = Number(notes.find(note => note.placement !== first)?.placement ?? first);
  const [dx, dy] = arrow ? CUT_STEPS[Number(arrow.direction)] :
    [next % 4 - first % 4, Math.floor(next / 4) - Math.floor(first / 4)];
  return notes.every(note => {
    if (note.requiresDirection && note.direction !== arrow?.direction) return false;
    const cell = Number(note.placement);
    return (cell % 4 - first % 4) * dy === (Math.floor(cell / 4) - Math.floor(first / 4)) * dx;
  });
}

/** @param {Beat[]} beats @param {ReadonlySet<Beat>} [exempt] */
function applyCameraHands(beats, exempt) {
  /** @type {Map<unknown, Beat[]>} */
  const chords = new Map();
  for (const note of beats) {
    if (note.type !== "note") continue;
    const chord = chords.get(note.start) ?? [];
    chord.push(note);
    chords.set(note.start, chord);
  }
  let changed = false;
  for (const chord of chords.values()) {
    const moves = new Set(chord.filter(note => !exempt?.has(note) &&
      ((note.hand === "left" && Number(note.placement) % 4 === 3) ||
       (note.hand === "right" && Number(note.placement) % 4 === 0))));
    // Evaluate simultaneous swaps together. A veto leaves notes on their
    // original hand, so the other half of a swap may now need a veto too.
    if (chord.length > 1 && moves.size) {
      let prior;
      do {
        prior = moves.size;
        for (const hand of ["left", "right"]) {
          const incoming = [...moves].filter(note => note.hand !== hand);
          if (!incoming.length) continue;
          const staying = chord.filter(note => note.hand === hand && !moves.has(note));
          if (!oneSwing(staying.concat(incoming))) for (const note of incoming) moves.delete(note);
        }
      } while (moves.size !== prior);
    }
    for (const note of moves) {
      note.hand = note.hand === "left" ? "right" : "left";
      changed = true;
    }
  }
  return changed;
}

/**
 * Operates only on mutable copies of already validated beats. Mirror is applied
 * first; the selected physical hand wins after reflection. Accessibility removes
 * avoidance hazards rather than inventing new collision or body-evidence rules.
 * @param {Beat[]} beats
 * @param {readonly string[]} modifiers
 * @param {(beat: number) => number} [beatToTimelineMs]
 * @param {{cameraFlow?: boolean, nearHandExempt?: ReadonlySet<Beat>, onNearHandApplied?: () => void, laneTurns?: readonly LaneTurn[], laneChangeFinals?: string[]}} [context] laneChangeFinals receives the eventId of each lane-change final hook changed, or the start beat of each Flow final made Any.
 * @returns {Beat[]}
 */
export function transformRuntimeBeats(beats, modifiers, beatToTimelineMs, context = {}) {
  if (modifiers.includes("mirror")) for (const beat of beats) mirrorBeat(beat);
  const seated = modifiers.includes("seated");
  const hand = modifiers.includes("one_handed_left") ? "left" : modifiers.includes("one_handed_right") ? "right" : null;
  // Physical One-handed always wins. This changes only the hand, never the
  // authored cell, direction or timing. No blanket simultaneous-pair exemption:
  // intentional musical swings are identified by exact retained trace beats.
  if (context.cameraFlow && !hand && applyCameraHands(beats, context.nearHandExempt)) context.onNearHandApplied?.();
  if (seated || hand) {
    // Upper-body knee cues live outside beats; do not reinterpret old leg beats.
    beats = beats.filter((beat) => !/^(knee_|squat$|weave_|obstacle$|bomb$)/u.test(String(beat.type)));
    if (hand) beats = beats.filter((beat) => !["arc", "burst"].includes(String(beat.type)));
    for (const beat of beats) {
      if (hand) {
        // Reassign the controller, not the authored target or swing.
        if (beat.hand !== undefined) beat.hand = hand;
        beat.type = String(beat.type).replace(/_(left|right)$/u, `_${hand}`);
      }
      if (seated) {
        const mapCell = (/** @type {number} */ cell) => 4 + (hand && beat.type !== "guard" ? (hand === "left" ? 1 : 2) : cell % 4 < 2 ? 1 : 2);
        remapTargets(beat, mapCell);
      }
    }
  }
  if (!hand) {
    if (!context.laneTurns?.length) return beats;
    if (!beatToTimelineMs) throw dataError("runtime_modifier_timing_required", "Lane-change finals require the original validated variant with song timing");
    // 9yzke: with both hands, a wrong-way lane-change final hook moves to the
    // other hand (the cross-body hook that swings toward the turn, like bsgen's
    // turn hook), same time and eventId/lineage. A simultaneous punch on that
    // hand wins: the hook is then left as authored.
    for (const beat of wrongWayLaneChangeFinals(beats, context.laneTurns, beatToTimelineMs)) {
      const time = beatToTimelineMs(Number(beat.start)), other = handOf(beat) === "left" ? "right" : "left";
      if (beats.some((entry) => entry !== beat && isPunchOrFlow(entry) && handOf(entry) === other && beatToTimelineMs(Number(entry.start)) === time)) continue;
      mirrorBeat(beat);
      context.laneChangeFinals?.push(String(beat.eventId ?? beat.start));
    }
    // 83k2a: a two-handed Flow lane-change final that swings both hands toward the
    // turn across two columns keeps only the outer column (the one at the turn edge).
    const dropped = new Set();
    for (const { notes, turn } of flowTurnSwings(beats, context.laneTurns, beatToTimelineMs)) {
      const columns = notes.map((beat) => Number(beat.placement) % 4);
      const outer = turn === "right" ? Math.max(...columns) : Math.min(...columns);
      const kept = notes.filter((beat) => Number(beat.placement) % 4 === outer);
      if (kept.length === notes.length || !["left", "right"].every((side) => kept.some((beat) => beat.hand === side))) continue;
      for (const beat of notes) if (!kept.includes(beat)) { dropped.add(beat); context.laneChangeFinals?.push(String(beat.eventId ?? beat.start)); }
    }
    return dropped.size ? beats.filter((beat) => !dropped.has(beat)) : beats;
  }
  if (!beatToTimelineMs) throw dataError("runtime_modifier_timing_required", "One-handed composition requires the original validated variant with song timing");
  // Drop opposite-side hooks before they can win a tie or consume recovery time.
  // Use the played target after Mirror and Seated, not the original punch hand.
  beats = beats.filter((beat) => {
    if (beat.type !== `hook_${hand}` || !isPlainDataRecord(beat.spatialTarget)) return true;
    const column = Number(beat.spatialTarget.targetCell) % 4;
    return hand === "left" ? column < 2 : column >= 2;
  });
  // Canonical tie-breaking is independent of input event order. Simultaneous
  // Boxing lineage joins one retained authored target, not concurrent hits.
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
  // ppbpj: a lane-change final hook must swing toward its turn. An authored
  // hook or explicit Mirror can point it away; make it a jab of the chosen
  // hand at the same time with the same eventId/lineage.
  for (const beat of wrongWayLaneChangeFinals(result, context.laneTurns ?? [], beatToTimelineMs)) {
    turnHookToJab(beat);
    context.laneChangeFinals?.push(String(beat.eventId ?? beat.start));
  }
  // bxmym: the same for Flow. A mirrored final swing that points away from its
  // turn becomes an Any note (no direction) at the same time and cell.
  for (const beat of wrongWayFlowFinals(result, context.laneTurns ?? [], beatToTimelineMs)) {
    beat.requiresDirection = false;
    delete beat.direction;
    context.laneChangeFinals?.push(String(beat.eventId ?? beat.start));
  }
  return result;
}

/** One turn the run actually plays (the assembly's left/right cue, song ms). @typedef {{turn: 'left' | 'right', startMs: number, endMs: number}} LaneTurn */

/**
 * Lane-change final hooks whose swing opposes their turn. Same final selection
 * as the assembly's laneChangeFinalMarks: per turn, the latest punch/flow beat
 * after the previous cut, at most 6 s before the cue, and before the cut.
 * @param {readonly Beat[]} beats @param {readonly LaneTurn[]} laneTurns @param {(beat: number) => number} beatToTimelineMs
 * @returns {Beat[]}
 */
function wrongWayLaneChangeFinals(beats, laneTurns, beatToTimelineMs) {
  return laneChangeFinals(beats, laneTurns, beatToTimelineMs).filter(({ beat, turn }) => {
    if (!/^hook_(left|right)$/u.test(String(beat.type)) || !isPlainDataRecord(beat.spatialTarget)) return false;
    const entry = beat.spatialTarget.entryDirection;
    return (entry === "left" || entry === "right") && entry !== turn;
  }).map(({ beat }) => beat);
}
/** Sideways part of a Flow swing (Beat Saber cut directions). */
const FLOW_SIDE = Object.freeze({ 2: "left", 3: "right", 4: "left", 5: "right", 6: "left", 7: "right" });
/** @param {readonly Beat[]} beats @param {readonly LaneTurn[]} laneTurns @param {(beat: number) => number} beatToTimelineMs @returns {Beat[]} */
function wrongWayFlowFinals(beats, laneTurns, beatToTimelineMs) {
  return laneChangeFinals(beats, laneTurns, beatToTimelineMs).filter(({ beat, turn }) => {
    const side = beat.type === "note" && beat.requiresDirection === true ? FLOW_SIDE[/** @type {keyof typeof FLOW_SIDE} */ (Number(beat.direction))] : undefined;
    return side !== undefined && side !== turn;
  }).map(({ beat }) => beat);
}
/**
 * Every beat at each turn's final punch/flow time.
 * @param {readonly Beat[]} beats @param {readonly LaneTurn[]} laneTurns @param {(beat: number) => number} beatToTimelineMs
 * @returns {{beat: Beat, turn: 'left' | 'right'}[]}
 */
function laneChangeFinals(beats, laneTurns, beatToTimelineMs) {
  const finals = [];
  let previousCutMs = -Infinity;
  for (const cue of laneTurns) {
    const fromMs = Math.max(previousCutMs, cue.startMs - 6000);
    previousCutMs = cue.endMs;
    let last = -Infinity;
    for (const beat of beats) {
      const time = beatToTimelineMs(Number(beat.start));
      if (isPunchOrFlow(beat) && time >= fromMs && time < cue.endMs && time > last) last = time;
    }
    if (last === -Infinity) continue;
    for (const beat of beats) if (beatToTimelineMs(Number(beat.start)) === last) finals.push({ beat, turn: cue.turn });
  }
  return finals;
}
/**
 * Two-handed Flow finals swinging toward their turn: every note at the final time
 * is a directional Flow note whose sideways part points at the turn, and both hands play.
 * @param {readonly Beat[]} beats @param {readonly LaneTurn[]} laneTurns @param {(beat: number) => number} beatToTimelineMs
 * @returns {{notes: Beat[], turn: 'left' | 'right'}[]}
 */
function flowTurnSwings(beats, laneTurns, beatToTimelineMs) {
  const byTime = new Map();
  for (const { beat, turn } of laneChangeFinals(beats, laneTurns, beatToTimelineMs)) {
    const key = beatToTimelineMs(Number(beat.start));
    const entry = byTime.get(key) ?? { notes: [], turn, ok: true };
    if (beat.type === "note" && beat.requiresDirection === true && FLOW_SIDE[/** @type {keyof typeof FLOW_SIDE} */ (Number(beat.direction))] === turn) entry.notes.push(beat);
    else entry.ok = false;
    byTime.set(key, entry);
  }
  return [...byTime.values()].filter((entry) => entry.ok && entry.notes.some((beat) => beat.hand === "left") && entry.notes.some((beat) => beat.hand === "right"));
}
/** @param {Beat} beat */
function handOf(beat) { return beat.hand ?? String(beat.type).match(/_(left|right)$/u)?.[1]; }
/** @param {Beat} beat */
function isPunchOrFlow(beat) { return beat.type === "note" || /^(straight|hook|uppercut)_(left|right)$/u.test(String(beat.type)); }
/**
 * Hook -> straight of the same hand, keeping its cell. A straight has no inward swing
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
