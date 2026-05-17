package com.spamifyai

import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlinx.coroutines.*

/**
 * VoskModelModule — React Native bridge for VoskModelDownloader.
 *
 * Exposes:
 *   startDownload()  — starts OTA download, emits onVoskModelProgress events
 *   isReady()        — resolves true if model is already on disk
 *
 * Events emitted to JS (onVoskModelProgress):
 *   { state: 'downloading', pct: 0-99 }
 *   { state: 'extracting' }
 *   { state: 'ready' }
 *   { state: 'error', message: '...' }
 */
class VoskModelModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun getName() = "VoskModelModule"

    private fun emit(state: String, pct: Int? = null, message: String? = null) {
        val params = Arguments.createMap().apply {
            putString("state", state)
            pct?.let     { putInt("pct", it) }
            message?.let { putString("message", it) }
        }
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onVoskModelProgress", params)
    }

    @ReactMethod
    fun isReady(promise: Promise) {
        promise.resolve(VoskModelDownloader.isReady(reactApplicationContext))
    }

    @ReactMethod
    fun startDownload() {
        scope.launch {
            VoskModelDownloader.download(reactApplicationContext).collect { state ->
                when (state) {
                    is VoskModelDownloader.DownloadState.Downloading ->
                        emit("downloading", pct = state.pct)
                    is VoskModelDownloader.DownloadState.Extracting ->
                        emit("extracting")
                    is VoskModelDownloader.DownloadState.Ready ->
                        emit("ready")
                    is VoskModelDownloader.DownloadState.Error ->
                        emit("error", message = state.message)
                    else -> { /* Idle — no event needed */ }
                }
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
    }
}
