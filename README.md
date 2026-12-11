# aerobeat-web-content

Validated browser song-package loading and runtime variant resolution for AeroBeat Web.

## Responsibility

`@aerobeat/web-content` owns one `AeroContentRuntime` per connected game. It narrows untrusted package data, verifies package/chart/audio hashes, resolves direct packages, arbitrary CORS-readable URLs, deterministic `AEROPKG1` exports, and injected authored persistence handles, then exposes immutable serializable package, asset-capability, variant, and resolved-event snapshots.

The runtime is not a map allowlist. Any package satisfying the current package, hash, asset, lineage, recipe, and ruleset contracts can load.

This package does **not** own BeatSaver acquisition, source ZIP inspection, conversion, persistence writes, export creation, playback, scoring, rendering, UI, camera/CV, or iframe transport. Raw ZIPs, audio bytes, `Blob`, provider DTOs, media tracks, frames, and pixels never appear in snapshots.

## Public API

```js
import { createAeroContentRuntime } from "@aerobeat/web-content";

const runtime = createAeroContentRuntime({
  persistenceResolver: {
    loadPackage: (handle) => authoring.loadPackage(handle),
    readAsset: (handle, path) => authoring.readAsset(handle, path),
    exportPackage: (handle) => authoring.exportPackage(handle)
  }
});

await runtime.loadPersistenceHandle(authoredHandle);
const snapshot = runtime.getSnapshot();
```

Host validation and received-result hydration use a4ms cooperative scheduling budget. The SDK's dedicated worker uses32ms slices instead of scheduling as if it were the rendering thread. Its repeated host entry-gate checks are coalesced over32ms of worker work, with an initial permission check retained. Recursive canonical-data and private-evidence walks share their validation's scheduler; their inclusive timings must not be added as independent CPU costs. Schedulers yield through real `MessageChannel` tasks, not only promise continuations, and preserve genuine cancellation. Caller-owned descriptor-safe input capture stays synchronous before the first validation wait. Its strict traversal is iterative: atomic capture does not allocate/resume recursive generators for every value. Primitive children are checked without traversal frames; plain-record descriptors are checked once and their data values retained for the copy. Accessors are rejected before invocation, and the complete caller snapshot still precedes any wait. Family preparation checks the existing scheduler after that complete snapshot and before native worker handoff, allowing a host turn when the capture exhausted the budget. Capture of fresh private JSON-parsed AEROPKG metadata can interleave through the same scheduler. Canonical bytes/hashes, refusal rules and generation-scoped publication are unchanged.

An optional `createAeroContentRuntime({ beforeContentWork: (signal) => entryGate.wait(signal) })` callback lets the host defer loading work during genuine XR entry. It is checked before persistence export/URL loading, container parse/capture/hash phases and existing validation checkpoints. Asset verification also checks it before native hash submission. Standalone `validateRuntimePackage` accepts the same option. Cancellation, replacement and destruction settle a held runtime load without waiting for the host callback to resolve. Persistence export also receives optional second-argument `{ signal, beforeContentWork }` options, so a supporting SDK can pause its in-flight work at the same checkpoints. Legacy custom resolvers can ignore that extra argument unchanged.

The HOST owns `entryGate`: resolve immediately outside entry, hold only until the first two actual XR updates carrying XRFrames, and release on entry denial/cancel, session end or host disposal. Do not count window RAF callbacks or use a delay as XR evidence. Do not await this callback before the trusted user-gesture `requestSession` call. Content does not observe or simulate XR frames.

These are cooperative budgets, not strict4ms/32ms task or frame-time guarantees. Already-running native capture, JSON parse/stringify, encoding, byte copies and hash submissions cannot be preempted. The separate SDK export canonicalizer is outside this package: deferring its invocation does not make its internal synchronous walk cooperative. Source checks do not establish physical Quest performance improvement; measure the actual installed combined build.

Public exports:

- `createAeroContentRuntime(options)`
- `validateRuntimePackage(package, options)`
- `assertCurrentFlowRulesetBinding(package)` — throws exact `flow_grid_reimport_required` when a stored Flow chart is still bound to the retired `flow_grid_v2` ruleset; the authoring/persistence boundary enforcement point for playback reimport
- `composeRuntimeVariant(base, modifiers, packageId, { inputKind? })`
- canonical timing re-exports `createAuthoredBeatToTimelineMs(timing)`, `authoredBeatToTimelineMs(timing, beat)`, and `maximumAuthoredTimelineMs`
- `aeroContentRuntimeCapabilities`
- `aeroContentRuntimeDescriptor`
- canonical `aeroContentServiceId` (`aero.content.library`)

Per-instance runtime operations:

- `loadPackage(packageOrWrapper, options)`
- `loadExternalPackage(url, options)`
- `loadPersistenceHandle(handle, options)`
- `preparePackageFamily(packages, options)` / `prepareEncodedPackageFamily(jsonText, options)` / `loadPreparedPackage(family, packageId, options)` / `releasePreparedPackageFamily(family)`
- `reload()`
- `selectVariant(variantId, { modifierIds?, inputKind? })`
- `setPlaybackState(state)`
- `swapFutureVariant(variantId, { modifierIds?, inputKind? })`
- `loadSiblingPackages(packages)` / `getSiblingChartEvents(difficulty)` / `swapSiblingChart(difficulty, { switchAtMs, spawnLeadMs })`
- `readAsset(path)`
- `getMusicalVariants()` — validated, deeply frozen package-bound musical plans, or `null`
- `getSnapshot()` / `subscribe(listener)`
- `getCapabilities()` / `destroy()`

