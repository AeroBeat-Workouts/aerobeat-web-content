# Cooperative runtime validation for adaptive song preparation

Status: bounded product slice measured and ready for Integration; overall freeze remains open.
Bead: assembly `aerobeat-web-assembly-kpb9`; Coordinator retains claim.

## Goal and scope

Reduce the measured 1.7-second main-thread adaptive validation task without
changing package trust checks, chart/hash identity, scoring, or XR world lifecycle.
The prior approved assembly Worker patch is `8d920f1`; its package materialization
improvement is separate. Overall 250 ms remains a requirement, not waived by a
partial improvement.

## Source and implementation

Own detached content SDK worktree starts at clean measured
`471902d3511058cf6669f3575ffab976c6fc74ef`. Do not edit live source or installed
node_modules. In `src/package-content.js`, add time-budgeted host-task checkpoints
between existing validation stages. Clone/freeze source input before first yield.
Keep every validation and hash projection unchanged. Worker/Node contexts need no
host painting gap. Browser checkpoints use a zero-delay task after 8 ms of work;
this yields an opportunity to render, not a replacement scoring clock.

## Validation

1. Run existing content runtime and sibling-chart suites.
2. Add focused host-yield regression: exact validated hashes/variants remain
   unchanged, source mutation during yield cannot change the snapshot, trust/hash
   and sibling failures remain failures.
3. Build the owning isolated assembly against this SDK without installing or
   modifying shared dependencies. Use the same current daily second song and
   explicit short lead-in before/after; preserve exact tuple and athlete outcome.
4. Measure native XR across outgoing end to next countdown, plus adaptive phase
   specifically. Compare actual before/after captures using existing 5% metric.
5. Document residual failures, commit/push SDK patch and send exact consumer scope
   to Coordinator/Integration. No publication, hardware, menu or height changes.

## Initial evidence

Prior worker-fixed short fixture `1d436` → `2144`: runtime validation accounts for
about 1349 ms inclusive of a 1671 ms adaptive task. Canonical JSON serialization
accounts for about 597 ms (not additive). Call chain: assembly
`prepareAdaptiveSong` → content `loadSiblingPackages` → `validateRuntimePackage`.
The current daily has rotated; any new fixture is reported explicitly rather than
claiming exact historical reproduction.

## Actual rebuilt candidate result

Both builds use assembly a49512a plus package Worker patch8d920f1. Baseline content
is471902d; candidate uses this isolated SDK's modified package-content.js, via a
temporary local `file:` dependency override in the isolated assembly only. No
installation or shared node_modules changes. Baseline `dist-kpb9-after`, candidate
`dist-kpb9-adaptive-after`. Actual tuple metadata labels the modified SDK471902d+.

Both tests: localhost5173, fresh guest Aqua/Flow, Quest2 IWER/SwiftShader CPU×4,
current daily-2026-12-03, explicit short outgoing1d436 → actual daily second849a
Sandstorm. This is not physical Quest2 or the unknown historical human tuple.

| Normal-motion native XR / time | Before | After |
|---|---:|---:|
| Max XR interval overlapping adaptive phase | 1933.1 ms | 378.9 ms |
| Largest later interval starting within adaptive phase | 1933.1 ms | 255.2 ms |
| XR frames overlapping adaptive phase | 46 | 135 |
| Adaptive preparation wall time | 4806.7 ms | 7526.8 ms |
| Full outgoing-end → next-ready max gap | 2736.9 ms | 2315.5 ms |
| End → next-ready wall time | 26075.2 ms | 27415.6 ms |

Include the last frame whose interval spans adaptive completion; filtering only by
callback time inside the method incorrectly misses the original1933 ms stall.
The first378.9 ms interval also spans work before adaptive entry; it is retained
conservatively, not excluded to manufacture a pass. The target adaptive spike is
removed, but internal255.2 ms and preceding phase work still exceed250 ms.
**Overall250 ms remains FAIL. Keep kpb9 OPEN.**

Tradeoff: more rendered frames during validation cost2.72 s extra adaptive wall
time on CPU-emulated SwiftShader; total next-ready is1.34 s later in this pair.
This is a responsiveness correction, not a claim of faster completion. Physical
Quest GPU timing remains untested. No validation or scoring identity was removed.

Full normal traces, native XR arrays, phase JSON, screenshots and actual diffs are
in assembly worktree `.tmp/kpb9-adaptive-{before,after}/`, logs
`.tmp-kpb9-adaptive-{before,after}.log`. Existing runner command:

```sh
flock /home/derrick/.dsh/projects/aerobeat/.browser.lock node scripts/e2e-hosted-scene.mjs --journey=advance --quest2 --profile --cpu-rate=4 --integration --integration-build=dist-kpb9-adaptive-after --port=5173 --maps=daily --lead-in-map=1d436 --song-timeout-ms=600000 --stop-after-next-start --out-dir=.tmp/kpb9-adaptive-after
```

Use baseline build/output for before. Both sessions/worlds/calibration remain
continuous; runs stop at second countdown, not final-song/exit. Original committed
handoff candidates remain mismatched references, not updated goldens.

## Validation and visual results

`npm test` PASS: all JSDoc/import/component/console foundation gates, existing
content runtime and sibling chart checks, plus the new normal test:unit regression.
It observes13 actual host-timer callbacks with a deterministic budget clock;
checks pinned package/parity identities, every variant's map/score hash, immutable
snapshot under caller mutation, package/chart/privacy/sibling refusals and zero
timers for document-free hosts. It also destroys the runtime during the first
sibling-validation host yield, checks `operation_aborted`, and proves no stale
sibling set is published. These are source-only checks, not XR proof.

Normal actual screenshot comparison: song1 4.10% PASS, song2 9.46% FAIL at existing
5% tolerance. Viewed both song2 captures: same countdown/layout/world/camera, but
animated water and floating shapes are at different elapsed phases after yielding.
Preserve this failure. A separate real scene comparison using the existing browser
reduced-motion preference PASS: song1 **0.00%**, song2 **0.00%**, unchanged5% metric.
This changes only the existing user's motion preference in both test contexts;
there is no renderer or scene replacement. Actual screenshots/diffs in assembly
`.tmp/kpb9-adaptive-reduced-{before,after}/`. Use `--reduced-motion` on the same
runner command, with matching output directories. Normal-motion performance above
is not replaced by this stable visual measurement. Original golden failures are
not waived or overwritten.

## Handoff / resume

Integration owns SDK consumption and release tuple repinning. Apply this content
commit alongside assembly8d920f1, rebuild the final tuple, then repeat the full
native XR boundary. The temporary local dependency override was restored after
building; shared Integration and content checkouts remain unchanged. A separate
assembly runner-only commit exposes the browser reduced-motion preference for
visual reproduction. No publishing, hardware, auth, persistence or menu changes.

The next dominant failure is preparation before offline decode (up to2.3155 s in
this current pair), not the removed adaptive continuation. Keep this separately
visible and keep kpb9 open. Any further authoring/assembly preparation slice should
retain the same validated audio, chart, persistence and score admission rules.

