package com.example.skincheck.data

// Barcode helpers in plain Kotlin (no Android), the same rules as server/barcode/barcodes.js.
// One product can be printed as a 12-digit UPC-A (072785146662) or stored as a
// 13-digit EAN-13 (0072785146662): the same digits with a 0 in front.
object Barcodes {

    // " 0072785146662 " -> "0072785146662"; null if it is not an 8, 12, 13 or 14-digit code
    fun clean(input: String?): String? {
        val code = input?.trim() ?: return null
        if (code.length !in listOf(8, 12, 13, 14) || !code.all { it in '0'..'9' }) return null
        if (code.all { it == '0' }) return null
        return code
    }

    // The same digits without the zeros in front: one key for every form of the code
    fun key(code: String): String = code.trimStart('0')

    // The forms worth asking for, the scanned one first: 12 digits (UPC-A) and 13 digits (EAN-13)
    fun variants(input: String?): List<String> {
        val code = clean(input) ?: return emptyList()
        if (code.length == 8) return listOf(code)
        val digits = key(code)
        val forms = mutableListOf(code)
        if (digits.length <= 12) forms.add(digits.padStart(12, '0'))
        if (digits.length <= 13) forms.add(digits.padStart(13, '0'))
        return forms.distinct()
    }

    // Do two codes mean the same product? "072785146662" and "0072785146662" -> true
    fun same(a: String?, b: String?): Boolean {
        val first = clean(a) ?: return false
        val second = clean(b) ?: return false
        return key(first) == key(second)
    }
}
