import {
  DirectChatTransport,
  InferAgentUIMessage,
  isStepCount,
  ToolLoopAgent,
} from 'ai'
import type { Settings } from '../api'
import { defaultLibrary, type LeeefLibrary } from './library'
import { createLeeefModel } from './provider'
import { createLeeefTools, WRITE_TOOL_NAMES } from './tools'
import { t } from '../i18n'

export function getLeeefInstructions(): string {
  return t('ai.library.instructions')
}

export function createLeeefAgent(settings: Settings, library: LeeefLibrary = defaultLibrary) {
  const tools = createLeeefTools(library)
  return new ToolLoopAgent({
    model: createLeeefModel(settings),
    instructions: getLeeefInstructions(),
    tools,
    stopWhen: isStepCount(8),
    toolApproval: ({ toolCall }) => {
      if (toolCall.dynamic) return undefined
      return WRITE_TOOL_NAMES.has(toolCall.toolName) ? 'user-approval' : undefined
    },
  })
}

export type LeeefAgent = ReturnType<typeof createLeeefAgent>
export type LeeefUIMessage = InferAgentUIMessage<LeeefAgent>

export function createLeeefTransport(settings: Settings, library: LeeefLibrary = defaultLibrary) {
  return new DirectChatTransport({
    agent: createLeeefAgent(settings, library),
    onError: (error) => (error instanceof Error ? error.message : String(error)),
  })
}
