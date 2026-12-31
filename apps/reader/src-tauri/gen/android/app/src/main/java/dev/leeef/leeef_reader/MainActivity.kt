package dev.leeef.leeef_reader

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.leeef.native_bridge.ExternalOpenFiles
import dev.leeef.native_bridge.VolumeKeyPaging
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.abs

class MainActivity : TauriActivity() {
  @Volatile private var safeTopCss = 0f
  @Volatile private var safeBottomCss = 0f
  @Volatile private var keyboardBottomCss = 0f
  private var insetWebView: WebView? = null

  private val mainHandler = Handler(Looper.getMainLooper())
  private val snapshotExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "leeef-resume-snapshot").apply { isDaemon = true }
  }
  private val snapshotSeq = AtomicLong(0L)
  private var resumeGeneration = 0L
  private var resumeCoverView: ImageView? = null
  private var resumeSnapshotBitmap: Bitmap? = null
  private var resumeSnapshotWidth = 0
  private var resumeSnapshotHeight = 0
  private var snapshotCapturedThisPause = false
  private var wasStopped = false
  private var hasWindowFocusNow = false
  private var hasCompletedFocusedPaintSinceResume = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    ExternalOpenFiles.handleIntent(this, intent)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      @Suppress("DEPRECATION")
      window.isStatusBarContrastEnforced = false
      window.isNavigationBarContrastEnforced = false
    }
  }

  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    ExternalOpenFiles.handleIntent(this, intent)
    super.onNewIntent(intent)
  }

  override fun onUserLeaveHint() {
    captureResumeSnapshotIfNeeded()
    super.onUserLeaveHint()
  }

  override fun onPause() {
    // Capture before WryActivity.onPause() pauses WebView rendering.
    VolumeKeyPaging.clearPressedKeys()
    captureResumeSnapshotIfNeeded()
    super.onPause()
  }

  override fun onStop() {
    super.onStop()
    wasStopped = true
    hasCompletedFocusedPaintSinceResume = false
    showResumeCoverIfReady()
  }

  override fun onStart() {
    super.onStart()
    if (wasStopped) {
      showResumeCoverIfReady()
    }
  }

  override fun onResume() {
    snapshotCapturedThisPause = false
    super.onResume()
    insetWebView?.let { webView ->
      webView.onResume()
      webView.resumeTimers()
      refreshSafeArea(webView, forcePush = true)
      if (wasStopped) {
        wasStopped = false
        val generation = ++resumeGeneration
        armResumeCoverFailSafe(generation)
        scheduleWebViewResumeRepaint(webView, generation)
      } else {
        if (resumeCoverView?.visibility != View.VISIBLE) {
          clearResumeSnapshot()
        }
        webView.invalidate()
      }
    }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    hasWindowFocusNow = hasFocus
    if (!hasFocus) {
      VolumeKeyPaging.clearPressedKeys()
      return
    }
    insetWebView?.let { webView ->
      refreshSafeArea(webView, forcePush = true)
      webView.invalidate()
      if (!hasCompletedFocusedPaintSinceResume || resumeCoverView?.visibility == View.VISIBLE) {
        if (resumeGeneration == 0L) {
          resumeGeneration = 1L
        }
        scheduleWebViewResumeRepaint(webView, resumeGeneration)
      }
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    val webView = insetWebView ?: return
    webView.post {
      if (webView.width != resumeSnapshotWidth || webView.height != resumeSnapshotHeight) {
        hideAndRecycleResumeCover()
      }
      refreshSafeArea(webView, forcePush = true)
      webView.invalidate()
    }
  }

  override fun onDestroy() {
    VolumeKeyPaging.reset()
    resumeGeneration += 1L
    snapshotSeq.incrementAndGet()
    mainHandler.removeCallbacksAndMessages(null)
    hideAndRecycleResumeCover()
    snapshotExecutor.shutdownNow()
    super.onDestroy()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (VolumeKeyPaging.handleKeyEvent(event)) {
      return true
    }
    return super.dispatchKeyEvent(event)
  }

  override fun onWebViewCreate(webView: WebView) {
    insetWebView = webView
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    webView.addJavascriptInterface(SafeAreaBridge(this), "LeeefSafeArea")
    installDocumentStart(webView)
    // targetSdk 36 draws edge-to-edge. Insets dispatched to the WebView are
    // already consumed (bottom 0) while DecorView still paints the navigation
    // bar over the page. Read the window insets, and do not forward them into
    // WebView.onApplyWindowInsets: html already pads with --leeef-safe-*, and
    // a non-zero env(safe-area-inset-*) would pad the reader chrome again.
    ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
      refreshSafeArea(webView, insets)
      webView.post { refreshSafeArea(webView, insets, forcePush = true) }
      insets
    }
    ViewCompat.requestApplyInsets(webView)
    // Posted before the WebView is attached, so both run from the attach queue:
    // the immediate pass wraps Tauri's client after setWebViewClient, and the
    // delayed pass runs again in case that client was installed later.
    webView.post {
      installPageHook(webView)
      webView.invalidate()
      webView.post { watchUntilMeasured(webView) }
    }
    webView.postDelayed({ installPageHook(webView) }, 50)
  }

  internal fun safeAreaTop(): String = cssPx(safeTopCss)

  internal fun safeAreaBottom(): String = cssPx(safeBottomCss)

  internal fun safeAreaKeyboard(): String = cssPx(keyboardBottomCss)

  private fun installDocumentStart(webView: WebView) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
    WebViewCompat.addDocumentStartJavaScript(
      webView,
      """
      (function(){
        try {
          var api = window.LeeefSafeArea;
          var root = document.documentElement;
          if (!api || !root || !root.style) return;
          root.style.setProperty('--leeef-safe-top', api.top());
          root.style.setProperty('--leeef-safe-bottom', api.bottom());
          root.style.setProperty('--leeef-keyboard-bottom', api.keyboard());
        } catch (e) {}
      })();
      """.trimIndent(),
      setOf("*"),
    )
  }

  private fun installPageHook(webView: WebView) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val inner = webView.webViewClient
    if (inner is SafeAreaWebViewClient) return
    webView.webViewClient = SafeAreaWebViewClient(inner) {
      refreshSafeArea(it, forcePush = true)
    }
  }

  private fun watchUntilMeasured(webView: WebView) {
    val listener = object : ViewTreeObserver.OnGlobalLayoutListener {
      var ticks = 0
      override fun onGlobalLayout() {
        refreshSafeArea(webView, forcePush = true)
        ticks += 1
        val measured = safeBottomCss > 0f || safeTopCss > 0f
        if ((measured && ticks >= 2) || ticks >= 8) {
          val observer = webView.viewTreeObserver
          if (observer.isAlive) observer.removeOnGlobalLayoutListener(this)
        }
      }
    }
    webView.viewTreeObserver.addOnGlobalLayoutListener(listener)
  }

  private fun refreshSafeArea(
    webView: WebView,
    dispatched: WindowInsetsCompat? = null,
    forcePush: Boolean = false,
  ) {
    val next = measureSafeArea(webView, dispatched)
    val changed = next != null && (
      next.top != safeTopCss || next.bottom != safeBottomCss || next.keyboard != keyboardBottomCss
    )
    if (next != null) {
      safeTopCss = next.top
      safeBottomCss = next.bottom
      keyboardBottomCss = next.keyboard
    }
    if (forcePush || changed) pushSafeArea(webView)
  }

  private fun measureSafeArea(webView: WebView, dispatched: WindowInsetsCompat?): SafeArea? {
    val native = window.decorView.rootWindowInsets ?: webView.rootWindowInsets
    val root = native?.let { WindowInsetsCompat.toWindowInsetsCompat(it) }
    if (root == null && dispatched == null && edgeOverlapPx("navigationBarBackground", bottom = true) == 0) {
      return null
    }
    val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
    val rootBars = root?.let { barsOf(it, types) }
    val dispatchedBars = dispatched?.let { barsOf(it, types) }
    val top = maxOf(
      rootBars?.top ?: 0,
      dispatchedBars?.top ?: 0,
      edgeOverlapPx("statusBarBackground", bottom = false),
    )
    val bottom = maxOf(
      rootBars?.bottom ?: 0,
      dispatchedBars?.bottom ?: 0,
      edgeOverlapPx("navigationBarBackground", bottom = true),
    )
    val ime = maxOf(
      root?.getInsets(WindowInsetsCompat.Type.ime())?.bottom ?: 0,
      dispatched?.getInsets(WindowInsetsCompat.Type.ime())?.bottom ?: 0,
    )
    val density = webView.resources.displayMetrics.density.coerceAtLeast(1f)
    val keyboard = if (ime > bottom) ime / density else 0f
    return SafeArea(top / density, bottom / density, keyboard)
  }

  private fun barsOf(insets: WindowInsetsCompat, types: Int): androidx.core.graphics.Insets {
    val visible = insets.getInsets(types)
    val ignored = try {
      insets.getInsetsIgnoringVisibility(types)
    } catch (_: IllegalArgumentException) {
      visible
    }
    return androidx.core.graphics.Insets.of(
      maxOf(visible.left, ignored.left),
      maxOf(visible.top, ignored.top),
      maxOf(visible.right, ignored.right),
      maxOf(visible.bottom, ignored.bottom),
    )
  }

  private fun edgeOverlapPx(viewName: String, bottom: Boolean): Int {
    val id = resources.getIdentifier(viewName, "id", "android")
    if (id == 0) return 0
    val bar = window.decorView.findViewById<View>(id) ?: return 0
    if (bar.visibility != View.VISIBLE || bar.height <= 0) return 0
    val decorHeight = window.decorView.height
    if (decorHeight <= 0) return 0
    val cap = (96f * resources.displayMetrics.density).toInt().coerceAtLeast(1)
    val thickness = bar.height.coerceAtMost(cap)
    return if (bottom) {
      if (bar.top >= decorHeight / 2) thickness else 0
    } else if (bar.top <= 0 && bar.bottom <= decorHeight / 2) {
      thickness
    } else {
      0
    }
  }

  private fun pushSafeArea(webView: WebView) {
    val top = cssPx(safeTopCss)
    val bottom = cssPx(safeBottomCss)
    val keyboard = cssPx(keyboardBottomCss)
    webView.evaluateJavascript(
      """
      (function(){
        var root = document.documentElement;
        if (!root || !root.style) return;
        root.style.setProperty('--leeef-safe-top', '$top');
        root.style.setProperty('--leeef-safe-bottom', '$bottom');
        root.style.setProperty('--leeef-keyboard-bottom', '$keyboard');
      })();
      """.trimIndent(),
      null,
    )
  }

  private fun captureResumeSnapshotIfNeeded() {
    if (snapshotCapturedThisPause || isFinishing || isDestroyed) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    // Keep the existing cover snapshot if the user leaves again before resume finished painting.
    if (resumeCoverView?.visibility == View.VISIBLE && resumeSnapshotBitmap?.isRecycled == false) {
      snapshotCapturedThisPause = true
      return
    }
    val webView = insetWebView ?: return
    val currentWindow = window ?: return
    val decor = currentWindow.decorView
    val srcWidth = webView.width
    val srcHeight = webView.height
    if (!webView.isAttachedToWindow || srcWidth < 16 || srcHeight < 16) return
    if (decor.width <= 0 || decor.height <= 0) return

    val location = IntArray(2)
    webView.getLocationInWindow(location)
    val left = location[0].coerceIn(0, (decor.width - 1).coerceAtLeast(0))
    val top = location[1].coerceIn(0, (decor.height - 1).coerceAtLeast(0))
    val right = (location[0] + srcWidth).coerceIn(left + 1, decor.width.coerceAtLeast(1))
    val bottom = (location[1] + srcHeight).coerceIn(top + 1, decor.height.coerceAtLeast(1))
    val srcRect = Rect(left, top, right, bottom)
    if (srcRect.width() < 16 || srcRect.height() < 16) return

    val density = webView.resources.displayMetrics.density.coerceAtLeast(1f)
    val captureScale = (minOf(density, 2f) / density).coerceIn(0.5f, 1f)
    val destWidth = (srcRect.width() * captureScale).toInt().coerceAtLeast(1)
    val destHeight = (srcRect.height() * captureScale).toInt().coerceAtLeast(1)
    val rawBitmap = try {
      Bitmap.createBitmap(destWidth, destHeight, Bitmap.Config.ARGB_8888)
    } catch (_: OutOfMemoryError) {
      return
    }

    snapshotCapturedThisPause = true
    val seq = snapshotSeq.incrementAndGet()
    try {
      PixelCopy.request(
        currentWindow,
        srcRect,
        rawBitmap,
        { result ->
          if (result != PixelCopy.SUCCESS || seq != snapshotSeq.get() || isDestroyed) {
            if (!rawBitmap.isRecycled) rawBitmap.recycle()
            return@request
          }
          try {
            snapshotExecutor.execute {
              if (seq != snapshotSeq.get() || isDestroyed || isSolidBlankBitmap(rawBitmap)) {
                if (!rawBitmap.isRecycled) rawBitmap.recycle()
                return@execute
              }
              val compact = try {
                rawBitmap.copy(Bitmap.Config.RGB_565, false)
              } catch (_: OutOfMemoryError) {
                null
              } ?: rawBitmap
              if (compact !== rawBitmap && !rawBitmap.isRecycled) {
                rawBitmap.recycle()
              }
              mainHandler.post {
                if (seq != snapshotSeq.get() || isDestroyed) {
                  if (!compact.isRecycled) compact.recycle()
                  return@post
                }
                storeResumeSnapshot(compact, srcWidth, srcHeight)
                if (wasStopped) {
                  showResumeCoverIfReady()
                }
              }
            }
          } catch (_: Exception) {
            if (!rawBitmap.isRecycled) rawBitmap.recycle()
          }
        },
        mainHandler,
      )
    } catch (_: IllegalArgumentException) {
      if (!rawBitmap.isRecycled) rawBitmap.recycle()
    }
  }

  private fun ensureResumeCoverView(webView: WebView): ImageView? {
    val parent = webView.parent as? FrameLayout ?: return null
    val existing = resumeCoverView
    if (existing != null && existing.parent === parent) return existing
    (existing?.parent as? ViewGroup)?.removeView(existing)
    val view = ImageView(this).apply {
      scaleType = ImageView.ScaleType.FIT_XY
      isClickable = false
      isFocusable = false
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      elevation = 64f
      visibility = View.GONE
    }
    parent.addView(
      view,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT,
      ),
    )
    resumeCoverView = view
    return view
  }

  private fun storeResumeSnapshot(bitmap: Bitmap, width: Int, height: Int) {
    val previous = resumeSnapshotBitmap
    resumeSnapshotBitmap = bitmap
    resumeSnapshotWidth = width
    resumeSnapshotHeight = height
    if (resumeCoverView?.visibility == View.VISIBLE) {
      resumeCoverView?.setImageBitmap(bitmap)
    } else {
      resumeCoverView?.setImageDrawable(null)
    }
    if (previous != null && previous !== bitmap && !previous.isRecycled) {
      previous.recycle()
    }
  }

  private fun showResumeCoverIfReady() {
    val webView = insetWebView ?: return
    val bitmap = resumeSnapshotBitmap ?: return
    if (bitmap.isRecycled) {
      resumeSnapshotBitmap = null
      return
    }
    if (webView.width > 0 && webView.height > 0 &&
      (webView.width != resumeSnapshotWidth || webView.height != resumeSnapshotHeight)
    ) {
      clearResumeSnapshot()
      return
    }
    val cover = ensureResumeCoverView(webView) ?: return
    cover.setImageBitmap(bitmap)
    cover.visibility = View.VISIBLE
    cover.bringToFront()
  }

  private fun hideAndRecycleResumeCover() {
    clearResumeSnapshot()
  }

  private fun clearResumeSnapshot() {
    resumeCoverView?.setImageDrawable(null)
    resumeCoverView?.visibility = View.GONE
    val previous = resumeSnapshotBitmap
    resumeSnapshotBitmap = null
    resumeSnapshotWidth = 0
    resumeSnapshotHeight = 0
    if (previous != null && !previous.isRecycled) {
      previous.recycle()
    }
  }

  private fun armResumeCoverFailSafe(generation: Long) {
    mainHandler.postDelayed(
      {
        if (generation != resumeGeneration || isDestroyed) return@postDelayed
        insetWebView?.invalidate()
        hideAndRecycleResumeCover()
      },
      RESUME_COVER_FAILSAFE_MS,
    )
  }

  private fun scheduleWebViewResumeRepaint(
    webView: WebView,
    generation: Long,
    attempt: Int = 0,
  ) {
    if (generation != resumeGeneration || isDestroyed) return
    webView.invalidate()
    nudgeWebViewCompositor(webView)
    webView.postVisualStateCallback(
      generation,
      object : WebView.VisualStateCallback() {
        override fun onComplete(requestId: Long) {
          if (requestId != resumeGeneration || isDestroyed) return
          val readyToDraw = webView.isAttachedToWindow &&
            webView.windowVisibility == View.VISIBLE &&
            webView.width > 0 &&
            webView.height > 0
          if (!readyToDraw && attempt < MAX_VISUAL_STATE_RETRIES) {
            mainHandler.postDelayed(
              { scheduleWebViewResumeRepaint(webView, generation, attempt + 1) },
              VISUAL_STATE_RETRY_DELAY_MS,
            )
            return
          }
          webView.invalidate()
          webView.postOnAnimation outerFrame@{
            if (generation != resumeGeneration || isDestroyed) return@outerFrame
            webView.invalidate()
            if (hasWindowFocusNow) {
              hasCompletedFocusedPaintSinceResume = true
            }
            webView.postOnAnimation innerFrame@{
              if (generation != resumeGeneration || isDestroyed) return@innerFrame
              hideAndRecycleResumeCover()
            }
          }
        }
      },
    )
  }

  private fun nudgeWebViewCompositor(webView: WebView) {
    webView.evaluateJavascript(
      """
      (function(){
        try {
          var kick = function(doc) {
            var el = doc && (doc.body || doc.documentElement);
            var win = doc && doc.defaultView;
            if (!el || !win || !el.style) return;
            if (el.getAttribute('data-leeef-kicking') === '1') return;
            var prev = el.style.opacity || '';
            el.setAttribute('data-leeef-kicking', '1');
            el.style.opacity = '0.9999';
            win.requestAnimationFrame(function() {
              el.style.opacity = prev;
              el.removeAttribute('data-leeef-kicking');
            });
          };
          kick(document);
          var reader = document.querySelector('foliate-view');
          var contents = reader && reader.renderer && reader.renderer.getContents
            ? reader.renderer.getContents()
            : null;
          if (Array.isArray(contents)) {
            for (var i = 0; i < contents.length; i++) {
              var item = contents[i];
              if (item && item.doc) kick(item.doc);
            }
          }
        } catch (e) {}
      })();
      """.trimIndent(),
      null,
    )
  }

  private fun cssPx(value: Float): String = String.format(Locale.US, "%.4fpx", value)

  private data class SafeArea(val top: Float, val bottom: Float, val keyboard: Float)

  companion object {
    private const val RESUME_COVER_FAILSAFE_MS = 3500L
    private const val VISUAL_STATE_RETRY_DELAY_MS = 60L
    private const val MAX_VISUAL_STATE_RETRIES = 10

    internal fun isSolidBlankBitmap(bitmap: Bitmap): Boolean {
      val width = bitmap.width
      val height = bitmap.height
      if (width <= 0 || height <= 0) return true
      val cols = minOf(width, 32)
      val rows = minOf(height, 48)
      val startX = (width * 0.04f).toInt().coerceIn(0, width - 1)
      val endX = (width * 0.96f).toInt().coerceIn(startX + 1, width)
      val startY = (height * 0.04f).toInt().coerceIn(0, height - 1)
      val endY = (height * 0.96f).toInt().coerceIn(startY + 1, height)
      val spanX = (endX - startX).coerceAtLeast(1)
      val spanY = (endY - startY).coerceAtLeast(1)

      val first = bitmap.getPixel(startX, startY)
      val r0 = Color.red(first)
      val g0 = Color.green(first)
      val b0 = Color.blue(first)

      for (row in 0 until rows) {
        val y = startY + (row * spanY) / rows
        for (col in 0 until cols) {
          val x = startX + (col * spanX) / cols
          val pixel = bitmap.getPixel(x, y)
          if (
            abs(Color.red(pixel) - r0) > 4 ||
            abs(Color.green(pixel) - g0) > 4 ||
            abs(Color.blue(pixel) - b0) > 4
          ) {
            return false
          }
        }
      }
      return true
    }
  }
}

class SafeAreaBridge(private val host: MainActivity) {
  @JavascriptInterface fun top(): String = host.safeAreaTop()

  @JavascriptInterface fun bottom(): String = host.safeAreaBottom()

  @JavascriptInterface fun keyboard(): String = host.safeAreaKeyboard()
}

private class SafeAreaWebViewClient(
  private val inner: WebViewClient,
  private val onReady: (WebView) -> Unit,
) : WebViewClient() {
  override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
    inner.shouldInterceptRequest(view, request)

  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
    inner.shouldOverrideUrlLoading(view, request)

  override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
    inner.onPageStarted(view, url, favicon)
  }

  override fun onPageCommitVisible(view: WebView, url: String) {
    inner.onPageCommitVisible(view, url)
    onReady(view)
  }

  override fun onPageFinished(view: WebView, url: String) {
    inner.onPageFinished(view, url)
    onReady(view)
  }

  override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
    inner.onReceivedError(view, request, error)
  }
}
