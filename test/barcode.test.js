import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, encode } from '../public/js/barcode.js';

test('Code 128 table and checksum', () => {
  assert.equal(PATTERNS.length, 107);
  assert.equal(new Set(PATTERNS).size, 107);
  PATTERNS.forEach((p, i) => assert.equal([...p].reduce((s, w) => s + Number(w), 0), i === 106 ? 13 : 11, `pattern ${i}`));
  // start B, "A" = 33, check = (104 + 33) % 103 = 34, stop
  assert.deepEqual(encode('A'), [104, 33, 34, 106]);
  assert.throws(() => encode('₹'), RangeError);
});
