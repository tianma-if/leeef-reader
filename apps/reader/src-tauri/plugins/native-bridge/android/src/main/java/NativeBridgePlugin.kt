package dev.leeef.native_bridge

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.view.Gravity
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.PathInterpolator
import android.webkit.WebView
import android.graphics.drawable.GradientDrawable
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.activity.result.ActivityResult
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import com.google.zxing.client.android.Intents
import java.io.ByteArrayOutputStream
import java.net.Inet4Address
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

@InvokeArg
class CaptureWebviewRegionArgs {
    var x: Double = 0.0
    var y: Double = 0.0
    var width: Double = 0.0
    var height: Double = 0.0
    var cover: Boolean = false
    var prepare: Boolean = false
}

@InvokeArg
class CoverProgressArgs {
    var progress: Double = 0.0
    var forward: Boolean = true
    var duration: Long = 0
    var fromProgress: Double? = null
    var controlX1: Double? = null
    var controlY1: Double? = null
    var controlX2: Double? = null
    var controlY2: Double? = null
}

@InvokeArg
class SaveTextFileArgs {
    var filename: String = "书摘.txt"
    var content: String = ""
}

@InvokeArg
class SaveStagedFileArgs {
    var sourcePath: String = ""
    var filename: String = "library.leeef-backup"
}

@InvokeArg
class SetSystemBarsArgs {
    var background: String = "#fbf8f1"
    var dark: Boolean = false
}

@InvokeArg
class SetScreenBrightnessArgs {
    var brightness: Double? = null
}

@InvokeArg
class SetVolumeKeyPagingArgs {
    var enabled: Boolean = false
}

@InvokeArg
class LookupExternalDictionaryArgs {
    var word: String = ""
    var mode: String? = null
    var urlTemplate: String? = null
}

@InvokeArg
class ReadStagedFileArgs {
    var token: String = ""
}

@InvokeArg
class TtsSpeakArgs {
    var utteranceId: String = ""
    var text: String = ""
    var lang: String? = null
    var voiceId: String? = null
    var rate: Double = 1.0
    var queue: Boolean = false
    var title: String? = null
    var subtitle: String? = null
    var author: String? = null
}

@InvokeArg
class TtsMetadataArgs {
    var title: String? = null
    var subtitle: String? = null
    var author: String? = null
    var playing: Boolean? = null
    var rate: Double? = null
}

/**
 * Window PixelCopy for the captured slide pipeline.
 *
 * Adapted from Readest's native-bridge (AGPL-3.0): JPEG, cap at 2x CSS
 * pixels, encode off the UI thread. PNG at 3x was ~1.5s on Xiaomi.
 */
@TauriPlugin
class NativeBridgePlugin(private val activity: Activity) : Plugin(activity) {
    private var webViewRef: WebView? = null
    private var coverContainer: FrameLayout? = null
    private var coverSheet: FrameLayout? = null
    private var coverImage: ImageView? = null
    private var coverShadow: View? = null
    private var coverShadowForward: Boolean? = null
    private var coverBitmap: Bitmap? = null
    private var preparedBitmap: Bitmap? = null
    private var preparedRect: Rect? = null
    private var coverWidth = 0
    private var pendingTextExport: String? = null
    private var pendingStagedExportPath: String? = null
    private val stagedImportUris = ConcurrentHashMap<String, Uri>()
    private val stagedImportSeq = AtomicLong(1L)
    private val appUpdateManager: AppUpdateManager by lazy {
        AppUpdateManagerFactory.create(activity)
    }
    private val ttsController: NativeTtsController by lazy {
        NativeTtsController(activity) { payload ->
            trigger("ttsEvent", payload)
        }
    }
    @Volatile private var updateInstallStatus = InstallStatus.UNKNOWN
    @Volatile private var updateBytesDownloaded = 0L
    @Volatile private var updateTotalBytes = 0L
    private val updateListener = InstallStateUpdatedListener { state ->
        updateInstallStatus = state.installStatus()
        updateBytesDownloaded = state.bytesDownloaded()
        updateTotalBytes = state.totalBytesToDownload()
    }

    override fun load(webView: WebView) {
        webViewRef = webView
        appUpdateManager.registerListener(updateListener)
        ExternalOpenFiles.setReadyListener {
            trigger("externalFilesOpened", JSObject())
        }
        ExternalOpenFiles.handleIntent(activity, activity.intent)
        VolumeKeyPaging.setEnabled(false)
        VolumeKeyPaging.clearPressedKeys()
        VolumeKeyPaging.setListener { key ->
            trigger("volumeKey", JSObject().put("key", key))
        }
        super.load(webView)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        ExternalOpenFiles.handleIntent(activity, intent)
    }

    @Command
    fun take_opened_files(invoke: Invoke) {
        ExternalOpenFiles.takePendingFiles { pending ->
            val files = JSArray()
            for (item in pending) {
                files.put(
                    JSObject()
                        .put("name", item.name)
                        .put("token", item.token),
                )
            }
            invoke.resolve(JSObject().put("files", files))
        }
    }

    @Command
    @Suppress("DEPRECATION")
    fun pairing_networks(invoke: Invoke) {
        val connectivity = activity.getSystemService(ConnectivityManager::class.java)
        val vpnActive = connectivity.getNetworkCapabilities(connectivity.activeNetwork)
            ?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
        val links = JSArray()
        for (network in connectivity.allNetworks) {
            val capabilities = connectivity.getNetworkCapabilities(network) ?: continue
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
            if (!capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
            ) continue
            val properties = connectivity.getLinkProperties(network) ?: continue
            for (link in properties.linkAddresses) {
                val address = link.address as? Inet4Address ?: continue
                links.put(
                    JSObject()
                        .put("handle", network.networkHandle)
                        .put("address", address.hostAddress)
                        .put("prefixLength", link.prefixLength),
                )
            }
        }
        invoke.resolve(JSObject().put("links", links).put("vpnActive", vpnActive))
    }