Direct wrappers use `{ package, packageHash?, assets, musicalVariants? }`. Asset descriptors use `{ path, kind?, hash?, url?, bytes?, critical? }`. Raw bytes are accepted only by explicit load/read boundaries and are copied; they never enter public state.

### Worker preparation and family reuse

Browser `loadPackage`, `loadPersistenceHandle` (including normal export parsing), and `loadSiblingPackages(packages)` perform the existing package/chart/audio hash, semantic, musical-binding and asset validation in an SDK module worker. An unavailable, blocked or failed worker rejects; it never silently runs that heavy preparation on the browser thread. The normal Node/server path remains supported without a browser worker. The optional `preparationWorkerFactory` configuration supplies a compatible Worker transport, including genuine Node workers in the focused regression. Injected fetch/resolver functions stay host-owned; response bytes and linked cancellation cross the worker boundary. Input bytes are not detached. Validated worker asset buffers return by transfer, once per backing buffer. Normal prepared result graphs return as bounded flat structured-clone batches with object references and at most two batches awaiting whole-batch acceptance, rather than one huge success message. The host reconstructs owned data cooperatively, preserving shared chart/audio references, then restores timing functions and freezes results through the same normal hydration. Primitive fields no longer allocate nested freeze generators. Final success carries only the private root reference; it is not a caller-usable validation marker. Large string leaves are segmented, while native buffer transfer, string joining, object freezing and GC are still nonpreemptible and need actual device measurement.

The private sender uses two credits: it may prepare the next bounded part while Main accepts the previous part, but never has more than two parts awaiting acknowledgement. One FIFO consumer reconstructs parts in delivery order and acknowledges each only after complete acceptance. All acknowledgements drain before the terminal root, normal hydration, freezing and atomic family publication. Limits remain4096 operations/65536 UTF-16 metadata units per message and4096 units per string segment; the existing4ms Main scheduler and host/XR gates stay in place. The Worker's32ms permission clock excludes explicit blocked waits, not active packing merely because a result request is outstanding. The graph representation, reference generators and property callbacks are the measured039 implementation; the dropped bookkeeping experiment is not retained. The tradeoff is one additional bounded part in flight plus a FIFO chain, not a new codec or retained Worker. Actual both-device measurements, not source fixture timing, decide whether this overlap helps.

For a direct same-song family, prepare once without changing current playback:

```js
const family = await runtime.preparePackageFamily(packageWrappers, { signal });
await runtime.loadPreparedPackage(family, selectedPackageId, presentationOptions);
await runtime.loadSiblingPackages(family);
// Ordinary variant selection, audio ownership and playback/reset remain unchanged.
// Release after the caller no longer needs this family for activation or reload.
runtime.releasePreparedPackageFamily(family);
```

A family has 1–8 normal wrappers and unique package IDs. The empty frozen handle belongs only to its creating runtime; copying it, asserting a hash, or adding a wrapper marker cannot create a prepared result. Each member and asset passes normal preparation before a handle is returned. Activation and sibling holding use those owned immutable packages without another worker dispatch, hash/evidence scan or package clone. Sibling song/timing/difficulty checks remain unchanged. `loadPreparedPackage` permits normal presentation options and a load signal, but rejects asset/hash/base-URL overrides. It resets live selection, events and playback like `loadPackage`; reload reuses that direct owned family. Ordinary persistence loads/reloads always consult their resolver again, so deletion and replacement still take effect. Abort invalidates family reuse; release cancels pending uses, and destroy cancels all preparation. Release does not clear already active content or held siblings.

### Immutable encoded family input

When a producer already has immutable JSON text, avoid the main-thread package-object capture with:

```js
// jsonText can be the unchanged native generated-converted-charts v1 response,
// or JSON for [{ package, packageHash?, musicalVariants?, assets? }, ...].
// No new producer worker or main-thread family stringify is required.
const family = await runtime.prepareEncodedPackageFamily(jsonText, {
  assets: [{ path: "song.ogg", kind: "audio", hash: audioHash, bytes: songBytes }],
  signal
});
await runtime.loadPreparedPackage(family, selectedPackageId);
await runtime.loadSiblingPackages(family);
runtime.releasePreparedPackageFamily(family);
```

