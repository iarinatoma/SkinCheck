package com.example.skincheck

import com.example.skincheck.data.Barcodes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BarcodesTest {

    @Test
    fun cleanAcceptsOnlyRealBarcodes() {
        assertEquals("0072785146662", Barcodes.clean(" 0072785146662 "))
        assertEquals("072785146662", Barcodes.clean("072785146662"))
        assertEquals("12345670", Barcodes.clean("12345670"))
        assertNull(Barcodes.clean("12345"))
        assertNull(Barcodes.clean("07278514666a"))
        assertNull(Barcodes.clean("0000000000000"))
        assertNull(Barcodes.clean(null))
    }

    @Test
    fun teacherCodeHasOneKeyInBothForms() {
        assertEquals("72785146662", Barcodes.key("0072785146662"))
        assertEquals("72785146662", Barcodes.key("072785146662"))
        assertTrue(Barcodes.same("0072785146662", "072785146662"))
        assertFalse(Barcodes.same("0072785146662", "3600523614455"))
    }

    @Test
    fun variantsTryTheScannedFormFirst() {
        assertEquals(listOf("0072785146662", "072785146662"), Barcodes.variants("0072785146662"))
        assertEquals(listOf("072785146662", "0072785146662"), Barcodes.variants("072785146662"))
        assertEquals(listOf("3600523614455"), Barcodes.variants("3600523614455"))
        assertEquals(listOf("12345670"), Barcodes.variants("12345670"))
        assertEquals(emptyList<String>(), Barcodes.variants("not a code"))
    }
}
