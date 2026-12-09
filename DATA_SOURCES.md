# Data sources

## 1. Cosmetics datasets (assets/cosmetics.csv)
- Author: Abid Ali Awan (kingabzpro), Kaggle
- https://www.kaggle.com/datasets/kingabzpro/cosmetics-datasets
- License: GPL 2
- Used for: 1,438 products with ingredients and skin types declared by the brand

## 2. Sephora Products and Skincare Reviews (assets/sephora_products.csv, assets/community.csv)
- Author: Nady Inky (nadyinky), Kaggle
- https://www.kaggle.com/datasets/nadyinky/sephora-products-and-skincare-reviews
- License: CC BY 4.0
- Changes: only skincare products; ingredient lists joined into plain text; 1,094,411 reviews
  summarized per product and skin type (number of reviews, average rating, % recommended,
  at least 3 reviews). Done in our Kaggle notebook.

## 3. Ingredient knowledge base (assets/ingredients.json)
- Written by the SkinCheck team, based on: Regulation (EC) 1223/2009 and amendments
  (2016/1198, 2021/1902, 2023/1545), SCCS opinion on parabens, Paula's Choice Ingredient
  Dictionary, INCIDecoder, American Academy of Dermatology. Sources are listed per ingredient. The JSON file seeds the local SQLite ingredient rules and sources.

## 4. Open Beauty Facts
- Product name, brand, ingredient list, and available product photo for barcode lookups.
- https://world.openbeautyfacts.org/ — API v3: `https://world.openbeautyfacts.org/api/v3/product/{code}?product_type=all&fields=...`
  (`product_type=all` also finds food and other products; they are redirected to Open Food Facts / Open Products Facts).
- License: database ODbL, product content DbCL, photos CC BY-SA.
- Imported products are saved locally. Ingredient lists entered manually remain associated with the local account.
- The server also imports the full nightly export (`npm run db:import-obf`):
  https://static.openbeautyfacts.org/data/en.openbeautyfacts.org.products.csv.gz (tab-separated, no quotes).

SkinCheck gives general information, not medical advice.

## 5. EU cosmetic ingredient inventory, CosIng (server/data/cosing-inventory.csv)
- Source: European Commission, CosIng database, Ingredients/Fragrance Inventory (version of 15/02/2016),
  copy from the Open Beauty Facts repository: https://github.com/openfoodfacts/openbeautyfacts (folder cosing)
- © European Union. Reuse is authorised provided the source is acknowledged (Commission Decision 2011/833/EU).
- 24,124 ingredients with their functions (e.g. humectant, preservative) and EU annex restrictions,
  in the server tables ingredients / ingredient_functions / ingredient_has_function and the /ingredients route.
  Chosen instead of scraping ingredient websites: it is the official source and free to reuse.

## 6. Barcode sources on the server (Andre)
`GET /barcode/{code}` looks in our PostgreSQL table `barcode_products` first, then asks these sources in order
and saves the answer. Both forms of a code are tried where it matters: 12 digits (UPC-A) and 13 digits (EAN-13).
Sources that give only a name are not asked once we already have a name (they have small daily limits).
A source with a key is skipped while its key is missing from `server/.env` (see `.env.example`).

