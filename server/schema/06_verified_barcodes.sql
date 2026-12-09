-- Marionnaud lists EAN 0747930013549 for La Mer's 100 ml cream.
-- Store the verified product name so the app can suggest a catalog match for confirmation.
INSERT INTO barcode_products (barcode_key, code, name, brand, source)
VALUES ('747930013549', '0747930013549', 'Crème de la Mer Moisturizer', 'La Mer', 'catalog')
ON CONFLICT (barcode_key) DO NOTHING;
