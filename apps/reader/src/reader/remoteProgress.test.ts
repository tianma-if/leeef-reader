import { describe, expect, it } from 'vitest'
import { pickRemoteProgressPrompt } from './remoteProgress'

describe('pickRemoteProgressPrompt', () => {
  const sampleUpdate = {
    bookId: 'book-1',
    locator: 'epubcfi(/6/12!/4/2/1:0)',
    progress: 0.42,
    chapterTitle: '第5章 义庄夜话',
  }

  it('returns matching remote progress update when locator differs from current and last suggested', () => {
    expect(
      pickRemoteProgressPrompt({
        updates: [
          { bookId: 'other-book', locator: 'epubcfi(/6/4!/4/2/1:0)', progress: 0.2, chapterTitle: '其他书' },
          sampleUpdate,
        ],
        bookId: 'book-1',
        preview: false,
        currentLocator: 'epubcfi(/6/2!/4/2/1:0)',
        lastSuggestedLocator: '',
      }),
    ).toEqual(sampleUpdate)
  })

  it('suppresses prompt when remote locator matches the live current locator', () => {
    expect(
      pickRemoteProgressPrompt({
        updates: [sampleUpdate],
        bookId: 'book-1',
        preview: false,
        currentLocator: sampleUpdate.locator,
        lastSuggestedLocator: '',
      }),
    ).toBeNull()
  })

  it('suppresses duplicate prompts for the same suggested locator', () => {
    expect(
      pickRemoteProgressPrompt({
        updates: [sampleUpdate],
        bookId: 'book-1',
        preview: false,
        currentLocator: 'epubcfi(/6/2!/4/2/1:0)',
        lastSuggestedLocator: sampleUpdate.locator,
      }),
    ).toBeNull()
  })

  it('ignores updates in preview mode, blank locators, and unrelated books', () => {
    expect(
      pickRemoteProgressPrompt({
        updates: [sampleUpdate],
        bookId: 'book-1',
        preview: true,
        currentLocator: 'epubcfi(/6/2!/4/2/1:0)',
        lastSuggestedLocator: '',
      }),
    ).toBeNull()

    expect(
      pickRemoteProgressPrompt({
        updates: [{ ...sampleUpdate, locator: '   ' }],
        bookId: 'book-1',
        preview: false,
        currentLocator: 'epubcfi(/6/2!/4/2/1:0)',
        lastSuggestedLocator: '',
      }),
    ).toBeNull()

    expect(
      pickRemoteProgressPrompt({
        updates: [{ ...sampleUpdate, bookId: 'book-2' }],
        bookId: 'book-1',
        preview: false,
        currentLocator: 'epubcfi(/6/2!/4/2/1:0)',
        lastSuggestedLocator: '',
      }),
    ).toBeNull()
  })
})
