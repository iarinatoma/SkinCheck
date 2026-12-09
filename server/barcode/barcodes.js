// Barcode helpers (no network, no database): the same rules as Barcodes.kt in the app.
// One product can be printed as a 12-digit UPC-A (072785146662) or stored as a
// 13-digit EAN-13 (0072785146662): the same digits with a 0 in front.

// "  0072785146662 " -> "0072785146662"; null if it is not an 8, 12, 13 or 14-digit code
function clean(input) {
  const code = String(input ?? '').trim();
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return null;
  if (/^0+$/.test(code)) return null;
  return code;
}

// The same digits without the zeros in front: one key for every form of the code
function key(code) {
  return String(code).replace(/^0+/, '');
}

// The forms worth asking for, the scanned one first: 12 digits (UPC-A) and 13 digits (EAN-13)
function variants(input) {
  const code = clean(input);
  if (!code) return [];
  if (code.length === 8) return [code];
  const digits = key(code);
  const forms = [code];
  if (digits.length <= 12) forms.push(digits.padStart(12, '0'));
  if (digits.length <= 13) forms.push(digits.padStart(13, '0'));
  return [...new Set(forms)];
}

// The 12-digit form when the code fits in it, else the 13-digit one (for APIs we ask only once)
function upc12(code) {
  const digits = key(code);
  return digits.length <= 12 ? digits.padStart(12, '0') : gtin13(code);
}

function gtin13(code) {
  const digits = key(code);
  return digits.length <= 13 ? digits.padStart(13, '0') : String(code);
}

// Kroger product id: 13 digits WITHOUT the check digit (UPC 072785146662 -> 0007278514666)
function krogerId(code) {
  const withoutCheck = String(code).slice(0, -1);
  const digits = key(withoutCheck);
  return digits.length <= 13 ? digits.padStart(13, '0') : null;
}

module.exports = { clean, key, variants, upc12, gtin13, krogerId };