Only primitive JSON strings are accepted (nonempty, at most64Mi UTF-16 code units). JSON may encode the normal whole API bundle `{ schema: "aerobeat/generated-converted-charts", version: 1, packages: [{ packageId, difficulty, packageHash, package }, ...], musicalVariants?, ... }`, or an array of normal wrappers. Both forms need1–8 members with unique actual package IDs. For the bundle, the worker extracts each unchanged package and declared packageHash, applies the SAME shared top-level musicalVariants to every member, and uses shared options.assets. Entry-local sidecars/assets do not override these bundle inputs. Bundle source/audio/selector guards remain the host's responsibility; this adapter does not repair or reinterpret those fields. For the wrapper-array form, each wrapper's omitted or null `assets` inherits shared options.assets; supplied per-wrapper assets are normal JSON asset descriptors, normally URL-based rather than embedded binary. Supply each declared server packageHash inside its wrapper: normal validation always computes the canonical hash but compares an expected hash only when supplied. Hash/assetHashes option overrides reject. Optional baseUrl resolves normal asset URLs. Sidecars must be included unchanged as musicalVariants wherever required; normal schema/package/chart/hash/timing binding checks still apply.

The SDK checks the primitive text and safely captures the small options/asset descriptors before its first wait. Ordinary Uint8Array or ArrayBuffer asset bytes are copied at this point; caller buffers are never detached, so callers can subsequently mutate their originals without altering the captured input. For encoded families only, the SDK transfers its fresh private copies into the worker rather than cloning the large binary data a second time. These private snapshots are not retained reload inputs; the old object input path remains unchanged. Metadata accessors, sparse/custom asset arrays and unsupported byte objects reject without invoking getters. Raw encoded byte input is deliberately not part of this version. Text is immutable and is sent without host JSON.parse or a package/sidecar object walk. The normal worker parses it, then uses the exact same prepareRecord, package/chart/hash/private-evidence/annotation/audio validators and frozen output hydration. Node/server uses the existing inline preparation behavior; browsers never fall back to heavy inline parsing/validation if their worker fails. Cancellation, stale/released/foreign handles and normal activation/reset/reuse rules are the same as object families.

A host can retain the original native response text alongside its already parsed routing body and pass that text unchanged; no wrapper reconstruction, serialization worker or main-thread JSON.stringify is needed. Any host JSON parse still used for routing remains host work and is not eliminated by this SDK API. This does not remove native text/audio copying, worker parse/validation, result delivery, cooperative result freezing or live projection. It is not a Quest frame-budget claim. The existing object API and its atomic pre-first-await caller-mutation/getter/descriptor contract are unchanged.

Not all host cost disappears: for the object API, descriptor-safe caller package/sidecar capture remains necessary because structured clone erases hidden fields and prototypes. Submission/delivery, cooperative in-place freezing of owned results, timing-function restoration and live event/snapshot/variant projection also remain host work. This SDK slice does not establish browser CSP compatibility, installed performance or either headset's frame/countdown budget. `npm run test:unit` includes the actual-production-worker transport regression in `scripts/validate-worker-preparation.js`; no browser runner is used there.

`loadExternalPackage` reads package JSON, not binary archives. Existing `loadPersistenceHandle` with a resolver's `exportPackage` reads `AEROPKG1` bytes. Metadata version1 retains its exact five-key schema. Explicit version2 adds only `musicalVariants`, validated with the public authoring validator and bound to the actual package hash and exact chart IDs. The song-package v6 schema is unchanged.

Plans stay outside shared snapshots. `getMusicalVariants()` returns a safe frozen JSON copy retained after complete package/asset verification. Reload preserves validated plans; unrelated loads, failures, replacement and destruction clear stale plans. Replacement publishes plans only when explicitly supplied and rebound. No load-option fallback is used. Consumer and authoring transport changes must be integrated together.

With the paired authoring annotation-v2 support, the same getter preserves `schemaVersion:2` and closed `kneePlans` containing explicit hands, canonical `knee_drop_left/right` actions, calibrated upper-reach placement, absolute phases and full hand reservations. Annotation-v1 stays supported; container metadata remains version2 for either selected version. The normal runtime composer, not this loader, binds those actions to the selected chart and scoring identity. No old leg-knee beat reinterpretation or new authored beat is performed here. The paired regression imports both annotation versions through the real authoring service, selects their stored collections, and re-exports through the actual service resolver. Browser coverage destroys/reopens real IndexedDB before selecting the persisted handle; secure-localhost and insecure-HTTP checks remain. Plain metadata-v1 still clears selected plans. The synthetic fixture proves library transport, not musical or physical acceptance.

Annotation-v3 (`schemaVersion:3`, `plannerVersion:"3.0.0"`) extends the exact v1 fields with required `stanceActions`: `{ id, actionType:"stance_switch", targetStance:"left-front"|"right-front", authoredBeat, startTimeMs, endTimeMs }`. Each closed span lasts exactly 1000 ms, stays wholly in Boxing according to Mixed cut states, and cannot touch ordinary activity, another stance, any plan's cue-through-recovery window, or an optional knee plan's preparation-through-recovery span. Optional `kneePlans` retain strict v2 validation. Metadata remains version2; package/chart identities and ordinary resolved events are unchanged. The loader preserves every stance field in the deeply frozen getter, without composing or interpreting stance actions. V3 also preserves explicit manual global cuts with `sourceCandidateKind:"authored"` and ID `${variant}:authored:${sourceCandidateId}`. V1/v2 still reject that kind; a manual choice never claims analyzed section/drop evidence. The approved authored `ninety` review is12→11→12 (left then right); detected direction sequences are unchanged. Concurrent Mixed+ninety execution in the normal SDK/assembly is a separate integration requirement, not established by this getter. The paired transport regression uses the actual authored-global and stance bakers. V3 treats global plans as concurrent: global windows cannot overlap each other or knee reservations, directional plans must finish at12 before end, and stance IDs cannot reuse knee IDs. Actual package binding recomputes stance and authored global times from the package's canonical timing, including safe null-prototype runtime snapshots.

