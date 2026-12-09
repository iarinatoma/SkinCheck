package com.example.skincheck

import com.example.skincheck.data.NameMatcher
import com.example.skincheck.data.NameMatcher.Item
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NameMatcherTest {

    private fun score(a: String, b: String, brand: String = "Brand") = NameMatcher.score(a, brand, b, brand)

    @Test
    fun brandsAreComparedWithoutDecorations() {
        assertTrue(NameMatcher.sameBrand("KIEHL'S SINCE 1851", "Kiehl's"))
        assertTrue(NameMatcher.sameBrand("Dr. Jart+", "DR JART"))
        assertTrue(NameMatcher.sameBrand("LANCÔME", "Lancome"))
        assertTrue(NameMatcher.sameBrand("L'Oréal Paris", "L'Oreal"))
        assertFalse(NameMatcher.sameBrand("Clinique", "Origins"))
        assertEquals(0.0, NameMatcher.score("Ultra Facial Cream", "Kiehl's", "Ultra Facial Cream", "Clinique"), 0.0)
    }

    @Test
    fun sameWordsScoreOne() {
        assertEquals(1.0, score("Ultra Facial Cream", "ULTRA FACIAL CREAM 1.7 fl oz"), 0.0)
        assertEquals(1.0, score("Crème de la Mer", "Creme de la Mer"), 0.0)
        assertEquals(1.0, score("The Water Cream", "Water Cream with"), 0.0)
        assertEquals(1.0, score("Protini Polypeptide Cream Mini", "Protini Polypeptide Cream"), 0.0)
        assertEquals(1.0, score("Lip Sleeping Mask Limited Edition", "Lip Sleeping Mask"), 0.0)
    }

    @Test
    fun extraWordsScoreZeroPointNine() {
        assertEquals(0.9, score("Ultra Repair Cream", "Ultra Repair Cream Intense Hydration"), 0.0)
        // "oil-free" does not make it an oil
        assertEquals(0.9, score("GinZing Gel Moisturizer", "GinZing Oil-Free Gel Moisturizer"), 0.0)
    }

    @Test
    fun otherwiseDiceCoefficient() {
        // {hydrating, cleanser, gentle} vs {hydrating, cleanser, foaming}: 2*2 / (3+3)
        assertEquals(2.0 / 3.0, score("Gentle Hydrating Cleanser", "Foaming Hydrating Cleanser"), 1e-9)
    }

    @Test
    fun differentProductsScoreZero() {
        assertEquals(0.0, score("Daily Moisturizer SPF 30", "Daily Moisturizer SPF 50"), 0.0)
        assertEquals(0.0, score("Daily Moisturizer SPF30", "Daily Moisturizer"), 0.0)
        assertEquals(0.0, score("Clarifying Lotion for Dry Skin", "Clarifying Lotion for Oily Skin"), 0.0)
        assertEquals(0.0, score("Avocado Eye Cream", "Avocado Cream"), 0.0)
        assertEquals(0.0, score("Rose Lip Balm", "Rose Hand Balm"), 0.0)
        assertEquals(0.0, score("Vitamin C Serum", "Vitamin C Cream"), 0.0)
        assertEquals(0.0, score("Cleansing Oil", "Cleansing Balm"), 0.0)
        assertEquals(0.0, score("Watermelon Glow Mask", "Watermelon Glow Toner"), 0.0)
        assertEquals(0.0, score("Retinol Night Cream", "Retinol Day Cream"), 0.0)
        assertEquals(0.0, score("Retinol Night Cream", "Retinol Cream"), 0.0)
    }

    @Test
    fun importNeedsAUniqueOneToOneMatch() {
        val old = listOf(
            Item(1, "KIEHL'S SINCE 1851", "Ultra Facial Cream"),
            Item(2, "CLINIQUE", "Moisture Surge Gel Cream"),
            Item(3, "TATCHA", "Water Cream")
        )
        val sephora = listOf(
            Item(10, "Kiehl's Since 1851", "Ultra Facial Cream with Squalane"),
            Item(11, "CLINIQUE", "Moisture Surge 100H Auto-Replenishing Hydrator"),
            Item(12, "Tatcha", "The Water Cream Mini"),
            Item(13, "Tatcha", "The Water Cream Refill")
        )
        val matches = NameMatcher.pairUp(old, sephora)
        // Kiehl's: 0.9 -> joined. Clinique: different -> no. Tatcha: 1.0 vs 0.9 -> the mini wins.
        assertEquals(listOf(1L to 10L, 3L to 12L), matches.map { it.leftId to it.rightId })
    }

    @Test
    fun aTieJoinsNothing() {
        val old = listOf(Item(1, "Origins", "GinZing Gel Moisturizer"))
        val sephora = listOf(
            Item(10, "Origins", "GinZing Gel Moisturizer Oil Free"),
            Item(11, "Origins", "GinZing Gel Moisturizer Refillable")
        )
        assertTrue(NameMatcher.pairUp(old, sephora).isEmpty())
        // the same the other way around: two old products for one Sephora product
        val twoOld = listOf(Item(1, "Origins", "GinZing Gel Moisturizer"), Item(2, "Origins", "Ginzing Gel Moisturizer"))
        assertTrue(NameMatcher.pairUp(twoOld, sephora.take(1)).isEmpty())
    }

    @Test
    fun suggestionsForABarcodeTitleIgnoreTheBrandWords() {
        val catalog = listOf(
            Item(1, "Kiehl's Since 1851", "Ultra Facial Cream"),
            Item(2, "Kiehl's Since 1851", "Ultra Facial Oil-Free Gel Cream"),
            Item(3, "Kiehl's Since 1851", "Avocado Eye Cream"),
            Item(4, "Kiehl's Since 1851", "Calendula Herbal Extract Toner"),
            Item(5, "Clinique", "Ultra Facial Cream")
        )
        val found = NameMatcher.suggest("Kiehl's Ultra Facial Cream, 1.7 oz", "KIEHL'S", catalog)
        assertEquals(listOf(1L), found.map { it.item.id }.take(1))
        assertEquals(1.0, found.first().score, 0.0)
        assertTrue(found.none { it.item.id == 3L || it.item.id == 5L })
        assertTrue(found.size <= NameMatcher.MAX_SUGGESTIONS)

        // No brand from the server: the brand must be written in the title
        val noBrand = NameMatcher.suggest("Kiehls Ultra Facial Cream 50ml", "", catalog)
        assertEquals(1L, noBrand.first().item.id)
        assertTrue(NameMatcher.suggest("Something Else Entirely", "", catalog).isEmpty())
    }
}
