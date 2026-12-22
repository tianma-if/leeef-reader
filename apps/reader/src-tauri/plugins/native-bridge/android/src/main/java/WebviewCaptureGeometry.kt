package dev.leeef.native_bridge

import kotlin.math.roundToInt

internal data class PixelRect(
    val left: Int,
    val top: Int,
    val right: Int,
    val bottom: Int,
) {
    val width: Int get() = right - left
    val height: Int get() = bottom - top
}

internal data class CaptureLayout(
    val windowRect: PixelRect,
    val destWidth: Int,
    val destHeight: Int,
)

internal object WebviewCaptureGeometry {
    private const val MAX_ENCODED_CAPTURE_SCALE = 2f

    fun resolve(
        webViewLeft: Int,
        webViewTop: Int,
        cssX: Double,
        cssY: Double,
        cssWidth: Double,
        cssHeight: Double,
        density: Float,
        decorWidth: Int,
        decorHeight: Int,
        cover: Boolean,
    ): CaptureLayout? {
        if (!cssX.isFinite() || !cssY.isFinite() || !cssWidth.isFinite() || !cssHeight.isFinite()) {
            return null
        }
        val safeDensity = if (density.isFinite() && density > 0f) density else 1f
        val rawLeft = webViewLeft + (cssX * safeDensity).roundToInt()
        val rawTop = webViewTop + (cssY * safeDensity).roundToInt()
        val rawRight = webViewLeft + ((cssX + cssWidth) * safeDensity).roundToInt()
        val rawBottom = webViewTop + ((cssY + cssHeight) * safeDensity).roundToInt()

        val clampedLeft: Int
        val clampedTop: Int
        val clampedRight: Int
        val clampedBottom: Int
        if (decorWidth > 0 && decorHeight > 0) {
            clampedLeft = rawLeft.coerceIn(0, decorWidth)
            clampedTop = rawTop.coerceIn(0, decorHeight)
            clampedRight = rawRight.coerceIn(0, decorWidth)
            clampedBottom = rawBottom.coerceIn(0, decorHeight)
        } else {
            clampedLeft = rawLeft
            clampedTop = rawTop
            clampedRight = rawRight
            clampedBottom = rawBottom
        }

        val width = clampedRight - clampedLeft
        val height = clampedBottom - clampedTop
        if (width <= 0 || height <= 0) return null

        val destWidth: Int
        val destHeight: Int
        if (cover) {
            // Native cover stays in-process (no JPEG/Base64/IPC), so capture at 1:1 physical
            // pixels to prevent downscale-then-upscale text blur on >2x displays.
            destWidth = width
            destHeight = height
        } else {
            val scaleRatio = (minOf(safeDensity, MAX_ENCODED_CAPTURE_SCALE) / safeDensity)
                .coerceIn(0f, 1f)
            destWidth = (width * scaleRatio).roundToInt().coerceAtLeast(1)
            destHeight = (height * scaleRatio).roundToInt().coerceAtLeast(1)
        }

        return CaptureLayout(
            windowRect = PixelRect(clampedLeft, clampedTop, clampedRight, clampedBottom),
            destWidth = destWidth,
            destHeight = destHeight,
        )
    }

    fun coverTranslationX(
        width: Int,
        progress: Double,
        forward: Boolean,
        snapToPixel: Boolean,
    ): Float {
        val clamped = progress.toFloat().coerceIn(0f, 1f)
        val raw = (if (forward) -clamped else clamped) * width.toFloat()
        val result = if (snapToPixel) raw.roundToInt().toFloat() else raw
        return if (result == 0f) 0f else result
    }
}
