import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  assertDesktopEntry,
  assertElfX64Header,
  assertGlibcBaseline,
  parseGlibcVersions,
} from './verify-linux-package.mjs'

const SAMPLE_ELF_X64 = `ELF Header:
  Magic:   7f 45 4c 46 02 01 01 00 00 00 00 00 00 00 00 00
  Class:                             ELF64
  Data:                              2's complement, little endian
  Machine:                           Advanced Micro Devices X86-64
`

const SAMPLE_ELF_ARM64 = `ELF Header:
  Class:                             ELF64
  Machine:                           AArch64
`

test('assertElfX64Header accepts ELF64 x86-64 and rejects other architectures', () => {
  assertElfX64Header(SAMPLE_ELF_X64, 'binary')
  assert.throws(() => assertElfX64Header(SAMPLE_ELF_ARM64, 'binary'))
  assert.throws(() => assertElfX64Header('Class: ELF32\nMachine: Advanced Micro Devices X86-64', 'binary'))
})

test('assertGlibcBaseline accepts glibc <= 2.35 and rejects newer symbols', () => {
  const okOutput = `
  Version needs section '.gnu.version_r' contains 2 entries:
    0x0010:   Name: GLIBC_2.2.5  Flags: none  Version: 2
    0x0020:   Name: GLIBC_2.34   Flags: none  Version: 3
    0x0030:   Name: GLIBC_2.35   Flags: none  Version: 4
  `
  assert.deepEqual(parseGlibcVersions(okOutput), [
    [2, 2],
    [2, 34],
    [2, 35],
  ])
  assert.equal(assertGlibcBaseline(okOutput, 'binary'), '2.35')

  const tooNewOutput = `
    0x0010:   Name: GLIBC_2.34   Flags: none  Version: 3
    0x0020:   Name: GLIBC_2.38   Flags: none  Version: 4
  `
  assert.throws(() => assertGlibcBaseline(tooNewOutput, 'binary'), /exceeding the 2\.35 baseline/)
  assert.throws(() => assertGlibcBaseline('no glibc entries here', 'binary'))
})

test('assertDesktopEntry validates launcher command and ebook/deep-link MIME types', () => {
  const valid = `[Desktop Entry]
Categories=Education;
Exec=leeef_reader %u
Icon=leeef_reader
MimeType=application/epub+zip;application/x-mobipocket-ebook;application/vnd.amazon.ebook;application/x-fictionbook+xml;application/pdf;text/plain;x-scheme-handler/leeef-reader;
Name=Leeef Reader
Terminal=false
Type=Application
`
  assertDesktopEntry(valid)

  assert.throws(
    () => assertDesktopEntry(valid.replace('x-scheme-handler/leeef-reader;', '')),
    /x-scheme-handler\/leeef-reader/,
  )
  assert.throws(
    () => assertDesktopEntry(valid.replace('application/epub+zip;', '')),
    /application\/epub\+zip/,
  )
  assert.throws(
    () => assertDesktopEntry(valid.replace('Exec=leeef_reader %u', 'Exec=other-app')),
    /leeef_reader/,
  )
})
