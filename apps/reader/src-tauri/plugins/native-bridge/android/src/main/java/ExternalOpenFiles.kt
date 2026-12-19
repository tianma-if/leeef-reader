package dev.leeef.native_bridge

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Log
import java.io.File
import java.io.InputStream
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

internal data class PendingExternalFile(
    val name: String,
    val token: String,
)

/**
 * Captures ebook files delivered to Android via ACTION_VIEW / ACTION_SEND /
 * ACTION_SEND_MULTIPLE, copies them into app-private cache off the main thread
 * while temporary FileProvider read grants are active, and queues them for the
 * WebView to consume via `take_opened_files` + `read_staged_import_file`.
 */
object ExternalOpenFiles {
    private const val TAG = "LeeefExternalOpen"
    private const val CACHE_DIR_NAME = "external-open"
    private const val STALE_CACHE_MS = 24L * 60L * 60L * 1000L
    private const val MAX_STAGED_FILES = 128

    private val SUPPORTED_EXTENSIONS = setOf(
        "epub",
        "txt",
        "mobi",
        "azw3",
        "azw",
        "fb2",
        "pdf",
    )

    private val MIME_TO_EXTENSION = mapOf(
        "application/epub+zip" to "epub",
        "application/epub" to "epub",
        "application/pdf" to "pdf",
        "application/x-mobipocket-ebook" to "mobi",
        "application/vnd.mobipocket-ebook" to "mobi",
        "application/vnd.amazon.ebook" to "azw3",
        "application/vnd.amazon.mobi8-ebook" to "azw3",
        "application/x-fictionbook+xml" to "fb2",
        "application/x-fictionbook" to "fb2",
        "application/fb2+xml" to "fb2",
        "text/fb2+xml" to "fb2",
        "text/plain" to "txt",
    )

