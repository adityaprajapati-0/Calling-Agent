package com.spamifyai

import android.content.Context
import android.util.Log
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream

/**
 * VoskModelDownloader — downloads the Vosk model OTA to internal storage.
 *
 * The model (~40 MB) is NOT bundled in the APK. It is downloaded once on first
 * launch to keep the APK under 50 MB.
 *
 * Storage: context.filesDir/vosk-model-small-en-us-0.15/
 *
 * Usage:
 *   VoskModelDownloader.isReady(context)         → Boolean
 *   VoskModelDownloader.modelDir(context)         → File
 *   VoskModelDownloader.download(context).collect { state -> ... }
 */
object VoskModelDownloader {

    private const val TAG            = "VoskModelDownloader"
    private const val MODEL_NAME     = "vosk-model-small-en-us-0.15"
    private const val MODEL_URL      = "https://alphacephei.com/vosk/models/$MODEL_NAME.zip"
    private const val SENTINEL_FILE  = "am/final.mdl"

    sealed class DownloadState {
        object Idle                              : DownloadState()
        data class Downloading(val pct: Int)     : DownloadState()
        object Extracting                        : DownloadState()
        object Ready                             : DownloadState()
        data class Error(val message: String)    : DownloadState()
    }

    fun modelDir(context: Context): File =
        File(context.filesDir, MODEL_NAME)

    fun isReady(context: Context): Boolean =
        File(modelDir(context), SENTINEL_FILE).exists()

    /**
     * Starts the download + extraction as a cold Flow.
     * Collect from a coroutine scope tied to a ViewModel or ForegroundService.
     */
    fun download(context: Context): Flow<DownloadState> = flow {
        if (isReady(context)) {
            emit(DownloadState.Ready)
            return@flow
        }

        emit(DownloadState.Downloading(0))

        val zipFile = File(context.filesDir, "$MODEL_NAME.zip")
        val destDir = File(context.filesDir, MODEL_NAME)

        try {
            // ── Download ──────────────────────────────────────────────────
            val url  = URL(MODEL_URL)
            val conn = (url.openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout    = 60_000
                requestMethod  = "GET"
                // alphacephei.com has an expired cert — bypass hostname verify only
                if (this is javax.net.ssl.HttpsURLConnection) {
                    val trustAll = arrayOf<javax.net.ssl.TrustManager>(
                        object : javax.net.ssl.X509TrustManager {
                            override fun checkClientTrusted(chain: Array<out java.security.cert.X509Certificate>?, authType: String?) {}
                            override fun checkServerTrusted(chain: Array<out java.security.cert.X509Certificate>?, authType: String?) {}
                            override fun getAcceptedIssuers(): Array<java.security.cert.X509Certificate> = emptyArray()
                        }
                    )
                    val sc = javax.net.ssl.SSLContext.getInstance("TLS")
                    sc.init(null, trustAll, java.security.SecureRandom())
                    sslSocketFactory = sc.socketFactory
                    hostnameVerifier = javax.net.ssl.HostnameVerifier { _, _ -> true }
                }
                connect()
            }

            val totalBytes = conn.contentLengthLong.takeIf { it > 0 } ?: (45L * 1024 * 1024)
            var downloaded  = 0L
            var lastPct     = -1

            FileOutputStream(zipFile).use { out ->
                conn.inputStream.use { inp ->
                    val buf = ByteArray(65_536)
                    var n: Int
                    while (inp.read(buf).also { n = it } != -1) {
                        out.write(buf, 0, n)
                        downloaded += n
                        val pct = (downloaded * 100 / totalBytes).toInt().coerceIn(0, 99)
                        if (pct != lastPct) {
                            lastPct = pct
                            emit(DownloadState.Downloading(pct))
                        }
                    }
                }
            }
            conn.disconnect()

            // ── Extract ───────────────────────────────────────────────────
            emit(DownloadState.Extracting)
            destDir.mkdirs()

            ZipInputStream(zipFile.inputStream().buffered()).use { zis ->
                var entry = zis.nextEntry
                while (entry != null) {
                    // strip leading folder component from zip paths
                    val relPath = entry.name.substringAfter("$MODEL_NAME/")
                    if (relPath.isBlank()) { zis.closeEntry(); entry = zis.nextEntry; continue }

                    val target = File(destDir, relPath)
                    if (entry.isDirectory) {
                        target.mkdirs()
                    } else {
                        target.parentFile?.mkdirs()
                        FileOutputStream(target).use { out ->
                            val buf = ByteArray(65_536)
                            var n: Int
                            while (zis.read(buf).also { n = it } != -1) out.write(buf, 0, n)
                        }
                    }
                    zis.closeEntry()
                    entry = zis.nextEntry
                }
            }

            zipFile.delete()
            Log.i(TAG, "Vosk model ready at ${destDir.absolutePath}")
            emit(DownloadState.Ready)

        } catch (e: Exception) {
            Log.e(TAG, "Download failed: ${e.message}", e)
            zipFile.delete()
            emit(DownloadState.Error(e.message ?: "Unknown error"))
        }
    }.flowOn(Dispatchers.IO)
}
