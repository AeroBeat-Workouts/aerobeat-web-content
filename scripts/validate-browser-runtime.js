// @ts-check

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { networkInterfaces } from "node:os";
import { chromium } from "playwright";
import { musicalTransportFixture } from "./validate-musical-transport-integration.js";

const root = resolve(".");
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    if (pathname === "/musical-fixture.aeropkg") {
      response.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store" });
      response.end(musicalTransportFixture.bytes);
      return;
    }
    const relative = pathname === "/" ? ".testbed/demo/index.html" : pathname.slice(1);
    const file = resolve(root, relative);
    if (file !== root && !file.startsWith(`${root}${sep}`)) throw new Error("Path escaped test root");
    const bytes = await readFile(file);
    response.writeHead(200, { "content-type": mediaType(file), "cache-control": "no-store" });
    response.end(bytes);
  } catch {
    response.writeHead(404); response.end("Not found");
  }
});
await new Promise((resolveListening) => server.listen(0, "0.0.0.0", resolveListening));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Browser test server did not bind");
const insecureHost = nonLoopbackIpv4();
assert.ok(insecureHost, "A genuine non-loopback Tailscale IPv4 address is required for insecure-context browser verification");
const browser = await chromium.launch({ headless: true });
try {
  const secureEvidence = await verifyContext(`http://127.0.0.1:${address.port}`, true);
  const insecureEvidence = await verifyContext(`http://${insecureHost}:${address.port}`, false);
  assert.deepEqual(insecureEvidence.identities, secureEvidence.identities, "native and fallback content identities must match exactly");
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}

console.log("Content runtime secure-localhost and genuine insecure-HTTP hash checks passed.");

