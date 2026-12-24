// Нэвтрэх эрх өгөх (Удирдлага, an employee's page): the person's main ХХК and the others, who they are, the phone number
// they sign in with, and their rights. An employee is registered once, in Хүний нөөц: here they are chosen from there,
// and their position and department stay that record's (the owner's wish, docs/decisions.md, 2026-12-23). Only who
// gives access in each ХХК does this (grants); the password is kept only as its hash (both lib/access.ts). With a server
// nobody gives a password: the person gets a sign-in link and makes their own (docs/decisions.md, 2026-11-16).
import { useState } from 'react'
import '../styles/screens/admin.css'
import { actions, getState, useApp } from '../lib/store'
import { closeOnly, open, setActAs, toast } from '../lib/ui'
import { joinUrl, link } from '../lib/sync'
import { go } from '../lib/router'
import { PHONE_FORMAT, PHONE_TAKEN, PRESETS, accessOf, grants, isPhone, loginKey, noLogin, phoneDigits, strongEnough } from '../lib/access'
import { current } from '../lib/hr'
import { collator, short } from '../lib/format'
import type { Id } from '../lib/types'
import { Field, FormSheet, fieldAria, type Errors } from '../ui/FormSheet'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** The choice of Ажилтан for someone who is not one, such as an outside lawyer: their name is typed here */
const OTHER = '+'

