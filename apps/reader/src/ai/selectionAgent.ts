import { DirectChatTransport, ToolLoopAgent, type InferAgentUIMessage } from 'ai'
import type { ExcerptChapter, Settings } from '../api'
import { createLeeefModel } from './provider'
import { t } from '../i18n'

export type ReadingSource = {
  bookTitle: string
  chapter: string
  excerptChapter?: ExcerptChapter
  quote: string
  locator: string
}

export function selectionInstructions(source: ReadingSource): string {
  return `${t('ai.selection.instructions')}\n${JSON.stringify({
    title: source.bookTitle,
    chapter: source.chapter,
    quote: source.quote,
  })}`
}

export function createSelectionAgent(settings: Settings, source: ReadingSource) {
  return new ToolLoopAgent({ model: createLeeefModel(settings), instructions: selectionInstructions(source) })
}

export type SelectionMessage = InferAgentUIMessage<ReturnType<typeof createSelectionAgent>>

export function selectionTransport(settings: Settings, source: ReadingSource) {
  return new DirectChatTransport({
    agent: createSelectionAgent(settings, source),
    onError: (error) => error instanceof Error ? error.message : String(error),
  })
}

export function conversationNote(messages: SelectionMessage[]): string {
  return [
    t('ai.selection.noteHeader'),
    ...messages.map((message) => {
      const text = message.parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n')
      return t(
        message.role === 'user'
          ? 'ai.selection.noteUserTurn'
          : 'ai.selection.noteAssistantTurn',
        { text },
      )
    }),
  ].join('\n\n')
}