    private val mainHandler: Handler by lazy { Handler(Looper.getMainLooper()) }
    private val stagingExecutor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "leeef-external-open").apply { isDaemon = true }
    }
    private val consumedIntentsLock = Any()
    private val consumedIntents = Collections.newSetFromMap(WeakHashMap<Intent, Boolean>())
    private val pendingQueue = ArrayDeque<PendingExternalFile>()
    private val stagedFiles = ConcurrentHashMap<String, File>()
    private val tokenSeq = AtomicLong(1L)
    private val cleanedCache = AtomicBoolean(false)

    @Volatile
    private var readyListener: (() -> Unit)? = null

    fun setReadyListener(listener: (() -> Unit)?) {
        readyListener = listener
    }

    fun handleIntent(context: Context, intent: Intent?) {
        if (intent == null) return
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return

        val action = intent.action ?: return
        if (
            action != Intent.ACTION_VIEW &&
            action != Intent.ACTION_SEND &&
            action != Intent.ACTION_SEND_MULTIPLE
        ) {
            return
        }

        synchronized(consumedIntentsLock) {
            if (!consumedIntents.add(intent)) return
        }

        val uris = extractReadableUris(intent)
        if (uris.isEmpty()) return

        val appContext = context.applicationContext
        val resolver = context.contentResolver
        val intentMimeType = intent.type

        stagingExecutor.execute {
            cleanupStaleCacheIfNeeded(appContext)
            var stagedCount = 0
            for (uri in uris) {
                val staged = stageUriToCache(appContext, resolver, uri, intentMimeType)
                if (staged != null) {
                    synchronized(pendingQueue) {
                        pendingQueue.addLast(staged)
                    }
                    stagedCount += 1
                }
            }
            if (stagedCount > 0) {
                notifyFilesReady()
            }
        }
    }

    internal fun takePendingFiles(callback: (List<PendingExternalFile>) -> Unit) {
        // Run on the same single-threaded FIFO executor as handleIntent() so a cold-start
        // call to take_opened_files always waits for any in-flight URI copy to finish.
        stagingExecutor.execute {
            val drained = synchronized(pendingQueue) {
                if (pendingQueue.isEmpty()) {
                    emptyList()
                } else {
                    val items = pendingQueue.toList()
                    pendingQueue.clear()
                    items
                }
            }
            callback(drained)
        }
    }

    internal fun takeStagedFile(token: String): File? = stagedFiles.remove(token)

    internal fun isSupportedBookFilename(name: String): Boolean {
        val ext = name.substringAfterLast('.', "").lowercase()
        return ext.isNotEmpty() && ext != name.lowercase() && ext in SUPPORTED_EXTENSIONS
    }

    internal fun extensionForMimeType(mimeType: String?): String? {
        val normalized = mimeType
            ?.substringBefore(';')
            ?.trim()
            ?.lowercase()
            ?.takeIf { it.isNotEmpty() }
            ?: return null
        return MIME_TO_EXTENSION[normalized]
    }

    internal fun sniffExtension(header: ByteArray, length: Int = header.size): String? {
        val size = minOf(length, header.size)
        if (size <= 0) return null

        // PDF: "%PDF-"
        if (
            size >= 5 &&
            header[0] == '%'.code.toByte() &&
            header[1] == 'P'.code.toByte() &&
            header[2] == 'D'.code.toByte() &&
            header[3] == 'F'.code.toByte() &&
            header[4] == '-'.code.toByte()
        ) {
            return "pdf"
        }

        // MOBI / AZW / AZW3 PalmDB header: "BOOKMOBI" at offset 60..68
        if (size >= 68) {
            val mobiMagic = String(header, 60, 8, Charsets.US_ASCII)
            if (mobiMagic == "BOOKMOBI") {
                return "mobi"
            }
        }

        // EPUB: ZIP local file header ("PK\x03\x04") containing "application/epub+zip"
        if (
            size >= 4 &&
            header[0] == 0x50.toByte() &&
            header[1] == 0x4B.toByte() &&
            header[2] == 0x03.toByte() &&
            header[3] == 0x04.toByte()
        ) {
            val prefix = String(header, 0, minOf(size, 256), Charsets.ISO_8859_1)
            if (prefix.contains("application/epub+zip")) {
                return "epub"
            }
        }

        // FictionBook XML: contains "<FictionBook" near the start
        val textPrefix = String(header, 0, minOf(size, 512), Charsets.UTF_8)
        if (textPrefix.contains("<FictionBook", ignoreCase = true)) {
            return "fb2"
        }

        return null
    }

    internal fun resolveBookFilename(
        displayName: String?,
        fallbackPathSegment: String?,
        resolvedMimeType: String?,
        intentMimeType: String?,
        sniffedExtension: String? = null,
    ): String? {
        val rawName = displayName?.trim()?.takeIf { it.isNotEmpty() }
            ?: fallbackPathSegment?.trim()?.takeIf { it.isNotEmpty() }
            ?: "book"
        val baseName = rawName
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .trim()
            .ifEmpty { "book" }

        if (isSupportedBookFilename(baseName)) {
            return baseName
        }

        val fallbackExt = extensionForMimeType(resolvedMimeType)
            ?: extensionForMimeType(intentMimeType)
            ?: sniffedExtension?.lowercase()?.takeIf { it in SUPPORTED_EXTENSIONS }
            ?: return null

        val stem = baseName.trimEnd('.')
        return "${stem.ifEmpty { "book" }}.$fallbackExt"
    }

    private fun extractReadableUris(intent: Intent): List<Uri> {
        val ordered = LinkedHashSet<Uri>()

        fun addIfReadable(uri: Uri?) {
            if (uri == null) return
            val scheme = uri.scheme?.lowercase()
            if (scheme == "content" || scheme == "file" || (scheme.isNullOrEmpty() && !uri.path.isNullOrBlank())) {
                ordered.add(uri)
            }
        }

        when (intent.action) {
            Intent.ACTION_VIEW -> {
                addIfReadable(intent.data)
            }
            Intent.ACTION_SEND -> {
                val streamUri = runCatching {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
                    }
                }.getOrNull()
                addIfReadable(streamUri)
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val streamUris = runCatching {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
                    }
                }.getOrNull()
                streamUris?.forEach { addIfReadable(it) }
            }
        }

        val clip = intent.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                addIfReadable(clip.getItemAt(index)?.uri)
            }
        }

        return ordered.toList()
    }

    private fun stageUriToCache(
        appContext: Context,
        resolver: android.content.ContentResolver,
        uri: Uri,
        intentMimeType: String?,
    ): PendingExternalFile? {
        val displayName = queryDisplayName(resolver, uri)
        val resolvedMimeType = runCatching { resolver.getType(uri) }.getOrNull()
        val cacheDir = File(appContext.cacheDir, CACHE_DIR_NAME).apply { mkdirs() }
        val token = "android-open-${System.currentTimeMillis()}-${tokenSeq.getAndIncrement()}"
        val destFile = File(cacheDir, token)

        val copiedHeader = ByteArray(512)
        var headerBytesRead = 0
        var totalBytesCopied = 0L

        try {
            val input = openUriStream(resolver, uri)
            if (input == null) {
                Log.w(TAG, "Unable to open input stream for external URI: $uri")
                return null
            }
            input.use { stream ->
                destFile.outputStream().use { out ->
                    val buffer = ByteArray(8192)
                    while (true) {
                        val read = stream.read(buffer)
                        if (read <= 0) break
                        if (headerBytesRead < copiedHeader.size) {
                            val toCopy = minOf(read, copiedHeader.size - headerBytesRead)
                            System.arraycopy(buffer, 0, copiedHeader, headerBytesRead, toCopy)
                            headerBytesRead += toCopy
                        }
                        out.write(buffer, 0, read)
                        totalBytesCopied += read
                    }
                }
            }
        } catch (error: Exception) {
            destFile.delete()
            Log.w(TAG, "Failed staging external URI $uri: ${error.message}")
            return null
        }

        if (totalBytesCopied <= 0L) {
            destFile.delete()
            Log.w(TAG, "Ignoring empty external file from URI: $uri")
            return null
        }

        val sniffedExt = sniffExtension(copiedHeader, headerBytesRead)
        val finalName = resolveBookFilename(
            displayName = displayName,
            fallbackPathSegment = uri.lastPathSegment,
            resolvedMimeType = resolvedMimeType,
            intentMimeType = intentMimeType,
            sniffedExtension = sniffedExt,
        )
        if (finalName == null) {
            destFile.delete()
            Log.w(
                TAG,
                "Ignoring unsupported external file (name=$displayName, mime=$resolvedMimeType/$intentMimeType, uri=$uri)",
            )
            return null
        }

        if (stagedFiles.size >= MAX_STAGED_FILES) {
            val iterator = stagedFiles.entries.iterator()
            if (iterator.hasNext()) {
                val oldest = iterator.next()
                oldest.value.delete()
                iterator.remove()
            }
        }
        stagedFiles[token] = destFile
        return PendingExternalFile(name = finalName, token = token)
    }

    private fun openUriStream(
        resolver: android.content.ContentResolver,
        uri: Uri,
    ): InputStream? {
        runCatching { resolver.openInputStream(uri) }.getOrNull()?.let { return it }
        if (uri.scheme.equals("file", ignoreCase = true) || uri.scheme.isNullOrEmpty()) {
            val path = uri.path
            if (!path.isNullOrBlank()) {
                val file = File(path)
                if (file.isFile && file.canRead()) {
                    return file.inputStream()
                }
            }
        }
        return null
    }

    private fun queryDisplayName(
        resolver: android.content.ContentResolver,
        uri: Uri,
    ): String? {
        if (uri.scheme.equals("file", ignoreCase = true)) {
            return uri.path?.let { File(it).name }?.takeIf { it.isNotBlank() }
        }
        return runCatching {
            resolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (index >= 0) cursor.getString(index)?.trim()?.takeIf { it.isNotEmpty() } else null
                } else {
                    null
                }
            }
        }.getOrNull()
    }

    private fun cleanupStaleCacheIfNeeded(appContext: Context) {
        if (!cleanedCache.compareAndSet(false, true)) return
        val cacheDir = File(appContext.cacheDir, CACHE_DIR_NAME)
        val cutoff = System.currentTimeMillis() - STALE_CACHE_MS
        cacheDir.listFiles()?.forEach { file ->
            if (file.isFile && file.lastModified() < cutoff) {
                file.delete()
            }
        }
    }

    private fun notifyFilesReady() {
        val listener = readyListener ?: return
        mainHandler.post { listener() }
    }
}