    @Command
    fun scan_pairing_qr(invoke: Invoke) {
        val options = buildPairingQrScanOptions()
        startActivityForResult(invoke, options.createScanIntent(activity), "onPairingQr")
    }

    @ActivityCallback
    private fun onPairingQr(invoke: Invoke, result: ActivityResult) {
        val data = result.data
        if (data?.getBooleanExtra(Intents.Scan.MISSING_CAMERA_PERMISSION, false) == true) {
            invoke.reject("请在系统设置中允许 Leeef 使用相机，或选择导入配置文件。")
            return
        }
        val text = if (result.resultCode == Activity.RESULT_OK) data?.getStringExtra(Intents.Scan.RESULT) else null
        invoke.resolve(JSObject().put("text", text))
    }

    @Command
    fun check_mobile_update(invoke: Invoke) {
        appUpdateManager.appUpdateInfo
            .addOnSuccessListener { info -> invoke.resolve(updatePayload(info)) }
            .addOnFailureListener { error ->
                Log.i(UPDATE_TAG, "Google Play update check unavailable", error)
                invoke.resolve(baseUpdatePayload("unavailable"))
            }
    }

    @Command
    fun start_mobile_update(invoke: Invoke) {
        appUpdateManager.appUpdateInfo
            .addOnSuccessListener { info ->
                if (
                    info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE ||
                    !info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
                ) {
                    invoke.resolve(updatePayload(info))
                    return@addOnSuccessListener
                }
                try {
                    val started = appUpdateManager.startUpdateFlowForResult(
                        info,
                        activity,
                        AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(),
                        UPDATE_REQUEST_CODE,
                    )
                    invoke.resolve(
                        updatePayload(info).put(
                            "state",
                            if (started) "awaitingConsent" else "available",
                        ),
                    )
                } catch (error: Exception) {
                    invoke.reject("无法启动 Google Play 更新：${error.message}")
                }
            }
            .addOnFailureListener { error ->
                invoke.reject("无法检查 Google Play 更新：${error.message}")
            }
    }

    @Command
    fun complete_mobile_update(invoke: Invoke) {
        appUpdateManager.completeUpdate()
            .addOnSuccessListener { invoke.resolve() }
            .addOnFailureListener { error ->
                invoke.reject("无法完成 Google Play 更新：${error.message}")
            }
    }

