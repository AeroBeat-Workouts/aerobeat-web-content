# Worker-backed normal Content preparation

Approved by C4 December9 22:49, Root Bead `aerobeat-web-assembly-fz8cg.21`. Source owner: SDK coder child2e under Lead467. Parent owns Root binding, supplier intake, builds and physical acceptance. Current pin196a0dc lives in this repository's existing clean `.mixed-engine-content` worktree, branch `review/mixed-engine-cues`; canonical main471902d is older and remains untouched. Active near-hand plan is complete and its input-context behavior must remain intact.

## Current approved slice — immutable encoded family (Root `.24`)

C4 expressly approved December10 05:17: SDK-owned immutable encoded-package input, worker parsing and ALL existing validation; old object API and atomic/getter/descriptor semantics unchanged. Baselinec6951a8/treeaf7b2870, same review branch. Parent owns Root `.24` ledger, frozen consumer/producer adapter, later normal pin/staging/build/both-Quest proof. SDK source/tests/README/this plan only.

Interface: `prepareEncodedPackageFamily(jsonText, { assets, baseUrl?, signal? })` returns the existing opaque family handle. `jsonText` is a primitive immutable string encoding an array of1–8 normal wrappers `{package,packageHash?,musicalVariants?,assets?}`. Omitted per-member assets inherit the shared normal options.assets. Declared hashes must be forwarded in JSON. Text is bounded to64Mi UTF-16 code units. String-only avoids new mutable encoded-byte ownership. Small option/asset descriptors are safely captured; ordinary Uint8Array/ArrayBuffer audio inputs are copied, not detached. Package/sidecar parsing and traversal occur only in normal worker preparation (or the already-supported Node/server inline path). No Root JSON validator, trust marker or alternate validation path.

The measured R9 capture183/141ms and handoff83/68ms remain material despite c695 loop savings. The new boundary removes the caller object walk for encoded packages rather than yielding through the old atomic contract. Worker JSON.parse feeds existing prepareRecord/validateRuntimePackage/normal audio and annotation validation, then existing frozen result hydration and family lifecycle. Native text/byte submission and result/freeze costs remain; no physical timing claim.

Result: source checks PASS. The existing actual-production-worker regression now passes **48 groups/54 genuine Node workers**, retaining every prior47 group/line and adding one focused encoded-family section. It proves exact text/small payload transport, immediate caller string reassignment and Uint8Array/ArrayBuffer byte/path/hash mutation isolation, getter noninvocation before transport, full object/encoded snapshot/hash/events/sidecar/audio/sibling parity, one shared audio copy, reload without redispatch, release/foreign/copied/aborted handles, malformed/shape/count/duplicate/expected-hash/chart/annotation/audio refusal, preabort, held-gate and actual held-late-worker cancellation. Its first run48/53 passed; extra ArrayBuffer/getter checks then passed48/54. No production defect or weakened old test. `node --check` on all four affected production modules and test script PASS. `npm run check` all4 static gates PASS; `node scripts/validate-content-runtime.js` PASS; `git diff --check` PASS. No broad unrelated unit rerun or new proof framework.

Regression worker3d3eadef-8285-4246-88f2-a006aadcf403 was launch-verified and owned only the existing worker regression script. Its two test jobs were collected and all54 Node workers terminated; it has finished. Lead's affected syntax/static/runtime job also completed and was collected. All own Node imports/jobs STOPPED; no further imports scheduled. Seven owned files change: content-runtime, content-preparation-core, content-preparation, content-preparation-worker, existing worker regression, README and this plan. Existing object method body/strict clone helpers and package/asset/annotation validators remain unchanged. Parent reviews the exact pushed SDK commit, waits for all other source workers, then owns coherent normal intake/build/both-Quest checks. Screenshots N/A for this nonvisual source boundary; no browser/installed/performance acceptance asserted.

## Historical approved slice — R8 strict capture hot loop (Root `.24`)

