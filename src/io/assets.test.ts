import { describe, it, expect } from 'vitest';
import { AssetStore, sha256Hex } from './assets';
import type { AssetRef } from '../scene/types';

const b = (...n: number[]) => new Uint8Array(n);

describe('AssetStore', () => {
  it('hashes with SHA-256 (known vector for "abc")', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('stores identical bytes once and reports dedupe', async () => {
    const assets: Record<string, AssetRef> = {};
    const s = new AssetStore(assets);
    const a = await s.addAsset(b(1, 2, 3), 'image/png', 'a.png');
    const c = await s.addAsset(b(1, 2, 3), 'image/png', 'copy.png');
    expect(a.deduped).toBe(false);
    expect(c.deduped).toBe(true);
    expect(c.hash).toBe(a.hash);
    expect(Object.keys(assets)).toEqual([a.hash]);
    expect(assets[a.hash]!.name).toBe('a.png');
    expect(s.size).toBe(1);
  });

  it('stores distinct contents separately and returns bytes', async () => {
    const s = new AssetStore();
    const a = await s.addAsset(b(1), 'image/png');
    const c = await s.addAsset(b(2), 'image/jpeg');
    expect(a.hash).not.toBe(c.hash);
    expect(s.has(a.hash)).toBe(true);
    expect(Array.from(s.getBytes(c.hash)!)).toEqual([2]);
    expect(s.getBytes('nope')).toBeUndefined();
    expect(s.has('nope')).toBe(false);
  });

  it('copies input bytes so later mutation does not change the stored asset', async () => {
    const s = new AssetStore();
    const input = b(5, 6);
    const { hash } = await s.addAsset(input, 'image/png');
    input[0] = 99;
    expect(Array.from(s.getBytes(hash)!)).toEqual([5, 6]);
  });

  it('removes only unreferenced assets', async () => {
    const assets: Record<string, AssetRef> = {};
    const s = new AssetStore(assets);
    const a = await s.addAsset(b(1), 'image/png');
    const c = await s.addAsset(b(2), 'image/png');
    expect(s.removeUnreferenced([a.hash])).toEqual([c.hash]);
    expect(s.has(a.hash)).toBe(true);
    expect(s.has(c.hash)).toBe(false);
    expect(assets[c.hash]).toBeUndefined();
  });
});
