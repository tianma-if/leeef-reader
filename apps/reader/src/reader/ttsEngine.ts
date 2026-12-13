import { addPluginListener, invoke, type PluginListener } from '@tauri-apps/api/core'
import { isMobile } from '../api'
import { clampTtsRate, type TtsVoice } from './ttsPreferences'

export type TtsSpeakOptions = {
  utteranceId: string
  text: string
  lang?: string
  voiceId?: string
  rate: number
  queue?: boolean
  title?: string
  subtitle?: string
  author?: string
}

export type TtsMetadata = {
  title?: string
  subtitle?: string
  author?: string
  playing: boolean
  rate?: number
}

export type TtsEngineEvent =
  | { type: 'start'; utteranceId: string }
  | { type: 'finish'; utteranceId: string }
  | { type: 'cancel'; utteranceId: string }
  | { type: 'pause'; utteranceId?: string }
  | { type: 'resume'; utteranceId?: string }
  | { type: 'error'; utteranceId?: string; message: string }
  | { type: 'remotePlay' }
  | { type: 'remotePause' }
  | { type: 'remoteToggle' }
  | { type: 'remoteNext' }
  | { type: 'remotePrev' }
  | { type: 'remoteStop' }

export type TtsEngine = {
  readonly isNative: boolean
  isSupported(): boolean
  listVoices(): Promise<TtsVoice[]>
  speak(options: TtsSpeakOptions): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  stop(): Promise<void>
  updateMetadata(metadata: TtsMetadata): Promise<void>
  subscribe(listener: (event: TtsEngineEvent) => void): () => void
  dispose(): void
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export class NativeMobileTtsEngine implements TtsEngine {
  readonly isNative = true
  private listeners = new Set<(event: TtsEngineEvent) => void>()
  private pluginListener: PluginListener | null = null
  private listenerPromise: Promise<void> | null = null
  private disposed = false

  isSupported(): boolean {
    return isTauriRuntime() && isMobile()
  }

  private ensurePluginListener(): Promise<void> {
    if (this.pluginListener || this.disposed) return Promise.resolve()
    if (this.listenerPromise) return this.listenerPromise
    this.listenerPromise = addPluginListener<TtsEngineEvent>(
      'native-bridge',
      'ttsEvent',
      (event) => {
        if (this.disposed || !event || typeof event.type !== 'string') return
        for (const listener of this.listeners) {
          listener(event)
        }
      },
    )
      .then((handle) => {
        if (this.disposed) {
          void handle.unregister()
          return
        }
        this.pluginListener = handle
      })
      .catch((err) => {
        console.error('Failed to attach native TTS listener:', err)
      })
      .finally(() => {
        this.listenerPromise = null
      })
    return this.listenerPromise
  }

  async listVoices(): Promise<TtsVoice[]> {
    const response = await invoke<{ voices?: TtsVoice[]; supported?: boolean }>(
      'plugin:native-bridge|tts_list_voices',
    )
    return Array.isArray(response?.voices) ? response.voices : []
  }

  async speak(options: TtsSpeakOptions): Promise<void> {
    await this.ensurePluginListener()
    await invoke('plugin:native-bridge|tts_speak', {
      payload: {
        utteranceId: options.utteranceId,
        text: options.text,
        lang: options.lang,
        voiceId: options.voiceId,
        rate: clampTtsRate(options.rate),
        queue: Boolean(options.queue),
        title: options.title,
        subtitle: options.subtitle,
        author: options.author,
      },
    })
  }

  async pause(): Promise<void> {
    await invoke('plugin:native-bridge|tts_pause')
  }

  async resume(): Promise<void> {
    await invoke('plugin:native-bridge|tts_resume')
  }

  async stop(): Promise<void> {
    await invoke('plugin:native-bridge|tts_stop')
  }

  async updateMetadata(metadata: TtsMetadata): Promise<void> {
    await invoke('plugin:native-bridge|tts_update_metadata', {
      payload: {
        title: metadata.title,
        subtitle: metadata.subtitle,
        author: metadata.author,
        playing: metadata.playing,
        rate: metadata.rate !== undefined ? clampTtsRate(metadata.rate) : undefined,
      },
    })
  }

  subscribe(listener: (event: TtsEngineEvent) => void): () => void {
    this.listeners.add(listener)
    void this.ensurePluginListener()
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    this.disposed = true
    this.listeners.clear()
    const handle = this.pluginListener
    this.pluginListener = null
    if (handle) {
      void handle.unregister().catch(() => {})
    }
  }
}

type SpeechSynthesisLike = {
  getVoices: () => SpeechSynthesisVoice[]
  speak: (utterance: SpeechSynthesisUtterance) => void
  cancel: () => void
  addEventListener?: (type: string, listener: () => void) => void
  removeEventListener?: (type: string, listener: () => void) => void
}

export class WebSpeechTtsEngine implements TtsEngine {
  readonly isNative = false
  private listeners = new Set<(event: TtsEngineEvent) => void>()
  private queue: TtsSpeakOptions[] = []
  private activeOptions: TtsSpeakOptions | null = null
  private activeUtterance: SpeechSynthesisUtterance | null = null
  private paused = false
  private suppressingCancel = false
  private mediaSessionBound = false
  private readonly synthOverride?: SpeechSynthesisLike | null
  private readonly utteranceFactory?: (text: string) => SpeechSynthesisUtterance

  constructor(deps?: {
    synth?: SpeechSynthesisLike | null
    createUtterance?: (text: string) => SpeechSynthesisUtterance
  }) {
    this.synthOverride = deps?.synth
    this.utteranceFactory = deps?.createUtterance
  }

  private getSynth(): SpeechSynthesisLike | null {
    if (this.synthOverride !== undefined) return this.synthOverride
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
    return window.speechSynthesis
  }

  isSupported(): boolean {
    return this.getSynth() !== null && (this.utteranceFactory !== undefined || typeof SpeechSynthesisUtterance !== 'undefined')
  }

  private emit(event: TtsEngineEvent) {
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  async listVoices(): Promise<TtsVoice[]> {
    const synth = this.getSynth()
    if (!synth) return []

    const mapVoices = (list: SpeechSynthesisVoice[]): TtsVoice[] =>
      list
        .filter((v) => Boolean(v.voiceURI || v.name))
        .map((v) => ({
          id: v.voiceURI || v.name,
          name: v.name,
          lang: v.lang || '',
          local: v.localService !== false,
        }))

    const immediate = synth.getVoices()
    if (immediate.length > 0) return mapVoices(immediate)

    return new Promise<TtsVoice[]>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        synth.removeEventListener?.('voiceschanged', onChanged)
        window.clearTimeout(timer)
        resolve(mapVoices(synth.getVoices()))
      }
      const onChanged = () => finish()
      synth.addEventListener?.('voiceschanged', onChanged)
      const timer = window.setTimeout(finish, 450)
    })
  }

  async speak(options: TtsSpeakOptions): Promise<void> {
    const synth = this.getSynth()
    if (!synth) {
      throw new Error('Speech synthesis is unavailable in this environment')
    }
    this.bindMediaSession()

    if (!options.queue) {
      this.queue = []
      this.paused = false
      this.cancelActiveSilently()
      this.activeOptions = options
      this.dispatchUtterance(options)
    } else {
      this.queue.push(options)
      if (!this.activeOptions && !this.paused) {
        const next = this.queue.shift()
        if (next) {
          this.activeOptions = next
          this.dispatchUtterance(next)
        }
      }
    }
  }

  async pause(): Promise<void> {
    if (!this.activeOptions && this.queue.length === 0) return
    this.paused = true
    const pausedId = this.activeOptions?.utteranceId
    this.cancelActiveSilently()
    this.updateMediaSessionState(false)
    this.emit({ type: 'pause', utteranceId: pausedId })
  }

  async resume(): Promise<void> {
    if (!this.paused) return
    this.paused = false
    const toSpeak = this.activeOptions ?? this.queue.shift() ?? null
    this.activeOptions = toSpeak
    this.emit({ type: 'resume', utteranceId: toSpeak?.utteranceId })
    if (toSpeak) {
      this.dispatchUtterance(toSpeak)
    }
  }

  async stop(): Promise<void> {
    this.paused = false
    this.queue = []
    this.activeOptions = null
    this.cancelActiveSilently()
    this.clearMediaSession()
  }

  async updateMetadata(metadata: TtsMetadata): Promise<void> {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: metadata.title || 'Leeef Reader',
          artist: metadata.subtitle || metadata.author || '',
          album: metadata.subtitle && metadata.author ? metadata.author : '',
        })
      }
      this.updateMediaSessionState(metadata.playing)
    } catch {
      // Ignore MediaSession errors in restricted webviews.
    }
  }

  subscribe(listener: (event: TtsEngineEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    void this.stop()
    this.listeners.clear()
  }

  private cancelActiveSilently() {
    const synth = this.getSynth()
    this.activeUtterance = null
    if (!synth) return
    this.suppressingCancel = true
    try {
      synth.cancel()
    } finally {
      this.suppressingCancel = false
    }
  }

  private dispatchUtterance(options: TtsSpeakOptions) {
    const synth = this.getSynth()
    if (!synth) return
    const text = options.text.trim()
    if (!text) {
      this.handleUtteranceFinished(options)
      return
    }

    const utterance = this.utteranceFactory
      ? this.utteranceFactory(text)
      : new SpeechSynthesisUtterance(text)
    utterance.rate = clampTtsRate(options.rate)
    if (options.lang) utterance.lang = options.lang

    if (options.voiceId) {
      const voices = synth.getVoices()
      const matched = voices.find((v) => v.voiceURI === options.voiceId || v.name === options.voiceId)
      if (matched) {
        utterance.voice = matched
        if (!options.lang && matched.lang) utterance.lang = matched.lang
      }
    }

    this.activeUtterance = utterance

    utterance.onstart = () => {
      if (this.activeUtterance !== utterance) return
      this.updateMediaSessionState(true)
      this.emit({ type: 'start', utteranceId: options.utteranceId })
    }

    utterance.onend = () => {
      if (this.activeUtterance !== utterance) return
      this.activeUtterance = null
      this.handleUtteranceFinished(options)
    }

    utterance.onerror = (event) => {
      if (this.activeUtterance !== utterance) return
      this.activeUtterance = null
      const code = (event as { error?: string }).error ?? 'error'
      if (this.suppressingCancel || this.paused || code === 'canceled' || code === 'interrupted') {
        return
      }
      this.emit({
        type: 'error',
        utteranceId: options.utteranceId,
        message: String(code),
      })
    }

    synth.speak(utterance)
  }

  private handleUtteranceFinished(options: TtsSpeakOptions) {
    if (this.activeOptions?.utteranceId === options.utteranceId) {
      this.activeOptions = null
    }
    this.emit({ type: 'finish', utteranceId: options.utteranceId })
    if (!this.paused && !this.activeOptions && this.queue.length > 0) {
      const next = this.queue.shift()!
      this.activeOptions = next
      this.dispatchUtterance(next)
    }
  }

  private bindMediaSession() {
    if (this.mediaSessionBound) return
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    this.mediaSessionBound = true
    const session = navigator.mediaSession
    const bind = (action: MediaSessionAction, eventType: TtsEngineEvent['type']) => {
      try {
        session.setActionHandler(action, () => {
          this.emit({ type: eventType } as TtsEngineEvent)
        })
      } catch {
        // Ignore unsupported actions.
      }
    }
    bind('play', 'remotePlay')
    bind('pause', 'remotePause')
    bind('nexttrack', 'remoteNext')
    bind('previoustrack', 'remotePrev')
    bind('stop', 'remoteStop')
  }

  private updateMediaSessionState(playing: boolean) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
    } catch {
      // Ignore.
    }
  }

  private clearMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.playbackState = 'none'
      navigator.mediaSession.metadata = null
    } catch {
      // Ignore.
    }
  }
}

export function createTtsEngine(): TtsEngine {
  if (isTauriRuntime() && isMobile()) {
    return new NativeMobileTtsEngine()
  }
  return new WebSpeechTtsEngine()
}

export async function listSystemTtsVoices(): Promise<TtsVoice[]> {
  const engine = createTtsEngine()
  try {
    if (!engine.isSupported()) return []
    return await engine.listVoices()
  } finally {
    engine.dispose()
  }
}
