package com.example.skincheck.data

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

data class ScannedProduct(
    val barcode: String?,
    val name: String,
    val brand: String,
    val ingredients: String,
    val imageUrl: String? = null
)

// Open Beauty Facts, asked directly when our server can't be reached.
// API v3 with product_type=all: a food or other product is redirected to its own website.
object OpenBeautyFacts {
    private const val USER_AGENT = "SkinCheck/1.0 (https://github.com/iarinatoma/SkinCheck)"
    private const val MAX_REDIRECTS = 5

    fun barcode(input: String): String? = Barcodes.clean(input)

    // Tries the scanned code, then its 12 and 13-digit forms. null = not found anywhere.
    fun find(code: String): ScannedProduct? {
        require(barcode(code) == code)
        for (form in Barcodes.variants(code)) {
            findExact(form)?.let { return it.copy(barcode = code) }
        }
        return null
    }

    private fun findExact(code: String): ScannedProduct? {
        val language = Locale.getDefault().language
        val localized = listOf(language, "en").distinct().filter { it.matches(Regex("[a-z]{2,3}")) }
        val fields = mutableListOf("code", "product_name", "brands", "ingredients_text", "image_front_url", "image_front_small_url", "image_url")
        localized.forEach { fields.addAll(listOf("product_name_$it", "ingredients_text_$it")) }
        val endpoint = "https://world.openbeautyfacts.org/api/v3/product/$code" +
            "?product_type=all&fields=${fields.joinToString(",")}"
        val connection = open(endpoint)
        try {
            val status = connection.responseCode
            // v3: 404 = not found; the body still says "status": "failure"
            if (status == HttpURLConnection.HTTP_NOT_FOUND) return null
            if (status != HttpURLConnection.HTTP_OK) throw IOException("Open Beauty Facts HTTP $status")
            val response = connection.inputStream.bufferedReader(Charsets.UTF_8).use { JSONObject(it.readText()) }
            val result = response.optString("status")
            if (result == "failure") {
                if (response.optJSONObject("result")?.optString("id") == "product_not_found") return null
                throw IOException("Open Beauty Facts failure")
            }
            if (!result.startsWith("success")) return null
            val product = response.optJSONObject("product") ?: return null
            fun value(vararg keys: String): String =
                keys.firstNotNullOfOrNull { key ->
                    product.optString(key, "").trim().takeIf { it.isNotEmpty() && it != "null" }
                }.orEmpty()
            fun localizedKeys(key: String) = (localized.take(1).map { "${key}_$it" } +
                key + localized.drop(1).map { "${key}_$it" }).toTypedArray()
            val name = value(*localizedKeys("product_name"))
            val ingredients = value(*localizedKeys("ingredients_text"))
            if (name.isEmpty() && ingredients.isEmpty()) return null
            return ScannedProduct(
                code,
                name,
                value("brands"),
                ingredients,
                value("image_front_url", "image_front_small_url", "image_url").takeIf { it.startsWith("https://") }
            )
        } finally {
            connection.disconnect()
        }
    }

    fun photo(url: String): Bitmap? {
        if (!url.startsWith("https://")) return null
        val connection = open(url)
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
            val data = connection.inputStream.use { stream ->
                val maxBytes = 2 * 1024 * 1024
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = stream.read(buffer)
                    if (count < 0) break
                    if (output.size() + count > maxBytes) return null
                    output.write(buffer, 0, count)
                }
                output.toByteArray()
            }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            val options = BitmapFactory.Options()
            while (maxOf(bounds.outWidth, bounds.outHeight) / options.inSampleSize.coerceAtLeast(1) > 1024) {
                options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
            }
            return BitmapFactory.decodeByteArray(data, 0, data.size, options)
        } finally {
            connection.disconnect()
        }
    }

    // Follows redirects ourselves: HttpURLConnection does not follow them between
    // different hosts in every case (world.openbeautyfacts.org -> world.openfoodfacts.org).
    private fun open(url: String): HttpURLConnection {
        var current = URL(url)
        repeat(MAX_REDIRECTS + 1) {
            val connection = connect(current)
            val status = connection.responseCode
            if (status !in 300..399) return connection
            val location = connection.getHeaderField("Location")
            connection.disconnect()
            if (location.isNullOrBlank()) throw IOException("Redirect without location")
            current = URL(current, location)
            if (current.protocol != "https") throw IOException("Insecure redirect")
        }
        throw IOException("Too many redirects")
    }

    private fun connect(url: URL) = (url.openConnection() as HttpURLConnection).apply {
        connectTimeout = 8_000
        readTimeout = 8_000
        instanceFollowRedirects = false
        setRequestProperty("User-Agent", USER_AGENT)
    }
}
