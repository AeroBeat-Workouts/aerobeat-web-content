# XR-entry content deferral and private-container scheduling

Status: Content implementation complete; source checks pass; parent integration/Quest profile pending
Owner: content Lead a2f85f1b-3ef5-4d89-8cb9-7484f47828c9
Bead: aerobeat-web-content-9mv, discovered from9tu
Branch: review/mixed-engine-cues; starting4b3b9f9641cfa1e71003f8c87f0bdfae282aa5a6
Approval: C4 explicit P0 c/d instruction,8 Dec2026

## Current decision and next acceptance check
The content slice is ready for parent intake. Root9b must inject the real XR-entry callback; the SDK owner must address its still-synchronous export walk. Parent/Derrick own the actual combined build and Quest trace. No physical improvement or <=8ms task guarantee is claimed.

Native source-only acceptance tracker owner is the session above; rows `content-entry-permission` and `private-container-capture`. Installed acceptance is not counted in this content lane. Exact published commit/tree are recorded in9mv and parent handoff (not a self-referential hash in this plan).

## Actual trace/source mapping completed first
Assembly analysis y877n remains private, outside Git. The separate770.371ms loading task is741.511ms thread CPU, unlike the largely off-CPU first XR frame. SDK export canonicalization Ze/j is230.749ms inclusive and is NOT covered by content4b. Public runtime capture42.126ms, stringify35.103ms within revised canonical paths, encoding/hash submission and GC remain atomic. The private parsed-container capture41.102ms is the additional content-owned walk sliced here. These are old sampled costs, not predicted savings.

## Contract and call sequence
`createAeroContentRuntime({ beforeContentWork: (signal) => rootEntryGate.wait(signal), ... })`

1. Host/root9b holds its gate synchronously when genuine entry starts, without awaiting it before the trusted requestSession gesture.
2. Content waits before invoking persistence export/URL loaders. Cancellation/replacement/destroy races the permission wait, so old work cannot start later or publish stale output.
3. After export returns, content rechecks permission before byte capture. The parser rechecks before metadata parse, scheduled private capture and asset-copy/hash phases. Runtime validation and asset verification reuse the callback at existing scheduling boundaries. Runtime sibling/replacement validation and new variant composition also wait using their current generation's signal.
4. Public caller-owned descriptor-safe capture remains synchronous. Only fresh private JSON.parse trees use the yielding clone steps. Hashes/bytes, immutability, refusal rules and private-data exclusions are unchanged.
5. Root9b releases after TWO actual XR updates carrying XRFrames, or denial/cancel/end/dispose. Outside entry it resolves immediately. Content has no XR counter, timer heuristic, window RAF test or frame pump. Permission is rechecked after an actual MessageChannel yield as entry may have begun while that task was queued.

No source outside content was edited. In particular app.js remains f4-owned; index/XR hooks remain9b-owned; SDK export is a necessary owning handoff. Deferring SDK invocation does not chunk its internal walk or preempt an already-running native operation.

## Implementation and ownership
- [complete] Lead: optional callback in runtime configuration/startLoad, existing scheduler, validation, asset verification, source regressions and README.
- [complete] Child c0161915-fd58-4720-bb11-85fb480a73db (launch verified): private capture steps and parse scheduling. Only assets.js and runtime-data.js clone section edited; no independent commit/push. Parent inspected/integrated it.
- [complete] Source-only regression checks and existing public transport exercises.
- [complete] Documentation and owning delivery. Commit/push pin goes to9mv/parent.

## Actual checks and scope
- Job992: content runtime suite PASS after final loader-signal plumbing. Child's earlier transient undefined-signal failure occurred during parent edits, was corrected before this run, and is not an outstanding failure.
- Job996: new runtime callback/interleave/cancellation regressions PASS.
- Job997: JSDoc/no-any, public import boundaries, component rules, full `npm run test:unit`, and diff whitespace PASS. Unit includes runtime, siblings, musical sidecar, and real authoring/persistence transport for synthetic v1–v4 plans, reload and clear. This is not a browser or installed Quest test.
- Job999: final added held sibling/replacement destruction cases and runtime suite PASS; diff check PASS.
- Child additionally compared old4b clone behavior across20 ordinary/hostile shapes and3 exact-limit refusals; private12k-row result parity and syntax checks PASS. The integrated regression uses a30k-row private tree with real MessageChannel interleaving and reclosed permission after host yield, plus public synchronous-capture/hash/refusal checks already in the existing suite.
- No browser check/full npm check, Pico browser, Spark, dist build, private/public deployment or physical acceptance run. No separate test framework/gate. No raw trace, user records, tokens or network payloads in this commit.

## Remaining limits and handoffs
SDK export Ut → synchronous j → generator Ze remains outside content. Parent assigned SDK f4 to the approved230ms fix in its isolated e26 descendant. SDK byte/hash/privacy/cancellation proof and its pin belong to that owner.

## Approved final SDK bridge follow-up
The parent confirmed Root9b owns `createMenu({onXrEntry: () => game.holdContentForXrEntry()})`. The synchronous return is an idempotent release function; no await enters the trusted stack. Release follows two actual same-session native updates plus render, or denial/cancel/end/dispose. Root's per-instance callback passes through serviceGraph into content.

Content now forwards `resolver.exportPackage(handle, { signal, beforeContentWork })` at its actual native export call and declares that optional second argument in the public resolver type and normalizer. A supporting SDK can pause already-started work at its own host-task checkpoints. Legacy resolvers may ignore the extra argument unchanged. The source regression checks callback and current-operation signal identity, plus signal abortion on runtime disposal; the existing resolver/real transport suites retain old implementations. No duplicate SDK edits, blind hash changes, timer/frame simulation or new mandatory API were added. Follow-up check results and exact pin are recorded in9mv/parent handoff.

Already-running native capture/JSON parse/stringify/encoding/byte-copy/hash submission cannot be retroactively paused. Per-object key scans/sorts and per-chart event validation also remain atomic. This source slice does not prove the770ms task is eliminated, a strict8ms limit, or improved physical startup. Parent must profile the exact final installed combined build after Derrick's private publication.
