package dev.leeef.native_bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExternalOpenFilesTest {
    @Test
    fun recognizesSupportedBookExtensionsIncludingAzw() {
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Walden.epub"))
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Kindle.AZW"))
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Kindle.azw3"))
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Novel.mobi"))
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Story.fb2"))
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Paper.PDF"))
        assertTrue(ExternalOpenFiles.isSupportedBookFilename("Notes.txt"))

        assertFalse(ExternalOpenFiles.isSupportedBookFilename("cover.png"))
        assertFalse(ExternalOpenFiles.isSupportedBookFilename("epub"))
        assertFalse(ExternalOpenFiles.isSupportedBookFilename("no-extension"))
    }

    @Test
    fun resolvesFilenameFromDisplayNameMimeAndSniffing() {
        assertEquals(
            "三体.epub",
            ExternalOpenFiles.resolveBookFilename(
                displayName = "三体.epub",
                fallbackPathSegment = "12345",
                resolvedMimeType = "application/octet-stream",
                intentMimeType = "application/octet-stream",
            ),
        )

        assertEquals(
            "12345.epub",
            ExternalOpenFiles.resolveBookFilename(
                displayName = null,
                fallbackPathSegment = "downloads/12345",
                resolvedMimeType = "application/epub+zip",
                intentMimeType = null,
            ),
        )

        assertEquals(
            "download.txt",
            ExternalOpenFiles.resolveBookFilename(
                displayName = "download",
                fallbackPathSegment = null,
                resolvedMimeType = "text/plain; charset=utf-8",
                intentMimeType = null,
            ),
        )

        assertEquals(
            "downloaded.pdf",
            ExternalOpenFiles.resolveBookFilename(
                displayName = "downloaded",
                fallbackPathSegment = null,
                resolvedMimeType = "application/octet-stream",
                intentMimeType = null,
                sniffedExtension = "pdf",
            ),
        )

        assertNull(
            ExternalOpenFiles.resolveBookFilename(
                displayName = "photo.jpg",
                fallbackPathSegment = null,
                resolvedMimeType = "image/jpeg",
                intentMimeType = "image/jpeg",
            ),
        )
    }

    @Test
    fun sniffsEbookMagicHeadersWhenProviderOmitsExtensionAndMime() {
        val pdfHeader = "%PDF-1.7\n".toByteArray(Charsets.US_ASCII)
        assertEquals("pdf", ExternalOpenFiles.sniffExtension(pdfHeader))

        val epubHeader = byteArrayOf(0x50, 0x4B, 0x03, 0x04) +
            "mimetypeapplication/epub+zip".toByteArray(Charsets.US_ASCII)
        assertEquals("epub", ExternalOpenFiles.sniffExtension(epubHeader))

        val mobiHeader = ByteArray(72)
        "BOOKMOBI".toByteArray(Charsets.US_ASCII).copyInto(mobiHeader, destinationOffset = 60)
        assertEquals("mobi", ExternalOpenFiles.sniffExtension(mobiHeader))

        val fb2Header = "<?xml version=\"1.0\"?><FictionBook xmlns=\"http://www.gribuser.ru/xml/fictionbook/2.0\">"
            .toByteArray(Charsets.UTF_8)
        assertEquals("fb2", ExternalOpenFiles.sniffExtension(fb2Header))

        assertNull(ExternalOpenFiles.sniffExtension("hello world".toByteArray(Charsets.UTF_8)))
    }
}
