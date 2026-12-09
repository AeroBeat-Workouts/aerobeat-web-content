# Camera Flow near-hand producer patch

Status: complete; SDK implementation, checks, commit and push verified. Bead closed. Owner: SDK producer Task Lead. Bead: aerobeat-web-content-mwg. Cross-reference: Rootfz8cg.11 (not a native parent).

## Goal and boundaries
Camera Flow notes on the far opposite outer column use the nearer hand without moving the authored cell or changing time, direction or source. Retain exact simultaneous crossed-pair conversion. Exempt selected musical choreography only by retained trace beat provenance. XR, Boxing and explicit One-handed remain unchanged. No raw schema, server, default bytes or Root edits.

## Execution and results
1. Complete: optional `inputKind: "camera" | "xr"` on `selectVariant` and `swapFutureVariant`; fourth options argument on `composeRuntimeVariant`. Mirror first, implicit near-hand second, existing accessibility last. Omitted context persists across mode transitions and siblings. Running context stays frozen. Caches partition context without changing XR, Boxing or inapplicable identity. Exact canonical emitted beat/multiplicity exemptions are retained in a private WeakMap and share existing validation scheduling.
2. Complete: README and normal test:unit integration. New `scripts/validate-camera-flow-nearhand.js` uses the actual public authoring converter, authored-package validator and `createAeroContentRuntime`. It checks isolated opposite outer notes, inner columns, crossed pairs, arbitrary pairs, appended trace-marked swings, mismatched provenance, duplicate multiplicity, Mirror, explicit physical hand precedence, no-op identities, root recomposition, mode transitions, sibling caches/swaps, paused swaps and async freeze. Authored package/source bytes remain unchanged. Screenshots N/A: nonvisual SDK checks.
3. Complete checks: `npm run check`, `npm run test:unit` (content, sibling, near-hand, musical sidecar and real authoring persistence/export transport v1–v4), `npm pack --dry-run --json --cache .tmp/npm-cache-nearhand`, `git diff --check`. Focused script rerun after final compatibility assertions: pass. First package dry run failed because default npm log/cache location was unwritable; explicit workspace cache passed. No installed or browser claim.

## Focused QA
Read-only child 591afa67-92d0-4fd7-b7cc-ffe24c482bc2 launch verified running, now complete. One demonstrated async paused-swap race could publish changed context if playback resumed during resolution. Fixed by rechecking paused state after await and protected by a real gated-runtime regression. Child's existing content/sibling checks and transform assertions passed; no other concrete scoped findings or unnecessary complexity. No follow-ups required.

## Acceptance and handoff
Native acceptance tracker owns required functional rows `camera-flow` and `input-context`; source-only evidence, screenshots N/A. Parent owns Root binding/pin, real native compilation, combined build and browser/physical acceptance. No Root files touched. Baseline e4f42d7 was clean; intentional paths only. Product commit: 931649e4a97fbf376e84910afd9bc024438115ad, pushed to review/mixed-engine-cues with clean status. Next owner: Parent uses the reported optional inputKind API and runs normal native compilation/build/browser integration.
