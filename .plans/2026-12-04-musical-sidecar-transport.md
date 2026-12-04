# Carry baked musical plans through existing package loading

Status: approved implementation. C4 assigned this isolated non-UI slice at00:07 ET on2026-12-04. Owner: session-71ffe928-8498-46be-9215-f39fd4eb9f07. Coordinator: pico/session-43415b9f-d800-4133-977e-393b093a76a8. Bead: aerobeat-web-assembly-vzbl.3 in the existing assembly ledger.

## Current decision and next check

The actual AEROPKG1 reader and writer accept only five metadata keys. Backend2's closed musicalVariants sidecar is therefore lost before client loading. Extend the existing metadata explicitly to version2 with the one named musicalVariants field. Version1 retains its exact schema and byte-identical unselected exports. The binary container layout, strict v6 song packages, chart hashes and existing asset checks do not change.

Next check: real exportConvertedPackages output with selected annotations loads through createAeroContentRuntime and returns the same frozen, package-bound plans. Existing unselected exports and malformed-input regressions must pass. Exercise the actual browser loader, not a separate simulator. Source/SDK checks do not count as installed gameplay.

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
