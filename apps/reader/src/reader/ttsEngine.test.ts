import { describe, expect, it } from 'vitest'
import { WebSpeechTtsEngine, type TtsEngineEvent } from './ttsEngine'

type MockUtterance = {
  text: string
  rate: number
  lang: string
  voice: SpeechSynthesisVoice | null
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
}

function createMockSpeechEnv() {
  const spoken: MockUtterance[] = []
  let cancelCount = 0
  const voices: SpeechSynthesisVoice[] = [
    {
      voiceURI: 'com.apple.voice.tingting',
      name: 'Tingting',
      lang: 'zh-CN',
      localService: true,
      default: true,
    },
    {
      voiceURI: 'com.apple.voice.samantha',
      name: 'Samantha',
      lang: 'en-US',
      localService: true,
      default: false,
    },
  ]

  const synth = {
    getVoices: () => voices,
    speak: (utterance: SpeechSynthesisUtterance) => {
      spoken.push(utterance as unknown as MockUtterance)
    },
    cancel: () => {
      cancelCount += 1
    },
  }

  const createUtterance = (text: string) =>
    ({
      text,
      rate: 1,
      lang: '',
      voice: null,
      onstart: null,
      onend: null,
      onerror: null,
    }) as unknown as SpeechSynthesisUtterance

  return {
    synth,
    createUtterance,
    spoken,
    getCancelCount: () => cancelCount,
  }
}

describe('WebSpeechTtsEngine', () => {
  it('lists voices and speaks utterances sequentially with voice & rate applied', async () => {
    const env = createMockSpeechEnv()
    const engine = new WebSpeechTtsEngine({
      synth: env.synth,
      createUtterance: env.createUtterance,
    })

    const events: TtsEngineEvent[] = []
    engine.subscribe((e) => events.push(e))

    expect(engine.isSupported()).toBe(true)
    const voices = await engine.listVoices()
    expect(voices).toHaveLength(2)
    expect(voices[0].id).toBe('com.apple.voice.tingting')

    await engine.speak({
      utteranceId: 'u1',
      text: '第一句。',
      lang: 'zh-CN',
      voiceId: 'com.apple.voice.tingting',
      rate: 1.4,
      queue: false,
    })
    await engine.speak({
      utteranceId: 'u2',
      text: '第二句。',
      lang: 'zh-CN',
      voiceId: 'com.apple.voice.tingting',
      rate: 1.4,
      queue: true,
    })

    expect(env.spoken).toHaveLength(1)
    expect(env.spoken[0].text).toBe('第一句。')
    expect(env.spoken[0].rate).toBe(1.4)
    expect(env.spoken[0].voice?.voiceURI).toBe('com.apple.voice.tingting')

    env.spoken[0].onstart?.()
    env.spoken[0].onend?.()

    expect(env.spoken).toHaveLength(2)
    expect(env.spoken[1].text).toBe('第二句。')
    env.spoken[1].onstart?.()
    env.spoken[1].onend?.()

    expect(events).toEqual([
      { type: 'start', utteranceId: 'u1' },
      { type: 'finish', utteranceId: 'u1' },
      { type: 'start', utteranceId: 'u2' },
      { type: 'finish', utteranceId: 'u2' },
    ])
  })

  it('pauses by cancelling active utterance and re-speaks cleanly on resume', async () => {
    const env = createMockSpeechEnv()
    const engine = new WebSpeechTtsEngine({
      synth: env.synth,
      createUtterance: env.createUtterance,
    })
    const events: TtsEngineEvent[] = []
    engine.subscribe((e) => events.push(e))

    await engine.speak({
      utteranceId: 'u1',
      text: 'Hello world.',
      lang: 'en-US',
      rate: 1.0,
    })
    env.spoken[0].onstart?.()

    await engine.pause()
    // Simulated browser firing canceled error after cancel() should be ignored.
    env.spoken[0].onerror?.({ error: 'canceled' })
    expect(events).toEqual([
      { type: 'start', utteranceId: 'u1' },
      { type: 'pause', utteranceId: 'u1' },
    ])

    await engine.resume()
    expect(env.spoken).toHaveLength(2)
    expect(env.spoken[1].text).toBe('Hello world.')
    expect(events[events.length - 1]).toEqual({ type: 'resume', utteranceId: 'u1' })
  })
})
