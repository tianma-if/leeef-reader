package dev.leeef.native_bridge

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Streams a picked Android ContentResolver URI into an app-private cache file
 * using a small fixed buffer so large ebooks (e.g. 50+ MB PDFs) can be imported
 * directly from disk by Rust without allocating whole-file byte[] or Base64
 * strings on the Android JVM heap.
 */
internal object StagedImportFiles {
    private const val CACHE_DIR_NAME = "staged-imports"
    private const val STALE_CACHE_MS = 24L * 60L * 60L * 1000L
    private const val BUFFER_BYTES = 64 * 1024

    private val seq = AtomicLong(1L)
    private val cleaned = AtomicBoolean(false)

    fun copyUriToCache(appContext: Context, resolver: ContentResolver, uri: Uri): File {
        cleanupStaleCacheIfNeeded(appContext)
        val cacheDir = File(appContext.cacheDir, CACHE_DIR_NAME).apply { mkdirs() }
        val fileName = "import-${System.currentTimeMillis()}-${seq.getAndIncrement()}.tmp"
        val destFile = File(cacheDir, fileName)
        try {
            val stream = resolver.openInputStream(uri)
                ?: throw IllegalStateException("无法读取导入文件")
            stream.use { input ->
                destFile.outputStream().use { output ->
                    val buffer = ByteArray(BUFFER_BYTES)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                    }
                }
            }
            return destFile
        } catch (error: Throwable) {
            destFile.delete()
            throw error
        }
    }

    private fun cleanupStaleCacheIfNeeded(appContext: Context) {
        if (!cleaned.compareAndSet(false, true)) return
        val cacheDir = File(appContext.cacheDir, CACHE_DIR_NAME)
        val cutoff = System.currentTimeMillis() - STALE_CACHE_MS
        cacheDir.listFiles()?.forEach { file ->
            if (file.isFile && file.lastModified() < cutoff) {
                file.delete()
            }
        }
    }
}
