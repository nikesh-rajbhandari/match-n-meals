// npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtHour, span, spans } from './config.js';

const plain = (s) => s.replace(/\s/g, ' '); // Intl puts a narrow no-break space before AM/PM

test('times show without :00', () => {
  assert.equal(plain(fmtHour(17)), '5 PM');
  assert.equal(plain(span(17, 19)), '5 - 7 PM');
  assert.equal(plain(span(11, 13)), '11 AM - 1 PM'); // crosses noon: both halves keep AM/PM
  assert.equal(plain(spans([11, 12, 15, 16, 20])), '11 AM - 1 PM, 3 - 5 PM, 8 - 9 PM');
});
