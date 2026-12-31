package dev.leeef.native_bridge

import android.view.KeyEvent
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class VolumeKeyPagingTest {
    @Before
    fun setUp() {
        VolumeKeyPaging.reset()
    }

    @After
    fun tearDown() {
        VolumeKeyPaging.reset()
    }

    @Test
    fun passesVolumeKeysThroughWhenDisabled() {
        val events = mutableListOf<String>()
        VolumeKeyPaging.setListener { events.add(it) }

        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_DOWN))
        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_UP))
        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.ACTION_DOWN))
        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.ACTION_UP))
        assertTrue(events.isEmpty())
    }

    @Test
    fun interceptsSinglePressesAndSuppressesLongPressRepeatsWhenEnabled() {
        val events = mutableListOf<String>()
        VolumeKeyPaging.setListener { events.add(it) }
        VolumeKeyPaging.setEnabled(true)

        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_DOWN, repeatCount = 0))
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_DOWN, repeatCount = 1))
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_DOWN, repeatCount = 2))
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_UP))

        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.ACTION_DOWN, repeatCount = 0))
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.ACTION_UP))

        assertEquals(listOf(VolumeKeyPaging.KEY_DOWN, VolumeKeyPaging.KEY_UP), events)
    }

    @Test
    fun consumesMatchingActionUpEvenIfDisabledMidPressAndIgnoresOtherKeys() {
        val events = mutableListOf<String>()
        VolumeKeyPaging.setListener { events.add(it) }
        VolumeKeyPaging.setEnabled(true)

        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_BACK, KeyEvent.ACTION_DOWN))
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_DOWN))

        // Disabling mid-press still consumes the matching ACTION_UP so Android does not leak it.
        VolumeKeyPaging.setEnabled(false)
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_UP))
        // Subsequent release is passed through normally.
        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.ACTION_UP))
        assertEquals(listOf(VolumeKeyPaging.KEY_DOWN), events)
    }

    @Test
    fun clearPressedKeysDropsPendingActionUpConsumptionWhenDisabled() {
        VolumeKeyPaging.setEnabled(true)
        assertTrue(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.ACTION_DOWN))

        VolumeKeyPaging.setEnabled(false)
        VolumeKeyPaging.clearPressedKeys()
        assertFalse(VolumeKeyPaging.handleKeyAction(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.ACTION_UP))
    }
}
