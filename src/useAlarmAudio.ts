import { useCallback, useEffect, useRef, useState } from 'react'
import { audibleAlarmLevel, createAlarmAudio, type AlarmAudioStatus, type AlarmLevel } from './alarmAudio'

export function useAlarmAudio(level: AlarmLevel, enabled: boolean, muted: boolean, stamp: string | undefined, manual: boolean) {
  const controller = useRef<ReturnType<typeof createAlarmAudio> | null>(null)
  const preferences = useRef({ enabled, muted })
  const [status, setStatus] = useState<AlarmAudioStatus>('locked')
  useEffect(() => { preferences.current = { enabled, muted } }, [enabled, muted])
  useEffect(() => {
    const audio = createAlarmAudio(() => new AudioContext(), setStatus)
    controller.current = audio
    const unlock = (event: Event) => {
      if (event.isTrusted && preferences.current.enabled && !preferences.current.muted) void audio.unlock()
    }
    const silence = () => audio.silence()
    document.addEventListener('click', unlock)
    document.addEventListener('keyup', unlock)
    window.addEventListener('pagehide', silence)
    return () => {
      document.removeEventListener('click', unlock)
      document.removeEventListener('keyup', unlock)
      window.removeEventListener('pagehide', silence)
      audio.dispose()
      controller.current = null
    }
  }, [])
  useEffect(() => {
    const sync = () => controller.current?.setAlarm(audibleAlarmLevel(level, stamp, manual), enabled, muted)
    sync()
    // Expire audio even when no more packets arrive. Visual acknowledgement is unchanged.
    const timer = window.setInterval(sync, 1000)
    return () => window.clearInterval(timer)
  }, [level, enabled, muted, stamp, manual])
  const unlock = useCallback(() => { void controller.current?.unlock() }, [])
  const silence = useCallback(() => controller.current?.silence(), [])
  return { status, unlock, silence }
}
