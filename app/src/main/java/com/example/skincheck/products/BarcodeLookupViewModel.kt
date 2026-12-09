package com.example.skincheck.products

import android.app.Application
import android.database.sqlite.SQLiteException
import androidx.annotation.StringRes
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.viewModelScope
import com.example.skincheck.R
import com.example.skincheck.data.BarcodeRepository
import com.example.skincheck.data.IngredientParser
import com.example.skincheck.data.NameMatcher
import com.example.skincheck.data.OpenBeautyFacts
import com.example.skincheck.data.ProductRepository
import com.example.skincheck.data.ScannedProduct
import com.example.skincheck.data.ServerAnswer
import com.example.skincheck.data.Session
import com.example.skincheck.data.remote.BarcodeProductDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONException
import java.io.IOException

sealed interface LookupState {
    data object Idle : LookupState
    data object Loading : LookupState
    data class OpenProduct(val id: Long) : LookupState
    data class NeedsInput(@param:StringRes val message: Int, val draft: ScannedProduct? = null) : LookupState
    // Only a name was found: "We found X. Is this your product?" with up to 3 catalog products
    data class Confirm(val draft: ScannedProduct, val candidates: List<NameMatcher.Item>) : LookupState
}

// Barcode lookup (MVVM): phone -> our server (shared catalog + outside sources)
// -> Open Beauty Facts directly if the server can't be reached.
class BarcodeLookupViewModel(application: Application) : AndroidViewModel(application) {
    private val products = ProductRepository(application)
    private val barcodes = BarcodeRepository(application)
    private val currentState = MutableLiveData<LookupState>(LookupState.Idle)
    val state: LiveData<LookupState> = currentState

    private var catalog: List<NameMatcher.Item>? = null

    fun lookup(code: String) {
        val userId = Session.userId(getApplication()) ?: return
        if (currentState.value == LookupState.Loading) return
        currentState.value = LookupState.Loading
        viewModelScope.launch {
            currentState.value = try {
                find(userId, code)
            } catch (_: SQLiteException) {
                LookupState.NeedsInput(R.string.scan_save_error, ScannedProduct(code, "", "", ""))
            }
        }
    }

    private suspend fun find(userId: Long, code: String): LookupState {
        val empty = ScannedProduct(code, "", "", "")
        withContext(Dispatchers.IO) { products.recordCachedScan(userId, code) }
            ?.let { return LookupState.OpenProduct(it) }

        var catalogKey: String? = null
        val found: ScannedProduct = when (val answer = barcodes.find(code)) {
            is ServerAnswer.Found -> {
                catalogKey = answer.product.catalogKey
                answer.product.toScanned(code)
            }
            ServerAnswer.NotFound -> return LookupState.NeedsInput(R.string.barcode_not_found_anywhere, empty)
            ServerAnswer.Unavailable -> try {
                withContext(Dispatchers.IO) { OpenBeautyFacts.find(code) }
                    ?: return LookupState.NeedsInput(R.string.scan_not_found, empty)
            } catch (_: IOException) {
                return LookupState.NeedsInput(R.string.scan_network_error, empty)
            } catch (_: JSONException) {
                return LookupState.NeedsInput(R.string.scan_network_error, empty)
            }
        }

        // Someone already confirmed which catalog product this is
        catalogKey?.let { key ->
            withContext(Dispatchers.IO) { products.catalogIdBySearchText(key) }?.let { id ->
                return LookupState.OpenProduct(withContext(Dispatchers.IO) { products.attachBarcode(userId, id, code) })
            }
        }
        if (IngredientParser.parse(found.ingredients).isNotEmpty()) {
            return LookupState.OpenProduct(withContext(Dispatchers.IO) { products.saveScan(userId, named(found), manual = false) })
        }
        // Only a name: maybe it is one of our ~3,000 catalog products
        if (found.name.isNotBlank()) {
            val suggestions = withContext(Dispatchers.Default) {
                NameMatcher.suggest(found.name, found.brand, catalogItems())
            }
            if (suggestions.isNotEmpty()) return LookupState.Confirm(found, suggestions.map { it.item })
        }
        return LookupState.NeedsInput(R.string.scan_no_ingredients, found)
    }

    // "Yes, this is my product": attach the code, open it and tell the server
    fun confirm(draft: ScannedProduct, productId: Long) {
        val userId = Session.userId(getApplication()) ?: return
        val code = draft.barcode ?: return
        currentState.value = LookupState.Loading
        viewModelScope.launch {
            try {
                val id = withContext(Dispatchers.IO) { products.attachBarcode(userId, productId, code) }
                currentState.value = LookupState.OpenProduct(id)
                val product = withContext(Dispatchers.IO) { products.getById(id, userId) } ?: return@launch
                val key = withContext(Dispatchers.IO) { products.searchTextOf(id) }
                barcodes.share(code, product.name, product.brand, product.ingredients, key)
            } catch (_: SQLiteException) {
                currentState.value = LookupState.NeedsInput(R.string.scan_save_error, draft)
            }
        }
    }

    // "None of these": the user types the ingredients from the label
    fun rejectSuggestions(draft: ScannedProduct) {
        currentState.value = LookupState.NeedsInput(R.string.barcode_type_label, draft)
    }

    fun saveManual(draft: ScannedProduct) {
        val userId = Session.userId(getApplication()) ?: return
        if (currentState.value == LookupState.Loading) return
        currentState.value = LookupState.Loading
        viewModelScope.launch {
            currentState.value = try {
                LookupState.OpenProduct(withContext(Dispatchers.IO) { products.saveScan(userId, named(draft), manual = true) })
            } catch (_: SQLiteException) {
                LookupState.NeedsInput(R.string.scan_save_error, draft)
            }
            // What the user typed is shared, so the next person who scans it gets the ingredients
            draft.barcode?.let { code -> barcodes.share(code, draft.name, draft.brand, draft.ingredients) }
        }
    }

    fun consumeOpened() {
        currentState.value = LookupState.Idle
    }

    private suspend fun catalogItems(): List<NameMatcher.Item> =
        catalog ?: withContext(Dispatchers.IO) { products.catalogItems() }.also { catalog = it }

    private fun BarcodeProductDto.toScanned(code: String) = ScannedProduct(
        code, name.orEmpty().trim(), brand.orEmpty().trim(), ingredients.orEmpty().trim(),
        imageUrl?.takeIf { it.startsWith("https://") }
    )

    private fun named(draft: ScannedProduct): ScannedProduct {
        if (draft.name.isNotBlank()) return draft
        val app = getApplication<Application>()
        val name = draft.barcode?.let { app.getString(R.string.scan_unnamed_barcode, it) }
            ?: app.getString(R.string.scan_unnamed_product)
        return draft.copy(name = name)
    }
}
