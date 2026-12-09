package com.example.skincheck.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log

// Database v11 (Andre): an old product from cosmetics.csv and the same product from
// Sephora 2023 under a slightly different name become ONE product with the Sephora reviews.
// SephoraImporter already joins identical names (exact search_text); this joins the rest
// with NameMatcher (score >= 0.85, unique and one-to-one).
object CatalogMerger {

    private const val TAG = "CatalogMerger"

    data class Result(val exact: Int, val byName: Int, val withoutReviews: Int)

    fun mergeByName(db: SQLiteDatabase, context: Context): Result {
        val oldNames = cosmeticsSearchTexts(context)
        db.beginTransaction()
        try {
            // Old products that got no Sephora data, and Sephora products that were added separately
            val old = items(db, "owner_id IS NULL AND sephora_id IS NULL AND barcode IS NULL")
                .filter { it.second in oldNames }.map { it.first }
            val sephora = items(db, "owner_id IS NULL AND sephora_id IS NOT NULL")
                .filter { it.second !in oldNames }.map { it.first }
            val matches = NameMatcher.pairUp(old, sephora)
            for (match in matches) merge(db, keep = match.leftId, drop = match.rightId)

            val exact = count(db, oldNames, "sephora_id IS NOT NULL") - matches.size
            val result = Result(exact, matches.size, count(db, oldNames, "sephora_id IS NULL"))
            db.setTransactionSuccessful()
            Log.i(TAG, "Old products with reviews: ${result.exact} exact, ${result.byName} by name; ${result.withoutReviews} without")
            return result
        } finally {
            db.endTransaction()
        }
    }

    // The old product stays (it has the skin types from the brand); it takes the Sephora id,
    // popularity and reviews. Everything that pointed to the Sephora copy moves to it.
    private fun merge(db: SQLiteDatabase, keep: Long, drop: Long) {
        val ids = arrayOf(keep.toString(), drop.toString())
        db.execSQL(
            """
            UPDATE products SET
                sephora_id = (SELECT sephora_id FROM products WHERE id = ?2),
                loves = (SELECT loves FROM products WHERE id = ?2),
                reviews = (SELECT reviews FROM products WHERE id = ?2),
                price = COALESCE(price, (SELECT price FROM products WHERE id = ?2)),
                image_url = COALESCE(image_url, (SELECT image_url FROM products WHERE id = ?2))
            WHERE id = ?1
            """.trimIndent(), ids
        )
        val barcode = db.rawQuery("SELECT barcode FROM products WHERE id = ?", arrayOf(drop.toString()))
            .use { if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null }

        // Tables with one row per (user, product): a row already on the kept product wins
        for (table in listOf("favorites", "history", "scan_history")) {
            db.execSQL("UPDATE OR IGNORE $table SET product_id = ?1 WHERE product_id = ?2", ids)
            db.execSQL("DELETE FROM $table WHERE product_id = ?2", ids)
        }
        db.execSQL("UPDATE OR IGNORE community_ratings SET product_id = ?1 WHERE product_id = ?2", ids)
        db.execSQL("DELETE FROM community_ratings WHERE product_id = ?2", ids)
        db.execSQL("UPDATE friend_messages SET shared_product_id = ?1 WHERE shared_product_id = ?2", ids)
        db.delete("products", "id = ?", arrayOf(drop.toString()))

        if (barcode != null) {
            db.update(
                "products", ContentValues().apply { put("barcode", barcode) },
                "id = ? AND barcode IS NULL", arrayOf(keep.toString())
            )
        }
    }

    private fun items(db: SQLiteDatabase, where: String): List<Pair<NameMatcher.Item, String>> =
        db.rawQuery("SELECT id, brand, name, search_text FROM products WHERE $where", null).use { c ->
            buildList {
                while (c.moveToNext()) add(NameMatcher.Item(c.getLong(0), c.getString(1), c.getString(2)) to c.getString(3))
            }
        }

    private fun count(db: SQLiteDatabase, oldNames: Set<String>, where: String): Int =
        db.rawQuery("SELECT search_text FROM products WHERE owner_id IS NULL AND barcode IS NULL AND $where", null).use { c ->
            var total = 0
            while (c.moveToNext()) if (c.getString(0) in oldNames) total++
            total
        }

    // search_text of the products imported from assets/cosmetics.csv ("old" products)
    private fun cosmeticsSearchTexts(context: Context): Set<String> {
        val text = context.assets.open("cosmetics.csv").bufferedReader().use { it.readText() }.removePrefix("﻿")
        val rows = ProductImporter.parseCsv(text)
        if (rows.isEmpty()) return emptySet()
        val header = rows[0].map { it.trim() }
        val brand = header.indexOf("Brand")
        val name = header.indexOf("Name")
        val ingredients = header.indexOf("Ingredients")
        // The same rows ProductImporter keeps (with a real ingredient list)
        return rows.drop(1).filter { it.size >= header.size && it[ingredients].trim().length >= 15 }
            .map { SearchText.normalize(it[brand].trim() + " " + it[name].trim()) }
            .toSet()
    }
}
