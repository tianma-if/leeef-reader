package dev.leeef.native_bridge

import com.journeyapps.barcodescanner.CaptureActivity
import com.journeyapps.barcodescanner.ScanOptions

/**
 * Pairing QR scanner Activity whose orientation follows system auto-rotation
 * and foldable posture changes instead of zxing-android-embedded's fixed
 * sensorLandscape manifest declaration.
 */
class PairingQrCaptureActivity : CaptureActivity()

internal const val PAIRING_QR_PROMPT = "扫描另一台设备显示的 Leeef 配对二维码"

internal fun buildPairingQrScanOptions(): ScanOptions =
    ScanOptions()
        .setCaptureActivity(PairingQrCaptureActivity::class.java)
        .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
        .setPrompt(PAIRING_QR_PROMPT)
        .setBeepEnabled(false)
        .setOrientationLocked(false)
