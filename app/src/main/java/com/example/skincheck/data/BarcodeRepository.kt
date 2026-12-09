package com.example.skincheck.data

import android.content.Context
import com.example.skincheck.data.remote.ApiClient
import com.example.skincheck.data.remote.BarcodeProductDto
import com.example.skincheck.data.remote.BarcodeSaveRequest
import com.google.gson.JsonParseException
import java.io.IOException

// What our server says about a barcode
sealed interface ServerAnswer {
    data class Found(val product: BarcodeProductDto) : ServerAnswer
    data object NotFound : ServerAnswer          // 404: no source knows it
    data object Unavailable : ServerAnswer       // no server, not logged in there, or 5xx
}

// The shared barcode catalog on our server (GET / POST /barcode/{code})
class BarcodeRepository(context: Context) {

    private val api = ApiClient.api(context.applicationContext)

    suspend fun find(code: String): ServerAnswer = try {
        val response = api.findBarcode(code)
        val body = response.body()
        when {
            response.isSuccessful && body != null -> ServerAnswer.Found(body)
            response.code() == 404 -> ServerAnswer.NotFound
            else -> ServerAnswer.Unavailable
        }
    } catch (_: IOException) {
        ServerAnswer.Unavailable
    } catch (_: JsonParseException) {
        ServerAnswer.Unavailable
    }

    // Shares what the user confirmed or typed, so the next person gets it at once.
    // false = not saved (server down, or the ingredients were already known: 409)
    suspend fun share(code: String, name: String, brand: String, ingredients: String, catalogKey: String? = null): Boolean = try {
        api.saveBarcode(code, BarcodeSaveRequest(name, brand, ingredients, catalogKey)).isSuccessful
    } catch (_: IOException) {
        false
    } catch (_: JsonParseException) {
        false
    }
}