C4 approved December10 04:03 after both unchanged R8 Quests. Parent owns already-created/claimed `aerobeat-web-assembly-fz8cg.24`, Root ledger/pin/staging/build and physical acceptance. SDK baseline1114b584/tree68ec201b; current branch stays unchanged. SDK source/tests/README/this plan only. Root A841's frozen-snapshot acquisition/decode work is independent. No Root files, snapshots/dependencies, worker ABI, transport format, trust marker, public API, hardware/cloud/browser changes.

### Current result and handoff

The bounded correction passes source checks. Object/array nodes retain traversal frames; primitive children use the same value/type/depth/item/string checks directly. Ordinary records enumerate once, check each descriptor once before descending and retain only its data value in a compact array. Normal transport, full worker validation, atomic caller record snapshot and strict result freezing are unchanged. No per-scalar safety check is omitted.

`node --check src/runtime-data.js` and worker regression syntax PASS. `node scripts/validate-worker-preparation.js` PASS **47 groups/35 genuine Node workers** (all prior46 retained). Added one focused group verifies one descriptor read per record property, no property/getter invocation, both traversal modes, primitive bounds, negative-zero normalization, symbol/custom-array/accessor/sparse/cycle refusal ordering and safe own __proto__/constructor data. The existing actual five-member512-note family still verifies before-first-wait caller mutation isolation and a real host task before normal worker submission. `npm run check` PASS all4 static gates. `npm run test:unit` PASS runtime, siblings, near-hand, musical sidecar and genuine public authoring transport annotationv1–v4, including47/35 again. `git diff --check` PASS. No test weakened, no additional audit or timing gate.

Same-host strict-helper diagnostic (not a valid authored package, just five package-shaped graphs with three2000-beat charts each; two warmups then seven samples): baseline1114 median105.530ms, final compact-value candidate64.311ms. The slower native-descriptor-map candidate124.954ms was discarded. These are local loop measurements only, not a claimed improvement to the actual Quests or a50ms PASS. Native input serialization, result materialization, atomic capture remainder, GC and cooperative owned-result freezing remain. Parent must measure the combined candidate on both Quests. Only four owned SDK files change: runtime-data, existing worker regression, README and this plan. Parent owns `.24` ledger and all later Root intake/build/device work. All SDK validation processes have exited; no further Node imports are needed for this slice.

### Diagnosis before implementation

**Observed:** Q2/Q3 main gaps412.6/306.1ms. Strict capture239.534/170.702ms inclusive; Q3 cloneSteps158.839ms. Next executor/postMessage106.910ms self/66.422ms inclusive; native result127.225/66.896ms. Worker canonical/evidence CPU is on the worker, not this main capture. These are Parent-provided actual R8 results, not new acceptance.

**Expected/path:** existing preparePackageFamily captures every caller package/sidecar completely, then passes its private result through the ordinary prepare message. Descriptor/prototype/hash/private-evidence checks, cancellation, frozen replies and original caller snapshots must remain intact. Source path: content-runtime118+ → captureContentRecord → cloneFrozenData → cloneFrozenDataSteps(false) → content-preparation40–58 → owned result freeze/hydration.

**Cause:** the previous flat walk removed recursive delegation but still allocates/pushes/pops a traversal frame for every primitive. Records also enumerate/check every descriptor through isPlainDataRecord, enumerate again, then read every descriptor again. The measured cloneSteps stack still executes this redundant main-thread work. Native graph serialization/materialization is a separate measured cost; GC is secondary. Prior flattening therefore did not eliminate capture cost, and a checkpoint cannot preempt an atomic walk or native postMessage.

**Alternatives/unknowns:** moving the caller walk across waits would break the source comment at runtime-data64–74 and the existing immediate-mutation regression in validate-worker-preparation. Splitting the one family message changes the private worker ABI; not approved. No evidence justifies blaming audio, IDB or worker hashing for this main CPU. Host benchmark savings and actual Quest savings are unknown; native clone/delivery is not fixed by a JavaScript-loop optimization.

**Minimal reproduction/verification:** normal five-member512-note family already in the real worker regression; strict helper over its package graphs exercises the same loop. Preserve all existing46 groups and normal gates. Add focused descriptor-read/caller-getter and value-count/depth/alias/refusal parity checks. Compare host capture timings on the same synthetic package-shaped input before/after as a diagnostic only, without a new timing threshold or physical PASS.

