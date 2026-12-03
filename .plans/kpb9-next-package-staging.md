# kpb9: non-mutating next-package family staging

Approved followup Dec3 02:20ET from Coordinator43415 through VRc19. Parent Bead aerobeat-web-assembly-kpb9 remains c19-owned. Worker143a803d owns SDK branch fix/kpb9-next-package-staging from accepted273bd9537f6669c9585ae075c833d3e3bf180167, and minimal consumer on fix/kpb9-next-song-prefetch (793e010).

## Decision and next check
Reuse the existing runtime package validator, asset loader and sibling-family identity checks. A non-enumerable private Symbol seam prepares exactly one immutable package family without loading it into current content. A generation-bound opaque token permits activation only after current playback ends. Activation uses verified owned data; the normal final adaptive plan still reads the then-current athlete rating and chooses its package. No early adaptive decision, public API/UI, RPC, alternate validator, skipped check or other SDK edits.

Implement product code now, then run the real SDK unit/static suites and affected assembly Node/Vite build. Worker2c3746a8 owns only focused SDK regression script. Browser runtime QA and runner remain15c, Center02:20–02:50CPU4–7 slot is not ours. Source tests/build are not installed acceptance. Next real check measures end→first valid rendered next frame AND whole-playback max nativeXR interval, with normal animation. No timer exclusions.

## Tasks
1. Private prepare/activate/sibling cache through existing checks — complete; full SDK source suite and static gates pass.
2. Minimal consumer warms after793 API import without refresh/select; activates at advance and uses current final adaptive plan — pending.
3. Focused regression, existing SDK suite, static checks, assembly build; exact SDK commit/tree and consumer pin, push — pending.
4. Document private behavior/results here and README; hand off exact seams to c19/15c — pending.

## Source results (02:33ET)
`npm run test:unit` PASS: existing content runtime, sibling charts, cooperative validation (13 real host yields/Node zero timers) and new NEXT-package script. JSDoc/import/component static gates PASS; git diff --check PASS. Browser acceptance not run. Initial full-suite attempt detected that caching all timeline envelopes changed the existing live-future-swap identity contract; fixed by using cached prepared timelines only for initial activation/sibling reads, leaving ordinary future swaps fresh. Rerun all SDK gates PASS. Logs `.tmp/kpb9-staging/unit.log` (local only).

Private seam is `runtime[Symbol.for('aerobeat.web-content.internal-next-package-family')]` with prepare/activate/activateSiblings/clear. The input family supplies common audio assets from its first wrapper, verified once and bound against EVERY validated package audio declaration. All package schema/hash/chart/privacy/source/timing checks and the ordinary sibling checks are unchanged and shared. No cache hit is based on a caller-supplied hash alone. Owned verified package references must match the active loaded package before siblings can bind. Normal unrelated loads invalidate tokens. Current running or paused content refuses activation.

## Boundaries
No live sibling checkout/node_modules edits, no browser, no runner edits. All returned public snapshots remain unchanged until activation. Stale/cancelled/replaced tokens cannot activate; mutations of original data cannot change verified owned snapshots. Current loaded family and one NEXT family are the only retained families. No broad speculative gates.
