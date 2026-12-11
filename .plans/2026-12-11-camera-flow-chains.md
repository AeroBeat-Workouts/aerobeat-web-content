# Prevent impossible webcam Flow chains

## Decision and next check
C4 approved Backend2 ownership at15:27ET, Bead`aerobeat-web-assembly-3dlvy`. Fix the final camera composition after near-hand reassignment. Preserve its intended hand choice, source package/audio/timing and existing exemptions. Do not edit the live SDK or Root client during its Daily verification.

Owner: Backend2, pico/session-e5a42381-4b4d-4ec5-acb8-1ba73ec55cdb. Coordinator: pico/session-43415b9f-d800-4133-977e-393b093a76a8. Root intake: pico/session-4672642e-3b18-4eaa-b364-1df9269fb221, after its hold clears.

Isolated SDK worktree: `.3dlvy-camera-content`, detached atc36e4d7220e08ad638ca4f1b6b4b836852f150d3, exactly Root's pinned SDK. Canonical live SDK remains471902d/main; its unrelated `.beads.gate.lock` is untouched. Do not switch or edit that checkout.

Source implementation and normal SDK checks now pass. The two genuine b769 camera cases each lose one incompatible note, retaining the original first. All five XR charts and the three unaffected camera charts are unchanged. Next check: package the actual SDK, repeat the public-runtime replay from that artifact, and obtain the independent SDK review before Root intake.

## Rule
Canonical top-left cells0–3 top,4–7 middle,8–11 bottom. Snap between-cell deltas to eight directions. Each arrow must be within45degrees of both incoming and outgoing steps; any-direction notes are wildcards. Retain the longest valid hit order containing the original first note anywhere in the chain, with deterministic input-order ties. No extra one-visit-per-cell or timing-tolerance rule. Consecutive zero-length steps are invalid; nonconsecutive cell revisits are permitted.

Five approved goldens: `0up+1any→keep0`; `0up+4up→both4→0`; `0up+4upleft→both4→0`; `0up,4upleft,5left,6any→all6→5→4→0`; `0upleft+8downleft→keep0`.

## Observed cause and fixtures
Fourteen genuine raw archives/70charts/604same-hand groups are valid before runtime. b769's native104groups also match raw exactly. Pinned SDK near-hand reassignment creates two invalid camera-only groups without changing cells/arrows/time:
- Expert beat175.26198,81518.19695236061ms: left cell9 direction1 plus right cell0 direction4→bothleft.
- ExpertPlus beat461.26198,214543.0796358447ms: left cell10 direction7 plus right cell8 direction6→bothleft.

Use native numeric direction codes, not the mistaken English label forcode6 in the initial diagnostic narrative. Actual converter preserves BeatSaber direction codes; code6 is down-left. Diagnostic record values are authoritative.

Genuine inputs/full public-runtime results: `/tmp/aerobeat-3dlvy-real-cases-20261211-1429/` (`b769-native-0.json`, `pinned-camera-before-after.json`, `pinned-camera-runtime.json`, `PINNED-CAMERA-FINDING.md`). Audio is already retained privately in AWS`.tmp/server-final-audio/b769-installed.ogg`; do not add music to Git. Tests may retain small genuine note excerpts/provenance instead of the full packet/audio.

Auto's content and gameplay live swaps partition old centers<seam/new centers≥seam and reject active old targets outside that split. Auto can choose the faulty camera-resolved siblings but is not needed to create the defect. No claim yet identifies the athlete's exact difficulty/time or proves installed visuals.

## Tasks and boundaries
1. Complete: coder8fc added the small private chain helper, post-remap call and regression tests. It filters only final groups touched by a near-hand reassignment, after Mirror/near-hand/Seated mapping. Existing choreography exemptions and the physical One-handed path remain intact. Native signed angle offsets are respected; cells may be revisited through distinct notes.
2. In progress: actual SDK packaging/public-runtime replay. Normal `npm test` passes all four foundation checks plus content runtime, siblings, camera, musical and worker-preparation runners. Worker tests cover52assertion groups/73genuine Node workers. Source public replay of the full original b769 packet and matching audio passes all ten camera/XR charts: camera drops0/0/0/1/1, XR0all. Expert original349 and ExpertPlus978 are removed; original348/977 remain at exact times. Every survivor, all XR output and unaffected camera output are unchanged. Derived map/score hashes change only for Expert/E+; stored package/audio hashes remain valid. `/tmp/3dlvy-camera-public-summary.json` and `/tmp/3dlvy-camera-sdk-tests.stdout` retain results. Counts come from the internal filter result/public before-after events; no new public snapshot schema or telemetry was introduced.
3. Pending: same independent reviewer9c4e4d67 reviews the SDK slice and actual package; one review, no audit chain. Correct only demonstrated in-scope failures.
4. In progress: documentation and coherent source checkpoint/push. Exact Root intake follows the packaged check/review and its hold. Root owns live integration and final Webcam/Auto playback.

Native acceptance lives only in Backend2's acceptance_tracker; SDK source/built/Root-installed rows will supersede the earlier assumption that backend rollout is required. Backend6156/ZIP2174 is independently GO as an optional future raw guard, NOT the webcam fix; deployment is deferred and not required for this bug.

## Documentation and release
Update this plan and the affected SDK README with the changed camera behavior and count semantics. Preserve native stored artifacts; filter only derived runtime notes. Keep live backendf3/ZIP741/2048MB, live SDK and app unchanged until Root permits intake. No cloud/model/GPU/producer/account mutations in this slice.

C4's separate approved unused-calibration cleanup is queued AFTER impossible-notes work and Root Daily verification. It requires exact attribute names/count/PII-free sample, private backup to S3aerobeat-backup before deletion, and before/after counts. No calibration data access or changes have started.
