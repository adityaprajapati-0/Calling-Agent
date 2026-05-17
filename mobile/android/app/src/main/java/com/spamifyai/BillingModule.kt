package com.spamifyai

import android.app.Activity
import com.android.billingclient.api.*
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * BillingModule — Google Play Billing 6.x bridge.
 *
 * Products (subscription):
 *   spamify_smart_monthly  → Smart Protect ₹99/month
 *   spamify_pro_monthly    → AI Pro ₹249/month
 *   spamify_family_monthly → Family Shield ₹499/month
 *
 * Flow:
 *   1. initBilling()          — connect to Play
 *   2. queryProducts()        — fetch SkuDetails/ProductDetails
 *   3. launchBillingFlow(id)  — open Play purchase sheet
 *   4. onPurchasesUpdated     — fires JS event onPurchaseUpdated
 *   5. JS calls backend /subscriptions/verify with purchase_token
 *   6. JS calls acknowledgePurchase(token) after backend confirms
 */
class BillingModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var billingClient: BillingClient? = null
    private var productDetailsMap: MutableMap<String, ProductDetails> = mutableMapOf()

    private val PRODUCT_IDS = listOf(
        "spamify_smart_monthly",
        "spamify_pro_monthly",
        "spamify_family_monthly"
    )

    override fun getName() = "BillingModule"

    @ReactMethod
    fun initBilling(promise: Promise) {
        val purchasesUpdatedListener = PurchasesUpdatedListener { billingResult, purchases ->
            if (billingResult.responseCode == BillingClient.BillingResponseCode.OK && purchases != null) {
                for (purchase in purchases) {
                    emitPurchaseEvent(purchase)
                }
            } else if (billingResult.responseCode != BillingClient.BillingResponseCode.USER_CANCELED) {
                sendEvent("onBillingError", billingResult.debugMessage)
            }
        }

        billingClient = BillingClient.newBuilder(reactApplicationContext)
            .setListener(purchasesUpdatedListener)
            .enablePendingPurchases()
            .build()

        billingClient?.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                    promise.resolve(true)
                } else {
                    promise.reject("BILLING_INIT_ERROR", result.debugMessage)
                }
            }

            override fun onBillingServiceDisconnected() {
                sendEvent("onBillingDisconnected", "Play Billing service disconnected")
            }
        })
    }

    @ReactMethod
    fun queryProducts(promise: Promise) {
        val client = billingClient ?: run {
            promise.reject("NOT_INITIALIZED", "Call initBilling() first")
            return
        }

        val productList = PRODUCT_IDS.map { id ->
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(id)
                .setProductType(BillingClient.ProductType.SUBS)
                .build()
        }

        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(productList)
            .build()

        client.queryProductDetailsAsync(params) { billingResult, productDetailsList ->
            if (billingResult.responseCode != BillingClient.BillingResponseCode.OK) {
                promise.reject("QUERY_PRODUCTS_ERROR", billingResult.debugMessage)
                return@queryProductDetailsAsync
            }

            val result = Arguments.createArray()
            productDetailsList.forEach { details ->
                productDetailsMap[details.productId] = details
                val item = Arguments.createMap().apply {
                    putString("product_id", details.productId)
                    putString("name", details.name)
                    putString("description", details.description)
                    val offerDetails = details.subscriptionOfferDetails?.firstOrNull()
                    val pricingPhase = offerDetails?.pricingPhases?.pricingPhaseList?.firstOrNull()
                    putString("price", pricingPhase?.formattedPrice ?: "")
                    putString("currency", pricingPhase?.priceCurrencyCode ?: "INR")
                    putDouble("price_micros", (pricingPhase?.priceAmountMicros ?: 0L).toDouble())
                    putString("offer_token", offerDetails?.offerToken ?: "")
                }
                result.pushMap(item)
            }
            promise.resolve(result)
        }
    }

    @ReactMethod
    fun launchBillingFlow(productId: String, promise: Promise) {
        val activity: Activity? = currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "No foreground activity available")
            return
        }

        val client = billingClient ?: run {
            promise.reject("NOT_INITIALIZED", "Call initBilling() first")
            return
        }

        val details = productDetailsMap[productId] ?: run {
            promise.reject("PRODUCT_NOT_FOUND", "Run queryProducts() first for $productId")
            return
        }

        val offerToken = details.subscriptionOfferDetails?.firstOrNull()?.offerToken ?: run {
            promise.reject("NO_OFFER", "No offer available for $productId")
            return
        }

        val productDetailsParamsList = listOf(
            BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(details)
                .setOfferToken(offerToken)
                .build()
        )

        val params = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(productDetailsParamsList)
            .build()

        val result = client.launchBillingFlow(activity, params)
        if (result.responseCode == BillingClient.BillingResponseCode.OK) {
            promise.resolve(true)
        } else {
            promise.reject("LAUNCH_ERROR", result.debugMessage)
        }
    }

    @ReactMethod
    fun acknowledgePurchase(purchaseToken: String, promise: Promise) {
        val client = billingClient ?: run {
            promise.reject("NOT_INITIALIZED", "Call initBilling() first")
            return
        }

        val params = AcknowledgePurchaseParams.newBuilder()
            .setPurchaseToken(purchaseToken)
            .build()

        client.acknowledgePurchase(params) { result ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                promise.resolve(true)
            } else {
                promise.reject("ACK_ERROR", result.debugMessage)
            }
        }
    }

    @ReactMethod
    fun queryActivePurchases(promise: Promise) {
        val client = billingClient ?: run { promise.resolve(Arguments.createArray()); return }

        val params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.SUBS)
            .build()

        client.queryPurchasesAsync(params) { _, purchases ->
            val result = Arguments.createArray()
            purchases.filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }
                .forEach { p ->
                    val item = Arguments.createMap().apply {
                        putString("purchase_token", p.purchaseToken)
                        putString("order_id", p.orderId ?: "")
                        putBoolean("is_acknowledged", p.isAcknowledged)
                        putBoolean("auto_renewing", p.isAutoRenewing)
                        val ids = Arguments.createArray()
                        p.products.forEach { ids.pushString(it) }
                        putArray("products", ids)
                    }
                    result.pushMap(item)
                }
            promise.resolve(result)
        }
    }

    private fun emitPurchaseEvent(purchase: Purchase) {
        val params = Arguments.createMap().apply {
            putString("purchase_token", purchase.purchaseToken)
            putString("order_id", purchase.orderId ?: "")
            putInt("purchase_state", purchase.purchaseState)
            putBoolean("is_acknowledged", purchase.isAcknowledged)
            val ids = Arguments.createArray()
            purchase.products.forEach { ids.pushString(it) }
            putArray("products", ids)
        }
        sendEvent("onPurchaseUpdated", params)
    }

    private fun sendEvent(eventName: String, data: Any?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, data)
    }

    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    override fun onCatalystInstanceDestroy() {
        billingClient?.endConnection()
    }
}
