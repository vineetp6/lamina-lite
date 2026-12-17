import { unzipSync, zipSync } from 'fflate';
import type { AssetRef, Document } from '../scene/types';
import { AssetStore } from './assets';

export const FORMAT_VERSION = 1;
const DOC_ENTRY = 'document.json';
const ASSET_DIR = 'assets/';
/** Fixed timestamp (local 1980-01-01) so zip output is deterministic. */
const ZIP_MTIME = new Date(1980, 0, 1, 0, 0, 0).getTime();

export class LamliteFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LamliteFormatError';
  }
}

// ---------- canonical JSON ----------

function round4(n: number): number {
  const r = Math.round(n * 10000) / 10000;
  return r === 0 ? 0 : r; // normalize -0
}

function canonical(value: unknown): unknown {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new LamliteFormatError('Cannot serialize a non-finite number');
    return round4(value);
  }
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonical(v);
    }
    return out;
  }
  return value;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  let s: string;
  try {
    s = atob(b64);
  } catch {
    throw new LamliteFormatError('Asset data is not valid base64');
  }
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Hashes in `doc.assets` that have bytes in the store, sorted. */
function presentHashes(doc: Document, assets: AssetStore): string[] {
  return Object.keys(doc.assets).sort().filter((h) => assets.getBytes(h) !== undefined);
}

/** Deterministic JSON text with assets embedded as base64. */
export function serialize(doc: Document, assets: AssetStore = new AssetStore()): string {
  const assetData: Record<string, string> = {};
  for (const h of presentHashes(doc, assets)) assetData[h] = toBase64(assets.getBytes(h)!);
  return JSON.stringify(canonical({ version: FORMAT_VERSION, document: doc, assetData }));
}

/** Zip bundle: document.json (no embedded bytes) plus one file per distinct asset. */
export function serializeBundle(doc: Document, assets: AssetStore = new AssetStore()): Uint8Array {
  const json = JSON.stringify(canonical({ version: FORMAT_VERSION, document: doc }));
  const enc = new TextEncoder();
  const files: Record<string, Uint8Array> = { [DOC_ENTRY]: enc.encode(json) };
  for (const h of presentHashes(doc, assets)) files[ASSET_DIR + h] = assets.getBytes(h)!;
  const entries: Record<string, [Uint8Array, { mtime: number; level: 6 }]> = {};
  for (const k of Object.keys(files).sort()) entries[k] = [files[k]!, { mtime: ZIP_MTIME, level: 6 }];
  return zipSync(entries);
}

// ---------- validation ----------

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function fail(path: string, msg: string): never {
  throw new LamliteFormatError(`Invalid .lamlite file: ${path}: ${msg}`);
}
function str(o: Rec, k: string, p: string): string {
  if (typeof o[k] !== 'string') fail(`${p}.${k}`, 'expected a string');
  return o[k] as string;
}
function num(o: Rec, k: string, p: string): number {
  if (typeof o[k] !== 'number' || !Number.isFinite(o[k])) fail(`${p}.${k}`, 'expected a finite number');
  return o[k] as number;
}
function bool(o: Rec, k: string, p: string): void {
  if (typeof o[k] !== 'boolean') fail(`${p}.${k}`, 'expected a boolean');
}
function arr(o: Rec, k: string, p: string): unknown[] {
  if (!Array.isArray(o[k])) fail(`${p}.${k}`, 'expected an array');
  return o[k] as unknown[];
}
function rec(o: Rec, k: string, p: string): Rec {
  if (!isRec(o[k])) fail(`${p}.${k}`, 'expected an object');
  return o[k] as Rec;
}
function oneOf(o: Rec, k: string, p: string, allowed: readonly string[]): string {
  const v = str(o, k, p);
  if (!allowed.includes(v)) fail(`${p}.${k}`, `unexpected value "${v}"`);
  return v;
}
function matrix(o: Rec, k: string, p: string): void {
  const m = arr(o, k, p);
  if (m.length !== 6 || m.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    fail(`${p}.${k}`, 'expected a matrix of 6 numbers');
  }
}
function vec(v: unknown, p: string): void {
  if (!isRec(v) || typeof v.x !== 'number' || typeof v.y !== 'number') fail(p, 'expected {x, y}');
}

const BLENDS = ['normal', 'multiply', 'screen', 'overlay'] as const;

interface Ctx {
  pageIds: Set<string>;
  swatchIds: Set<string>;
  styleIds: Set<string>;
  assetIds: Set<string>;
  nodeIds: Set<string>;
  refs: { frame: string; path: string }[];
}

