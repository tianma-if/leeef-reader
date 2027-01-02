package dev.leeef.native_bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExternalDictionaryLookupTest {
    @Test
    fun normalizesWordAndMode() {
        assertEquals("hello world", ExternalDictionaryLookup.normalizeWord("  hello   world \n"))
        assertNull(ExternalDictionaryLookup.normalizeWord("   "))
        assertEquals(DictionaryLookupMode.AUTO, ExternalDictionaryLookup.parseMode(null))
        assertEquals(DictionaryLookupMode.COLORDICT, ExternalDictionaryLookup.parseMode("colordict"))
        assertEquals(DictionaryLookupMode.PROCESS_TEXT, ExternalDictionaryLookup.parseMode("process_text"))
        assertEquals(DictionaryLookupMode.URL, ExternalDictionaryLookup.parseMode("url"))
    }

    @Test
    fun resolvesStrategyOrderByMode() {
        assertEquals(
            listOf(DictionaryStrategy.COLORDICT, DictionaryStrategy.PROCESS_TEXT),
            ExternalDictionaryLookup.resolveStrategies(DictionaryLookupMode.AUTO, hasUrlTemplate = false),
        )
        assertEquals(
            listOf(DictionaryStrategy.COLORDICT, DictionaryStrategy.PROCESS_TEXT, DictionaryStrategy.URL),
            ExternalDictionaryLookup.resolveStrategies(DictionaryLookupMode.AUTO, hasUrlTemplate = true),
        )
        assertEquals(
            listOf(DictionaryStrategy.COLORDICT),
            ExternalDictionaryLookup.resolveStrategies(DictionaryLookupMode.COLORDICT, hasUrlTemplate = true),
        )
    }

    @Test
    fun buildsSafeEncodedDictionaryUrls() {
        assertEquals(
            "eudic://dict/hello%20world",
            ExternalDictionaryLookup.buildUrl("hello world", "eudic://dict/{word}").getOrThrow(),
        )
        assertTrue(ExternalDictionaryLookup.buildUrl("hello", "javascript:alert('{word}')").isFailure)
        assertTrue(ExternalDictionaryLookup.buildUrl("hello", "intent://{word}").isFailure)
        assertTrue(ExternalDictionaryLookup.buildUrl("hello", "https://example.com").isFailure)
    }
}