V3 global plans may carry `cueDurationMs`; each actual cue→cut interval must equal it. Omission preserves the existing root `policy.cueLeadMs` binding. The immutable getter retains this field exactly, allowing Mixed2400ms and turns600ms alongside1000ms stance actions. V1/v2 reject the field. Existing recovery and ordinary/global/knee overlap guards are unchanged. The actual transport regression now checks both mode directions, the left/right return and exact per-type windows, with and without knees; it is still synthetic library evidence, not a genuine-song or scene pass.

`npm run test:musical` runs the focused sidecar and actual public-authoring export/import/collection/storage/export/persistence-load regressions, and is included in `test:unit`. It checks unchanged v1/v2, v3 with and without knees, full stance retention, immutable getters, reload/clearing and closed malformed-v3 rejection. These synthetic library tests are not browser, physical or installed-gameplay acceptance.

### Explicit opt-in annotation v4

Pin the paired v4-capable authoring dependency. The existing public validator and
package-binding seam admits `schemaVersion:4, plannerVersion:"4.0.0"` through
normal direct, binary and persistence loading, reload and `getMusicalVariants()`.
No second codec or source-path compiler is needed. The deeply frozen getter retains
the SAME normalized plans, without duration translation or a new SDK version knob.

V4 policy has only `recoveryMs`, `maximumShiftMs`, `minimumSpacingMs`, `beatStep`;
`cueLeadMs` is forbidden. Plans are `[lane-turns]` or `[mixed,lane-turns]`, with
exactly one lane-turns. Mixed requires its `cueDurationMs`; lane-turns forbids it.
Seven-field cuts retain independently positive cue-to-cut warnings. Coherent
clock/heading states start/finish at12, accepting only shortest signed ±30/60/90
steps; empty stays forward and no multiple-of12 count is required. V3 stance and
optional knee safety/binding semantics remain unchanged. Unknown fields, old-version
disguises, zero/120-degree jumps and unsafe reservations are rejected, not repaired.

`npm run test:musical` exercises v1–v4 real public export/import/collection/store/
export/persistence-load/getter/reload paths with synthetic source-only fixtures,
including v4 with/without Mixed or knees and an empty route. V4 rejection clears
stale selected plans. Original package/chart hashes and metadata-v1 defaults remain
unchanged. This is library transport evidence, not real-song or native acceptance.
Assembly owns selecting the same plan and compiling it into the native timeline.

## Integrity and Asset Policy

