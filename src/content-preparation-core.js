// @ts-check
import { isBackgroundSuggestion } from "@aerobeat/web-contracts";
import { validateMusicalVariantPackageBinding } from "@aerobeat/web-content-authoring/musical-variant-annotations";
import { loadPackageAssets, normalizeAssetPath, parseAeroPackage } from "./assets.js";
import { validateRuntimePackage } from "./package-content.js";
import { cloneFrozenData, dataError, isPlainDataRecord, runtimePackageDataLimits } from "./runtime-data.js";

/** Preserve the existing descriptor-safe public input capture before transport.
 * Structured clone is transport, not an admission check: it erases hidden fields.
 * @param {Record<string, unknown>} raw
 */
export function captureContentRecord(raw) {
  const packageValue = cloneFrozenData(raw.package, runtimePackageDataLimits);
  const packageHash = raw.packageHash == null ? null : cloneFrozenData(raw.packageHash);
  const musicalVariants = raw.musicalVariants === undefined ? undefined : cloneFrozenData(raw.musicalVariants, runtimePackageDataLimits);
  const assets = Array.isArray(raw.assets) ? raw.assets.map(entry => {
    if (!isPlainDataRecord(entry)) throw dataError("asset_invalid", "Expected a plain asset descriptor");
    const result = { ...entry };
    if (result.hash && typeof result.hash === "object") result.hash = cloneFrozenData(result.hash);
    return result;
  }) : [];
  return { package: packageValue, packageHash, assets, musicalVariants, baseUrl: raw.baseUrl };
}

/** Capture only immutable text and small asset inputs, never package objects.
 * @param {unknown} jsonText @param {unknown} assets @param {unknown} baseUrl
 */
export function captureEncodedFamilyInput(jsonText, assets = [], baseUrl = undefined) {
  if (typeof jsonText !== "string" || !jsonText.length || jsonText.length > 64 * 1024 * 1024) throw dataError("encoded_family_invalid", "Encoded family must be a nonempty JSON string of at most 64Mi code units");
  if (!Array.isArray(assets) || Object.getPrototypeOf(assets) !== Array.prototype) throw dataError("assets_invalid", "Assets must be an ordinary dense array");
  const length = Object.getOwnPropertyDescriptor(assets, "length")?.value;
  if (!Number.isSafeInteger(length) || length > 2048 || Reflect.ownKeys(assets).length !== length + 1) throw dataError("assets_invalid", "Assets must be a bounded dense data array");
  const captured = [], byteCopies = new WeakMap();
  for (let index = 0; index < length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(assets, String(index));
    if (!descriptor?.enumerable || !("value" in descriptor) || !isPlainDataRecord(descriptor.value)) throw dataError("asset_invalid", "Expected an own data asset descriptor");
    const entry = descriptor.value, metadata = Object.create(null);
    let bytes;
    for (const key of Reflect.ownKeys(entry)) {
      const value = Object.getOwnPropertyDescriptor(entry, key).value;
      if (key === "bytes") bytes = value;
      else metadata[key] = value;
    }
    const result = { ...cloneFrozenData(metadata) };
    if (bytes != null) {
      let copy = byteCopies.get(bytes);
      if (!copy) {
        if (ArrayBuffer.isView(bytes) && Object.getPrototypeOf(bytes) === Uint8Array.prototype) copy = new Uint8Array(bytes);
        else if (Object.getPrototypeOf(bytes) === ArrayBuffer.prototype) {
          // Brand-check with the intrinsic before passing a caller object to a
          // native constructor; never consult caller getters or species.
          Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get.call(bytes);
          copy = new Uint8Array(new Uint8Array(bytes));
        } else throw dataError("asset_bytes_invalid", "Encoded family assets require ordinary Uint8Array or ArrayBuffer bytes");
        byteCopies.set(bytes, copy);
      }
      result.bytes = copy;
    }
    captured.push(result);
  }
  return { jsonText, assets: captured, baseUrl };
}

/** Same normal validators as the runtime; this pure work can run in a worker.
 * @param {'record'|'archive'|'family'|'encoded-family'|'packages'} operation
 * @param {unknown} payload
 * @param {Parameters<typeof validateRuntimePackage>[1] & Parameters<typeof loadPackageAssets>[1]} [options]
 */
