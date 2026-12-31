package dev.leeef.native_bridge

import android.view.KeyEvent
import java.util.concurrent.ConcurrentHashMap

/**
 * Coordinates hardware volume-key interception between [MainActivity] and
 * [NativeBridgePlugin] so Android readers can flip pages without showing
 * the system volume overlay, while preserving system volume when disabled.
 */
object VolumeKeyPaging {
    const val KEY_UP = "up"
    const val KEY_DOWN = "down"

    @Volatile
    private var enabled = false

    @Volatile
    private var listener: ((String) -> Unit)? = null

    private val interceptedDownKeys: MutableSet<Int> = ConcurrentHashMap.newKeySet()

    fun setEnabled(next: Boolean) {
        enabled = next
    }

    fun isEnabled(): Boolean = enabled

    fun setListener(next: ((String) -> Unit)?) {
        listener = next
    }

    fun clearPressedKeys() {
        interceptedDownKeys.clear()
    }

    fun reset() {
        enabled = false
        listener = null
        interceptedDownKeys.clear()
    }

    fun handleKeyEvent(event: KeyEvent): Boolean =
        handleKeyAction(
            keyCode = event.keyCode,
            action = event.action,
            repeatCount = event.repeatCount,
            isCanceled = event.isCanceled,
        )

    internal fun handleKeyAction(
        keyCode: Int,
        action: Int,
        repeatCount: Int = 0,
        isCanceled: Boolean = false,
    ): Boolean {
        val keyName = when (keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> KEY_UP
            KeyEvent.KEYCODE_VOLUME_DOWN -> KEY_DOWN
            else -> return false
        }

        if (action == KeyEvent.ACTION_DOWN) {
            if (!enabled) return false
            if (repeatCount == 0) {
                interceptedDownKeys.add(keyCode)
                listener?.invoke(keyName)
            }
            return true
        }

        if (action == KeyEvent.ACTION_UP) {
            val wasIntercepted = interceptedDownKeys.remove(keyCode)
            return enabled || wasIntercepted
        }

        if (isCanceled) {
            interceptedDownKeys.remove(keyCode)
        }
        return false
    }
}
