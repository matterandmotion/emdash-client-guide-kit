import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaValue, setAt } from '../lib/media-phase.mjs';

test('setAt creates the objects and arrays on the way', () => {
  const target = { gallery: [{ caption: 'One', image: null }] };
  setAt(target, ['gallery', 0, 'image'], 'A');
  setAt(target, ['gallery', 1, 'image'], 'B');
  setAt(target, ['hero', 'asset'], 'C');
  assert.deepEqual(target, { gallery: [{ caption: 'One', image: 'A' }, { image: 'B' }], hero: { asset: 'C' } });
});

test("mediaValue matches the shape EmDash's seed engine stores", () => {
  const item = { id: 'M1', filename: 'a.jpg', mimeType: 'image/jpeg', width: 10, height: 20, alt: 'library alt', storageKey: 'K.jpg' };
  assert.deepEqual(mediaValue(item, { alt: 'field alt', caption: 'Cap' }), {
    provider: 'local', id: 'M1', alt: 'field alt', caption: 'Cap', width: 10, height: 20, mimeType: 'image/jpeg', filename: 'a.jpg', meta: { storageKey: 'K.jpg' },
  });
  assert.equal(mediaValue({ ...item, alt: null }, {}).alt, undefined);
});

test("assetValue is the reference EmDash's seed engine stores for rich-text images", async () => {
  const { assetValue } = await import('../lib/media-phase.mjs');
  assert.deepEqual(assetValue({ id: 'M1', storageKey: 'a b/K.jpg' }), { _type: 'reference', _ref: 'M1', url: '/_emdash/api/media/file/a%20b/K.jpg', provider: 'local' });
});
