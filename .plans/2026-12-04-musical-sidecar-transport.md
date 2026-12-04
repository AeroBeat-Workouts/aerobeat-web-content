# Carry baked musical plans through existing package loading

Status: implementation and source/SDK validation complete; next-release integration pickup pending. C4 assigned this isolated non-UI slice at00:07 ET on2026-12-04. Owner: session-71ffe928-8498-46be-9215-f39fd4eb9f07. Coordinator: pico/session-43415b9f-d800-4133-977e-393b093a76a8. Bead: aerobeat-web-assembly-vzbl.3 in the existing assembly ledger.

## Current decision and next check

The actual AEROPKG1 reader and writer accept only five metadata keys. Backend2's closed musicalVariants sidecar is therefore lost before client loading. Extend the existing metadata explicitly to version2 with the one named musicalVariants field. Version1 retains its exact schema and byte-identical unselected exports. The binary container layout, strict v6 song packages, chart hashes and existing asset checks do not change.

Verified: actual exportConvertedPackages output loads through the existing binary persistence-export loader and returns exact deeply frozen annotations; reload preserves them and a plain v1 load clears them. Full content npm test PASS, and existing Chromium runner PASS in both secure localhost and genuine insecure Tailscale HTTP contexts, including a real HTTP response carrying those actual exported bytes. No page/console/HTTP errors. A pre-existing colour assertion failed identically on unchanged471902d; test evidence now asserts the already-approved absence of appearanceColor instead of restoring removed stamping. No production colour logic changed.

Authoring check/security/focused export tests PASS; new tests cover legacy-byte identity, closed versions, actual original/final two-difficulty hash binding and no mutation. Full authoring unit stops at missing local54510 fixture; all following four scripts run individually PASS. Real map checks pass4858/3D44B then stop at unavailable9a0c fixture. No checks weakened. Source/SDK proof only: no assembled gameplay, gear, service inference, physical tuning or six-feature installed acceptance claim.

Next: commit/push the paired producer and consumer pins, then hand to4672642 for pickup after0.1.3. Actual equipment/menu/runtime integration remains with existing owners. Knee phase/schema work is separately approved under vzbl.4 and is not part of this transport commit.

## Isolated ownership

- Content baseline471902d3511058cf6669f3575ffab976c6fc74ef in .mixed-sidecar-content. Worker owns reader/runtime, package dependency and focused tests/browser runner. Add getMusicalVariants() rather than changing the shared snapshot schema. It returns immutable validated annotations or null, bound to the loaded package and cleared by normal load/reset/destroy lifecycle.
- Authoring baseline52ec2fec in .mixed-sidecar-authoring. Worker owns export.js, generated-assembly.js, the existing pure annotation validator/binding helper and focused tests. No Backend2 service worktree edits.
- Parent owns this plan, README updates, paired integration tests, result review and commits/pushes. Both isolated worktrees get a plan checkpoint before product edits.

## Small implementation

1. Reuse @aerobeat/web-content-authoring/musical-variant-annotations, not a copied schema. Add one shared validateMusicalVariantPackageBinding(value, packageRecord, packageHash) helper to enforce the loaded package ID/hash and exact chart-ID list after structural validation.
2. Authoring emits strict version2 metadata only for explicitly annotated records. Inspection accepts exactly the two versioned schemas; arbitrary extra fields remain errors. Ordinary version1 output is unchanged.
3. exportConvertedPackages already adds rendered song.audio and recomputes package hashes. Validate the original sidecar against original packages first, then clone/rebind only packageHash values to those final audio-attached packages. Preserve all charts, chart IDs, timing, plans and policy. Every exported difficulty receives the same final closed sidecar. No mutation of the server bundle.
4. Content accepts the same named sidecar on explicit wrappers and version2 exports, validates binding before publication, and retains it through normal loading/reload. Do not publish stale annotations after failed/replaced loads. Do not add a second cache or endpoint.
5. Test selected round-trip, unselected byte compatibility, hash/chart mismatch, malformed/extra sidecar fields, input immutability and clear/reload behavior. Run existing relevant suites and actual browser checks one browser at a time on Pico. Update both READMEs with the versioned transport/accessor and limits.
6. Commit/push both source pins and give integration Lead4672642e the pair for a release AFTER its0.1.3 work. No unilateral live pickup.

## Boundaries

No UI, source conversion policy, new cache, service/AWS deployment or shared Infinite checkout edits. No schema loosening or chart rewrite. Cue v3 is public but awaits Derrick's design decision in the morning. Coordinator f5eec26 already requires actual Flow/Boxing equipment identities; wiring real gear and start controls belongs to later integration, not this transport patch. Preserve genuine licensing and all existing package/asset validation.

Native feature tracker remains owned by session-71ffe928-8498-46be-9215-f39fd4eb9f07, rows shared-detector/mixed-webcam/mixed-vr/ninety-vr/full-circle-vr/webcam-direction-options-absent. This nonvisual slice cannot pass the installed rows. Screenshot N/A for Node checks; actual browser evidence is recorded with its concrete scope.

## Parent fixture diagnosis —00:25 ET

