// A new person in an ХХК (Баг, Удирдлага): who they are, the phone number and first password they sign in with, and
// their rights there. Only an admin of the ХХК adds people; the password is kept only as its hash (lib/access.ts). With
// a server nobody gives a password: the person gets a sign-in link and makes their own (docs/decisions.md, 2026-11-16).
import { useState } from 'react'
import { actions, getState, pickable, useApp } from '../lib/store'
import { closeOnly, open, setActAs, toast } from '../lib/ui'
import { joinUrl, link } from '../lib/sync'
import { PHONE_FORMAT, PHONE_TAKEN, PRESETS, accessOf, isPhone, loginKey, strongEnough } from '../lib/access'
import { collator, short } from '../lib/format'
import type { Id, State } from '../lib/types'
import { Field, FormSheet, fieldAria, type Errors } from '../ui/FormSheet'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** The choice of Хэлтэс that asks for a new one's name */
const NEW = '+'
/** An ХХК's departments so far: those its people are in, and those of Хүний нөөц → Бүтэц */
const teamsOf = (s: State, co: Id) =>
  [...new Set([...s.people.filter(p => p.companies.includes(co) && pickable(p)).map(p => p.team), ...s.departments.filter(d => d.company === co).map(d => d.name)])].filter(Boolean).sort(collator.compare)

