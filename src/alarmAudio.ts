export type AlarmLevel = 'normal' | 'caution' | 'critical'
export type AlarmAudioStatus = 'locked' | 'ready' | 'unavailable'

// Synthesized, Apollo-inspired double beep, not a recording of the original alarm.
// Caution is deliberately lower, quieter and rounder than the master warning.
export const alarmTones = {
  critical: { frequencies: [800, 1000], gain: 0.12, period: 1.2, pulses: [0, 0.34], duration: 0.22, attack: 0.012, release: 0.035 },
  caution: { frequencies: [440], gain: 0.055, period: 2.5, pulses: [0, 0.65], duration: 0.42, attack: 0.035, release: 0.22 },
} as const

export function alarmSamples(level: Exclude<AlarmLevel, 'normal'>, sampleRate: number) {
  const tone = alarmTones[level]
  const samples = new Float32Array(Math.ceil(tone.period * sampleRate))
  for (const start of tone.pulses) {
    const offset = Math.round(start * sampleRate)
    for (let i = 0; i < tone.duration * sampleRate; i++) {
      const time = i / sampleRate
      const envelope = Math.max(0, Math.min(1, time / tone.attack, (tone.duration - time) / tone.release))
      const wave = tone.frequencies.reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * time), 0) / tone.frequencies.length
      samples[offset + i] = wave * envelope * tone.gain
    }
  }
  return samples
}

export function audibleAlarmLevel(level: AlarmLevel, stamp: string | undefined, manual: boolean, now = Date.now()): AlarmLevel {
  const age = now - Date.parse(stamp || '')
  // Last-known telemetry remains visible, but must not sound like a live emergency.
  return manual || (Number.isFinite(age) && age >= -60_000 && age <= 30_000) ? level : 'normal'
}

export function createAlarmAudio(createContext: () => AudioContext, onStatus: (status: AlarmAudioStatus) => void) {
  let context: AudioContext | undefined
  let source: AudioBufferSourceNode | undefined
  let playing: AlarmLevel = 'normal'
  let level: AlarmLevel = 'normal'
  let enabled = false
  let muted = false
  let disposed = false
  let unlocking: Promise<void> | undefined
  let status: AlarmAudioStatus = 'locked'
  const buffers = new Map<AlarmLevel, AudioBuffer>()
  const report = (next: AlarmAudioStatus) => {
    if (!disposed && status !== next) { status = next; onStatus(next) }
  }
  const stop = () => {
    if (source) {
      source.stop()
      source.disconnect()
      source = undefined
    }
    playing = 'normal'
  }
  const sync = () => {
    const next = !disposed && enabled && !muted && context?.state === 'running' ? level : 'normal'
    if (next === playing) return
    stop()
    if (next === 'normal' || !context) return
    try {
      let buffer = buffers.get(next)
      if (!buffer) {
        const samples = alarmSamples(next, context.sampleRate)
        buffer = context.createBuffer(1, samples.length, context.sampleRate)
        buffer.copyToChannel(samples, 0)
        buffers.set(next, buffer)
      }
      source = context.createBufferSource()
      source.buffer = buffer
      // Audio-thread looping avoids timer jitter/bursts in background tabs.
      source.loop = true
      source.connect(context.destination)
      source.start()
      playing = next
    } catch {
      stop()
      report('unavailable')
    }
  }
  return {
    setAlarm(next: AlarmLevel, nextEnabled: boolean, nextMuted: boolean) {
      level = next; enabled = nextEnabled; muted = nextMuted
      sync()
    },
    silence() { muted = true; sync() },
    unlock(): Promise<void> {
      if (disposed) return Promise.resolve()
      if (unlocking) return unlocking
      try {
        // This call, including resume(), runs directly inside a user gesture.
        if (!context) {
          context = createContext()
          context.onstatechange = () => {
            report(context?.state === 'running' ? 'ready' : 'locked')
            sync()
          }
        }
        const resumed = context.state === 'running' ? Promise.resolve() : context.resume()
        unlocking = resumed.then(() => {
          report(context?.state === 'running' ? 'ready' : 'locked')
          sync()
        }).catch(() => { report('locked') }).finally(() => { unlocking = undefined })
        return unlocking
      } catch {
        report('unavailable')
        return Promise.resolve()
      }
    },
    dispose() {
      disposed = true
      stop()
      buffers.clear()
      if (context) {
        context.onstatechange = null
        void context.close().catch(() => {})
      }
    },
  }
}
