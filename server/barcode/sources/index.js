// The barcode sources, in the order the server asks them.
// The free ones with ingredients come first; sources that need a key are skipped
// when the key is missing from server/.env.
module.exports = [
  require('./openbeautyfacts'),
  require('./openfda'),
  require('./upcitemdb'),
  require('./kroger'),
  require('./upcdatabase'),
  require('./opengtindb'),
  require('./goupc'),
  require('./barcodelookup'),
  require('./eansearch'),
];