- Package data must be plain enumerable JSON-like data with bounded depth, strings, and a package-specific 500,000-value ceiling, with no cycles, accessors, class instances, symbols, non-finite numbers, hidden fields, sparse/custom arrays, or prototype overrides. Array and record descriptors are inspected without invoking getters. Generic metadata/handle cloning retains its stricter 100,000-value default.
- Playable content uses only the exact successor tuple `aerobeat.song-package.v6` / schema `6` / package `6.0.0`, with exact hash-bound `source.spawnTiming` raw BPM/NJS/offset and recomputed `beatsaber_core_hjd_v1` HJD/reaction-time/jump-distance values. Package versions 1–4 fail with stable `spawn_timing_reimport_required`; v5 fails on this successor path with exact `flow_colliders_reimport_required` and is never promoted, appended, or rewritten. The package retains exactly one palette-bound normalized-obstacle `aerobeat.chart.flow.v5` chart with `rulesetId:"flow_colliders_v1"` and exact `rulesetVariants:["flow_colliders_v1"]` (the sole Flow ruleset), one shared `beats` array, and either the two new no-knee/knee collider charts, a stored single no-knee collider, or the four-chart legacy Boxing v1 recipe/ruleset matrix. Each knee chart has its own `boxing_collider_knee_v1` score identity and exactly one bound trace; knee beats require matching lowest-row side and are forbidden in stored no-knee charts. Historical two-variant Flow Grid bytes (`rulesetId:"flow_grid_v2"`, `rulesetVariants:["flow_grid_v2","flow_colliders_v1"]`) remain readable for historical reads (list/export/management) but are reimport-required for playback with exact `flow_grid_reimport_required` at the authoring/persistence boundary (enforced by `assertCurrentFlowRulesetBinding`); they never load for playback. A non-enumerable generation-bound private content seam exposes the immutable validated spawn timing only while ready; it never enters public snapshots, telemetry, or serialization. No palette data enters public snapshots, private seams, or serialization.
- Flow chart, trace, and note/bomb/arc/burst/obstacle records use closed exact authored schemas. Unknown fields—including collision/body-evidence aliases—and hostile nested records fail admission before hash acceptance or publication; output redaction is not used. Flow `contentHash` is recomputed over exactly `{beats,rulesetId,rulesetVariants,notePalette}`; its sole trace must agree on that hash, exact ruleset variants, obstacle contract, palette, spawn timing, and source provenance. Package SHA-256, `AEROPKG1` envelope package hash, and the authoring-compatible semantic parity projection are independently recomputed. The checked-in 3C9D successor fixture has package `sha256:8d87bd5f929e51699b276c41da2fea3a1c1d59a08da17eff40d9d487a0c521dc`, Flow `sha256:9c48a53b0fac85d3798756a38797fccf1f88360ac38e312a5b4d103d98d1d39d`, and semantic parity `sha256:ae0da15a7b7c9f77cfe29f3dd364f75e9740354bf667eae837bc2e62bff71c01`; it contains no guard beat and is unchanged by guard migration.
- Note colours come from the active gameplay theme (the renderer's `setGameplayTheme`), never from the song. Packages still carry a validated `notePalette` (hash, source binding, chart reference, and Flow `contentHash` checks are unchanged), but the client no longer uses it for colour: render events are the resolved events unchanged and carry no `appearanceColor`.
- Boxing chart hashes are recomputed from beats, recipe, ruleset, source hash, and—only when present—an exact normalized converter profile. Every Boxing squat/weave must retain a positive source interval, provider `sourceGeometry`, normalized `gameplayGeometry`, derived `gridMask`, identical `blockedCells`, and an instantaneous checkpoint whose nose-safe cells are the exact complement; any disagreement fails package loading before publication. Profile-authored packages bind the same profile across source provenance, top conversion trace, every Boxing trace and Boxing chart. Authored note palettes are strictly rehashed and must match the sole Flow chart reference; Boxing charts cannot carry embedded palette fields. Palette changes may change visual package/chart hashes but are excluded from Flow score identity. Declared package and audio hashes are recomputed and compared through `@aerobeat/web-hash`, using its native fast path or deterministic bundled fallback without changing canonical bytes.
- Audio and explicitly critical assets block readiness on absence, CORS/readability failure, or hash mismatch.
- Background failure is cosmetic and produces an explicit CSS fallback with degradation truth.
- External package/asset URLs require HTTPS, except localhost HTTP for development. Fetch follows only a still-valid final URL, uses CORS mode, omits credentials, and applies package-owned timeout, abort, declared-length, decoded-body, per-asset, and aggregate byte limits even when injected transports ignore `AbortSignal`.
- `AEROPKG1` parsing validates exact metadata/table records, metadata/asset-count/per-asset/aggregate bounds, safe-integer contiguous ranges, duplicate/canonical paths, trailing bytes, and every asset SHA-256. Integrity verification works in Window contexts on secure localhost and genuine non-loopback insecure HTTP where `crypto.subtle` is absent.

Package environment/theme data remains an optional suggestion. Host precedence is `default < playlist < song < athlete`; runtime content never overrides a valid host selection.

## Variants and Paused Swaps

The catalog retains exactly one Flow (colliders) variant plus the package's authored Boxing charts:

- **Flow (Colliders)** retains the authored chart ID, `flow_colliders_v1`, `recipeId:null`, `ranked:true`, and `localOnly:false`, and remains the default; historical two-variant Flow Grid bytes resolve the same single playable variant.
- The single Flow variant references the exact immutable chart and authored beat objects/bytes; no collision settings, wrist/nose evidence, or inferred support enters content state or public snapshots.
- New imports expose both `boxing_collider_v1` (no knees; prior scores unchanged) and separately selectable `boxing_collider_knee_v1` (same difficulty, knees allowed, distinct score identity). Stored single-collider packages continue to expose only their existing no-knee chart.
- Stored older four-chart recipe/ruleset matrices retain Semantic Track / Spatial Grid with Row Family / Cut Family identities; no knee chart may mix with these legacy variants.

Supported modifiers are `no_squats`, `no_weaves`, `any_punch`, `cross_body`, `no_obstacles`, and `obstacle_visual_only`. `crossed_guard` is retired: selection is rejected, and hash-verified historical Boxing charts with crossed guard cells, a crossed flag/type, or authored crossed modifier require reimport to produce same-side targets. Neither signed beats nor package/chart hashes are rewritten. Effective identity is the sorted unique union of authored/emitted and requested modifiers. Runtime composites are always unranked/local-only and carry explicit base/requested/effective provenance. Flow composite `variantId` binds the exact base variant, ruleset, and canonical modifiers, while `chartId` remains the stable map-derived identity over base chart plus modifiers. Boxing retains its existing composite identity formula. Hazard choices are between-run and identity-bound: **No Obstacles** (`no_obstacles`) removes Flow obstacle walls or Boxing squat/weave avoidance targets. It preserves Flow bombs, notes and sustained patterns, and Boxing punches, guards and knees. `obstacle_visual_only` retains Flow source geometry for visual projection; selecting it together with `no_obstacles` fails atomically. The existing authored `no_obstacles` allowlist is unchanged.

Runtime selection also accepts `seated`, `one_handed_left`, `one_handed_right`, `mirror`, `speed_slow`, `speed_fast`, and `no_bombs`. These IDs are local runtime choices, **not** additions to the authored package/import schemas or the canonical authored modifier allowlist:

- **No Bombs** (`no_bombs`) removes only Flow bomb beats. Notes, obstacle walls and arc/burst patterns remain unchanged unless another selected modifier removes them. It combines with No Obstacles when both hazard families should disappear. Boxing selection rejects this Flow-only option atomically with `modifier_not_applicable`; the ID is never silently discarded. This is a runtime choice only, not a new import or authored package option.
- **Seated** removes squats, weaves, obstacles and bombs. Flow placements (including arc/burst endpoints), Boxing targets and guard cells use only the two inner middle-row cells (5 and 6), an ordinary upper-body reach. Spatial subcells move with their target. A collapsed entry path loses its now-impossible source-cell/direction constraint. Upper-body knee-drop cues are separate musical-sidecar actions, not chart beats; Seated leaves their calibrated upper-reach placement and phase times unchanged.
- **One-handed** selects the physical left or right hand. It removes the same hazards plus two-hand guards and Flow arcs/bursts; it does not invent replacement sustained paths. It maps notes/punches, target cells/subcells and directional constraints onto that hand's inner column (1 for left, 2 for right). Without Seated, target height is retained. Opposite-side cut/entry directions are reflected with the hand. Simultaneous demands merge into one canonical target, with sorted combined Boxing source lineage bounded to the existing 64-ID authored-event limit (excess simultaneous lineage is dropped with the excess demands). Other demands are dropped until at least **400 song-timeline milliseconds after the previous retained demand ends**. Timing uses the validated song's tempo segments and stops, not a guessed BPM. This is a chart-density limit, not a wall-clock guarantee under a separate playback-speed control. The two one-hand IDs conflict atomically.
- **Mirror** reflects the chart, not the camera: left/right hands and actions, 4×3 cells, 8×6 subcells, cut/entry directions, angle offsets, guard sides, obstacle source/gameplay rectangles and blocked/safe masks. It preserves song timing and lineage. Reflection happens before accessibility mapping; the selected physical one-hand side wins even when Mirror is enabled. Its `one_handed_left`/`one_handed_right` ID is never exchanged by Mirror, so the menu's selected controller remains the gameplay input hand. Requested ID order does not change output or identity; extending an existing composite recomposes from its immutable original.

- **Speed** is identity-only here: `speed_slow` and `speed_fast` leave every authored target, hazard and resolved timestamp/interval unchanged. Assembly maps slow/default/fast to authoritative audio rates 0.75/1/1.25; content never retimes the chart. Selecting slow and fast together fails atomically. Misses, tracking/safety pauses and judgement remain truthful and gameplay-owned.

### Played input context (camera Flow only)

Native selection accepts optional `inputKind: "camera" | "xr"` alongside `modifierIds`; direct `composeRuntimeVariant` accepts it in a fourth options argument. Omission keeps legacy authored behavior until an explicit context is selected. Later omitted context preserves that chosen run context through mode transitions, paused future swaps and sibling difficulty requests. Selection and future swaps cannot change it while running or paused: a pause is still the same run. A host starting a new run sets playback idle before selecting its explicit input context. New loads clear it. Hosts should pass the frozen native run input, not infer it from a modifier or current tracking availability.

For camera Flow, an ordinary left note in outer column 3 plays with the right hand; a right note in outer column 0 plays with the left. Only the hand changes: authored cell, height, time, direction and source remain attached. Inner columns stay authored. Existing exact simultaneous crossed-pair conversion is unchanged; being in an arbitrary pair does not itself exempt a note. Appended lane-turn swings stay authored only when their full canonical beat matches an emitted `conversionTrace.flow[0].events` result with reason `selected-v1 derived song-modifier choreography`; private occurrence counts bound duplicate exemptions. No event-ID guessing or new authored schema is used.

Mirror runs first, then camera near-hand, then existing accessibility. Explicit One-handed disables implicit correction and its selected physical hand still wins. XR and Boxing are unchanged. Without an applicable correction, context adds no public identity or provenance. Applicable composition uses the existing unranked/local-only path, with `provenance.playedInputKind: "camera"` bound into composed chart/variant identity. Package and authored chart bytes/hashes are never rewritten. `node scripts/validate-camera-flow-nearhand.js` exercises the actual public authoring converter and runtime selection/caches; it is source-only SDK evidence, not native browser or physical acceptance.

When near-hand mapping changes a group's hand assignment, camera Flow checks
that group's final layout for a playable swing chain. It keeps the longest chain
containing the original first note. Each arrow must match both incoming and
outgoing steps within45°; any-direction notes are wildcards. Different
hands and beats remain independent. Only incompatible notes in affected groups
are removed. Stored package/audio bytes and hashes are unchanged; the derived
map/score hashes and note counts describe the played chart. XR, unaffected
camera groups and existing mapping exemptions are preserved. Internal filtering
returns a dropped-note count; no new public snapshot field is added.

Canonical musical-sidecar knee drops use the public `transformMusicalKneeCues(cues, modifierIds)` **before** `composeKneeTimedActions(snapshot, cues)`, so composition hashes the transformed actions. Input cues must already pass the producer's validator. Composition accepts the exact ordinary pairs Flow/`flow_colliders_v1`, Boxing/`boxing_collider_v1` and Boxing/`boxing_collider_vr_v1`; crossed mode/ruleset pairs remain invalid. This is not a new schema or loading path, and legacy `knee_left/right` leg beats are not reinterpreted.

- Default, Seated and speed leave the exact cues unchanged. No beat or `authoredBeat` is invented, even inside BPM stops.
- Mirror reflects endpoint/action/placement side and explicit hands. Event/source IDs and song-ms phases remain unchanged.
- One-handed keeps only an authored singleton matching the selected physical hand. Two-hand/unmatched cues are omitted, never reduced. This cue transform does not thin recovery windows in isolation.

The composer internally invokes the public `retainOneHandedTimedEvents(resolvedEvents, modifierIds)` on the **combined** ordinary/timed-action records before finalizing identity; callers do not run a separate retention pass. Without global One-handed it returns the exact input array. With global One-handed it sorts occupied start time, then event ID, and retains whole demands only when they start at least 400 song-ms after the previous retained end. Knee-drop spans run from preparation through recovery; ordinary spans use their actual resolved interval bounds (or point timestamp). Records, hands, placements and times are never rewritten. Joint retention must run before hashing the retained ordinary IDs and cue plan; thinning cue recovery first could incorrectly discard a later viable cue. The composer must restore the exact ordinary identity if no knee survives.

The caller owns atomic modifier conflicts (including Mirror + One-handed) and transforms cues before composition. Closed sidecar loading and combined retention are integrated here; assembly still owns actual selection and gameplay wiring. The helpers add no schema or snapshot mutation.

These choices use the existing identity-bound, unranked/local-only composite path and propagate to resolved events and sibling difficulty charts. Incoming one-hand events at live sibling and future-only swap seams also respect retained targets' 400 ms recovery windows, including held intervals; retained frozen events never change. Removing all requested modifiers restores the exact authored chart and ranked identity unless the selected camera context still requires near-hand composition. The original validated variant object returned by `validateRuntimePackage` carries private song timing for direct `composeRuntimeVariant` one-hand calls; reconstructed copies fail with `runtime_modifier_timing_required` rather than guessing timing. Consumer identity validators must separately support these **runtime-only** IDs; this package does not broaden canonical authored admission.

Resolved event envelopes own authoritative timeline milliseconds. Every event includes `centerTimestampMs` derived from authored `start` through the contract-owned snapshotted mapper over the exact anchor, strictly ordered tempo segments, and strictly ordered `{startBeat,durationMs}` stops; a stop contributes when `startBeat <= beat`. Authored intervals such as Flow obstacles, arcs, and bursts additionally expose immutable optional `intervalEndTimestampMs`, derived from authored `end` through that same mapper; instantaneous events omit interval keys and retain their existing exact envelope shape. Package validation rejects either derived timestamp when it is non-finite or exceeds the inclusive 24-hour runtime bound, so public snapshots cannot degrade overflow to JSON `null`. Authored beats and package/chart bytes and hashes are never rewritten.

A future-target swap is accepted only while paused. Events before the paused position and events identified as judged or active retain their exact frozen object identity, including interval end timing. Only non-overlapping future targets are replaced; content runtime never rewrites gameplay score or judgement history. Selection and future swapping are rejected while running. Playback publication is exact and idempotent: `setPlaybackState()` publishes only when bounded state, position, judged-event IDs, or active-event IDs truthfully change; equivalent ID sets are order/duplicate independent.

## Timed upper-body knee actions (pure composition)

`await composeKneeTimedActions(snapshot, cues)` accepts an ordinary selected content snapshot containing `{ packageId, selectedVariant, resolvedEvents, renderEvents? }` and an already validated, accessibility-transformed canonical cue array. It returns a frozen serializable snapshot with the same fields and derived `selectedVariant` / `resolvedEvents`; when present, `renderEvents` is the same combined event array. Other snapshot fields are preserved. Nonempty cues require `selectedVariant.mode: 'boxing'` and `rulesetId: 'boxing_collider_v1' | 'boxing_collider_vr_v1'`; Flow, retired knee charts and other Boxing rulesets reject with `knee_timed_action_invalid`. Empty cues return the original snapshot unchanged for every mode, including Flow. Compose once from the ordinary snapshot after actual chart selection; recomposition of a knee-derived variant is rejected.

Each cue is `{ eventId, sourceCandidateId, actionType: 'knee_drop_left' | 'knee_drop_right', endpointSide: 'left' | 'right', placement: { kind: 'calibrated_upper_reach', side }, hands: ['left'] | ['right'] | ['left', 'right'], phases: { prepareStartMs, holdStartMs, descentStartMs, contactMs, recoveryEndMs } }`. Phases are strictly increasing final chart-clock milliseconds within the normal 24-hour bound. Contact already includes manifest lead. No offset, beat inference, legacy knee/cell reinterpretation, or accessibility transform occurs here. Duplicate event/candidate IDs and malformed cues fail atomically.

The composer emits normal `aerobeat/resolved_content_event` v3 actions with `type`, `sourceCandidateId`, `endpointSide`, `placement`, `hands`, `phases`, and `centerTimestampMs: phases.contactMs`, without `authoredBeat`. They bind the caller's actual selected chart, not a chart ID copied into every cue. Ordinary events retain exact authored beats and timestamps and are rebound to the derived variant ID. Package lineage, base provenance and canonical chart/map identity remain intact.

The derived variant adds `knee_drop_upper_body_v1`, is unranked/local-only, and uses the existing canonical JSON/SHA-256 content-hash utilities. Its normal `scoreIdentityHash` binds the original score identity, selected variant/package/chart, modifiers, retained ordinary event IDs and retained canonical timed cues. If joint retention leaves no knee, the exact original ordinary snapshot and identity are returned. Provenance includes `timedActionPlanHash`; this is not a separate scoring record. Timing, hands, side and binding changes partition scores. Assembly owns runtime-only gesture geometry/tolerances; content does not own tracking, drawing, judgement, transport or the sidecar schema.

Focused source regression: `node scripts/validate-knee-timed-actions.js`. This exercises the exported composer and real normal package/runtime/hash utilities, not installed acceptance. Consumer identity validators must support the runtime-only knee modifier; this does not broaden authored package admission.

## Sibling difficulty charts (live swap)

One song is imported as one package per difficulty (Easy, Normal, Hard, Expert, ExpertPlus). Siblings can be held next to the loaded package so a player can change difficulty mid-song.

- `loadSiblingPackages(packages)` validates 1–8 packages (plain records or `{ package, packageHash }`) and holds them by `source.difficulty`. The loaded package must be one of them. All must share `songId`, source provider/`sourceId`/`sourceVersionHash`, the exact `song.timing` (tempo and offset), and any declared audio hash. `durationSec` may differ: bsgen derives it per chart. The snapshot then exposes `siblingCharts: { songId, activeDifficulty, charts: [{ difficulty, packageId, packageHash, variants }] }`, ordered Easy → ExpertPlus, then other difficulties by code point. It is `null` when nothing is held. Every new load, reload and `replaceBoxingPackage` clears it, and so does any refused sibling load.
- `getSiblingChartEvents(difficulty)` returns `{ difficulty, packageId, variant, resolvedEvents }` for the sibling chart with the selected mode and ruleset, including the same requested runtime modifiers.
- `swapSiblingChart(difficulty, { switchAtMs, spawnLeadMs? })` swaps charts while gameplay is running or paused. Events before `switchAtMs` stay the exact same frozen objects; events at or after it come only from the sibling chart. Incoming event IDs that collide with a kept ID (Boxing IDs repeat across difficulties) become `<eventId>~<chartId>`, in both the envelope and its authored beat.

The song keeps the starting package's identity, assets, timing mapper and spawn timing after a swap, so one note speed and one spawn distance apply for the whole song. For that reason a swap must be at least one spawn lead ahead of playback (`spawnLeadMs`, defaulting to the starting package's `reactionTimeMs`) so no visible target changes.