    @Command
    fun open_mobile_store(invoke: Invoke) {
        val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${activity.packageName}"))
        val web = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("https://play.google.com/store/apps/details?id=${activity.packageName}"),
        )
        try {
            activity.startActivity(market)
        } catch (_: Exception) {
            activity.startActivity(web)
        }
        invoke.resolve()
    }

    @Command
    fun set_system_bars(invoke: Invoke) {
        val args = invoke.parseArgs(SetSystemBarsArgs::class.java)
        activity.runOnUiThread {
            try {
                val window = activity.window
                val parsedColor = Color.parseColor(args.background)
                window.decorView.setBackgroundColor(parsedColor)
                webViewRef?.setBackgroundColor(parsedColor)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    @Suppress("DEPRECATION")
                    window.isStatusBarContrastEnforced = false
                    window.isNavigationBarContrastEnforced = false
                }
                @Suppress("DEPRECATION")
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
                    window.statusBarColor = Color.TRANSPARENT
                    window.navigationBarColor = parsedColor
                }
                val controller = WindowInsetsControllerCompat(window, window.decorView)
                controller.isAppearanceLightStatusBars = !args.dark
                controller.isAppearanceLightNavigationBars = !args.dark
                invoke.resolve()
            } catch (error: Exception) {
                invoke.reject("无法更新系统栏样式：${error.message}")
            }
        }
    }

    private fun readSystemBrightness(): Double {
        val resolver = activity.contentResolver
        try {
            val rawFloat = Settings.System.getFloat(resolver, "screen_brightness_float")
            if (rawFloat.isFinite() && rawFloat in 0f..1f) {
                return rawFloat.toDouble().coerceIn(0.01, 1.0)
            }
        } catch (_: Exception) {
            // Fall back to integer SCREEN_BRIGHTNESS on older Android builds or restricted ROMs.
        }
        return try {
            val raw = Settings.System.getInt(resolver, Settings.System.SCREEN_BRIGHTNESS, 128)
            val maxId = activity.resources.getIdentifier(
                "config_screenBrightnessSettingMaximum",
                "integer",
                "android",
            )
            val configuredMax = if (maxId != 0) activity.resources.getInteger(maxId) else 255
            val max = when {
                configuredMax > 0 && raw <= configuredMax -> configuredMax
                raw > 255 -> 4095
                else -> 255
            }
            (raw.toDouble() / max.toDouble()).coerceIn(0.01, 1.0)
        } catch (_: Exception) {
            0.5
        }
    }

    @Command
    fun get_screen_brightness(invoke: Invoke) {
        activity.runOnUiThread {
            val windowBrightness = activity.window.attributes.screenBrightness
            val effective = if (windowBrightness >= 0f) {
                windowBrightness.toDouble().coerceIn(0.01, 1.0)
            } else {
                readSystemBrightness()
            }
            val ret = JSObject()
            ret.put("brightness", effective)
            ret.put("supported", true)
            invoke.resolve(ret)
        }
    }

    @Command
    fun set_screen_brightness(invoke: Invoke) {
        val args = invoke.parseArgs(SetScreenBrightnessArgs::class.java)
        activity.runOnUiThread {
            try {
                val window = activity.window
                val params = window.attributes
                val target = args.brightness
                params.screenBrightness = if (target == null || !target.isFinite() || target < 0.0) {
                    WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                } else {
                    target.toFloat().coerceIn(0.01f, 1.0f)
                }
                window.attributes = params
                invoke.resolve()
            } catch (error: Exception) {
                invoke.reject("无法调节屏幕亮度：${error.message}")
            }
        }
    }

    private fun updatePayload(info: AppUpdateInfo): JSObject {
        val installStatus = when {
            info.installStatus() != InstallStatus.UNKNOWN -> info.installStatus()
            updateInstallStatus != InstallStatus.UNKNOWN -> updateInstallStatus
            else -> InstallStatus.UNKNOWN
        }
        val state = when (installStatus) {
            InstallStatus.PENDING -> "pending"
            InstallStatus.DOWNLOADING -> "downloading"
            InstallStatus.DOWNLOADED -> "downloaded"
            InstallStatus.INSTALLING -> "installing"
            InstallStatus.FAILED -> "failed"
            InstallStatus.CANCELED -> "canceled"
            else -> when (info.updateAvailability()) {
                UpdateAvailability.UPDATE_AVAILABLE ->
                    if (info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) "available" else "unavailable"
                UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS -> "downloading"
                else -> "idle"
            }
        }
        return baseUpdatePayload(state)
    }

    private fun baseUpdatePayload(state: String): JSObject {
        val version = try {
            activity.packageManager.getPackageInfo(activity.packageName, 0).versionName
        } catch (_: Exception) {
            null
        }
        return JSObject()
            .put("platform", "android")
            .put("state", state)
            .put("currentVersion", version)
            .put("availableVersion", null)
            .put(
                "bytesDownloaded",
                if (updateBytesDownloaded > 0L) updateBytesDownloaded else null,
            )
            .put("totalBytes", if (updateTotalBytes > 0L) updateTotalBytes else null)
    }

    private fun stageImportUri(uri: Uri): String {
        if (stagedImportUris.size >= 4096) {
            stagedImportUris.clear()
        }
        val token = "android-import-${System.currentTimeMillis()}-${stagedImportSeq.getAndIncrement()}"
        stagedImportUris[token] = uri
        return token
    }

    @Command
    fun resolve_staged_import_file(invoke: Invoke) {
        val args = invoke.parseArgs(ReadStagedFileArgs::class.java)
        val stagedFile = ExternalOpenFiles.takeStagedFile(args.token)
        if (stagedFile != null) {
            invoke.resolve(
                JSObject()
                    .put("path", stagedFile.absolutePath)
                    .put("deleteAfterImport", true),
            )
            return
        }
        val uri = stagedImportUris[args.token]
        if (uri == null) {
            invoke.reject("导入文件已失效，请重新选择")
            return
        }
        val appContext = activity.applicationContext
        val resolver = activity.contentResolver
        Thread {
            try {
                val destFile = StagedImportFiles.copyUriToCache(appContext, resolver, uri)
                invoke.resolve(
                    JSObject()
                        .put("path", destFile.absolutePath)
                        .put("deleteAfterImport", true),
                )
            } catch (error: Throwable) {
                invoke.reject("读取导入文件失败：${error.message ?: error.javaClass.simpleName}")
            }
        }.start()
    }

    @Command
    fun read_staged_import_file(invoke: Invoke) {
        val args = invoke.parseArgs(ReadStagedFileArgs::class.java)
        val stagedFile = ExternalOpenFiles.takeStagedFile(args.token)
        if (stagedFile != null) {
            Thread {
                try {
                    val bytes = stagedFile.readBytes()
                    val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    invoke.resolve(JSObject().put("data", encoded))
                } catch (error: Throwable) {
                    invoke.reject("读取导入文件失败：${error.message ?: error.javaClass.simpleName}")
                } finally {
                    stagedFile.delete()
                }
            }.start()
            return
        }
        val uri = stagedImportUris[args.token]
        if (uri == null) {
            invoke.reject("导入文件已失效，请重新选择")
            return
        }
        Thread {
            try {
                val stream = activity.contentResolver.openInputStream(uri)
                if (stream == null) {
                    invoke.reject("无法读取导入文件")
                    return@Thread
                }
                val bytes = stream.use { input -> input.readBytes() }
                val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
                invoke.resolve(JSObject().put("data", encoded))
            } catch (error: Throwable) {
                invoke.reject("读取导入文件失败：${error.message ?: error.javaClass.simpleName}")
            }
        }.start()
    }

    @Command
    fun pick_books(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(invoke, intent, "onPickBooks")
    }

    @Command
    fun pick_backup_file(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        startActivityForResult(invoke, intent, "onPickBackupFile")
    }

    @ActivityCallback
    private fun onPickBackupFile(invoke: Invoke, result: ActivityResult) {
        val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        if (uri == null) {
            invoke.resolve(JSObject().put("file", org.json.JSONObject.NULL))
            return
        }
        Thread {
            try {
                try {
                    activity.contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION,
                    )
                } catch (_: SecurityException) {
                    // Some providers only grant a one-shot read.
                }
                val name = queryDisplayName(uri)
                val token = stageImportUri(uri)
                invoke.resolve(
                    JSObject().put(
                        "file",
                        JSObject()
                            .put("name", name)
                            .put("token", token),
                    ),
                )
            } catch (error: Exception) {
                invoke.reject("读取所选备份文件失败：${error.message}")
            }
        }.start()
    }

    @ActivityCallback
    private fun onPickBooks(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.resolve(JSObject().put("files", JSArray()))
            return
        }
        val data = result.data
        val uris = mutableListOf<Uri>()
        val clip = data?.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                val uri = clip.getItemAt(index)?.uri
                if (uri != null) uris.add(uri)
            }
        }
        val single = data?.data
        if (uris.isEmpty() && single != null) {
            uris.add(single)
        }
        Thread {
            try {
                val files = JSArray()
                for (uri in uris) {
                    try {
                        activity.contentResolver.takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION,
                        )
                    } catch (_: SecurityException) {
                        // Some providers only grant a one-shot read.
                    }
                    val name = queryDisplayName(uri)
                    val token = stageImportUri(uri)
                    files.put(
                        JSObject()
                            .put("name", name)
                            .put("token", token),
                    )
                }
                invoke.resolve(JSObject().put("files", files))
            } catch (error: Exception) {
                invoke.reject("读取所选书籍失败：${error.message}")
            }
        }.start()
    }

    private fun queryDisplayName(uri: Uri): String {
        val cursor = activity.contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME),
            null,
            null,
            null,
        )
        cursor?.use {
            if (it.moveToFirst()) {
                val index = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) return it.getString(index)
            }
        }
        return uri.lastPathSegment ?: "book"
    }

    @Command
    fun pick_book_folder(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        startActivityForResult(invoke, intent, "onPickBookFolder")
    }

    @ActivityCallback
    private fun onPickBookFolder(invoke: Invoke, result: ActivityResult) {
        val treeUri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        if (treeUri == null) {
            invoke.resolve(JSObject().put("folderName", null).put("files", JSArray()))
            return
        }
        Thread {
            try {
                val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
                val rootDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId)
                val folderName = queryDocumentDisplayName(rootDocUri)
                    ?: treeDocId.substringAfterLast('/').substringAfterLast(':').ifBlank { null }
                val files = JSArray()
                collectDocumentTreeBooks(treeUri, treeDocId, emptyList(), 0, files)
                invoke.resolve(
                    JSObject()
                        .put("folderName", folderName)
                        .put("files", files),
                )
            } catch (error: Exception) {
                invoke.reject("读取目录失败：${error.message}")
            }
        }.start()
    }

    private fun collectDocumentTreeBooks(
        treeUri: Uri,
        parentDocId: String,
        relativePath: List<String>,
        depth: Int,
        out: JSArray,
    ) {
        if (depth > 16) return
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
        )
        val cursor = activity.contentResolver.query(childrenUri, projection, null, null, null) ?: return
        val dirs = mutableListOf<Pair<String, String>>()
        val books = mutableListOf<Pair<String, String>>()
        cursor.use {
            val idIdx = it.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
            val nameIdx = it.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
            val mimeIdx = it.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
            while (it.moveToNext()) {
                val docId = if (idIdx >= 0) it.getString(idIdx) else null
                val name = if (nameIdx >= 0) it.getString(nameIdx) else null
                val mime = if (mimeIdx >= 0) it.getString(mimeIdx) else null
                if (docId.isNullOrBlank() || name.isNullOrBlank() || name.startsWith(".")) continue
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                    val trimmed = name.trim()
                    if (trimmed.isNotEmpty()) dirs.add(docId to trimmed)
                } else if (isSupportedBookFilename(name)) {
                    books.add(docId to name)
                }
            }
        }
        books.sortBy { it.second.lowercase() }
        for ((docId, name) in books) {
            val fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
            val token = stageImportUri(fileUri)
            val item = JSObject()
                .put("name", name)
                .put("token", token)
            if (relativePath.isNotEmpty()) {
                val relArray = JSArray()
                for (segment in relativePath) relArray.put(segment)
                item.put("relativePath", relArray)
            }
            out.put(item)
        }
        dirs.sortBy { it.second.lowercase() }
        for ((docId, dirName) in dirs) {
            collectDocumentTreeBooks(treeUri, docId, relativePath + dirName, depth + 1, out)
        }
    }

    private fun queryDocumentDisplayName(uri: Uri): String? {
        val cursor = activity.contentResolver.query(
            uri,
            arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
            null,
            null,
            null,
        )
        cursor?.use {
            if (it.moveToFirst()) {
                val index = it.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                if (index >= 0) {
                    val value = it.getString(index)?.trim()
                    if (!value.isNullOrEmpty()) return value
                }
            }
        }
        return null
    }

    private fun isSupportedBookFilename(name: String): Boolean =
        ExternalOpenFiles.isSupportedBookFilename(name)

    @Command
    fun save_text_file(invoke: Invoke) {
        val args = invoke.parseArgs(SaveTextFileArgs::class.java)
        pendingTextExport = args.content
        val mimeType = if (args.filename.endsWith(".md", ignoreCase = true)) {
            "text/markdown"
        } else {
            "text/plain"
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            putExtra(Intent.EXTRA_TITLE, args.filename)
        }
        startActivityForResult(invoke, intent, "onSaveTextFile")
    }

    @ActivityCallback
    private fun onSaveTextFile(invoke: Invoke, result: ActivityResult) {
        val content = pendingTextExport
        pendingTextExport = null
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || content == null) {
            invoke.resolve(JSObject().put("saved", false))
            return
        }
        try {
            activity.contentResolver.openOutputStream(uri, "wt")?.use { output ->
                output.write(content.toByteArray(Charsets.UTF_8))
            } ?: throw IllegalStateException("Unable to open destination")
            invoke.resolve(JSObject().put("saved", true))
        } catch (error: Exception) {
            invoke.reject("无法保存导出文件：${error.message}")
        }
    }

    @Command
    fun save_staged_file(invoke: Invoke) {
        val args = invoke.parseArgs(SaveStagedFileArgs::class.java)
        pendingStagedExportPath = args.sourcePath
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_TITLE, args.filename)
        }
        startActivityForResult(invoke, intent, "onSaveStagedFile")
    }

    @ActivityCallback
    private fun onSaveStagedFile(invoke: Invoke, result: ActivityResult) {
        val sourcePath = pendingStagedExportPath
        pendingStagedExportPath = null
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || sourcePath == null) {
            if (sourcePath != null) {
                runCatching { java.io.File(sourcePath).delete() }
            }
            invoke.resolve(JSObject().put("saved", false))
            return
        }
        Thread {
            try {
                val sourceFile = java.io.File(sourcePath)
                sourceFile.inputStream().use { input ->
                    val output = activity.contentResolver.openOutputStream(uri, "wt")
                        ?: throw IllegalStateException("Unable to open destination")
                    output.use { stream ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            stream.write(buffer, 0, read)
                        }
                        stream.flush()
                    }
                }
                invoke.resolve(JSObject().put("saved", true))
            } catch (error: Exception) {
                invoke.reject("无法保存导出文件：${error.message}")
            } finally {
                runCatching { java.io.File(sourcePath).delete() }
            }
        }.start()
    }

    @Command
    fun capture_webview_region(invoke: Invoke) {
        val args = invoke.parseArgs(CaptureWebviewRegionArgs::class.java)
        val webView = webViewRef
        val window = activity.window
        if (webView == null || window == null) {
            invoke.reject("WebView not available")
            return
        }
        activity.runOnUiThread {
            val density = webView.resources.displayMetrics.density
            val location = IntArray(2)
            webView.getLocationInWindow(location)
            val decor = window.decorView
            val layout = WebviewCaptureGeometry.resolve(
                webViewLeft = location[0],
                webViewTop = location[1],
                cssX = args.x,
                cssY = args.y,
                cssWidth = args.width,
                cssHeight = args.height,
                density = density,
                decorWidth = decor.width,
                decorHeight = decor.height,
                cover = args.cover,
            )
            if (layout == null) {
                invoke.reject("Empty capture region")
                return@runOnUiThread
            }
            val windowRect = Rect(
                layout.windowRect.left,
                layout.windowRect.top,
                layout.windowRect.right,
                layout.windowRect.bottom,
            )
            val destWidth = layout.destWidth
            val destHeight = layout.destHeight
            if (args.cover && !args.prepare) {
                val warm = takePreparedBitmap(windowRect)
                if (warm != null) {
                    showCover(warm, windowRect)
                    invoke.resolve(JSObject().put("data", ""))
                    return@runOnUiThread
                }
            }
            copyPixels(webView, window, windowRect, destWidth, destHeight) { bitmap ->
                if (bitmap == null) {
                    invoke.reject("PixelCopy failed")
                    return@copyPixels
                }
                if (args.cover) {
                    if (args.prepare) {
                        storePreparedBitmap(bitmap, windowRect)
                    } else {
                        clearPreparedBitmap()
                        showCover(bitmap, windowRect)
                    }
                    // The native cover already owns the pixels. Avoid JPEG, base64
                    // and a large round trip through Rust/JS on every page turn.
                    invoke.resolve(JSObject().put("data", ""))
                    return@copyPixels
                }
                Thread {
                    val out = ByteArrayOutputStream()
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
                    val data = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    bitmap.recycle()
                    invoke.resolve(JSObject().put("data", data))
                }.start()
            }
        }
    }

    @Command
    fun set_cover_progress(invoke: Invoke) {
        val args = invoke.parseArgs(CoverProgressArgs::class.java)
        activity.runOnUiThread {
            val sheet = coverSheet
            if (sheet == null || coverContainer?.visibility != View.VISIBLE) {
                invoke.resolve()
                return@runOnUiThread
            }
            val snapToPixel = args.duration <= 0
            val shift = WebviewCaptureGeometry.coverTranslationX(
                width = coverWidth,
                progress = args.progress,
                forward = args.forward,
                snapToPixel = snapToPixel,
            )
            updateCoverShadow(args.forward)
            sheet.animate().cancel()
            val from = args.fromProgress
            if (from != null) {
                sheet.translationX = WebviewCaptureGeometry.coverTranslationX(
                    width = coverWidth,
                    progress = from,
                    forward = args.forward,
                    snapToPixel = true,
                )
            }
            if (args.duration <= 0) {
                sheet.translationX = shift
                invoke.resolve()
            } else {
                // Settle on the GPU render thread with velocity-matched cubic bezier,
                // reusing the hardware layer prepared in showCover().
                val cp = WebviewCaptureGeometry.resolveCubicControlPoints(
                    args.controlX1,
                    args.controlY1,
                    args.controlX2,
                    args.controlY2,
                )
                var finished = false
                val complete = {
                    if (!finished) {
                        finished = true
                        sheet.animate().setListener(null)
                        invoke.resolve()
                    }
                }
                sheet.animate().translationX(shift)
                    .setDuration(args.duration.coerceAtMost(450))
                    .setInterpolator(PathInterpolator(cp.x1, cp.y1, cp.x2, cp.y2))
                    .setListener(object : AnimatorListenerAdapter() {
                        override fun onAnimationEnd(animation: Animator) = complete()
                        override fun onAnimationCancel(animation: Animator) = complete()
                    }).start()
            }
        }
    }

    @Command
    fun uncover_webview(invoke: Invoke) {
        activity.runOnUiThread {
            removeCover()
            clearPreparedBitmap()
            invoke.resolve()
        }
    }

    @Command
    fun probe_webview_ready(invoke: Invoke) {
        val webView = webViewRef
        if (webView == null) {
            invoke.resolve(JSObject().put("ready", false))
            return
        }
        activity.runOnUiThread {
            val handler = Handler(Looper.getMainLooper())
            var resolved = false
            val timeout = Runnable {
                if (!resolved) {
                    resolved = true
                    invoke.resolve(JSObject().put("ready", false))
                }
            }
            handler.postDelayed(timeout, 800)
            // VisualStateCallback fires once the new DOM state is committed to the
            // compositor; a single postOnAnimation waits for the next vsync frame.
            webView.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    webView.postOnAnimation {
                        if (!resolved) {
                            resolved = true
                            handler.removeCallbacks(timeout)
                            invoke.resolve(JSObject().put("ready", true))
                        }
                    }
                }
            })
        }
    }

    private fun ensureCoverViews(): FrameLayout? {
        val existing = coverContainer
        if (existing != null && existing.parent != null) return existing
        val root = activity.window?.decorView as? ViewGroup ?: return null
        val density = activity.resources.displayMetrics.density
        val shadowWidth = (24f * density).toInt().coerceAtLeast(1)

        val container = FrameLayout(activity).apply {
            clipChildren = true
            clipToPadding = true
            isClickable = false
            isFocusable = false
            elevation = 128f
            visibility = View.GONE
        }
        val sheet = FrameLayout(activity).apply {
            clipChildren = false
            clipToPadding = false
            isClickable = false
            isFocusable = false
        }
        val image = ImageView(activity).apply {
            scaleType = ImageView.ScaleType.FIT_XY
            isClickable = false
            isFocusable = false
        }
        val shadow = View(activity).apply {
            isClickable = false
            isFocusable = false
        }
        sheet.addView(
            image,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )
        sheet.addView(
            shadow,
            FrameLayout.LayoutParams(shadowWidth, FrameLayout.LayoutParams.MATCH_PARENT),
        )
        container.addView(
            sheet,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )
        root.addView(container, FrameLayout.LayoutParams(0, 0))
        coverContainer = container
        coverSheet = sheet
        coverImage = image
        coverShadow = shadow
        coverShadowForward = null
        return container
    }

    private fun updateCoverShadow(forward: Boolean) {
        val shadow = coverShadow ?: return
        if (coverShadowForward == forward) return
        coverShadowForward = forward
        val width = coverWidth
        val shadowWidth = shadow.layoutParams?.width ?: 0
        shadow.background = GradientDrawable(
            if (forward) GradientDrawable.Orientation.LEFT_RIGHT else GradientDrawable.Orientation.RIGHT_LEFT,
            intArrayOf(Color.argb(84, 0, 0, 0), Color.TRANSPARENT),
        )
        shadow.translationX = if (forward) width.toFloat() else (-shadowWidth).toFloat()
    }

    private fun storePreparedBitmap(bitmap: Bitmap, rect: Rect) {
        if (preparedBitmap !== bitmap) {
            preparedBitmap?.recycle()
        }
        preparedBitmap = bitmap
        preparedRect = Rect(rect)
    }

    private fun takePreparedBitmap(rect: Rect): Bitmap? {
        val bitmap = preparedBitmap ?: return null
        val savedRect = preparedRect
        preparedBitmap = null
        preparedRect = null
        if (bitmap.isRecycled || savedRect == null || savedRect != rect) {
            if (!bitmap.isRecycled) bitmap.recycle()
            return null
        }
        return bitmap
    }

    private fun clearPreparedBitmap() {
        preparedBitmap?.let { if (!it.isRecycled) it.recycle() }
        preparedBitmap = null
        preparedRect = null
    }

    private fun showCover(bitmap: Bitmap, windowRect: Rect) {
        val container = ensureCoverViews() ?: return
        val sheet = coverSheet ?: return
        val image = coverImage ?: return
        sheet.animate().cancel()
        sheet.translationX = 0f
        val params = (container.layoutParams as? FrameLayout.LayoutParams)
            ?: FrameLayout.LayoutParams(windowRect.width(), windowRect.height())
        if (params.width != windowRect.width() || params.height != windowRect.height()
            || params.leftMargin != windowRect.left || params.topMargin != windowRect.top
        ) {
            params.width = windowRect.width()
            params.height = windowRect.height()
            params.leftMargin = windowRect.left
            params.topMargin = windowRect.top
            params.gravity = Gravity.TOP or Gravity.START
            container.layoutParams = params
        }
        val previous = coverBitmap
        coverBitmap = bitmap
        image.setImageBitmap(bitmap)
        if (previous != null && previous !== bitmap && !previous.isRecycled) {
            previous.recycle()
        }
        coverWidth = windowRect.width()
        coverShadowForward = null
        sheet.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        container.visibility = View.VISIBLE
        container.bringToFront()
    }

    private fun removeCover() {
        coverSheet?.animate()?.cancel()
        coverSheet?.setLayerType(View.LAYER_TYPE_NONE, null)
        coverSheet?.translationX = 0f
        coverImage?.setImageDrawable(null)
        coverContainer?.visibility = View.GONE
        coverBitmap?.let { if (!it.isRecycled) it.recycle() }
        coverBitmap = null
        coverShadowForward = null
        coverWidth = 0
    }

    private fun copyPixels(
        webView: WebView,
        window: android.view.Window,
        windowRect: Rect,
        destWidth: Int,
        destHeight: Int,
        done: (Bitmap?) -> Unit,
    ) {
        val handler = Handler(Looper.getMainLooper())
        val texture = findTextureView(webView)
        if (texture != null) {
            val full = texture.bitmap
            if (full != null) {
                val cropped = cropAndScale(full, texture, windowRect, destWidth, destHeight)
                if (cropped !== full && !full.isRecycled) full.recycle()
                if (cropped != null && !isMostlyFlat(cropped)) {
                    Log.i(CAPTURE_TAG, "texture-view ${cropped.width}x${cropped.height}")
                    done(cropped)
                    return
                }
                if (cropped != null && !cropped.isRecycled) cropped.recycle()
            }
        }
        val surfaceView = findSurfaceView(webView)
        if (surfaceView != null && surfaceView.holder.surface.isValid) {
            val src = rectOnView(surfaceView, windowRect)
            val bitmap = if (src.width() > 0 && src.height() > 0) {
                createCaptureBitmap(destWidth, destHeight)
            } else {
                null
            }
            if (bitmap != null) {
                try {
                    PixelCopy.request(surfaceView, src, bitmap, { result ->
                        if (result == PixelCopy.SUCCESS && !isMostlyFlat(bitmap)) {
                            Log.i(CAPTURE_TAG, "surface-view ${bitmap.width}x${bitmap.height}")
                            done(bitmap)
                        } else {
                            if (!bitmap.isRecycled) bitmap.recycle()
                            copyWindow(window, windowRect, destWidth, destHeight, handler, done)
                        }
                    }, handler)
                    return
                } catch (_: IllegalArgumentException) {
                    if (!bitmap.isRecycled) bitmap.recycle()
                    // Fall through to the window copy.
                }
            }
        }
        copyWindow(window, windowRect, destWidth, destHeight, handler, done)
    }

    private fun createCaptureBitmap(destWidth: Int, destHeight: Int): Bitmap? {
        val w = destWidth.coerceAtLeast(1)
        val h = destHeight.coerceAtLeast(1)
        return try {
            Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        } catch (_: OutOfMemoryError) {
            try {
                Bitmap.createBitmap((w / 2).coerceAtLeast(1), (h / 2).coerceAtLeast(1), Bitmap.Config.ARGB_8888)
            } catch (_: OutOfMemoryError) {
                null
            }
        }
    }

    private fun copyWindow(
        window: android.view.Window,
        windowRect: Rect,
        destWidth: Int,
        destHeight: Int,
        handler: Handler,
        done: (Bitmap?) -> Unit,
    ) {
        val decor = window.decorView
        val src = Rect(
            windowRect.left.coerceIn(0, (decor.width - 1).coerceAtLeast(0)),
            windowRect.top.coerceIn(0, (decor.height - 1).coerceAtLeast(0)),
            windowRect.right.coerceIn(1, decor.width.coerceAtLeast(1)),
            windowRect.bottom.coerceIn(1, decor.height.coerceAtLeast(1)),
        )
        if (src.width() <= 0 || src.height() <= 0) {
            done(null)
            return
        }
        val bitmap = createCaptureBitmap(destWidth, destHeight)
        if (bitmap == null) {
            done(null)
            return
        }
        try {
            PixelCopy.request(window, src, bitmap, { result ->
                if (result == PixelCopy.SUCCESS && !isMostlyFlat(bitmap)) {
                    Log.i(CAPTURE_TAG, "window ${bitmap.width}x${bitmap.height}")
                    done(bitmap)
                    return@request
                }
                val drawn = drawWebView(webViewRef, windowRect, destWidth, destHeight)
                if (drawn != null && !isMostlyFlat(drawn)) {
                    if (!bitmap.isRecycled) bitmap.recycle()
                    Log.i(CAPTURE_TAG, "webview-draw ${drawn.width}x${drawn.height}")
                    done(drawn)
                } else {
                    Log.w(CAPTURE_TAG, "flat capture result=$result")
                    if (result == PixelCopy.SUCCESS) {
                        if (drawn != null && !drawn.isRecycled) drawn.recycle()
                        done(bitmap)
                    } else {
                        if (!bitmap.isRecycled) bitmap.recycle()
                        done(drawn)
                    }
                }
            }, handler)
        } catch (e: IllegalArgumentException) {
            if (!bitmap.isRecycled) bitmap.recycle()
            val drawn = drawWebView(webViewRef, windowRect, destWidth, destHeight)
            done(drawn)
        }
    }

    private fun drawWebView(
        webView: WebView?,
        windowRect: Rect,
        destWidth: Int,
        destHeight: Int,
    ): Bitmap? {
        if (webView == null || webView.width <= 0 || webView.height <= 0) return null
        val location = IntArray(2)
        webView.getLocationInWindow(location)
        val bitmap = createCaptureBitmap(destWidth, destHeight) ?: return null
        val canvas = Canvas(bitmap)
        val scaleX = bitmap.width.toFloat() / windowRect.width().coerceAtLeast(1)
        val scaleY = bitmap.height.toFloat() / windowRect.height().coerceAtLeast(1)
        canvas.scale(scaleX, scaleY)
        canvas.translate(
            (location[0] - windowRect.left).toFloat(),
            (location[1] - windowRect.top).toFloat(),
        )
        webView.draw(canvas)
        return bitmap
    }

    private fun cropAndScale(
        full: Bitmap,
        view: View,
        windowRect: Rect,
        destWidth: Int,
        destHeight: Int,
    ): Bitmap? {
        val location = IntArray(2)
        view.getLocationInWindow(location)
        val left = (windowRect.left - location[0]).coerceIn(0, (full.width - 1).coerceAtLeast(0))
        val top = (windowRect.top - location[1]).coerceIn(0, (full.height - 1).coerceAtLeast(0))
        val width = windowRect.width().coerceAtMost(full.width - left).coerceAtLeast(1)
        val height = windowRect.height().coerceAtMost(full.height - top).coerceAtLeast(1)
        if (left + width > full.width || top + height > full.height) return null
        val cropped = Bitmap.createBitmap(full, left, top, width, height)
        if (width == destWidth && height == destHeight) {
            return cropped
        }
        val scaled = Bitmap.createScaledBitmap(cropped, destWidth, destHeight, true)
        if (scaled !== cropped && !cropped.isRecycled) cropped.recycle()
        return scaled
    }

    private fun rectOnView(view: View, windowRect: Rect): Rect {
        val location = IntArray(2)
        view.getLocationInWindow(location)
        return Rect(
            (windowRect.left - location[0]).coerceAtLeast(0),
            (windowRect.top - location[1]).coerceAtLeast(0),
            (windowRect.right - location[0]).coerceAtMost(view.width),
            (windowRect.bottom - location[1]).coerceAtMost(view.height),
        )
    }

    private fun isMostlyFlat(bitmap: Bitmap): Boolean {
        val stepX = (bitmap.width / 8).coerceAtLeast(1)
        val stepY = (bitmap.height / 8).coerceAtLeast(1)
        var minL = 255
        var maxL = 0
        var y = 0
        while (y < bitmap.height) {
            var x = 0
            while (x < bitmap.width) {
                val color = bitmap.getPixel(x, y)
                val luma = (Color.red(color) * 3 + Color.green(color) * 6 + Color.blue(color)) / 10
                if (luma < minL) minL = luma
                if (luma > maxL) maxL = luma
                x += stepX
            }
            y += stepY
        }
        return maxL - minL < 18
    }

    private fun findSurfaceView(view: View): SurfaceView? {
        if (view is SurfaceView) return view
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) {
                findSurfaceView(view.getChildAt(index))?.let { return it }
            }
        }
        return null
    }

    private fun findTextureView(view: View): TextureView? {
        if (view is TextureView) return view
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) {
                findTextureView(view.getChildAt(index))?.let { return it }
            }
        }
        return null
    }

    @Command
    fun device_info(invoke: Invoke) {
        val result = JSObject()
        val deviceName = readAndroidDeviceName()
        val model = readAndroidDeviceModel()
        val osVersion = Build.VERSION.RELEASE?.trim()?.takeIf { it.isNotEmpty() }
        if (deviceName != null) result.put("name", deviceName)
        if (model != null) result.put("model", model)
        if (osVersion != null) result.put("osVersion", osVersion)
        invoke.resolve(result)
    }

    @Command
    fun tts_list_voices(invoke: Invoke) {
        ttsController.listVoices { supported, voices ->
            val result = JSObject().apply {
                put("supported", supported)
                put("voices", voices)
            }
            invoke.resolve(result)
        }
    }

    @Command
    fun tts_speak(invoke: Invoke) {
        val args = invoke.parseArgs(TtsSpeakArgs::class.java)
        val params = TtsSpeakParams(
            utteranceId = args.utteranceId,
            text = args.text,
            lang = args.lang,
            voiceId = args.voiceId,
            rate = args.rate,
            queue = args.queue,
            title = args.title,
            subtitle = args.subtitle,
            author = args.author,
        )
        ttsController.speak(params) { result ->
            result.fold(
                onSuccess = { invoke.resolve() },
                onFailure = { err -> invoke.reject(err.message ?: "TTS speak failed") },
            )
        }
    }

    @Command
    fun tts_pause(invoke: Invoke) {
        ttsController.pause()
        invoke.resolve()
    }

    @Command
    fun tts_resume(invoke: Invoke) {
        ttsController.resume()
        invoke.resolve()
    }

    @Command
    fun tts_stop(invoke: Invoke) {
        ttsController.stop()
        invoke.resolve()
    }

    @Command
    fun tts_update_metadata(invoke: Invoke) {
        val args = invoke.parseArgs(TtsMetadataArgs::class.java)
        ttsController.updateMetadata(
            TtsMetadataParams(
                title = args.title,
                subtitle = args.subtitle,
                author = args.author,
                playing = args.playing,
                rate = args.rate,
            )
        )
        invoke.resolve()
    }

    @Command
    fun set_volume_key_paging(invoke: Invoke) {
        val args = invoke.parseArgs(SetVolumeKeyPagingArgs::class.java)
        VolumeKeyPaging.setEnabled(args.enabled)
        invoke.resolve()
    }

    @Command
    fun lookup_external_dictionary(invoke: Invoke) {
        val args = invoke.parseArgs(LookupExternalDictionaryArgs::class.java)
        val word = ExternalDictionaryLookup.normalizeWord(args.word)
        if (word == null) {
            invoke.reject("请选择要查询的词语")
            return
        }
        val mode = ExternalDictionaryLookup.parseMode(args.mode)
        val hasUrlTemplate = !args.urlTemplate.isNullOrBlank()
        if (mode == DictionaryLookupMode.URL) {
            val urlResult = ExternalDictionaryLookup.buildUrl(word, args.urlTemplate)
            val url = urlResult.getOrElse { error ->
                invoke.reject(error.message ?: "词典 URL 模板无效")
                return
            }
            if (launchDictionaryUrl(url)) {
                val payload = JSObject()
                payload.put("launched", true)
                payload.put("provider", DictionaryStrategy.URL.id)
                invoke.resolve(payload)
            } else {
                invoke.reject("未找到可打开该词典链接的应用")
            }
            return
        }

        val strategies = ExternalDictionaryLookup.resolveStrategies(mode, hasUrlTemplate)
        for (strategy in strategies) {
            val launched = when (strategy) {
                DictionaryStrategy.COLORDICT -> launchColorDictIntent(word)
                DictionaryStrategy.PROCESS_TEXT -> launchProcessTextIntent(word)
                DictionaryStrategy.URL -> {
                    val url = ExternalDictionaryLookup.buildUrl(word, args.urlTemplate).getOrNull()
                    url != null && launchDictionaryUrl(url)
                }
            }
            if (launched) {
                val payload = JSObject()
                payload.put("launched", true)
                payload.put("provider", strategy.id)
                invoke.resolve(payload)
                return
            }
        }

        invoke.reject("未找到可用的外部词典应用，请先安装支持查词的词典 App 或配置自定义词典 URL")
    }

    private fun canResolveIntent(intent: Intent): Boolean {
        return runCatching {
            activity.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
                .isNotEmpty()
        }.getOrDefault(false)
    }

    private fun launchColorDictIntent(word: String): Boolean {
        val intent = Intent(ExternalDictionaryLookup.COLORDICT_ACTION).apply {
            putExtra(ExternalDictionaryLookup.COLORDICT_EXTRA_QUERY, word)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (!canResolveIntent(intent)) return false
        return try {
            activity.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }

    private fun launchProcessTextIntent(word: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
        val intent = Intent(Intent.ACTION_PROCESS_TEXT).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_PROCESS_TEXT, word)
            putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (!canResolveIntent(intent)) return false
        return try {
            activity.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }

    private fun launchDictionaryUrl(url: String): Boolean {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            activity.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }

    private fun readAndroidDeviceName(): String? {
        val resolver = activity.contentResolver
        val candidates = listOfNotNull(
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
                    Settings.Global.getString(resolver, Settings.Global.DEVICE_NAME)
                } else {
                    null
                }
            }.getOrNull(),
            runCatching { Settings.Secure.getString(resolver, "bluetooth_name") }.getOrNull(),
        )
        return candidates
            .map { it.trim() }
            .firstOrNull { it.isNotEmpty() && !it.equals("localhost", ignoreCase = true) }
    }

    private fun readAndroidDeviceModel(): String? {
        val marketName = readSystemProperty("ro.product.marketname")
            ?: readSystemProperty("ro.config.marketing_name")
        if (marketName != null) return marketName
        val model = Build.MODEL?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val manufacturer = Build.MANUFACTURER?.trim()?.takeIf { it.isNotEmpty() }
        if (manufacturer == null || model.startsWith(manufacturer, ignoreCase = true)) {
            return model
        }
        val brand = if (manufacturer == manufacturer.lowercase()) {
            manufacturer.replaceFirstChar { it.uppercase() }
        } else {
            manufacturer
        }
        return "$brand $model"
    }

    private fun readSystemProperty(key: String): String? =
        runCatching {
            val clazz = Class.forName("android.os.SystemProperties")
            val getter = clazz.getMethod("get", String::class.java)
            (getter.invoke(null, key) as? String)?.trim()?.takeIf { it.isNotEmpty() }
        }.getOrNull()

    companion object {
        private const val CAPTURE_TAG = "LeeefCapture"
        private const val UPDATE_TAG = "LeeefUpdate"
        private const val UPDATE_REQUEST_CODE = 0x4C45
    }
}
