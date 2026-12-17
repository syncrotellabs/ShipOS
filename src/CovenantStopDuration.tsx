import { useEffect, useId, useState } from 'react'
import './covenant-timing.css'

type Unit = 'minutes' | 'hours' | 'days'
type Draft = { unit: Unit; text: string; minutes: number | undefined }
const MAX_MINUTES = 525_600
const factor = (unit: Unit) => unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1
const initialDraft = (minutes: number): Draft => {
  const unit = minutes >= 1440 ? 'days' : 'hours'
  return { unit, text: String(minutes / factor(unit)), minutes }
}

export function validStopMinutes(minutes: number | undefined): number {
  if (minutes === undefined || !Number.isFinite(minutes) || minutes < 0 || minutes > MAX_MINUTES) throw new Error('Enter a stopover from 0 to 365 days. Fractions of hours or days are welcome.')
  return minutes
}

export type CovenantStopDurationProps = {
  stopId: string
  name: string
  minutes: number
  readOnly: boolean
  onSave: (minutes: number, expectedMinutes: number) => void
}

export function CovenantStopDuration({ stopId, name, minutes, readOnly, onSave }: CovenantStopDurationProps) {
  const helpId = useId()
  const [baseline, setBaseline] = useState({ stopId, minutes })
  const [draft, setDraft] = useState(() => initialDraft(minutes))
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const changed = baseline.stopId !== stopId || baseline.minutes !== minutes
  const conflict = changed && dirty

  useEffect(() => {
    if (changed && !dirty) {
      setBaseline({ stopId, minutes })
      setDraft(initialDraft(minutes))
      setNotice(null)
    }
  }, [changed, dirty, stopId, minutes])

  const update = (next: Draft) => { setDraft(next); setDirty(true); setNotice(null) }
  const reload = () => { setBaseline({ stopId, minutes }); setDraft(initialDraft(minutes)); setDirty(false); setNotice(null) }
  const save = () => {
    if (readOnly || conflict) return
    try {
      const next = validStopMinutes(draft.minutes)
      onSave(next, baseline.minutes)
      setBaseline({ stopId, minutes: next })
      setDirty(false)
      setNotice({ text: 'Stopover saved.' })
    } catch (error) { setNotice({ text: error instanceof Error ? error.message : 'The stopover could not be saved.', error: true }) }
  }

  return <div className="covenantStopDuration" role="group" aria-label={`Stopover at ${name}`}>
    <div className="covenantStopDurationFields">
      <label>Stopover at {name} ({draft.unit})<input aria-label={`Stopover duration at ${name} (${draft.unit})`} aria-describedby={helpId} type="number" min="0" max={MAX_MINUTES / factor(draft.unit)} step="any" inputMode="decimal" disabled={readOnly} value={draft.text} onChange={event => update({ ...draft, text: event.target.value, minutes: event.target.value.trim() ? Number(event.target.value) * factor(draft.unit) : undefined })} /></label>
      <label>Duration units<select aria-label={`Stopover units at ${name}`} disabled={readOnly} value={draft.unit} onChange={event => { const unit = event.target.value as Unit; update({ ...draft, unit, text: draft.minutes !== undefined && Number.isFinite(draft.minutes) ? String(draft.minutes / factor(unit)) : draft.text }) }}><option value="hours">Hours</option><option value="days">Days</option><option value="minutes">Minutes (precise)</option></select></label>
      <button type="button" className="covenantPrimary" disabled={readOnly || conflict || !dirty} onClick={save} aria-label={`Save stopover at ${name}`}>Save stopover</button>
      {dirty && <button type="button" className="covenantQuiet" onClick={reload} aria-label={`Reset stopover edits at ${name}`}>Reset edits</button>}
    </div>
    <p id={helpId} className="covenantTimingHint">Take an hour, a few days, or something in between. Zero means no planned stay. Bookings do not lock your stopover time.</p>
    {conflict && <div className="covenantNotice isError" role="alert">The saved stopover at {name} changed in another view. Your draft has not been replaced.<button type="button" className="covenantQuiet" onClick={reload} aria-label={`Reload saved stopover at ${name}`}>Reload saved stopover</button></div>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={`covenantNotice ${notice.error ? 'isError' : ''}`}>{notice.text}</p>}
  </div>
}
