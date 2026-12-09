package com.example.skincheck.data

import java.text.Normalizer

// Decides whether two product names mean the same product (plain Kotlin, no Android).
// Used to join old cosmetics.csv products with Sephora 2023 (database v11) and to suggest
// catalog products for a name found by barcode ("We found X. Is this your product?").
//
// Score: 1.0 = the same words, 0.9 = one name is the other plus extra words,
// otherwise the Dice coefficient of the words. 0 when the brand differs or when
// the names disagree on numbers (SPF 30 vs 50), skin type, area (eye, lip...),
// product type (serum vs cream...) or day vs night.
object NameMatcher {

    const val AUTO_MATCH = 0.85   // joined automatically (if unique and one-to-one)
    const val SUGGEST = 0.5       // shown to the user as a suggestion
    const val MAX_SUGGESTIONS = 3

    // One catalog product (id from the products table, or any number in tests)
    data class Item(val id: Long, val brand: String, val name: String)

    data class Match(val leftId: Long, val rightId: Long, val score: Double)

    data class Suggestion(val item: Item, val score: Double)

    // Words that say nothing about which product it is
    private val FILLER = setOf(
        "the", "with", "for", "face", "facial", "mini", "limited", "edition",
        "and", "a", "an", "of", "in", "by", "to", "travel", "size", "new"
    )

    // Endings of brand names that are often left out: "L'Oréal Paris" = "L'Oréal"
    private val BRAND_EXTRAS = setOf("paris", "cosmetics", "skincare", "beauty", "laboratories", "labs", "usa")

    private val SKIN = mapOf(
        "dry" to "dry", "oily" to "oily", "combination" to "combination",
        "normal" to "normal", "sensitive" to "sensitive", "mature" to "mature"
    )
    private val AREA = mapOf(
        "eye" to "eye", "eyes" to "eye", "undereye" to "eye", "lip" to "lip", "lips" to "lip",
        "hand" to "hand", "hands" to "hand", "body" to "body", "foot" to "foot", "feet" to "foot",
        "neck" to "neck"
    )
    private val TYPE = mapOf(
        "serum" to "serum", "cream" to "cream", "creme" to "cream", "moisturizer" to "moisturizer",
        "moisturiser" to "moisturizer", "lotion" to "lotion", "mask" to "mask", "masque" to "mask",
        "cleanser" to "cleanser", "wash" to "cleanser", "toner" to "toner", "tonic" to "toner",
        "oil" to "oil", "balm" to "balm", "gel" to "gel", "mist" to "mist", "spray" to "mist",
        "essence" to "essence", "exfoliant" to "exfoliant", "exfoliator" to "exfoliant",
        "scrub" to "scrub", "peel" to "peel", "sunscreen" to "sunscreen", "sunblock" to "sunscreen",
        "ampoule" to "ampoule", "emulsion" to "emulsion", "pads" to "pads", "stick" to "stick",
        "powder" to "powder", "soap" to "soap", "jelly" to "jelly", "butter" to "butter", "primer" to "primer"
    )
    private val NIGHT = setOf("night", "overnight", "sleeping", "pm")
    private val DAY = setOf("day", "am")

    // "1.7 fl oz", "50ml", "3.4 oz.", "2 pack"
    private val SIZE = Regex(
        "\\b\\d+(?:[.,]\\d+)?\\s*(?:fl\\.?\\s*oz|oz|ml|mls|g|gr|grams?|mg|l|kg|lbs?|ct|count|pcs|pieces|pack|pk)\\b\\.?"
    )

    // A name taken apart once, so comparing many names stays fast
    class Prepared internal constructor(
        val words: Set<String>,
        val numbers: Set<String>,
        val skin: Set<String>,
        val area: Set<String>,
        val type: Set<String>,
        val night: Boolean,
        val day: Boolean
    )