function checkPaint(v: unknown, p: string, ctx: Ctx): void {
  if (!isRec(v)) return fail(p, 'expected a paint object');
  const kind = oneOf(v, 'kind', p, ['solid', 'linear', 'swatch']);
  if (kind === 'solid') str(v, 'color', p);
  else if (kind === 'swatch') {
    const id = str(v, 'swatchId', p);
    if (!ctx.swatchIds.has(id)) fail(`${p}.swatchId`, `references unknown swatch "${id}"`);
  } else {
    arr(v, 'stops', p).forEach((s, i) => {
      if (!isRec(s)) return fail(`${p}.stops[${i}]`, 'expected an object');
      num(s, 'offset', `${p}.stops[${i}]`);
      str(s, 'color', `${p}.stops[${i}]`);
    });
    vec(v.from, `${p}.from`);
    vec(v.to, `${p}.to`);
  }
}

function checkStyle(v: unknown, p: string, ctx: Ctx): void {
  if (!isRec(v)) return fail(p, 'expected a style object');
  if (v.fill !== null) checkPaint(v.fill, `${p}.fill`, ctx);
  if (v.stroke !== null) {
    if (!isRec(v.stroke)) return fail(`${p}.stroke`, 'expected an object or null');
    const s = v.stroke;
    checkPaint(s.paint, `${p}.stroke.paint`, ctx);
    num(s, 'width', `${p}.stroke`);
    oneOf(s, 'align', `${p}.stroke`, ['inside', 'center', 'outside']);
    oneOf(s, 'cap', `${p}.stroke`, ['butt', 'round', 'square']);
    oneOf(s, 'join', `${p}.stroke`, ['miter', 'round', 'bevel']);
    arr(s, 'dash', `${p}.stroke`);
  }
}

function checkNode(v: unknown, p: string, ctx: Ctx, isTop: boolean): void {
  if (!isRec(v)) return fail(p, 'expected a node object');
  const id = str(v, 'id', p);
  if (ctx.nodeIds.has(id)) fail(`${p}.id`, `duplicate id "${id}"`);
  ctx.nodeIds.add(id);
  if (isTop) {
    str(v, 'name', p); bool(v, 'visible', p); bool(v, 'locked', p); num(v, 'opacity', p);
    oneOf(v, 'blend', p, BLENDS);
    arr(v, 'children', p).forEach((c, i) => checkNode(c, `${p}.children[${i}]`, ctx, false));
    return;
  }
  const type = oneOf(v, 'type', p, ['path', 'rect', 'ellipse', 'line', 'polygon', 'image', 'text', 'group']);
  const page = str(v, 'pageId', p);
  if (!ctx.pageIds.has(page)) fail(`${p}.pageId`, `references unknown page "${page}"`);
  matrix(v, 'transform', p);
  num(v, 'opacity', p);
  oneOf(v, 'blend', p, BLENDS);
  switch (type) {
    case 'path':
      bool(v, 'closed', p);
      checkStyle(v.style, `${p}.style`, ctx);
      arr(v, 'anchors', p).forEach((a, i) => {
        const ap = `${p}.anchors[${i}]`;
        if (!isRec(a)) return fail(ap, 'expected an object');
        vec(a.p, `${ap}.p`); vec(a.in, `${ap}.in`); vec(a.out, `${ap}.out`);
        oneOf(a, 'type', ap, ['smooth', 'corner']);
        bool(a, 'independent', ap);
      });
      break;
    case 'rect': case 'ellipse': case 'line': case 'polygon':
      num(v, 'w', p); num(v, 'h', p);
      checkStyle(v.style, `${p}.style`, ctx);
      break;
    case 'image': {
      const a = str(v, 'assetId', p);
      if (!ctx.assetIds.has(a)) fail(`${p}.assetId`, `references unknown asset "${a}"`);
      matrix(v, 'imageTransform', p);
      rec(v, 'adjust', p);
      if (v.clipFrameId !== null) ctx.refs.push({ frame: str(v, 'clipFrameId', p), path: `${p}.clipFrameId` });
      break;
    }
    case 'text':
      str(v, 'text', p);
      oneOf(v, 'kind', p, ['point', 'area']);
      if (v.styleId !== null) {
        const s = str(v, 'styleId', p);
        if (!ctx.styleIds.has(s)) fail(`${p}.styleId`, `references unknown text style "${s}"`);
      }
      rec(v, 'overrides', p);
      break;
    case 'group':
      bool(v, 'master', p);
      arr(v, 'children', p).forEach((c, i) => checkNode(c, `${p}.children[${i}]`, ctx, false));
      break;
  }
}

