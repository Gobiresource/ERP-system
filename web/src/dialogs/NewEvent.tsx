import { useState } from 'react'
import type { CalEvent, EventKind, Id } from '../lib/types'
import { actions, scoped, useApp } from '../lib/store'
import { here, placeFor } from '../lib/company'
import { close, open, toast } from '../lib/ui'
import { collator, duration, today } from '../lib/format'
import { KIND } from '../ui/bits'
import { Field, FormSheet, fieldAria, type Errors } from '../ui/FormSheet'
import { PeoplePick } from '../ui/PeoplePick'
import { CompanyField } from '../ui/Company'
import { EventDrawer } from './EventDrawer'

const LENGTHS = [15, 30, 45, 60, 90, 120, 180]

/** «Шинэ тов»; with `id`, an entry changed, which stays in its ХХК */
export function NewEvent({ defaults = {}, id }: { defaults?: Partial<CalEvent>; id?: Id }) {
  const s = useApp()
  const sc = scoped(s)
  const was = s.events.find(e => e.id === id)
  const from = was ?? defaults
  const [date0, time0 = '10:00'] = (from.start ?? `${today()}T10:00`).split('T')
  const [f, setF] = useState({
    title: from.title ?? '', date: date0, time: time0, minutes: String(from.minutes ?? 30),
    kind: (from.kind ?? 'meeting') as EventKind, project: from.project ?? '', where: from.where ?? '',
    attendees: from.attendees ?? [s.me], company: from.company ?? s.company,
  })
  // A project's event goes into the project's ХХК; any other into one where all its people work, and I do
  const project = sc.project(f.project || undefined)
  const place = placeFor(s, f.attendees, project?.company ?? f.company)
  const company = was?.company ?? project?.company ?? place.company
  const people = sc.people
    .filter(p => (!was && !project) || p.companies.includes(company) || f.attendees.includes(p.id))
    .sort((a, b) => collator.compare(a.given, b.given))
  const lengths = LENGTHS.includes(Number(f.minutes)) ? LENGTHS : [...LENGTHS, Number(f.minutes)].sort((a, b) => a - b)
  const [errors, setErrors] = useState<Errors>({})
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF({ ...f, [k]: e.target.value })
    if (errors[`ne-${k}`]) setErrors(({ [`ne-${k}`]: _, ...rest }) => rest)
  }
  const toggle = (id: Id) => {
    setF({ ...f, attendees: f.attendees.includes(id) ? f.attendees.filter(x => x !== id) : [...f.attendees, id] })
    setErrors(({ 'ne-attendees': _, ...rest }) => rest)
  }

  const submit = () => {
    const e: Errors = {}
    if (!f.title.trim()) e['ne-title'] = 'Товын нэрийг бичнэ үү.'
    if (!f.date) e['ne-date'] = 'Огноог сонгоно уу.'
    if (!f.time) e['ne-time'] = 'Эхлэх цагийг сонгоно уу.'
    if (!was && !place.fits.includes(company)) e['ne-attendees'] = project ? 'Энэ төслийн компанид ажилладаг хүмүүсийг сонгоно уу.' : 'Сонгосон хүмүүс нэг компанид хамт ажилладаггүй. Нэг компанид ажилладаг хүмүүсийг сонгоно уу.'
    setErrors(e)
    if (Object.keys(e).length) return false
    const what = { title: f.title.trim(), start: `${f.date}T${f.time}`, minutes: Number(f.minutes), kind: f.kind, project: f.project || undefined, where: f.where.trim() || undefined, attendees: f.attendees }
    if (was) actions.updateEvent(was.id, what)
    else actions.addEvent({ ...what, company })
    toast(was ? 'Өөрчлөлт хадгалагдлаа.' : 'Тов нэмэгдлээ.')
    return true
  }

  // Removed by someone else meanwhile: its window says so
  if (id && !was) return <EventDrawer id={id} />

  return (
    // Changing an entry goes back to it, saved or not
    <FormSheet title={was ? 'Тов засах' : 'Шинэ тов'} submit={was ? 'Хадгалах' : 'Нэмэх'} onSubmit={submit} onClose={was ? () => open({ kind: 'event', id: was.id }) : close} errors={errors}>
      <Field id="ne-title" label="Нэр" error={errors['ne-title']} wide>
        <input {...fieldAria('ne-title', errors['ne-title'])} value={f.title} onChange={set('title')} placeholder="Төслийн хэлэлцүүлэг" data-autofocus />
      </Field>
      <Field id="ne-date" label="Огноо" error={errors['ne-date']}>
        <input {...fieldAria('ne-date', errors['ne-date'])} type="date" value={f.date} onChange={set('date')} />
      </Field>
      <Field id="ne-time" label="Эхлэх цаг" error={errors['ne-time']}>
        <input {...fieldAria('ne-time', errors['ne-time'])} type="time" step={900} value={f.time} onChange={set('time')} />
      </Field>
      <Field id="ne-minutes" label="Үргэлжлэх хугацаа">
        <select id="ne-minutes" value={f.minutes} onChange={set('minutes')}>
          {lengths.map(m => <option key={m} value={m}>{duration(m)}</option>)}
        </select>
      </Field>
      <Field id="ne-kind" label="Төрөл">
        <select id="ne-kind" value={f.kind} onChange={set('kind')}>
          {(Object.keys(KIND) as EventKind[]).map(k => <option key={k} value={k}>{KIND[k]}</option>)}
        </select>
      </Field>
      <Field id="ne-project" label="Төсөл">
        <select id="ne-project" value={f.project} onChange={set('project')}>
          <option value="">Төсөлгүй</option>
          {sc.projects.filter(p => (p.status !== 'done' || p.id === f.project) && (!was || p.company === company)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      {!was && <CompanyField id="ne-company" value={company} among={project ? [company] : place.fits.length ? place.fits : here(s)} onChange={id => setF({ ...f, company: id })} />}
      <Field id="ne-where" label="Байршил" optional>
        <input id="ne-where" value={f.where} onChange={set('where')} placeholder="Хурлын өрөө 1" />
      </Field>
      <fieldset className="field field--wide" id="ne-attendees" tabIndex={-1}>
        <legend className="field__label">Оролцогчид</legend>
        {errors['ne-attendees'] && <span className="field__error">{errors['ne-attendees']}</span>}
        <PeoplePick people={people} value={f.attendees} onToggle={toggle} />
      </fieldset>
    </FormSheet>
  )
}