- Exact observed failure: paired test line21 throws `GeneratedAssemblyError: original converted package identity/hash is invalid` from generated-assembly.js:221 before export.
- Expected: a correctly formed converted-bundle entry reaches export and the actual content loader.
- Execution path: parent fixture → exportConvertedPackages → original-package validator and entry identity check. Parent entry supplied difficulty/package/packageHash but omitted required packageId.
- Root cause: malformed parent fixture. Inspection shows the explicit entry.packageId comparison. Independent actual validateAuthoredPackage call passed and reproduced the exact expected original SHA, excluding a package/hash defect.
- Alternatives: invalid v6 fixture or stale declared hash; both contradicted by that actual validator result. Consumer behavior is not reached yet.
- Previous fixes: none after this observed failure. Pre-run state/prototype assertion corrections were unrelated test construction, not product patches.
- Unknown: paired downstream loader assertions and real browser result; next run resolves them.
- Minimal reproduction: annotated converted entry without packageId, otherwise valid package/hash.
- Proposed verification: actual package validator PASS plus identity comparison, then rerun identical paired test with only entry.packageId added.
- Recommended fix: add the real packageId to the test entry. Do not loosen the producer check.

```text
Problem: Parent paired transport fixture rejected before export.
Observed symptom: original converted package identity/hash is invalid.
Root cause: Parent omitted required entry.packageId.
Evidence: Actual package validation/hash PASS; explicit identity comparison at generated-assembly.js:220.
Failed approaches: None.
Corrective action: Complete fixture identity only; no product edit.
Verification test: validate-musical-transport-integration.js and existing content checks/browser.
Related files/components: Parent integration fixture and actual exportConvertedPackages.
Remaining uncertainty: Downstream paired/browser checks pending.
```

## Parent loader diagnosis —00:28 ET

Observed: second paired run passed producer identity, then `package_json_invalid: External package response is not valid JSON` in fetchPackageJson. Expected: binary export reaches parseAeroPackage and admission. Path: parent sent AEROPKG1 bytes to loadExternalPackage, whose existing contract fetches JSON. Root cause is the wrong public loader in the parent test: source lines112–142 show binary parsing belongs to loadPersistenceHandle's injected exportPackage seam. Alternative corrupt export is contradicted by successful producer metadata checks and the JSON-only path. The previous packageId fix succeeded; it did not address this independent test mistake. Unknown: downstream admission/browser assertions. Minimal reproduction is valid binary served to the JSON URL operation. Verify with the existing public persistence-export operation and the same bytes; do not broaden the external API to hide the fixture mistake.

```text
Problem: Binary fixture passed to JSON URL operation.
Observed symptom: package_json_invalid in fetchPackageJson.
Root cause: Parent selected loadExternalPackage instead of the binary persistence-export loader.
Evidence: Existing public loader paths in content-runtime.js:112–142.
Failed approaches: Prior identity correction exposed this next independent fixture error.
Corrective action: Use valid persistence handle and exportPackage resolver with identical bytes.
Verification test: Actual exportConvertedPackages -> loadPersistenceHandle -> getMusicalVariants, then real HTTP browser resolver.
Related files/components: Parent paired regression and existing binary loader.
Remaining uncertainty: Paired/browser rerun pending.
```

## Parent handle diagnosis —00:31 ET

Observed: third run reached the correct binary operation but rejected `persistence_handle_invalid` before its resolver. Expected: an existing valid persistence handle reaches the export loader. Root cause: parent copied the producer's prefixed SHA string into a field that requires the existing four-field AeroContentHash record. The public contract at content-contracts.js:69/105 confirms this. Namespace and storage hypotheses are excluded by their checks. Prior loader correction succeeded; this is the next independent fixture construction error. Verify by using the actual validateRuntimePackage result.packageHash for the handle, and reuse that identical handle in the browser. No product or contract changes are justified. Downstream admission remains untested until that rerun.

```text
Problem: Parent supplied wrong public handle hash type.
Observed symptom: persistence_handle_invalid before resolver.
Root cause: Prefixed authoring SHA string used instead of canonical AeroContentHash record.
Evidence: isContentHash requires schema/version/algorithm/value; isPersistenceHandle uses it.
Failed approaches: Previous fixture identity/loader corrections exposed this independent mismatch.
Corrective action: Obtain handle hash from actual validateRuntimePackage and reuse handle in browser.
Verification test: Same paired export and normal browser runner.
Related files/components: Parent fixture; existing content-contracts.js public handle.
Remaining uncertainty: Final admission/browser result pending.
```

## Existing browser baseline diagnosis —00:37 ET

Observed: paired Node round-trip and full npm test now PASS. Browser stops before the new sidecar assertion: `null !== '#FF0000'` for projectedNoteColor. Expected current content behavior is no stamped appearance; baseline471902d explicitly moved colours out of content. Execution: demo reads missing appearanceColor as null, then old browser assertion still requires red. Root cause is stale browser colour expectations, not transport. Running the unchanged canonical471902d browser runner independently produced the identical failure at its original line71. Alternatives: changed helper import or sidecar parsing; excluded because the unchanged baseline reproduces without them. Earlier parent fixture corrections now pass and do not touch production logic. Unknown: analogous Boxing expectations and new browser transport assertion until rerun. Minimal reproduction: npm run test:browser on canonical471902d. Verify by matching the already-approved no-stamping behavior and rerunning both browser contexts. Fix only stale test expectations/evidence: assert appearance is absent, retaining actual browser checks; do not restore per-song stamping or remove the check.

```text
Problem: Existing browser test contradicts current theme ownership.
Observed symptom: null !== '#FF0000' before musical sidecar checks.
Root cause: Baseline471902d removed appearance stamps but retained old browser expectations.
Evidence: Identical failure on unchanged canonical baseline; actual producer->loader and npm test pass.
Failed approaches: No source colour fixes attempted.
Corrective action: Align browser assertions/evidence with absence, retaining stronger property-presence checks.
Verification test: Existing secure-localhost/insecure-HTTP runner plus actual HTTP musical fixture.
Related files/components: Browser runner and demo evidence only.
Remaining uncertainty: Complete browser rerun pending.
```
