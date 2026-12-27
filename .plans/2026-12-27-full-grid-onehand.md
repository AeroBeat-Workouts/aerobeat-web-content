# Full-grid chosen-hand charts

Status: in progress
Owner: pico/session-06f3d9d1-7928-4bf7-9598-040351850733
Coordinator: pico/session-bb753827-0df8-4e8c-ab91-f9a08e21b1d1
Bead: aerobeat-web-content-umq
Branch: fix/06f3-full-grid-onehand
Goal round cap: Maximum safe integer

## Current decision and next check
Derrick approved full-grid one-handed charts through bb75 at 4:44 PM ET December 27: keep each retained note's original column and direction, with conflict safeguards and reach limits. Begin on installed content e447a7b; publisher will confirm whether the queued grip/portrait changes use a newer supplier. Next check: the production composer retains all four authored columns and cut directions for LEFT and RIGHT while assigning only the chosen hand. Existing 400 ms recovery and duplicate-demand reduction must remain.

bb75 confirmed at 4:47 PM ET: keep existing wrong-way turn-final safety exceptions (Flow Any and Boxing jab are approved designs). Every other retained note keeps its authored column and direction. Keep recovery, hazard-thinning and reach rules. Publisher confirms content e447a7b and gameplay 2b50f1cfbda6fe61a96fa666700c3c3b54184b05 in the grip parent; no content rebase is needed.

## Scope
- Remove the automatic mirror of opposite-hand notes and chosen-hand column collapse. Do not change explicit Mirror behavior or enable Mirror plus One-handed in the host.
- Preserve immutable source packages, timing, lineage, local/unranked identity, hazard/guard/sustained-pattern filtering, simultaneous-demand reduction and 400 ms recovery.
- Preserve calibrated grid/reach and selected-hand tracking/loss safety. No new reach planner, calibration mode or body-comfort claim.
- Keep Seated retirement separate: x9vy5 is handed to publisher after portrait/full grip; Derrick lifted its screenshot hold at 4:44 PM ET. Latest Game proof remains outstanding.
- One-armed calibration is a plain-words proposal only, covering webcam and VR. No UI implementation or new calibration behavior.
- No music fetch/playback. Use existing authorized chart fixtures and silent actual-game checks.

## Tasks
1. In progress: pin current supplier, record/claim work and implement focused runtime reassignment plus regression checks.
2. Pending: exercise actual built Game with fake webcam and genuine stereo IWER LEFT/RIGHT. Confirm multi-column targets/directions and real selected-hand behavior without changing reach or safety. Inspect screenshots; use existing harnesses and shared baselines, not a parallel proof framework.
3. Pending: fresh independent review of real artifacts; fix concrete in-scope defects and repeat affected checks if needed.
4. Pending: publisher integration and Latest Game check; update README, close records and push completed work.
5. In progress: send short plain-words webcam/VR calibration screen proposal to bb75, with no implementation.

## Validation and authority
Read the generated chart-service API December 12 processing policy. This edits the existing runtime accessibility transform, not server generation or cached authored charts. Do not add a processing service or regenerate charts. Source tests are not actual Game proof; installed proof is separate. Actual images are candidates, not approved goldens. Default visual tolerance is 5% outside approved target placement changes; no menu restyle is requested.

Chip is in bb75's quiet window beginning 4:43 PM ET. Start nothing there until bb75 explicitly releases it. No Spark B. Pico sequential non-browser tests may use nice 19 and a 256 MiB memory bound as previously authorized. Browser/hardware scheduling remains with bb75.

## References
- README.md and src/runtime-modifiers.js
- scripts/validate-content-runtime.js and scripts/validate-one-handed-turn-jab.js
- Assembly .plans/2026-12-27-remove-seated.md
- aerobeat-docs/docs/architecture/generated-chart-service-api.md, December 12 decisions

## Results
- Baseline e447a7b automatically mirrors opposite-hand geometry/direction, then maps LEFT to column 1 and RIGHT to column 2. Merely removing the final cell map would not preserve authored geometry.
- Existing safety filters drop hazards/guards/arcs/bursts, merge simultaneous demands, reserve interval end plus 400 ms, and apply played-turn final corrections. Keep those relevant mechanisms; do not create speculative safeguards.
