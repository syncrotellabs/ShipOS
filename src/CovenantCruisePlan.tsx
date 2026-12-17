import { useEffect, useId, useState } from 'react'
import type { CovenantCruisePlan as CruisePlan } from './covenant'
import './covenant-timing.css'

type Unit = CruisePlan['unit']
type Amount = { text: string; minutes: number | undefined }
type Draft = { mode: CruisePlan['mode']; unit: Unit; minimum: Amount; maximum: Amount }
type Notice = { text: string; error?: boolean }

const MAX_MINUTES = 525_600
const factor = (unit: Unit) => unit === 'days' ? 1440 : 60
const key = (plan: CruisePlan | undefined) => plan ? JSON.stringify([plan.mode, plan.unit, plan.minMinutes ?? null, plan.maxMinutes ?? null]) : 'null'
const snapshot = (plan: CruisePlan | undefined) => plan ? { ...plan } : undefined
const amount = (minutes: number, unit: Unit): Amount => ({ text: String(minutes / factor(unit)), minutes })
const readAmount = (text: string, unit: Unit): Amount => ({ text, minutes: text.trim() ? Number(text) * factor(unit) : undefined })
const converted = (value: Amount, unit: Unit): Amount => value.minutes !== undefined && Number.isFinite(value.minutes) ? amount(value.minutes, unit) : value
const initialDraft = (plan: CruisePlan | undefined): Draft => {
  const unit = plan?.unit ?? 'days'
  return { mode: plan?.mode ?? 'open', unit, minimum: amount(plan?.minMinutes ?? 1440, unit), maximum: amount(plan?.maxMinutes ?? Math.max(plan?.minMinutes ?? 0, 10080), unit) }
}

export function cruisePlanFromDraft(draft: Draft): CruisePlan {
  if (draft.mode === 'open') return { mode: 'open', unit: draft.unit }
  const minimum = draft.minimum.minutes
  if (minimum === undefined || !Number.isFinite(minimum) || minimum < 1 || minimum > MAX_MINUTES) throw new Error('Enter a cruise duration between 1 minute and 365 days. Fractions of hours or days are welcome.')
  if (draft.mode === 'target') return { mode: 'target', unit: draft.unit, minMinutes: minimum }
  const maximum = draft.maximum.minutes
  if (maximum === undefined || !Number.isFinite(maximum) || maximum < 1 || maximum > MAX_MINUTES) throw new Error('Enter an upper duration between 1 minute and 365 days.')
  if (maximum < minimum) throw new Error('The upper duration must be at least the lower duration.')
  return { mode: 'range', unit: draft.unit, minMinutes: minimum, maxMinutes: maximum }
}

export type CovenantCruisePlanProps = {
  plan: CruisePlan | undefined
  readOnly: boolean
  onSave: (plan: CruisePlan, expectedPlan: CruisePlan | undefined) => void
}

export function CovenantCruisePlan({ plan, readOnly, onSave }: CovenantCruisePlanProps) {
  const headingId = useId()
  const helpId = useId()
  const [baseline, setBaseline] = useState(() => snapshot(plan))
  const [draft, setDraft] = useState(() => initialDraft(plan))
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const currentKey = key(plan)
  const baselineKey = key(baseline)
  const conflict = currentKey !== baselineKey && dirty

  useEffect(() => {
    if (!dirty && currentKey !== baselineKey) {
      setBaseline(snapshot(plan))
      setDraft(initialDraft(plan))
      setNotice(null)
    }
  }, [plan, currentKey, baselineKey, dirty])

  const update = (next: Draft) => { setDraft(next); setDirty(true); setNotice(null) }
  const reload = () => { setBaseline(snapshot(plan)); setDraft(initialDraft(plan)); setDirty(false); setNotice(null) }
  const save = () => {
    if (readOnly || conflict) return
    try {
      const next = cruisePlanFromDraft(draft)
      onSave(next, snapshot(baseline))
      setBaseline(snapshot(next))
      setDraft(initialDraft(next))
      setDirty(false)
      setNotice({ text: 'Cruise plan saved. Your stops can come later.' })
    } catch (error) { setNotice({ text: error instanceof Error ? error.message : 'The cruise plan could not be saved.', error: true }) }
  }

  return <section className="covenantPanel covenantCruisePlan" aria-labelledby={headingId}>
    <div className="covenantTimingHeading"><span className="covenantEyebrow">Time first. Destinations later.</span><h3 id={headingId}>How long are we cruising?</h3><p className="covenantMuted">Set the pace before registering a vessel or choosing a single stop. Leave room for a good detour.</p></div>
    <div className="covenantTimingFields">
      <label className="covenantTimingMode">Cruise style<select disabled={readOnly} value={draft.mode} onChange={event => update({ ...draft, mode: event.target.value as CruisePlan['mode'] })} aria-describedby={helpId}><option value="open">Open-ended — we’ll get there when we get there</option><option value="target">Rough target</option><option value="range">Flexible range</option></select></label>
      <label className="covenantTimingUnit">Cruise duration units<select disabled={readOnly} value={draft.unit} onChange={event => { const unit = event.target.value as Unit; update({ ...draft, unit, minimum: converted(draft.minimum, unit), maximum: converted(draft.maximum, unit) }) }}><option value="hours">Hours</option><option value="days">Days</option></select></label>
      {draft.mode !== 'open' && <label>{draft.mode === 'target' ? 'Rough cruise duration' : 'Cruise duration from'} ({draft.unit})<input type="number" min={1 / factor(draft.unit)} max={MAX_MINUTES / factor(draft.unit)} step="any" inputMode="decimal" disabled={readOnly} value={draft.minimum.text} onChange={event => update({ ...draft, minimum: readAmount(event.target.value, draft.unit) })} aria-describedby={helpId} /></label>}
      {draft.mode === 'range' && <label>Cruise duration to ({draft.unit})<input type="number" min={1 / factor(draft.unit)} max={MAX_MINUTES / factor(draft.unit)} step="any" inputMode="decimal" disabled={readOnly} value={draft.maximum.text} onChange={event => update({ ...draft, maximum: readAmount(event.target.value, draft.unit) })} aria-describedby={helpId} /></label>}
    </div>
    <p id={helpId} className="covenantTimingHint">{draft.mode === 'open' ? 'No countdown and no required arrival time. ' : 'Hours and days can be fractional—try 1.5 days. '}This is a flexible whole-cruise budget, including every listed stopover—not a deadline, an autopilot command, or a game-clock timer.</p>
    {conflict && <div className="covenantNotice isError" role="alert">This cruise plan changed in another view. Your draft is still here; reload the saved plan before making further changes.<button type="button" className="covenantQuiet" onClick={reload}>Reload saved cruise plan</button></div>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={`covenantNotice ${notice.error ? 'isError' : ''}`}>{notice.text}</p>}
    <div className="covenantActions"><button type="button" className="covenantPrimary" disabled={readOnly || conflict} onClick={save}>Save cruise plan</button><button type="button" className="covenantQuiet" disabled={!dirty && !conflict} onClick={reload}>Reset edits</button>{dirty && !conflict && <span className="covenantTimingUnsaved">Unsaved cruise plan</span>}</div>
  </section>
}