function validateDocument(raw: unknown): Document {
  if (!isRec(raw)) return fail('document', 'expected an object');
  const d = raw;
  str(d, 'id', 'document');
  if (d.version !== FORMAT_VERSION) fail('document.version', `expected ${FORMAT_VERSION}`);
  const ctx: Ctx = {
    pageIds: new Set(), swatchIds: new Set(), styleIds: new Set(), assetIds: new Set(),
    nodeIds: new Set(), refs: [],
  };
  arr(d, 'pages', 'document').forEach((pg, i) => {
    const p = `document.pages[${i}]`;
    if (!isRec(pg)) return fail(p, 'expected an object');
    ctx.pageIds.add(str(pg, 'id', p));
    str(pg, 'name', p);
    for (const k of ['x', 'y', 'w', 'h']) num(pg, k, p);
    const g = rec(pg, 'grid', p);
    num(g, 'columns', `${p}.grid`); num(g, 'gutter', `${p}.grid`); rec(g, 'margins', `${p}.grid`);
  });
  arr(d, 'swatches', 'document').forEach((s, i) => {
    const p = `document.swatches[${i}]`;
    if (!isRec(s)) return fail(p, 'expected an object');
    ctx.swatchIds.add(str(s, 'id', p)); str(s, 'name', p);
  });
  arr(d, 'textStyles', 'document').forEach((s, i) => {
    const p = `document.textStyles[${i}]`;
    if (!isRec(s)) return fail(p, 'expected an object');
    ctx.styleIds.add(str(s, 'id', p)); str(s, 'name', p);
  });
  const assets = rec(d, 'assets', 'document');
  for (const [k, a] of Object.entries(assets)) {
    const p = `document.assets["${k}"]`;
    if (!isRec(a)) return fail(p, 'expected an object');
    if (str(a, 'hash', p) !== k) fail(`${p}.hash`, 'does not match its key');
    str(a, 'mime', p);
    ctx.assetIds.add(k);
  }
  // Swatch paints may only reference swatches (validated after ids are known).
  (d.swatches as Rec[]).forEach((s, i) => checkPaint(s.paint, `document.swatches[${i}].paint`, ctx));
  arr(d, 'layers', 'document').forEach((l, i) => checkNode(l, `document.layers[${i}]`, ctx, true));
  for (const r of ctx.refs) {
    if (!ctx.nodeIds.has(r.frame)) fail(r.path, `references unknown node "${r.frame}"`);
  }
  return d as unknown as Document;
}

function parseEnvelope(text: string): { doc: Document; assetData: Rec } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new LamliteFormatError(`Invalid .lamlite file: not valid JSON (${(e as Error).message})`);
  }
  if (!isRec(raw)) return fail('root', 'expected an object');
  if (typeof raw.version !== 'number') fail('version', 'missing format version');
  if (raw.version !== FORMAT_VERSION) {
    throw new LamliteFormatError(
      `Unsupported .lamlite format version ${String(raw.version)} (this app supports version ${FORMAT_VERSION})`,
    );
  }
  const doc = validateDocument(raw.document);
  const assetData = raw.assetData === undefined ? {} : rec(raw, 'assetData', 'root');
  return { doc, assetData };
}

/**
 * Parse and validate a saved file (JSON text, or zip bundle bytes). Pure:
 * returns a fresh Document and AssetStore and throws LamliteFormatError on bad input.
 */
export function deserialize(input: string | Uint8Array): { doc: Document; assets: AssetStore } {
  let text: string;
  let files: Record<string, Uint8Array> | null = null;
  if (typeof input === 'string') {
    text = input;
  } else if (input.length >= 2 && input[0] === 0x50 && input[1] === 0x4b) {
    try {
      files = unzipSync(input);
    } catch {
      throw new LamliteFormatError('Invalid .lamlite file: corrupt zip archive');
    }
    const entry = files[DOC_ENTRY];
    if (!entry) throw new LamliteFormatError(`Invalid .lamlite file: zip is missing ${DOC_ENTRY}`);
    text = new TextDecoder().decode(entry);
  } else {
    text = new TextDecoder().decode(input);
  }
  const { doc, assetData } = parseEnvelope(text);
  const store = new AssetStore(doc.assets as Record<string, AssetRef>);
  for (const [hash, b64] of Object.entries(assetData)) {
    if (typeof b64 !== 'string') fail(`assetData.${hash}`, 'expected a base64 string');
    if (!(hash in doc.assets)) fail(`assetData.${hash}`, 'has no matching entry in document.assets');
    store.setBytes(hash, fromBase64(b64 as string));
  }
  if (files) {
    for (const [name, bytes] of Object.entries(files)) {
      if (!name.startsWith(ASSET_DIR)) continue;
      const hash = name.slice(ASSET_DIR.length);
      if (!(hash in doc.assets)) fail(name, 'has no matching entry in document.assets');
      store.setBytes(hash, bytes);
    }
  }
  return { doc, assets: store };
}