| # | Source | What we get | Price / limit | License / terms |
|---|---|---|---|---|
| 1 | [Open Beauty Facts](https://world.openbeautyfacts.org/) API v3 | name, brand, ingredients, photo | free | ODbL / DbCL / CC BY-SA |
| 2 | [openFDA drug labels](https://open.fda.gov/apis/drug/label/) (`openfda.upc`) | brand name, manufacturer, active + inactive ingredients (sunscreens, acne and other OTC skin products) | free, 1,000 requests a day without a key | public domain (CC0), [terms](https://open.fda.gov/terms/) |
| 3 | [UPCitemdb](https://www.upcitemdb.com/wp/docs/main/development/) trial API | name, brand | free, no key, about 100 requests a day | UPCitemdb terms of service |
| 4 | [Kroger Products API](https://developer.kroger.com/) (OAuth2 client credentials, scope `product.compact`) | name (description), brand | free developer account | Kroger developer terms |
| 5 | [UPC Database](https://upcdatabase.org/api) | name, brand | free key, 100 lookups a day | UPC Database terms |
| 6 | [Open EAN/GTIN Database](https://opengtindb.org/) (plain text `key=value`, Latin-1) | name, vendor | free query id | opengtindb.org terms (community data) |
| 7 | [Go-UPC](https://go-upc.com/plans/api) | name, brand, sometimes ingredients | paid (from about $75 a month, 5,000 requests), 7-day trial | Go-UPC terms |
| 8 | [Barcode Lookup](https://www.barcodelookup.com/api) | name, brand, ingredients when known | paid, free test account | Barcode Lookup terms |
| 9 | [EAN-Search](https://www.ean-search.org/ean-database-api.html) | name | paid token, cheap trial | EAN-Search terms |

What users confirm or type (`POST /barcode/{code}`) is saved in the same table (source `user` or `catalog`)
and is never overwritten by a source or by the Open Beauty Facts import.

### Databases we looked at (December 2026)
Product counts are what each provider claims; prices change, check the provider's page before paying.

| Database | Products | Ingredients | Official API | Price | Decision |
|---|---|---|---|---|---|
| Open Beauty Facts | tens of thousands of cosmetics, growing | yes | yes (v3) + nightly export | free | **used**: open license, cosmetics with INCI |
| openFDA drug labels | all US OTC drug labels (incl. sunscreens) | yes (active + inactive) | yes | free | **used**: official, public domain, has ingredients |
| UPCitemdb | hundreds of millions of codes | no | yes | free trial 100/day; paid from $99 a month | **used**: free, no key, good US coverage of names |
| Kroger | products sold in Kroger stores (US) | no (compact scope) | yes | free | **used**: official and free; needs the 13-digit id without check digit |
| UPC Database | millions of codes | no | yes | free 100/day | **used**: free key |
| Open EAN/GTIN DB | European (mostly German) products | no | yes (text) | free | **used**: free, European coverage |
| Go-UPC | 500+ million (claimed) | sometimes | yes | from about $75 a month | **used if a key is set**: paid, but can give ingredients |
| Barcode Lookup | 750+ million (claimed) | sometimes | yes | paid, free test | **used if a key is set**: large, has an ingredients field |
| EAN-Search | about 1 billion EANs (claimed) | no | yes | paid tokens | **used if a key is set**: largest name list, last resort |
| Open Food Facts / Open Products Facts | millions | yes (food) | yes | free | not added separately: `product_type=all` already redirects there |
| GS1 (Verified by GS1, GEPIR) | the official registry of codes | no | members only | GS1 membership | rejected: not available to us, no ingredients |
| Barcode Spider, ShopSavvy, Semantics3 | large | no | yes | paid / enterprise | rejected: only names and prices, already covered |
| Amazon Product Advertising API, Walmart | very large | partly | partner programs only | affiliate / partner | rejected: terms do not allow our use |
| INCIDecoder, Skinsort, CosDNA, Sephora / Ulta websites | many cosmetics | yes | no | — | rejected: no API, scraping is not allowed |
| USDA FoodData Central, Nutritionix, Edamam | food | food only | yes | free / paid | rejected: no cosmetics |

## 7. One catalog product for old + Sephora products (database v11)
- Products from `cosmetics.csv` that have the same name as a Sephora 2023 product were already joined (exact `search_text`).
- Version 11 also joins names that differ a little (NameMatcher: same brand, score ≥ 0.85, unique and one-to-one):
  of 1,438 old products, **258** got the Sephora reviews by exact name, **117** by name matching, **1,063** have none
  ("No reviews yet" on the product page).