**Measured implementation refinement:** the first local candidate used native Object.getOwnPropertyDescriptors to cache descriptors. The identical five-graph/three-chart/2000-beat strict-helper diagnostic was slower: baseline median105.530ms versus candidate124.954ms (seven measured samples after two warmups). This is host diagnostic data, not physical acceptance. The native descriptor-map allocation appears to outweigh saved reads; retain one descriptor read per property but store only checked values in a compact array, avoiding that native map. No checks or tests are weakened.

**Correction:** keep one strict atomic/cooperative traversal. Handle primitive children directly without stack frames; cache/check each ordinary record's descriptors once before traversing them, preserving getter rejection and error ordering. Arrays keep their exact dense/prototype/descriptor checks. Keep the existing post-capture checkpoint, normal messages, worker validation and frozen hydration unchanged. This is the bounded hot-loop option, not a claim of fully off-main capture.

```text
Problem: R8 atomic capture still stalls the main thread.
Observed symptom:239.534/170.702ms capture and separate106.910/66.422ms native handoff.
Root cause: remaining per-scalar frame allocation and duplicate record descriptor walks; native clone is separate.
Evidence: exact mapped R8 source and current shared strict iterator.
Failed approaches: prior flattening/checkpoint removed recursion but retained these operations and atomic native work.
Corrective action: direct primitive capture and one checked descriptor snapshot per record; no contract weakening.
Verification test: focused strict parity/descriptor regression, existing46 real-worker groups, normal SDK unit/static/diff; diagnostic benchmark only.
Related files/components: runtime-data; existing worker regression; README/this plan.
Remaining uncertainty: native serialization/result/atomic residual and actual both-Quest frame behavior.
```

## Historical result — r7 SDK correction ready for Parent intake

December10: the focused SDK correction and source checks pass. Atomic caller snapshots now use one flat descriptor-safe traversal without recursive generator delegation or per-value suspension. The existing scheduler separates an elapsed family-capture turn from native worker submission. Fresh private JSON data retains cooperative traversal. No normal admission check, public primitive/protocol, marker/hash bypass, dynamic sidecar or browser fallback was added or removed.

`node scripts/validate-worker-preparation.js` PASS **46 groups/35 genuine Node workers**, preserving the previous44 groups and adding strict capture parity/refusals plus real host-task interleaving before normal family handoff. A normally converted five-member512-note family also verifies immediate caller-mutation isolation, ordinary activation/readAsset and intact caller bytes. `npm run check` PASS all4 static gates. `npm run test:unit` PASS all runtime/sibling/near-hand/musical sidecar and real public authoring transport v1–v4 cases, including the46-group worker suite again. `git diff --check` PASS. First new-test attempt failed at parse time because its `hidden` fixture name collided with the existing same-scope fixture; a lexical test block fixed only that fixture setup. No production workaround.

Changed paths: runtime-data.js (shared flat strict walk), content-runtime.js (existing scheduler checkpoint), existing worker regression script, README and this plan. No Root preparation/import/stage/pin/index/test-expectation/build, devices, servers, actors, audio, geometry or score edits. Root155ms message callback is separately identified below and untouched. Remaining costs are atomic caller capture, native input/output clone/delivery and GC, owned-output freeze and later live projection. This is source-only improvement evidence, **not Quest frame-budget acceptance**. Parent owns the next normal Root pin/build/physical comparison after handoff. Existing Root `.21` remains open; no new tracker or gate.

## Scope and next checks

1. Move normal package/hash/musical-binding/asset preparation and persistence export parsing into a real browser worker. Keep all existing semantic and integrity checks. Browser worker failure is explicit, never a silent heavy main-thread fallback. Node/server normal behavior remains supported.
2. Retain SDK-owned prepared families behind per-runtime opaque handles. Normal preparation validates every member and asset; loading and sibling holding reuse that owned immutable result, never a caller's asserted hash or marker. Preserve source snapshots, reset, variants, cancellation, reload and persistence freshness semantics.
3. Add focused real Node-worker regressions and run normal SDK static/unit/package checks. No browser/device/cloud/Root/build/pin actions. Document minimal Parent calls and remaining host capture/transfer/freeze work. Commit/push SDK paths only; Bead remains open for Parent integration/physical acceptance.

