// 2. openFDA drug labels (US FDA, public domain): sunscreens and other OTC skin products.
// Name = brand_name, brand = manufacturer_name,
// ingredients = active substances (no percentages, no "Purpose/Sunscreen") + inactive ingredients.
const { variants } = require('../barcodes');
const { getJson, product, text } = require('../http');

// Words on the label that are not ingredient names
const NOT_NAMES = /\b(drug facts|active ingredients?|inactive ingredients?|purposes?|sunscreens?|skin protectants?|antiperspirants?|anti-?perspirants?|acne (treatment|medication)|anticavity|first aid antiseptic|antiseptic|analgesic|uses?|w\/w|w\/v|each|contains?|in each \w+)\b/gi;

function tidy(name) {
  return name
    .replace(NOT_NAMES, ' ')
    .replace(/[()[\]:;*.]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,-]+|[\s,-]+$/g, '')
    .trim();
}

// "Active ingredients Avobenzone 3% Homosalate 10% Purpose Sunscreen" -> ["Avobenzone", "Homosalate"]
function activeNames(activeText, substanceNames = []) {
  const source = text(activeText);
  const names = [];
  const percent = /([^%]*?)\s*\d+(?:[.,]\d+)?\s*%/g;
  let match;
  while ((match = percent.exec(source)) !== null) {
    const name = tidy(match[1]);
    if (name && /[a-z]/i.test(name)) names.push(name);
  }
  if (names.length > 0) return [...new Set(names)];
  // No percentages in the text: use the substance names the FDA lists
  return [...new Set((substanceNames || []).map((n) => tidy(String(n))).filter(Boolean))];
}

// "Inactive ingredients: water, glycerin." -> "water, glycerin"
function inactiveList(inactiveText) {
  return text(inactiveText)
    .replace(/^\s*inactive ingredients?\s*[:.-]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.]+$/, '')
    .trim();
}

function read(body) {
  const label = body?.results?.[0];
  if (!label) return null;
  const fda = label.openfda || {};
  const ingredients = [
    ...activeNames(label.active_ingredient, fda.substance_name),
    inactiveList(label.inactive_ingredient),
  ].filter(Boolean).join(', ');
  return product(fda.brand_name, fda.manufacturer_name, ingredients, null);
}

function url(code) {
  return `https://api.fda.gov/drug/label.json?search=openfda.upc:${encodeURIComponent(`"${code}"`)}&limit=1`;
}

async function lookup(code, { fetch }) {
  for (const form of variants(code)) {
    const found = read(await getJson(fetch, 'openfda', url(form)));
    if (found) return found;
  }
  return null;
}

module.exports = { id: 'openfda', namesOnly: false, keys: [], lookup, read, activeNames, inactiveList, url };
