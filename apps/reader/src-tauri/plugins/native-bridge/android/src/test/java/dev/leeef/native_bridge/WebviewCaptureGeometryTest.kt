package dev.leeef.native_bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class WebviewCaptureGeometryTest {
    @Test
    fun nativeCoverCapturesFullPhysicalResolutionOnHighDensityScreens() {
        val layout = WebviewCaptureGeometry.resolve(
            webViewLeft = 0,
            webViewTop = 0,
            cssX = 0.0,
            cssY = 0.0,
            cssWidth = 360.0,
            cssHeight = 780.0,
            density = 3.0f,
            decorWidth = 1080,
            decorHeight = 2340,
            cover = true,
        )

        assertNotNull(layout)
        assertEquals(PixelRect(0, 0, 1080, 2340), layout!!.windowRect)
        assertEquals(1080, layout.destWidth)
        assertEquals(2340, layout.destHeight)
    }

    @Test
    fun encodedCaptureStillCapsAt2xWhenNotUsingNativeCover() {
        val layout = WebviewCaptureGeometry.resolve(
            webViewLeft = 0,
            webViewTop = 0,
            cssX = 0.0,
            cssY = 0.0,
            cssWidth = 360.0,
            cssHeight = 780.0,
            density = 3.0f,
            decorWidth = 1080,
            decorHeight = 2340,
            cover = false,
        )

        assertNotNull(layout)
        assertEquals(PixelRect(0, 0, 1080, 2340), layout!!.windowRect)
        assertEquals(720, layout.destWidth)
        assertEquals(1560, layout.destHeight)
    }

    @Test
    fun roundsFractionalDensityCoordinatesAndClampsToDecorBounds() {
        // 392.7272644 * 2.75 = 1079.999977; truncation would lose 1px and force FIT_XY blur.
        val layout = WebviewCaptureGeometry.resolve(
            webViewLeft = 0,
            webViewTop = 0,
            cssX = 0.0,
            cssY = 0.0,
            cssWidth = 392.7272644,
            cssHeight = 873.1,
            density = 2.75f,
            decorWidth = 1080,
            decorHeight = 2400,
            cover = true,
        )

        assertNotNull(layout)
        assertEquals(PixelRect(0, 0, 1080, 2400), layout!!.windowRect)
        assertEquals(1080, layout.destWidth)
        assertEquals(2400, layout.destHeight)
    }

    @Test
    fun rejectsEmptyOrNonFiniteRegions() {
        assertNull(
            WebviewCaptureGeometry.resolve(
                webViewLeft = 0,
                webViewTop = 0,
                cssX = 0.0,
                cssY = 0.0,
                cssWidth = 0.0,
                cssHeight = 780.0,
                density = 3.0f,
                decorWidth = 1080,
                decorHeight = 2340,
                cover = true,
            ),
        )
        assertNull(
            WebviewCaptureGeometry.resolve(
                webViewLeft = 0,
                webViewTop = 0,
                cssX = Double.NaN,
                cssY = 0.0,
                cssWidth = 360.0,
                cssHeight = 780.0,
                density = 3.0f,
                decorWidth = 1080,
                decorHeight = 2340,
                cover = true,
            ),
        )
    }

    @Test
    fun snapsInteractiveDragTranslationToWholePhysicalPixels() {
        val snapped = WebviewCaptureGeometry.coverTranslationX(
            width = 1080,
            progress = 0.16988,
            forward = true,
            snapToPixel = true,
        )
        assertEquals(-183f, snapped, 0f)

        val exact = WebviewCaptureGeometry.coverTranslationX(
            width = 1080,
            progress = 0.16988,
            forward = true,
            snapToPixel = false,
        )
        assertEquals(-183.4704f, exact, 0.01f)

        assertEquals(
            0f,
            WebviewCaptureGeometry.coverTranslationX(
                width = 1080,
                progress = 0.0,
                forward = true,
                snapToPixel = true,
            ),
            0f,
        )
    }
}
