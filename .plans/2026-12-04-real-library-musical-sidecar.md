# Verify real-library musical-sidecar selection

Coordinator43415 approved the real-store fix04:22 ET Dec4. Parent Lead71 owns this paired content lane under aerobeat-web-assembly-vzbl.5; authoring coder ecbdbe7e owns .5.1 in ../.mixed-real-store-authoring. Read that worktree's same-named plan for the approved product change. Base content543b035; no content production edit is assumed necessary.

## Observed gap and smallest check

The existing Node and browser musical-transport regressions use exportPackage resolver stubs. They prove the binary reader, not real storage or library selection. Upgrade these existing checks to call the real authoring service.importPackage(bytes), enumerate/select the actual stored collection, and pass the actual service as persistenceResolver. Preserve all existing binary schema, exact binding, reload, absent-sidecar clearing and hashing checks. Do not create a parallel store or test framework.

Node uses the genuine Memory persistence adapter. Browser uses real IndexedDB, destroys/reopens the service, enumerates the persisted collection and loads its actual handle. Both secure-localhost and existing insecure-HTTP hash checks remain. Public authoring module resolution may require import-map entries for its existing dependencies; testbed-only wiring has no new UI. Screenshot N/A for storage.

Run existing focused transport, content checks/unit and browser commands after authoring is coherent. Also run retained actual package7eb641e6 through this real collection path; its music is real but notes/analysis are synthetic. Actual assembly downloadedPlayable and guarded startFromMenu belong to C19: it confirmed04:37 that refreshLibrary with preferredCollectionId selects the real collection via requestLibrarySelection. Do not inject state or call bare startSession.

## Results04:55 ET

Authoring product addf683db9f8b05b0e89eb025d672ff97a5bdd4c is pushed/clean. Parent replaced both existing resolver stubs with genuine service import/list/getCollection/load/export. There is no content production-code change, second store or new test framework.

- bash239: npm run check and focused transport PASS. Both annotation versions retain exact archives, sidecars and reload; ordinary metadata-v1 remains exact and clears plans.
- bash240: complete existing npm run test:unit PASS.
- bash241: existing npm run test:browser PASS, secure localhost and genuine insecure Tailscale HTTP. Real IndexedDB service destroy/reopen, stored collection selection, indexeddb handle, exact archive/sidecar/audio; no warning/error/pageerror noise. The testbed import map resolves existing public authoring dependencies.
- bash243: actual retained package7eb641e6 through real Memory import/store/collection/export/content/reload PASS. Exact429500 audio bytes and all3 profiles retained.
- bash246: existing six normal/VR hand-profile cases now use actual authoring storage/collection selection and real29s audio. All PASS:77 all-chart reservations,19normal notes preserved, original phases/IDs, one normal hit and no duplicate. Combined SDK runtime495c70c(doc9531dca), contracts5b6e536/hash60de87b. Analysis, geometry and gear remain synthetic.

Authoring full producer chains retain known missing54510/9a0c ZIP gaps; focused storage/security/browser checks passed. Stop source verification here. Commit/push these completed content tests/docs to review/musical-sidecar-real-store, then hand exact pins to C19/467 through Coordinator. Parent .5 remains open for C19's actual downloadedPlayable/guarded startFromMenu check. Current0.1.3, design, IAM/cost and installed0/6 holds remain.