/** @param {string} origin @param {boolean} secure */
async function verifyContext(origin, secure) {
  const page = await browser.newPage();
  const consoleFailures = [];
  page.on("console", (message) => { if (message.type() === "warning" || message.type() === "error") consoleFailures.push(`${message.type()}: ${message.text()}`); });
  page.on("pageerror", (error) => consoleFailures.push(`pageerror: ${error.message}`));
  page.on("response", (networkResponse) => { if (!networkResponse.ok()) consoleFailures.push(`http ${networkResponse.status()}: ${networkResponse.url()}`); });
  try {
    const response = await page.goto(`${origin}/.testbed/demo/index.html`, { waitUntil: "domcontentloaded" });
    assert.equal(response?.ok(), true);
    try { await page.locator("aero-content-runtime[data-ready='true']").waitFor(); }
    catch (cause) { throw new Error(`Browser runtime did not become ready: ${consoleFailures.join(" | ") || (cause instanceof Error ? cause.message : "unknown failure")}`); }
    const runtime = page.locator("aero-content-runtime");
    assert.match(await runtime.innerText(), /aero\.content\.library · implemented · 5 variants/u);
    assert.equal(await runtime.getAttribute("data-note-center-ms"), "700", "browser note timing includes anchor and stop at S <= beat");
    assert.equal(await runtime.getAttribute("data-interval-start-ms"), "1200", "browser interval start crosses the anchored stopped first tempo segment");
    assert.equal(await runtime.getAttribute("data-interval-end-ms"), "1700", "browser interval end uses the later tempo segment through the same mapper");
    assert.equal(await runtime.getAttribute("data-interval-frozen"), "true");
    assert.equal(await runtime.getAttribute("data-instant-keys"), "schema,version,eventId,variantId,chartId,centerTimestampMs,authoredBeat");
    const evidence = await page.evaluate(() => globalThis.__contentHashEvidence);
    assert.equal(evidence.isSecureContext, secure);
    assert.equal(evidence.subtleType, secure ? "object" : "undefined");
    assert.deepEqual({ package: evidence.packageFailure, staleV5: evidence.staleV5Failure, evidenceAttack: evidence.evidenceAttackFailure, accessorAttack: evidence.accessorAttackFailure, chart: evidence.chartFailure, asset: evidence.assetFailure }, { package: "package_hash_mismatch", staleV5: "flow_colliders_reimport_required", evidenceAttack: "flow_event_shape_invalid", accessorAttack: "data_record_invalid", chart: "chart_hash_mismatch", asset: "asset_hash_mismatch" });
    assert.equal(evidence.evidenceAttackPublished, false);
    assert.equal(evidence.evidenceGetterCalls, 0);
    assert.equal(evidence.persistedState, "ready");
    assert.equal(evidence.persistedAssetMatches, true);
    assert.equal(evidence.largeAssetBytes, 4 * 1024 * 1024);
    assert.equal(evidence.largeAssetMatches, true);
    assert.equal(evidence.compositeKind, "runtime_composite");
    assert.equal(evidence.projectedNoteHasColor, false, "content delegates note appearance to the renderer");
    assert.equal(evidence.projectedObstacleHasColor, false);
    assert.equal(evidence.projectedBombHasColor, false);
    assert.deepEqual(evidence.flowRulesets, ["flow_colliders_v1"]);
    assert.equal(evidence.sharedFlowEventObjects, true);
    assert.equal(evidence.distinctFlowScoreIdentities, true);
    assert.deepEqual(evidence.collidersPolicy, [null, true, false]);
    assert.deepEqual(evidence.flowCompositeEvidence, {
      distinctVariantIds:true,
      sharedChartId:false,
      sharedMapHash:false,
      distinctScoreHash:true,
      identicalAuthoredEvents:false,
      rulesets:["flow_colliders_v1","flow_colliders_v1"],
      bases:[null,"browser-flow"],
      baseRanked:true,
      baseLocalOnly:false,
      envelopeAgreement:true,
      gridCacheStable:true
    });
    assert.equal(evidence.publicHasCollisionLeak, false);
    const expectedPunches=[["straight_left",false],["straight_right",false],["hook_left",false],["hook_right",false],["uppercut_left",false],["uppercut_right",false]],expectedFixed=[["guard",false],["squat",false],["weave_left",false],["weave_right",false]];
    assert.equal(evidence.boxingVariantEvidence.length,4);assert.deepEqual(evidence.boxingVariantEvidence.map((entry)=>entry.rulesetId),["boxing_semantic_track_v1","boxing_spatial_grid_v1","boxing_semantic_track_v1","boxing_spatial_grid_v1"]);for(const entry of evidence.boxingVariantEvidence){assert.deepEqual(entry.punchAppearance,expectedPunches,`six exact Boxing punches delegate appearance to the renderer in ${entry.rulesetId}`);assert.deepEqual(entry.fixed,expectedFixed,`guards and three obstacle types remain fixed in ${entry.rulesetId}`);assert.equal(entry.publicHasAppearance,false);}
    assert.equal(evidence.publicHasPaletteLeak, false);
    assert.equal(evidence.projectionEnumerable, false);
    assert.equal(evidence.destroyedState, "destroyed");
    const musical = await page.evaluate(async () => {
      const { createAeroContentRuntime } = await import("/src/index.js");
      const { createAeroWebContentAuthoringService } = await import("@aerobeat/web-content-authoring");
      const bytes = new Uint8Array(await (await fetch("/musical-fixture.aeropkg")).arrayBuffer());
      let authoring = createAeroWebContentAuthoringService({ useIndexedDb: true });
      let library = null;
      try {
        const imported = await authoring.importPackage(bytes);
        authoring.destroy();
        authoring = createAeroWebContentAuthoringService({ useIndexedDb: true });
        const collections = await authoring.listCollections();
        const collection = await authoring.getCollection(imported.collection.collectionId);
        const row = collection?.packages.find((entry) => entry.packageKey === imported.defaultPackage.handle.key);
        if (!row || !collections.some((entry) => entry.collectionId === collection.collectionId)) throw new Error("Imported collection did not survive real IndexedDB reopen");
        const stored = await authoring.loadPackage(row.packageKey);
        const exported = await authoring.exportPackage(stored.handle);
        library = createAeroContentRuntime({ persistenceResolver: authoring });
        await library.loadPersistenceHandle(stored.handle);
        const plans = library.getMusicalVariants();
        return { state: library.getSnapshot().state, storage: stored.handle.storage, exactExport: exported.bytes.length === bytes.length && exported.bytes.every((value, index) => value === bytes[index]), storedPlans: JSON.parse(JSON.stringify(stored.musicalVariants)), plans: JSON.parse(JSON.stringify(plans)), frozen: Object.isFrozen(plans) && Object.isFrozen(plans.plans[0].transitions[0]), audioBytes: library.readAsset("transport-fixture.ogg").byteLength };
      } finally { library?.destroy(); authoring.destroy(); }
    });
    assert.equal(musical.state, "ready");
    assert.equal(musical.storage, "indexeddb", "test must use the real persistent adapter, not Memory fallback");
    assert.equal(musical.exactExport, true, "real IndexedDB export must preserve exact archive bytes");
    assert.deepEqual(musical.storedPlans, musicalTransportFixture.annotations, "authoring load must retain the sidecar");
    assert.deepEqual(musical.plans, musicalTransportFixture.annotations, "real stored collection selection must retain the exact exported plans");
    assert.equal(musical.frozen, true);
    assert.equal(musical.audioBytes, musicalTransportFixture.audioByteLength);
    assert.deepEqual(consoleFailures, []);
    return evidence;
  } finally { await page.close(); }
}

function nonLoopbackIpv4() {
  return Object.values(networkInterfaces()).flat().filter((entry) => entry && entry.family === "IPv4" && !entry.internal).map((entry) => entry.address).find(isTailscaleIpv4);
}

/** @param {string} value */
function isTailscaleIpv4(value) {
  const [first, second] = value.split(".").map(Number);
  return first === 100 && second >= 64 && second <= 127;
}

/** @param {string} file */
function mediaType(file) { const extension = extname(file); if (extension === ".html") return "text/html; charset=utf-8"; if (extension === ".js") return "text/javascript; charset=utf-8"; if (extension === ".json") return "application/json; charset=utf-8"; return "application/octet-stream"; }
