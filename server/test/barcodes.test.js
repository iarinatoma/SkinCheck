const test = require('node:test');
const assert = require('node:assert/strict');
const { clean, key, variants, upc12, gtin13, krogerId } = require('../barcode/barcodes');

test('clean keeps only 8, 12, 13 and 14-digit codes', () => {
  assert.equal(clean(' 0072785146662 '), '0072785146662');
  assert.equal(clean('072785146662'), '072785146662');
  assert.equal(clean('12345670'), '12345670');
  assert.equal(clean('12345'), null);
  assert.equal(clean('07278514666a'), null);
  assert.equal(clean('0000000000000'), null);
  assert.equal(clean(undefined), null);
});

test('key is the same for the UPC-A and EAN-13 forms of the teacher code', () => {
  assert.equal(key('0072785146662'), '72785146662');
  assert.equal(key('072785146662'), '72785146662');
});

test('variants try the scanned form first, then 12 and 13 digits', () => {
  assert.deepEqual(variants('0072785146662'), ['0072785146662', '072785146662']);
  assert.deepEqual(variants('072785146662'), ['072785146662', '0072785146662']);
  assert.deepEqual(variants('3600523614455'), ['3600523614455']);
  assert.deepEqual(variants('12345670'), ['12345670']);
  assert.deepEqual(variants('00072785146662'), ['00072785146662', '072785146662', '0072785146662']);
  assert.deepEqual(variants('bad'), []);
});

test('upc12, gtin13 and the Kroger id (13 digits without the check digit)', () => {
  assert.equal(upc12('0072785146662'), '072785146662');
  assert.equal(upc12('3600523614455'), '3600523614455');
  assert.equal(gtin13('072785146662'), '0072785146662');
  assert.equal(krogerId('072785146662'), '0007278514666');
  assert.equal(krogerId('0072785146662'), '0007278514666');
  assert.equal(krogerId('3600523614455'), '0360052361445');
});