export async function prepareContent(operation, payload, options = {}) {
  options.signal?.throwIfAborted();
  if (operation === "encoded-family") {
    const encoded = /** @type {{jsonText: string, assets: unknown[], baseUrl?: string}} */ (payload);
    let decoded;
    try { decoded = JSON.parse(encoded.jsonText); }
    catch { throw dataError("encoded_family_json_invalid", "Encoded family is not valid JSON"); }
    options.signal?.throwIfAborted();
    const bundle = isPlainDataRecord(decoded) && decoded.schema === "aerobeat/generated-converted-charts" && decoded.version === 1 ? decoded : null;
    const inputs = Array.isArray(decoded) ? decoded : bundle?.packages;
    if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 8 || inputs.some(entry => !isPlainDataRecord(entry) || !Object.hasOwn(entry, "package"))) throw dataError("encoded_family_invalid", "Encoded family must be a generated v1 bundle or 1 to 8 normal wrappers");
    return prepareContent("family", inputs.map(entry => ({ package: entry.package, packageHash: entry.packageHash ?? null,
      musicalVariants: bundle ? bundle.musicalVariants : entry.musicalVariants,
      assets: bundle ? encoded.assets : entry.assets ?? encoded.assets, baseUrl: encoded.baseUrl })), options);
  }
  if (operation === "packages") {
    const results = [];
    for (const raw of /** @type {Record<string, unknown>[]} */ (payload)) {
      results.push(await validateRuntimePackage(raw.package, { ...options, declaredPackageHash: raw.packageHash ?? null }));
      options.signal?.throwIfAborted();
    }
    return results;
  }
  if (operation === "family") {
    const results = [];
    const familyOptions = { ...options, verifiedByteCopies: new WeakMap() };
    for (const raw of /** @type {Record<string, unknown>[]} */ (payload)) {
      results.push(await prepareRecord(raw, familyOptions));
      options.signal?.throwIfAborted();
    }
    return results;
  }
  const raw = operation === "archive" ? await parseAeroPackage(/** @type {Uint8Array} */ (payload), options) : /** @type {Record<string, unknown>} */ (payload);
  return prepareRecord(raw, options);
}

/** @param {Record<string, unknown>} raw @param {Parameters<typeof validateRuntimePackage>[1] & Parameters<typeof loadPackageAssets>[1]} options */
async function prepareRecord(raw, options) {
  const packageValue = raw.package;
  const packageAudio = audioDeclaration(packageValue);
  const declarations = Array.isArray(raw.assets) ? raw.assets.map(entry => enrichAssetHash(entry, packageAudio)) : [];
  const songSuggestion = isPlainDataRecord(packageValue) && isPlainDataRecord(packageValue.presentationSuggestion) ? packageValue.presentationSuggestion : null;
  const background = songSuggestion && (isBackgroundSuggestion(songSuggestion.background) ? songSuggestion.background : isBackgroundSuggestion(songSuggestion) ? songSuggestion : null);
  if (background?.url && !declarations.some(entry => isPlainDataRecord(entry) && entry.url === background.url)) declarations.push({ path: pathFromUrl(background.url), kind: "background", url: background.url, hash: background.hash, critical: false });
  const packageResult = await validateRuntimePackage(packageValue, { ...options, declaredPackageHash: raw.packageHash ?? null });
  const musicalVariants = boundMusicalVariants(raw.musicalVariants, packageResult.package, packageResult.packageHash);
  const assets = await loadPackageAssets(declarations, { ...options, baseUrl: typeof raw.baseUrl === "string" ? raw.baseUrl : undefined });
  options.signal?.throwIfAborted();
  verifyPackageAudio(packageResult.song, assets);
  return { packageResult, musicalVariants, assets, songSuggestion: packageResult.package.presentationSuggestion ?? null };
}

/** @param {unknown} value @param {Readonly<Record<string, unknown>>} packageRecord @param {Readonly<Record<string, unknown>>} hash */
export function boundMusicalVariants(value, packageRecord, hash) {
  if (value === undefined) return null;
  const frozen = cloneFrozenData(value, runtimePackageDataLimits);
  validateMusicalVariantPackageBinding(frozen, packageRecord, `sha256:${hash.value}`);
  return frozen;
}
/** @param {unknown} value */
function audioDeclaration(value) { if (!isPlainDataRecord(value) || !isPlainDataRecord(value.song) || !isPlainDataRecord(value.song.audio)) return null; const audio = value.song.audio; return typeof audio.filePath === "string" && typeof audio.contentHash === "string" ? { path: audio.filePath, hash: audio.contentHash } : null; }
/** @param {unknown} entry @param {{path: string, hash: string}|null} audio */
function enrichAssetHash(entry, audio) { if (!isPlainDataRecord(entry)) return entry; return audio && typeof entry.path === "string" && entry.path.toLowerCase() === audio.path.toLowerCase() && !entry.hash ? { ...entry, kind: "audio", hash: audio.hash } : entry; }
/** @param {Readonly<Record<string, unknown>>} song @param {readonly import('./assets.js').LoadedAsset[]} assets */
function verifyPackageAudio(song, assets) { if (!isPlainDataRecord(song.audio) || typeof song.audio.filePath !== "string" || typeof song.audio.contentHash !== "string") throw dataError("audio_declaration_missing", "Song package must declare a hashed audio asset"); const path = normalizeAssetPath(song.audio.filePath); const asset = assets.find(entry => entry.path.toLowerCase() === path.toLowerCase()); if (!asset || `sha256:${asset.hash}` !== song.audio.contentHash || asset.status !== "ready") throw dataError("audio_declaration_mismatch", "Verified audio does not match the song declaration"); }
/** @param {string} url */
function pathFromUrl(url) { try { return new URL(url, "https://aerobeat.invalid/").pathname.split("/").filter(Boolean).at(-1) || "background.asset"; } catch { return "background.asset"; } }
