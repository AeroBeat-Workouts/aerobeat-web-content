// @ts-check

/** @typedef {Readonly<Record<string, unknown>>} Beat */
// Native Beat Saber directions, clockwise degrees in canonical top-left space.
const angles = [270, 90, 180, 0, 225, 315, 135, 45];

/** Exact longest note chain containing input zero, which need not be hit first.
 * Equal-length subsets prefer earlier input notes, then earlier hit order.
 * @param {readonly Beat[]} notes Already validated canonical Flow notes.
 * @returns {number[]}
 */
export function longestFlowChain(notes) {
  const accepts = (/** @type {Beat} */ note, /** @type {number} */ step) => {
    if (!note.requiresDirection) return true;
    // Native angleOffset is counter-clockwise; top-left atan2 is clockwise.
    const arrow = ((angles[Number(note.direction)] - Number(note.angleOffset)) % 360 + 360) % 360;
    return Math.abs((arrow - step + 540) % 360 - 180) <= 45;
  };
  const edges = notes.map((a, i) => notes.flatMap((b, j) => {
    const ac = Number(a.placement), bc = Number(b.placement);
    const dx = bc % 4 - ac % 4, dy = Math.floor(bc / 4) - Math.floor(ac / 4);
    if (i === j || (!dx && !dy)) return [];
    const step = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8) * 45;
    return accepts(a, step) && accepts(b, step) ? [j] : [];
  }));
  const earlier = (/** @type {number[]} */ a, /** @type {number[]} */ b) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };
  const preferred = (/** @type {number[]} */ a, /** @type {number[] | null} */ b) => {
    if (b === null || a.length !== b.length) return b === null || a.length > b.length;
    const aa = [...a].sort((x, y) => x - y), bb = [...b].sort((x, y) => x - y);
    return earlier(aa, bb) || !earlier(bb, aa) && earlier(a, b);
  };
  // Memoized note-subset/end states avoid permutation enumeration. Each distinct
  // note is usable once; cells may be revisited through another distinct note.
  const memo = new Map();
  /** @param {bigint} mask @param {number} last @returns {number[] | null} */
  function extend(mask, last) {
    const key = `${mask}:${last}`;
    if (memo.has(key)) return memo.get(key);
    let best = mask & 1n ? [] : null;
    for (const next of edges[last]) {
      const bit = 1n << BigInt(next);
      if (mask & bit) continue;
      const tail = extend(mask | bit, next);
      if (tail === null) continue;
      const candidate = [next, ...tail];
      if (preferred(candidate, best)) best = candidate;
    }
    memo.set(key, best);
    return best;
  }
  let best = notes.length ? [0] : [];
  for (let first = 0; first < notes.length; first++) {
    const tail = extend(1n << BigInt(first), first);
    if (tail === null) continue;
    const candidate = [first, ...tail];
    if (preferred(candidate, best)) best = candidate;
  }
  return best;
}

/** Remove only incompatible notes in final camera groups touched by near-hand
 * reassignment. Unrelated beats and authored choreography remain unchanged.
 * No public snapshot/schema field is added: the internal result exposes counts.
 * @template {Beat} T
 * @param {T[]} beats
 * @param {ReadonlySet<T>} [reassigned] Omit to classify every note group.
 * @returns {{beats: T[], droppedNotes: number}}
 */
export function filterCameraFlowChains(beats, reassigned) {
  const groups = new Map();
  for (const beat of beats) {
    if (beat.type !== 'note') continue;
    const key = `${beat.start}:${beat.hand}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(beat);
  }
  const dropped = new Set();
  for (const notes of groups.values()) {
    if (notes.length < 2 || reassigned && !notes.some((/** @type {T} */ note) => reassigned.has(note))) continue;
    const kept = new Set(longestFlowChain(notes));
    notes.forEach((/** @type {T} */ note, /** @type {number} */ index) => { if (!kept.has(index)) dropped.add(note); });
  }
  return { beats: dropped.size ? beats.filter((beat) => !dropped.has(beat)) : beats, droppedNotes: dropped.size };
}
