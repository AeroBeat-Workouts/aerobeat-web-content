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
- Calibration is a separate, newly approved follow-on, after full-grid proof. At 4:57 PM ET bb75 relayed Derrick's three-way bottom-nav design: Two-handed (default), One-handed Left, One-handed Right. Persist the choice like existing calibration settings; require only the chosen webcam arm (half T-pose) or VR controller; update prompt/art; skip the corner check. Coordinate screen ownership with 4e2252c4. Send desktop and stereo screenshots to bb75 for Derrick before installation.
- No music fetch/playback. Use existing authorized chart fixtures and silent actual-game checks.

## Tasks
1. Complete: pin current supplier, record/claim work and implement focused runtime reassignment plus regression checks. Pushed 07cea01a5b65d043b944daf87b36131a23c3e058; all seven unit members and four content checks passed across sequential runs (not one completed aggregate invocation).
2. In progress: exercise actual built Game with fake webcam and genuine stereo IWER LEFT/RIGHT. Confirm multi-column targets/directions and real selected-hand behavior without changing reach or safety. Inspect screenshots; use existing harnesses and shared baselines, not a parallel proof framework.
3. Pending: fresh independent review of real artifacts; fix concrete in-scope defects and repeat affected checks if needed.
4. Pending: publisher integration and Latest Game check; update README, close records and push completed work.
5. Complete: delivered short webcam/VR calibration proposal.
6. Pending after full-grid proof: implement the approved three-way calibration choice in the owning input/UI repositories, file/claim its Bead, document behavior, prove chosen-arm-only webcam and VR calibration, obtain fresh artifact review, and send screenshots before installation.

## Validation and authority
Read the generated chart-service API December 12 processing policy. This edits the existing runtime accessibility transform, not server generation or cached authored charts. Do not add a processing service or regenerate charts. Source tests are not actual Game proof; installed proof is separate. Actual images are candidates, not approved goldens. Default visual tolerance is 5% outside approved target placement changes; no menu restyle is requested.

At 4:56 PM ET bb75 released this proof onto Chip slot 1, queued behind 9d8ea654's five-minute check, with flock -w and load below 5. Slot 2 remains publisher81cf's installation lane. 9d8ea654 confirmed the slot-1 lock is /mnt/dsh-volume/aerobeat-chip-browser.lock and released it at 5:00 PM ET. Load remained above 5 immediately afterward, so queue admission must recheck before executing. This supersedes the earlier global quiet window for this assigned slot only. No Spark B. Pico sequential non-browser tests may use nice 19 and a 256 MiB memory bound as previously authorized. Browser/hardware scheduling remains with bb75.

## References
- README.md and src/runtime-modifiers.js
- scripts/validate-content-runtime.js and scripts/validate-one-handed-turn-jab.js
- Assembly .plans/2026-12-27-remove-seated.md
- aerobeat-docs/docs/architecture/generated-chart-service-api.md, December 12 decisions

## Results
- Active proof children: coder 51a7a7e5-bd7a-470a-81df-9e37cbae79f4 (verified running) owns the existing accessibility oracle and regression file; coder 85084060-c913-43a2-adf0-8fd7ad4cdda8 (verified running) owns the existing silent Radio runner's focused full-grid mode. Parent owns supplier pin/build. Both work on isolated Assembly branch test/06f3-full-grid-proof, now based on Seated95211 with content07cea01 pinned by 8d4202d8e.
- Calibration screen dependency: 4e2252c4 supplied Assembly f1cbe4f3db45afc7a74f0c32befba444841323f3 (fix/webcam27-thfqw), UI9a8619d103bb441eeb9432aabdce6de34e00c697 (fix/webcam27-mcouv). Preserve large feed/ring and auto-Home regions; these older pins must not replace current Latest. Follow-on needs an isolated current-parent restack.
- Baseline e447a7b automatically mirrors opposite-hand geometry/direction, then maps LEFT to column 1 and RIGHT to column 2. Merely removing the final cell map would not preserve authored geometry.
- Existing safety filters drop hazards/guards/arcs/bursts, merge simultaneous demands, reserve interval end plus 400 ms, and apply played-turn final corrections. Keep those relevant mechanisms; do not create speculative safeguards.
