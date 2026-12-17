import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { alarmSamples, alarmTones, audibleAlarmLevel, createAlarmAudio } from '../src/alarmAudio.ts'

function fixture(resume) {
  const sources = [], buffers = [], statuses = []
  let created = 0
  const context = {
    sampleRate: 8000, state: 'suspended', destination: {}, onstatechange: null,
    resume: resume || (async () => { context.state = 'running'; context.onstatechange?.() }),
    close: async () => { context.state = 'closed' },
    createBuffer: (channels, length, sampleRate) => {
      const buffer = { channels, length, sampleRate, copyToChannel: samples => { buffer.samples = samples } }
      buffers.push(buffer); return buffer
    },
    createBufferSource: () => {
      const source = { starts: 0, stops: 0, disconnects: 0, connect() {}, start() { this.starts++ }, stop() { this.stops++ }, disconnect() { this.disconnects++ } }
      sources.push(source); return source
    },
  }
  const audio = createAlarmAudio(() => { created++; return context }, status => statuses.push(status))
  return { audio, context, sources, buffers, statuses, created: () => created }
}

test('alarm tones are bounded, click-free pulses; caution is lower and quieter', () => {
  for (const level of ['critical', 'caution']) {
    const tone = alarmTones[level], samples = alarmSamples(level, 8000)
    assert.equal(samples.length, 8000 * tone.period)
    assert.equal(samples[0], 0)
    assert.equal(samples.at(-1), 0)
    assert.ok(samples.some(sample => sample > 0.01))
    assert.ok(samples.every(sample => Number.isFinite(sample) && Math.abs(sample) <= tone.gain))
    const afterPulse = samples.slice(Math.ceil((tone.pulses.at(-1) + tone.duration) * 8000))
    assert.ok(afterPulse.every(sample => sample === 0), 'silence between repeats')
  }
  assert.ok(alarmTones.caution.gain < alarmTones.critical.gain)
  assert.ok(Math.max(...alarmTones.caution.frequencies) < Math.min(...alarmTones.critical.frequencies))
})

test('only live telemetry or an explicit local test can sound; stale packets remain silent', () => {
  const now = Date.now()
  for (const level of ['critical', 'caution']) {
    assert.equal(audibleAlarmLevel(level, new Date(now - 2000).toISOString(), false, now), level)
    assert.equal(audibleAlarmLevel(level, new Date(now - 30001).toISOString(), false, now), 'normal')
    assert.equal(audibleAlarmLevel(level, undefined, false, now), 'normal')
    assert.equal(audibleAlarmLevel(level, 'bad date', false, now), 'normal')
    assert.equal(audibleAlarmLevel(level, new Date(now + 60001).toISOString(), false, now), 'normal')
    assert.equal(audibleAlarmLevel(level, undefined, true, now), level)
  }
})

test('audio needs a gesture, loops without stacking on packet updates, and follows alarm priority', async () => {
  const f = fixture()
  f.audio.setAlarm('caution', true, false)
  assert.equal(f.created(), 0, 'never open an audio context during render or polling')
  await f.audio.unlock()
  assert.equal(f.created(), 1)
  assert.deepEqual(f.statuses, ['ready'])
  assert.equal(f.sources.length, 1)
  assert.equal(f.sources[0].loop, true)
  f.audio.setAlarm('caution', true, false)
  await f.audio.unlock()
  assert.equal(f.sources.length, 1, 'repeated gestures and packets do not restart audio')
  f.audio.setAlarm('critical', true, false)
  assert.equal(f.sources[0].stops, 1)
  assert.equal(f.sources[0].disconnects, 1)
  assert.equal(f.sources.length, 2)
  f.audio.setAlarm('normal', true, false)
  assert.equal(f.sources[1].stops, 1, 'acknowledgement / caution expiry stops the tone')
  f.audio.dispose()
  assert.equal(f.context.state, 'closed')
})

test('mute and disabled preferences silence both tones without changing the active alarm', async () => {
  const f = fixture()
  await f.audio.unlock()
  f.audio.setAlarm('critical', false, false)
  assert.equal(f.sources.length, 0)
  f.audio.setAlarm('critical', true, true)
  assert.equal(f.sources.length, 0)
  f.audio.setAlarm('critical', true, false)
  assert.equal(f.sources.length, 1)
  f.audio.silence()
  assert.equal(f.sources[0].stops, 1)
  await f.audio.unlock()
  assert.equal(f.sources.length, 1, 'a gesture cannot bypass mute')
  f.audio.setAlarm('critical', true, false)
  assert.equal(f.sources.length, 2, 'unmute resumes the still-active alarm')
  assert.equal(f.buffers.length, 1, 'reuse generated samples')
  f.audio.setAlarm('critical', false, false)
  assert.equal(f.sources[1].stops, 1)
  f.audio.dispose()
})

test('late audio unlock cannot resurrect muted, cleared or disposed alarms', async () => {
  for (const action of ['mute', 'clear', 'dispose']) {
    let finish
    const f = fixture(() => new Promise(resolve => { finish = () => { f.context.state = 'running'; resolve() } }))
    f.audio.setAlarm('critical', true, false)
    const pending = f.audio.unlock()
    if (action === 'mute') f.audio.silence()
    else if (action === 'clear') f.audio.setAlarm('normal', true, false)
    else f.audio.dispose()
    finish(); await pending
    assert.equal(f.sources.length, 0)
    f.audio.dispose()
  }
})

test('unsupported audio, rejected autoplay and interrupted contexts fail without breaking alarms', async () => {
  const unavailable = []
  const missing = createAlarmAudio(() => { throw Error('Unsupported') }, status => unavailable.push(status))
  missing.setAlarm('critical', true, false)
  await missing.unlock()
  assert.deepEqual(unavailable, ['unavailable'])
  missing.dispose()
  const rejected = fixture(async () => { throw Error('Autoplay blocked') })
  await rejected.audio.unlock()
  assert.equal(rejected.sources.length, 0)
  rejected.audio.dispose()
  const f = fixture()
  f.audio.setAlarm('critical', true, false)
  await f.audio.unlock()
  f.context.state = 'suspended'; f.context.onstatechange()
  assert.equal(f.sources[0].stops, 1)
  assert.equal(f.statuses.at(-1), 'locked')
  await f.audio.unlock()
  assert.equal(f.sources.length, 2)
  f.audio.dispose()
})

test('mute is browser-local, adjacent to Preferences, and never acknowledges the alarm', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const state = await readFile(new URL('../src/localState.ts', import.meta.url), 'utf8')
  const hook = await readFile(new URL('../src/useAlarmAudio.ts', import.meta.url), 'utf8')
  assert.match(source, /useAlarmAudio\(masterAlarm.level, alarmSoundUplinkEnabled, alarmAudioMuted/)
  assert.match(state.slice(state.indexOf('const localKeys'), state.indexOf('const shared')), /shipos-alarm-audio-muted/)
  assert.match(source, /Preference \{alarmSoundUplinkEnabled[\s\S]*?<\/button>\s*<button[\s\S]*?aria-label="Mute browser alarm tones"/)
  assert.match(source, /aria-pressed=\{alarmAudioMuted\}/)
  assert.doesNotMatch(source.slice(source.indexOf('const toggleAlarmMute'), source.indexOf('const toggleAlarmMute') + 240), /setMasterAlarm|resetMasterAlarm/)
  assert.match(hook, /event.isTrusted/)
  assert.match(hook, /audio.dispose\(\)/)
  assert.match(hook, /audibleAlarmLevel\(level, stamp, manual\)/)
})
