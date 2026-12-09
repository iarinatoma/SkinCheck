// How each source's answer is read (no network)
const test = require('node:test');
const assert = require('node:assert/strict');
const obf = require('../barcode/sources/openbeautyfacts');
const fda = require('../barcode/sources/openfda');
const upcitemdb = require('../barcode/sources/upcitemdb');
const kroger = require('../barcode/sources/kroger');
const upcdatabase = require('../barcode/sources/upcdatabase');
const opengtindb = require('../barcode/sources/opengtindb');
const goupc = require('../barcode/sources/goupc');
const barcodelookup = require('../barcode/sources/barcodelookup');
const eansearch = require('../barcode/sources/eansearch');
const { SourceError } = require('../barcode/http');

test('Open Beauty Facts v3: success, not found and other failures', () => {
  assert.match(obf.url('0072785146662'), /\/api\/v3\/product\/0072785146662\?product_type=all&fields=/);
  const found = obf.read({
    code: '0072785146662', status: 'success', result: { id: 'product_found' },
    product: { product_name: '', product_name_en: 'Daily Moisturizer', brands: 'Brand',
      ingredients_text: 'Aqua, Glycerin', image_front_url: 'https://images.openbeautyfacts.org/x.jpg' },
  });
  assert.deepEqual(found, { name: 'Daily Moisturizer', brand: 'Brand', ingredients: 'Aqua, Glycerin',
    imageUrl: 'https://images.openbeautyfacts.org/x.jpg' });
  assert.equal(obf.read({ status: 'success_with_warnings', product: { product_name: 'A' } }).name, 'A');
  assert.equal(obf.read({ status: 'failure', result: { id: 'product_not_found' } }), null);
  assert.throws(() => obf.read({ status: 'failure', result: { id: 'internal_error' } }), SourceError);
});

test('openFDA: active names without percentages or "Purpose/Sunscreen", then inactive list', () => {
  assert.deepEqual(
    fda.activeNames('Active ingredients Avobenzone 3% Homosalate 10% Octisalate 5% Octocrylene 2.7% Purpose Sunscreen'),
    ['Avobenzone', 'Homosalate', 'Octisalate', 'Octocrylene']
  );
  assert.deepEqual(
    fda.activeNames('Drug Facts Active ingredients Purpose Zinc Oxide 20.0% Sunscreen Titanium Dioxide 5% Sunscreen'),
    ['Zinc Oxide', 'Titanium Dioxide']
  );
  assert.deepEqual(fda.activeNames('Active ingredient: Dimethicone', ['DIMETHICONE']), ['DIMETHICONE']);
  assert.equal(fda.inactiveList(['Inactive ingredients: water, glycerin, tocopherol.']), 'water, glycerin, tocopherol');
  const read = fda.read({ results: [{
    openfda: { brand_name: ['Sheer Sunscreen SPF 30'], manufacturer_name: ['Example Labs'], upc: ['0072785146662'] },
    active_ingredient: ['Active ingredients Avobenzone 3% Purpose Sunscreen'],
    inactive_ingredient: ['Inactive ingredients water, glycerin'],
  }] });
  assert.deepEqual(read, { name: 'Sheer Sunscreen SPF 30', brand: 'Example Labs',
    ingredients: 'Avobenzone, water, glycerin', imageUrl: null });
  assert.match(fda.url('072785146662'), /openfda\.upc:%22072785146662%22/);
});

test('UPCitemdb, Kroger, UPC Database, Go-UPC, Barcode Lookup, EAN-Search answers', () => {
  assert.equal(upcitemdb.read({ code: 'OK', total: 1, items: [{ title: 'Ultra Facial Cream 1.7 oz', brand: "Kiehl's" }] }).name,
    'Ultra Facial Cream 1.7 oz');
  assert.equal(upcitemdb.read({ code: 'OK', total: 0, items: [] }), null);
  assert.equal(upcitemdb.read({ code: 'INVALID_UPC' }), null);
  assert.throws(() => upcitemdb.read({ code: 'TOO_FAST' }), SourceError);
  assert.match(upcitemdb.url('0072785146662'), /upc=072785146662$/);

  assert.match(kroger.url('072785146662'), /filter\.productId=0007278514666$/);
  assert.deepEqual(kroger.read({ data: [{ description: 'Cetaphil Cleanser', brand: 'Cetaphil' }] }),
    { name: 'Cetaphil Cleanser', brand: 'Cetaphil', ingredients: '', imageUrl: null });
  assert.equal(kroger.read({ data: [] }), null);

  assert.equal(upcdatabase.read({ success: true, title: 'Face Wash', brand: 'X' }).name, 'Face Wash');
  assert.equal(upcdatabase.read({ success: false }), null);

  assert.equal(goupc.read({ product: { name: 'Cream', brand: 'B', ingredients: { text: 'Aqua' } } }).ingredients, 'Aqua');
  assert.equal(barcodelookup.read({ products: [{ title: 'Lotion', brand: 'C', ingredients: 'Water, Glycerin' }] }).ingredients,
    'Water, Glycerin');
  assert.equal(eansearch.read([{ ean: '0072785146662', name: 'Some Cream' }]).name, 'Some Cream');
  assert.equal(eansearch.read([{ error: 'Barcode not found' }]), null);
  assert.throws(() => eansearch.read([{ error: 'Invalid token' }]), SourceError);
});

test('Open EAN/GTIN DB: key=value text, error codes', () => {
  const values = opengtindb.parse('error=0\n---\nname=Creme\ndetailname=Hautcreme für trockene Haut\nvendor=Nivea\n---\n');
  assert.deepEqual(opengtindb.read(values), { name: 'Hautcreme für trockene Haut', brand: 'Nivea', ingredients: '', imageUrl: null });
  assert.equal(opengtindb.read(opengtindb.parse('error=1')), null);
  assert.throws(() => opengtindb.read(opengtindb.parse('error=5')), SourceError);
  assert.match(opengtindb.url('072785146662', 'abc'), /ean=0072785146662&cmd=query&queryid=abc/);
});