export function Invite() {
  const s = useApp()
  // Any ХХК the person is an admin of, picked here, not only the one open (the owner's wish, docs/decisions.md, 2026-12-13)
  const choices = s.companies.filter(c => accessOf(s, s.me, c.id).admin)
  const [co, setCo] = useState(s.company)
  const teams = teamsOf(s, co)
  const [f, setF] = useState({ given: '', family: '', email: '', role: '', team: teams[0] ?? NEW, newTeam: '', phone: '', password: '', preset: 'staff' })
  const [errors, setErrors] = useState<Errors>({})
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    const v = e.target.value
    setF(x => ({ ...x, [k]: v }))
    if (errors[`inv-${k}`]) setErrors(({ [`inv-${k}`]: _, ...rest }) => rest)
  }
  /** Another ХХК: its departments to choose from */
  const pick = (e: { target: { value: string } }) => {
    const next = e.target.value
    setCo(next)
    setF(x => ({ ...x, team: teamsOf(s, next)[0] ?? NEW }))
    setErrors(({ 'inv-newTeam': _, ...rest }) => rest)
  }

  const submit = () => {
    const e: Errors = {}
    const login = loginKey(f.phone)
    const team = f.team === NEW ? f.newTeam.trim() : f.team
    if (!f.given.trim()) e['inv-given'] = 'Нэрийг бичнэ үү.'
    if (!f.family.trim()) e['inv-family'] = 'Эцэг/эхийн нэрийг бичнэ үү.'
    if (!f.email.trim()) e['inv-email'] = 'Имэйл хаягийг бичнэ үү.'
    else if (!EMAIL.test(f.email.trim())) e['inv-email'] = 'Имэйл хаягийг зөв бичнэ үү, жишээ нь bold@example.mn.'
    if (!team) e['inv-newTeam'] = 'Хэлтсийн нэрийг бичнэ үү.'
    if (!login) e['inv-phone'] = 'Утасны дугаарыг бичнэ үү.'
    else if (!isPhone(login)) e['inv-phone'] = PHONE_FORMAT
    else if (getState().people.some(p => p.account?.login === login)) e['inv-phone'] = PHONE_TAKEN
    if (link.on) { /* the person makes their own */ }
    else if (!f.password) e['inv-password'] = 'Түр нууц үгийг бичнэ үү.'
    else if (!strongEnough(f.password)) e['inv-password'] = 'Нууц үг 8-аас доошгүй тэмдэгттэй, үсэг, тоо хоёулаа орсон байх ёстой.'
    setErrors(e)
    if (Object.keys(e).length) return false
    const access = PRESETS.find(p => p.key === f.preset)!.access
    const company = s.companies.find(c => c.id === co)!
    actions.invite({ given: f.given.trim(), family: f.family.trim(), email: f.email.trim(), role: f.role.trim() || 'Ажилтан', team }, login, f.password, { ...access }, co)
      .then(p => {
        if (!p || 'error' in p) return toast(p ? p.error : 'Танд хэрэглэгч нэмэх эрх алга.', { kind: 'warn' })
        // The person is in the chosen ХХК's lists: the app goes there, as from the ХХК switcher
        const moved = co !== getState().company
        if (moved) { setActAs(null); actions.switchCompany(co) }
        const switched = `Компани солигдлоо: ${company.name}.`
        if (p.link) {
          open({ kind: 'signinLink', id: p.id, url: joinUrl(p.link) })
          if (moved) toast(switched, { kind: 'info' })
        } else toast(`${short(p)} нэмэгдлээ. ${login} дугаар, түр нууц үгээрээ нэвтэрнэ.${moved ? ` ${switched}` : ''}`)
      })
    return true
  }
  const where = choices.length > 1 ? 'сонгосон компанид' : 'энэ ХХК-д'

  return (
    // The link window may open before this one has finished sliding away: closing this must not close that
    <FormSheet title="Хэрэглэгч нэмэх" submit="Нэмэх" onSubmit={submit} onClose={() => closeOnly('invite')} errors={errors}
      sub={link.on ? `Шинэ хэрэглэгч ${where} нэмэгдэнэ. Дараа нь үүсэх холбоосыг хэрэглэгчид илгээнэ үү: хэрэглэгч нууц үгээ өөрөө үүсгээд нэвтэрнэ.` : `Шинэ хэрэглэгч ${where} нэмэгдэж, доорх утасны дугаар, нууц үгээр нэвтэрнэ.`}>
      <Field id="inv-given" label="Нэр" error={errors['inv-given']}>
        <input {...fieldAria('inv-given', errors['inv-given'])} value={f.given} onChange={set('given')} autoComplete="off" placeholder="Сараа" data-autofocus />
      </Field>
      <Field id="inv-family" label="Эцэг/эхийн нэр" error={errors['inv-family']}>
        <input {...fieldAria('inv-family', errors['inv-family'])} value={f.family} onChange={set('family')} autoComplete="off" placeholder="Бат" />
      </Field>
      <Field id="inv-email" label="Имэйл" error={errors['inv-email']} wide>
        <input {...fieldAria('inv-email', errors['inv-email'])} type="email" inputMode="email" value={f.email} onChange={set('email')} autoComplete="off" placeholder="saraa@example.mn" />
      </Field>
      {choices.length > 1 && (
        <Field id="inv-company" label="Компани" hint="Эрх зөвхөн энэ компанид хамаарна. Бусад компанийг дараа нь хэрэглэгчийн хуудасны «Харьяалагдах компаниуд»-аас нэмнэ." wide>
          <select {...fieldAria('inv-company', undefined, true)} value={co} onChange={pick}>
            {choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      )}
      <Field id="inv-role" label="Албан тушаал" optional>
        <input id="inv-role" value={f.role} onChange={set('role')} placeholder="Нягтлан бодогч" />
      </Field>
      <Field id="inv-team" label="Хэлтэс">
        <select id="inv-team" value={f.team} onChange={set('team')}>
          {teams.map(t => <option key={t}>{t}</option>)}
          <option value={NEW}>Шинэ хэлтэс…</option>
        </select>
      </Field>
      {f.team === NEW && (
        <Field id="inv-newTeam" label="Шинэ хэлтсийн нэр" error={errors['inv-newTeam']} wide>
          <input {...fieldAria('inv-newTeam', errors['inv-newTeam'])} value={f.newTeam} onChange={set('newTeam')} autoComplete="off" />
        </Field>
      )}
      <Field id="inv-phone" label="Утасны дугаар" hint="Хэрэглэгч энэ дугаараар нэвтэрнэ." error={errors['inv-phone']} wide={link.on}>
        <input {...fieldAria('inv-phone', errors['inv-phone'], true)} type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="off" placeholder="99112233" />
      </Field>
      {!link.on && (
        <Field id="inv-password" label="Түр нууц үг" hint="Хэрэглэгч нэвтэрсний дараа Тохиргооноос солино." error={errors['inv-password']}>
          <input {...fieldAria('inv-password', errors['inv-password'], true)} type="text" value={f.password} onChange={set('password')} autoComplete="new-password" spellCheck={false} />
        </Field>
      )}
      <Field id="inv-preset" label="Эрх" hint={PRESETS.find(p => p.key === f.preset)?.hint} wide>
        <select {...fieldAria('inv-preset', undefined, true)} value={f.preset} onChange={set('preset')}>
          {PRESETS.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
      </Field>
    </FormSheet>
  )
}