## Boundary decisions

Caller data still requires descriptor-safe capture before worker transport: structured clone alone erases hidden fields/prototypes and invokes getters. This existing plain-data requirement will not be removed to claim all host copying is gone. Worker responses are SDK-owned private data, not a portable validation receipt; timing functions and WeakMap variant context must be restored without rehashing normally validated package data. Only descriptor capture/transport/freeze and live snapshot/variant operations remain on the host. Injected fetch/resolver functions stay host-owned; their normal response bytes can cross the worker boundary with linked cancellation.

## Results

Source ready for Parent intake. Existing normal package validation, musical binding, asset integrity and archive parsing now execute in the SDK worker. The returned SDK-owned catalog restores timing and near-hand variant context without rehashing or cloning its packages. Browser worker failure is explicit. Normal Node behavior is retained. Shared family input audio gets one SDK-owned verified copy and one transferred return buffer, not a copy per member; each declaration still checks against the actual computed hash.

`preparePackageFamily(wrappers,{signal})` prepares without changing current playback. `loadPreparedPackage(handle,packageId,presentationOptions)` performs normal activation/reset. `loadSiblingPackages(handle)` reuses the same owned results; original array input remains supported with worker validation. `releasePreparedPackageFamily(handle)` invalidates future reuse, not already active playback. Handles are runtime-local and not serializable validation receipts. Ordinary persistence loads/reloads still call the resolver afresh. Root's minimum binding is these first three calls, retaining/releasing the handle under its existing family/generation ownership. No Root edits or pin changes were made here.

Validation: `npm run check` PASS (all four static gates); `npm run test:unit` PASS including existing content, sibling, near-hand and real public authoring persistence/export/annotation-v1–v4 checks plus **44 focused assertion groups using34 genuine Node workers**. The focused script executes the unchanged production worker entry and checks worker/inline parity, exact hashes and musical binding, malformed package/chart/asset refusals, descriptor capture, timing/near-hand variants, one-message family preparation, zero worker revalidation on repeated activation/sibling holding, reset, source mutation isolation, shared/non-detached bytes, foreign/released/aborted handles, fetch transport/error precedence/cancellation, persistence freshness, late replies, destroy and explicit CSP/transport failure. Initial static run found undocumented JSDoc escapes in new transport types; these were replaced with explicit/unknown types before the passing run. No product failure remained.

`npm pack --dry-run --json --cache .tmp/npm-cache-worker` PASS:16 normal package entries include all three new preparation modules. The SDK defines no separate build script; the consuming Root build remains Parent-owned. Six production-file `node --check` commands and `git diff --check` PASS. Worker regression is part of the normal test:unit command, not an alternate simulation. Source-only live acceptance is owned by session `2e87262a-30bf-4dbf-aac4-6dbc847bde7c`, row keys `normal-worker-preparation` and `owned-family-reuse`; Parent owns built/physical acceptance and the Root Bead stays open.

Residual host work: one descriptor-safe package/sidecar capture per input before transport, structured-clone submission/delivery, cooperative in-place freezing of received owned data, mapper restoration and normal live events/snapshots/variant transforms. Sibling membership/song/timing/difficulty checks remain small host-side runtime checks. Persistence export extraction and injected transport also retain normal host copies. Their headset cost is unmeasured; no frame/countdown budget is claimed. No Root supplier staging/tests/builds, SDK version/dependency pins, browser, devices, actors, fixtures, cloud or frozen-r6/r5 edits. Parent r6 retains196a0dc until a separately approved normal supplier intake of this pushed descendant.

## r7 capture responsiveness correction — approved December10 00:57

### Exact observed failure and expected behavior

