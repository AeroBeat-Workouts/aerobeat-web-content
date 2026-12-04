# Verify real-library musical-sidecar selection

Coordinator43415 approved the real-store fix04:22 ET Dec4. Parent Lead71 owns this paired content lane under aerobeat-web-assembly-vzbl.5; authoring coder ecbdbe7e owns .5.1 in ../.mixed-real-store-authoring. Read that worktree's same-named plan for the approved product change. Base content543b035; no content production edit is assumed necessary.

## Observed gap and smallest check

The existing Node and browser musical-transport regressions use exportPackage resolver stubs. They prove the binary reader, not real storage or library selection. Upgrade these existing checks to call the real authoring service.importPackage(bytes), enumerate/select the actual stored collection, and pass the actual service as persistenceResolver. Preserve all existing binary schema, exact binding, reload, absent-sidecar clearing and hashing checks. Do not create a parallel store or test framework.

Node uses the genuine Memory persistence adapter. Browser uses real IndexedDB, destroys/reopens the service, enumerates the persisted collection and loads its actual handle. Both secure-localhost and existing insecure-HTTP hash checks remain. Public authoring module resolution may require import-map entries for its existing dependencies; testbed-only wiring has no new UI. Screenshot N/A for storage.

Run existing focused transport, content checks/unit and browser commands after authoring is coherent. Also run retained actual package7eb641e6 through this real collection path; its music is real but notes/analysis are synthetic. Actual assembly downloadedPlayable and guarded startFromMenu belong to C19: it confirmed04:37 that refreshLibrary with preferredCollectionId selects the real collection via requestLibrarySelection. Do not inject state or call bare startSession.

Commit/push coherent content tests/docs to review/musical-sidecar-real-store. Stop verification once these checks pass and hand exact authoring/content pins to C19/467 through Coordinator. Current0.1.3, design, IAM/cost and installed0/6 holds remain.