    // "Lancôme", "Crème 1.7 fl oz" -> ["lancome"], ["creme"]
    fun tokens(text: String): List<String> {
        val plain = Normalizer.normalize(text, Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
            .lowercase()
            .replace("'", "").replace("’", "")
        return plain
            .replace(SIZE, " ")
            .replace(Regex("[^a-z0-9]+"), " ")
            .replace(Regex("(?<=[a-z])(?=[0-9])|(?<=[0-9])(?=[a-z])"), " ")   // "spf30" -> "spf 30"
            .replace(Regex("\\boil free\\b"), "oilfree")                       // "oil-free" is not an oil
            .split(' ')
            .filter { it.isNotEmpty() }
    }

    // "KIEHL'S SINCE 1851" -> "kiehls", "Dr. Jart+" -> "drjart", "L'Oréal Paris" -> "loreal"
    fun brandKey(brand: String): String {
        var words = tokens(brand)
        val since = words.indexOf("since")
        if (since > 0) words = words.take(since)
        if (words.firstOrNull() == "the" && words.size > 1) words = words.drop(1)
        val core = words.filter { it !in BRAND_EXTRAS }
        return (core.ifEmpty { words }).joinToString("")
    }

    fun sameBrand(a: String, b: String): Boolean {
        val key = brandKey(a)
        return key.isNotEmpty() && key == brandKey(b)
    }

    // brandWords: the brand(s), whose words are taken out of the name (UPCitemdb titles contain them)
    fun prepare(name: String, vararg brandWords: String): Prepared {
        val brand = brandWords.flatMap { tokens(it) }.toSet() + brandWords.map { brandKey(it) }
        val all = tokens(name).filter { it !in brand }
        val words = all.filter { it !in FILLER }.toSet()
        return Prepared(
            words = words,
            numbers = words.filter { word -> word.all { it.isDigit() } }.toSet(),
            skin = words.mapNotNull { SKIN[it] }.toSet(),
            area = words.mapNotNull { AREA[it] }.toSet(),
            type = words.mapNotNull { TYPE[it] }.toSet(),
            night = words.any { it in NIGHT },
            day = words.any { it in DAY }
        )
    }

    // Two names of the SAME brand: how alike are they? (0..1)
    fun score(a: Prepared, b: Prepared): Double {
        if (a.words.isEmpty() || b.words.isEmpty()) return 0.0
        if (a.numbers != b.numbers) return 0.0
        if (a.skin.isNotEmpty() && b.skin.isNotEmpty() && a.skin != b.skin) return 0.0
        if (a.area != b.area) return 0.0
        if (a.type.isNotEmpty() && b.type.isNotEmpty() && a.type != b.type) return 0.0
        if (a.night != b.night) return 0.0
        if ((a.day && b.night) || (a.night && b.day)) return 0.0
        if (a.words == b.words) return 1.0
        if (a.words.containsAll(b.words) || b.words.containsAll(a.words)) return 0.9
        val common = a.words.intersect(b.words).size
        return 2.0 * common / (a.words.size + b.words.size)
    }

    fun score(nameA: String, brandA: String, nameB: String, brandB: String): Double {
        if (!sameBrand(brandA, brandB)) return 0.0
        return score(prepare(nameA, brandA, brandB), prepare(nameB, brandA, brandB))
    }

    // Automatic join: score >= 0.85, the best for both sides and with no tie.
    // If two candidates have the same best score, nothing is joined.
    fun pairUp(left: List<Item>, right: List<Item>, min: Double = AUTO_MATCH): List<Match> {
        val rightByBrand = right.groupBy { brandKey(it.brand) }
        val preparedRight = right.associate { it.id to prepare(it.name, it.brand) }
        val found = mutableListOf<Match>()
        for (item in left) {
            val brand = brandKey(item.brand)
            if (brand.isEmpty()) continue
            val mine = prepare(item.name, item.brand)
            for (other in rightByBrand[brand].orEmpty()) {
                val score = score(mine, preparedRight.getValue(other.id))
                if (score >= min) found.add(Match(item.id, other.id, score))
            }
        }
        val bestOfLeft = found.groupBy { it.leftId }.mapValues { uniqueBest(it.value) }
        val bestOfRight = found.groupBy { it.rightId }.mapValues { uniqueBest(it.value) }
        return found.filter { bestOfLeft[it.leftId] === it && bestOfRight[it.rightId] === it }
    }

    private fun uniqueBest(matches: List<Match>): Match? {
        val sorted = matches.sortedByDescending { it.score }
        if (sorted.size > 1 && sorted[0].score == sorted[1].score) return null
        return sorted.firstOrNull()
    }

    // A name found by barcode (e.g. a UPCitemdb title) -> at most 3 catalog products (score >= 0.5).
    // Without a brand, a catalog product counts only if its brand is written in the title.
    fun suggest(title: String, brand: String, catalog: List<Item>, limit: Int = MAX_SUGGESTIONS): List<Suggestion> {
        val titleWords = tokens(title).toSet()
        val titleText = titleWords.joinToString("")
        return catalog.asSequence()
            .filter { item ->
                if (brand.isNotBlank()) sameBrand(brand, item.brand)
                else tokens(item.brand).let { words -> words.isNotEmpty() && titleWords.containsAll(words) } ||
                    brandKey(item.brand).let { it.length >= 3 && titleText.contains(it) }
            }
            .map { item -> Suggestion(item, score(prepare(title, brand, item.brand), prepare(item.name, brand, item.brand))) }
            .filter { it.score >= SUGGEST }
            .sortedByDescending { it.score }
            .take(limit)
            .toList()
    }
}