Refusal codes: `sibling_inputs_invalid`, `sibling_loaded_package_missing`, `sibling_song_mismatch`, `sibling_timing_mismatch`, `sibling_difficulty_duplicate`, `sibling_charts_unavailable`, `sibling_difficulty_unknown`, `sibling_variant_unavailable`, `sibling_swap_not_playing`, `sibling_swap_invalid`, `sibling_swap_inside_lead_window`, `sibling_swap_same_chart`, `sibling_swap_events_in_flight` (a judged or active event lies at or after the switch time).

## Persistence Boundary

Persistence access is dependency-injected. The runtime imports no browser-authoring implementation. For the current authored format it prefers the resolver's public `exportPackage(handle)` seam, which carries the `AEROPKG1` hash table; the fallback `loadPackage`/`readAsset` seam requires externally supplied asset hashes. Reloading a deleted or invalidated handle clears playable state and reports the resolver failure.

## Allowed Imports

Runtime source imports only documented public exports from `@aerobeat/web-contracts` and local modules. It must not import sibling `src/`, `internal`, testbed, vendor, Godot, authoring, gameplay, renderer, UI, audio, video, or assembly internals.

## Validation

```bash
npm run check
npm test
npm run test:browser
npm pack --dry-run --json
git diff --check
```

Unit coverage includes package/chart/audio hashes, arbitrary external URLs, critical CORS failure, cosmetic fallback, direct and authored persistence loading, deleted-handle invalidation, modifier composition, stable lineage, future-only paused swaps, active-object preservation, unranked provenance, listener/generation/destroy safety, and multi-instance isolation. Chromium coverage loads real direct and persisted runtime content on secure localhost and genuine non-loopback Tailscale HTTP, requires `crypto.subtle` to be absent in the insecure row, proves native/fallback identity parity, verifies nonzero-offset and 4 MiB bounded assets, rejects package/chart/asset tampering with exact domain errors, and requires zero console warnings/errors.

## License

The code is [MIT](LICENSE), Copyright (c) 2026 Gambit Games LLC.

AeroBeat, the AeroBeat logo and AeroBeat art are trademarks of Gambit Games LLC. The open-source license covers the code only and grants no right to use the AeroBeat name or branding; forks must use a different name.
