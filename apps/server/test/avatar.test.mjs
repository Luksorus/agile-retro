import test from 'node:test';
import assert from 'node:assert/strict';
import { validAvatar } from '../src/domain/avatar.ts';
import { pngAvatar } from '../../../scripts/fixtures/avatar.mjs';

test('normalized raster avatar is accepted', () => { assert(validAvatar(pngAvatar())); });
test('SVG, remote images and disguised HTML are rejected', () => {
  for (const value of ['https://example.test/avatar.png', 'data:image/svg+xml;base64,PHN2Zy8+', 'data:image/png;base64,PGh0bWw+', null, 123]) assert.equal(validAvatar(value), false);
});
test('image dimensions are bounded', () => { assert.equal(validAvatar(pngAvatar({ width: 257 })), false); });
test('encoded payload size is bounded before decoding', () => { assert.equal(validAvatar('data:image/png;base64,' + 'A'.repeat(180000)), false); });
test('invalid checksums and truncation are rejected', () => {
  const avatar = pngAvatar(); const bytes = Buffer.from(avatar.split(',')[1], 'base64'); bytes[45] ^= 1;
  assert.equal(validAvatar('data:image/png;base64,' + bytes.toString('base64')), false);
  assert.equal(validAvatar(avatar.slice(0, -8)), false);
});
test('compressed pixel data cannot exceed the declared raster size', () => { assert.equal(validAvatar(pngAvatar({ raw: Buffer.alloc(300000) })), false); });
test('trailing content after the image is rejected', () => {
  const bytes = Buffer.concat([Buffer.from(pngAvatar().split(',')[1], 'base64'), Buffer.from('<script>')]);
  assert.equal(validAvatar('data:image/png;base64,' + bytes.toString('base64')), false);
});