Parent's unchanged actual r7 Quest2 reaches playing, but the loading frame gap is772.950ms (721410.620→722183.570). The paired trace attributes155.283ms to `i.onmessage`, then593.659ms to microtasks; recursive `s` has401.745ms sampled self time with73.462ms GC. Normal preparation should allow host tasks before worker handoff, without weakening admission, snapshots, sidecars or cancellation. These are reported physical r7 facts, not acceptance of this correction.

### Execution path and source identification

Compared exact definitions in frozen `dist-dec9-content-worker-r7/assets/integration-CBydieTZ.js` with owning SDK source (read-only, no Root import/staging). CPU frame zero-based line1 columns294540→287234→230464→230549→230678 maps to `preparePackageFamily`→`captureContentRecord`→`cloneFrozenData`→`cloneFrozenDataSteps`→its recursive generator `visit`. The actual bodies agree: dc clones package/hash/musical sidecar; es drains `.next()` synchronously; ts delegates `yield* s`; s recursively checks descriptors/prototypes and freezes copied data. This is NOT a canonical hash walk or the later worker. SDK source locations: content-runtime.js118–134, content-preparation-core.js12–22, runtime-data.js64–132.

The155.283ms callback is in **api-content-CrSWwm0B.js**, not SDK Content: actual FunctionCall line2 column17028 maps to Root `src/integration/package-import-client.js:26–28`. Its body only reads `{data}`, resolves `data.family` or rejects an error. There is no recursive JavaScript clone in that callback. Native structured-clone delivery/materialization and GC remain candidates for that time; the callback name alone does not separate them. Do not alter this Root handler here. Next minimal Root investigation is its actual worker reply graph/structured-clone delivery, not another SDK hash fix; any reply-format change needs Parent ownership.

### Cause, alternatives, previous fix and unknowns

Most likely SDK cause is unnecessary recursive generator delegation on every value while the public capture drains the generator synchronously: it pays generator/resumption/allocation overhead without giving the host a turn. The prior worker implementation moved validation/hash work successfully (Parent native postdecode now0.156630s vsr6 3.032s) but explicitly retained this caller snapshot boundary. Worker CPU, audio and geometry do not explain this pre-worker sampled stack. Native postMessage clone cost and GC may add remaining time; they are atomic and cannot be claimed fixed by a yielding JavaScript loop. No previous fix for this observed caller-capture stack has been attempted.

### Minimal reproduction and proposed verification

Use the real public family API with a large normally validated synthetic family, and observe a genuine host task before its first production-worker prepare post. Also preserve immediate mutation isolation of caller records: blindly awaiting the existing recursive generator on mutable caller input would change the existing before-first-wait snapshot guarantee. Compare synchronous/cooperative clone outputs and exact refusal codes, including cycles, aliases, bounds, getters, arrays/prototypes and hidden fields. Run existing44 genuine-worker groups and normal SDK unit/static gates. No timing threshold or new evidence gate is introduced.

### Recommended smallest correction

Keep atomic descriptor-safe caller capture, but remove recursive generator delegation from its implementation using one shared iterative traversal. Synchronous callers drain without per-value generator suspension; the existing cooperative iterator still yields for private owned walks. Add an existing-scheduler checkpoint between the completed family capture and native worker handoff, so elapsed capture work cannot extend directly into another native clone in the same host turn. Preserve complete snapshots before any wait, all normal validators and full dynamic musical sidecars. Residual atomic caller snapshot/native clone cost must be measured on Quests, not asserted below budget.

```text
Problem: r7 pre-worker main-thread capture gap.
Observed symptom:772.950ms gap; SDK recursive capture sampled401.745ms self.
Root cause: synchronous draining of recursively delegated per-value generators; no host interleave before handoff.
Evidence: exact frozen helper bodies/CPU locations and owning normal SDK source agree.
Failed approaches: prior worker slice intentionally retained capture; no attempted correction yet.
Corrective action: shared flat strict traversal, no per-value suspension in atomic mode, existing scheduler handoff checkpoint.
Verification test: real host task before production-worker submission, snapshot/refusal parity,44 existing worker groups and SDK unit/static gates.
Related files/components: SDK runtime-data/content-runtime; Root callback identified but not owned.
Remaining uncertainty: actual headset gains, native clone/GC costs and Root155ms delivery split.
```
