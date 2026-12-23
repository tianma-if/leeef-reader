package dev.leeef.native_bridge

import com.google.zxing.client.android.Intents
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class PairingQrScanOptionsTest {
    @Test
    fun usesCustomCaptureActivityWithUnlockedOrientation() {
        val options = buildPairingQrScanOptions()

        assertEquals(PairingQrCaptureActivity::class.java, options.captureActivity)
        assertEquals(PAIRING_QR_PROMPT, options.moreExtras[Intents.Scan.PROMPT_MESSAGE])
        assertEquals(false, options.moreExtras[Intents.Scan.BEEP_ENABLED])
        assertFalse(options.moreExtras[Intents.Scan.ORIENTATION_LOCKED] as Boolean)
    }
}