export function Invite({ employee }: { employee?: Id }) {
  const s = useApp()
  // Any ХХК the person gives access in, picked here, not only the one open (the owner's wish, docs/decisions.md, 2026-12-13)
  const choices = s.companies.filter(c => grants(accessOf(s, s.me, c.id)))
  const [co, setCo] = useState(s.company)
  const [others, setOthers] = useState<Id[]>([])
  const phoneOf = (id?: Id) => phoneDigits(s.employees.find(e => e.id === id)?.phone ?? '')
  const [f, setF] = useState({ who: employee ?? '', given: '', family: '', email: '', phone: phoneOf(employee), password: '', preset: 'staff' })
  const [errors, setErrors] = useState<Errors>({})
  const staff = s.employees.filter(e => e.company === co && current(e) && noLogin(s, e)).sort((a, b) => collator.compare(a.given, b.given))
  const emp = staff.find(e => e.id === f.who)
  // The rights they may give there; one picked before another main ХХК that they may not give in it: Ажилтан
  const presets = PRESETS.filter(p => grants(accessOf(s, s.me, co), p.access))
  const preset = presets.find(p => p.key === f.preset) ?? PRESETS.at(-1)!
  const rest = choices.filter(c => c.id !== co)
  const change = (patch: Partial<typeof f>) => {
    setF(x => ({ ...x, ...patch }))
    setErrors(was => Object.fromEntries(Object.entries(was).filter(([id]) => !(id.slice(4) in patch))))
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => change({ [k]: e.target.value })
  const choose = (who: Id) => change({ who, phone: phoneOf(who) })
  /** Another main ХХК: its employees to choose from */
  const pick = (next: Id) => {
    setCo(next)
    setOthers(x => x.filter(c => c !== next))
    if (f.who !== OTHER) choose('')
  }

  const submit = () => {
    const e: Errors = {}
    const login = loginKey(f.phone)
    if (!emp && f.who !== OTHER) e['inv-who'] = 'Ажилтнаа сонгоно уу.'
    if (f.who === OTHER) {
      if (!f.given.trim()) e['inv-given'] = 'Нэрийг бичнэ үү.'
      if (!f.family.trim()) e['inv-family'] = 'Эцэг/эхийн нэрийг бичнэ үү.'
      if (f.email.trim() && !EMAIL.test(f.email.trim())) e['inv-email'] = 'Имэйл хаягийг зөв бичнэ үү, жишээ нь bold@example.mn.'
    }
    if (!login) e['inv-phone'] = 'Утасны дугаарыг бичнэ үү.'
    else if (!isPhone(login)) e['inv-phone'] = PHONE_FORMAT
    else if (getState().people.some(p => p.account?.login === login)) e['inv-phone'] = PHONE_TAKEN
    if (link.on) { /* the person makes their own */ }
    else if (!f.password) e['inv-password'] = 'Түр нууц үгийг бичнэ үү.'
    else if (!strongEnough(f.password)) e['inv-password'] = 'Нууц үг 8-аас доошгүй тэмдэгттэй, үсэг, тоо хоёулаа орсон байх ёстой.'
    setErrors(e)
    if (Object.keys(e).length) return false
    const company = s.companies.find(c => c.id === co)!
    const who = emp ?? f
    actions.invite({ given: who.given.trim(), family: who.family.trim(), email: who.email?.trim() ?? '' }, login, f.password, { ...preset.access }, [co, ...others], emp?.id)
      .then(p => {
        if (!p || 'error' in p) return toast(p ? p.error : 'Танд хэрэглэгч нэмэх эрх алга.', { kind: 'warn' })
        // The person is in the chosen ХХК's lists: the app goes there, as from the ХХК switcher
        const moved = co !== getState().company
        if (moved) { setActAs(null); actions.switchCompany(co) }
        const switched = `Компани солигдлоо: ${company.name}.`
        if (p.link) {
          open({ kind: 'signinLink', id: p.id, url: joinUrl(p.link) })
          if (moved) toast(switched, { kind: 'info' })
        } else toast(`${short(p)} нэвтрэх эрхтэй боллоо. ${login} дугаар, түр нууц үгээрээ нэвтэрнэ.${moved ? ` ${switched}` : ''}`)
      })
    return true
  }

  return (
    // The link window may open before this one has finished sliding away: closing this must not close that
    <FormSheet title="Нэвтрэх эрх өгөх" submit="Эрх өгөх" onSubmit={submit} onClose={() => closeOnly('invite')} errors={errors}>
      <Field id="inv-company" label="Үндсэн компани" wide>
        <select id="inv-company" value={co} onChange={e => pick(e.target.value)} data-autofocus>
          {choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      {(rest.length > 0 || s.people.find(p => p.id === s.me)?.account?.sysadmin) && (
        <fieldset className="field field--wide adm-others">
          <legend className="field__label">Бусад компани (заавал биш)</legend>
          {rest.length > 0 && (
            <div className="adm-company-list">
              {rest.map(c => (
                <label key={c.id} className={`adm-preset${others.includes(c.id) ? ' is-on' : ''}`}>
                  <input type="checkbox" checked={others.includes(c.id)} onChange={() => setOthers(x => (x.includes(c.id) ? x.filter(o => o !== c.id) : [...x, c.id]))} />
                  <span><b>{c.name}</b></span>
                </label>
              ))}
            </div>
          )}
          <span className="field__hint">{rest.length ? 'Эдгээрт «Ажилтан» эрхтэй эхэлнэ.' : 'Өөр компани бүртгэгдээгүй байна. Бичиг хэрэг → «Компани нэмэх»-ээр нэмнэ.'}</span>
        </fieldset>
      )}
      <Field id="inv-who" label="Ажилтан" error={errors['inv-who']} hint={staff.length ? undefined : 'Нэвтрэх эрхгүй ажилтан алга. Шинэ ажилтныг эхлээд Хүний нөөцөд бүртгэнэ.'} wide>
        <select {...fieldAria('inv-who', errors['inv-who'], !staff.length)} value={f.who} onChange={e => choose(e.target.value)}>
          <option value="">Сонгоно уу</option>
          {staff.map(e => <option key={e.id} value={e.id}>{[short(e), s.positions.find(p => p.id === e.position)?.name].filter(Boolean).join(', ')}</option>)}
          <option value={OTHER}>Ажилтны бүртгэлгүй хүн…</option>
        </select>
      </Field>
      {!staff.length && f.who !== OTHER && co === s.company && accessOf(s, s.me, co).hrEdit && (
        <button type="button" className="btn btn--glass field--wide" onClick={() => { closeOnly('invite'); go('hr', 'new') }}>Ажилтан нэмэх</button>
      )}
      {f.who === OTHER && (
        <>
          <Field id="inv-given" label="Нэр" error={errors['inv-given']}>
            <input {...fieldAria('inv-given', errors['inv-given'])} value={f.given} onChange={set('given')} autoComplete="off" placeholder="Сараа" />
          </Field>
          <Field id="inv-family" label="Эцэг/эхийн нэр" error={errors['inv-family']}>
            <input {...fieldAria('inv-family', errors['inv-family'])} value={f.family} onChange={set('family')} autoComplete="off" placeholder="Бат" />
          </Field>
          <Field id="inv-email" label="Имэйл" error={errors['inv-email']} optional wide>
            <input {...fieldAria('inv-email', errors['inv-email'])} type="email" inputMode="email" value={f.email} onChange={set('email')} autoComplete="off" placeholder="saraa@example.mn" />
          </Field>
        </>
      )}
      <Field id="inv-phone" label="Утасны дугаар" hint="Хэрэглэгч энэ дугаараар нэвтэрнэ." error={errors['inv-phone']} wide={link.on}>
        <input {...fieldAria('inv-phone', errors['inv-phone'], true)} type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="off" placeholder="99112233" />
      </Field>
      {!link.on && (
        <Field id="inv-password" label="Түр нууц үг" hint="Хэрэглэгч нэвтэрсний дараа Тохиргооноос солино." error={errors['inv-password']}>
          <input {...fieldAria('inv-password', errors['inv-password'], true)} type="text" value={f.password} onChange={set('password')} autoComplete="new-password" spellCheck={false} />
        </Field>
      )}
      <Field id="inv-preset" label="Эрх" hint={preset.hint} wide>
        <select {...fieldAria('inv-preset', undefined, true)} value={preset.key} onChange={set('preset')}>
          {presets.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
      </Field>
    </FormSheet>
  )
}
