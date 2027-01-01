# Keep simultaneous webcam notes playable in one swing per hand

Jan 1, 4:27 PM ET: Joint staged Game 1c969086f pins Content b5c8532. Independent reviewer 77af47ba checked the real staged runtime results. Both phone and desktop split all five synthetic Expert pairs in normal and Mirror where 2da200ec8 combined them. Compare .review/exp01/exp01qa5/before/sweeps and exp01qa6/after/sweeps. This checks resolved notes, not song playback. Generator work 0qayo remains separate. Await install GO; no Live.

Jan 1, 3:17 PM ET: bb75 expanded t40nt.2 to Cool Kids, Expert Flow, both hands and Mirror. Stage with mpop7, not after. Metadata-only Backend3 pull approved; do not delay staging for the sample. Game 8b971da65 is an interim pin only.

Problem: webcam can give one hand incompatible cuts on one beat.
Observed symptom: Cool Kids report, cell 4 left and cell 9 down, both blue.
Root cause: transformRuntimeBeats → applyCameraHands compares like axes only. The moving right note at 4 and fixed left note at 9 have different axes, so the move passes.
Evidence: synthetic same-start pair on 1f33a00 gives left/left, mirrored 7 and 10 right/right. This reproduces without rendering. Already-authored collisions remain a distinct possible cause pending the actual Radio chart.
Failed approaches: horizontal/vertical guards and the diagonal stack case do not check general swing compatibility.
Corrective action: allow moves only when all target cells fit a line and required arrows agree along it. Preserve original hands on conflicts. Keep legitimate swaps and accessibility behavior.
Verification test: reported pair and Mirror before/after, legal diagonal, opposite arrows, Any notes and larger chords; rerun composition and both full songs.
Related files/components: src/runtime-modifiers.js and scripts/validate-camera-flow-chords.js.
Jan 1, 3:20 PM ET: regression failed on 1f33a00 with both notes left. Replaced synthetic start with both catalog starts, 53.645 and 181.645. Chord and public-composition validators pass. Backend3 supplied selected-v1 chart metadata (priority SHA256 2aea3641104f59f56fd9c37514588f1f0be84404a308e48b0c6944b793634b02). Full Expert Cool Kids: 6 remap conflicts → 0, including 148.645, 276.645, 404.645, 436.645. Death by Glamour: 3 → 0 including 204.99905. Same results across Flow and Mixed Flow charts with knees on/off. Mixed plan playback windows not inferred. All 40 priority charts: 50 → 0, Mirror identical.

Sample SHA256 8a11e25efc2ec79817bf83ffc0602703a526a12ac0d47f63bf1e8937d5b6e285. Eight consecutive Dec 27 batches, nonrandom. 296 songs × four selections × five difficulties = 5,920 Flow charts, 2,857,867 notes, 393,971 simultaneous groups. Every trace entry was a drop, so no emitted exemptions. All angle offsets zero. Source replay via .review/exp01/scan.mjs and sample.log compared 46cd4a9 and candidate on identical inputs, counting conflicting hand/beat groups combining opposite authored hands. 3,169 → 0 (1,264 charts, 232 songs), including 1,522 diagonal stacks (830 charts, 177 songs). Mirror identical. Another 290 conflicts with the same hand already assigned remain in both runs. Not an installed or full-catalog claim. Staged and installed checks pending.

Jan 1, 3:06 PM ET. Approved by bb75 for aerobeat-web-assembly-t40nt.2 (#2444), owner session-4e2252c4-e0db-4ca7-acbe-f683be732275. Separate supplier branch review/t40nt-diagonal-01 from Latest Content 46cd4a9. Prepare offline while mpop7 waits for Chip. Stage with mpop7 and request install GO by 11:00 PM ET. No deployment or Live.

1. Reproduce on served AeroBeat 14702 Expert metadata, not the original provider chart. Base chart 347e14ed…8f11: 575 notes, zero same-hand vertical diagonals stored, two after the actual remapper at 172.99905 and 188.99905. Check selected Radio packages separately; the exact Preview mode and knees setting are unknown.
2. Extend the existing stationary-hand check for diagonal notes in the same column on different rows. Preserve legal continuations, swaps, exempt notes, explicit one-hand, Mirror, and XR. Document the behavior. Add both observed starts and mirrored cases to the existing chord test.
3. Run chord and public composition validators. Compare actual before/after counts over the same catalog sample, recording selection and exclusions. Keep chart bytes and audio outside the repo.
4. Pin on the reviewed Game candidate and stage privately after slot handoff. Exercise the affected route and obtain fresh independent artifact review before requesting install GO. Source, staged, installed results remain distinct.
