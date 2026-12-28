// What an employee fills in about themself once they are in (the owner's wish, docs/decisions.md, 2026-12-28): their HR
// record came with the sign-in they were given, and the rest of it is theirs to say. One question on a screen, each can be
// passed over, and nothing is kept before «Дуусгах». Asked after the first sign-in (Arrive.tsx), then from the card on
// Нүүр while something is missing, and from Тохиргоо.
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react'
import {
  AtSign, Baby, BookOpen, ChevronRight, ClipboardPen, DraftingCompass, Flower2, Gem, GraduationCap, Handshake, HeartHandshake, House, IdCard,
  Microscope, Mountain, Phone, School, ScrollText, Shield, Sprout, Sun, TreeDeciduous, Trees, Wrench,
} from 'lucide-react'
import '../styles/screens/own.css'
import type { Hue, Id, State } from '../lib/types'
import { isPhone, phoneDigits } from '../lib/access'
import { ymd } from '../lib/format'
import { CONTACT_NAME, CONTACT_PHONE, REG_NO, ageOn, dots, ownMissing, ownRecords, readRegNo, type OwnData as Answers } from '../lib/hr'
import { actions, scoped, useApp } from '../lib/store'
import { closeOnly, open, toast } from '../lib/ui'
import { fieldAria } from '../ui/FormSheet'
import { Sheet, useCloseSheet } from '../ui/Sheet'

type Icon = typeof IdCard
const KEYS = ['clan', 'regNo', 'email', 'address', 'education', 'profession', 'relation', 'name', 'phone'] as const
type Key = (typeof KEYS)[number]
type Form = Record<Key, string>

/** `name` is asked together with `phone`: whom to call, and at what number */
const QUESTIONS: { key: Key; icon: Icon; hue: Hue; title: string; choices?: [string, Icon][] }[] = [
  { key: 'clan', icon: Trees, hue: 'green', title: 'Ургийн овог' },
  { key: 'regNo', icon: IdCard, hue: 'blue', title: 'Регистрийн дугаар' },
  { key: 'email', icon: AtSign, hue: 'indigo', title: 'Имэйл хаяг' },
  { key: 'address', icon: House, hue: 'orange', title: 'Гэрийн хаяг' },
  {
    key: 'education', icon: GraduationCap, hue: 'purple', title: 'Боловсрол',
    choices: [['Суурь', BookOpen], ['Бүрэн дунд', School], ['Мэргэжлийн', DraftingCompass], ['Бакалавр', GraduationCap], ['Магистр', ScrollText], ['Доктор', Microscope]],
  },
  { key: 'profession', icon: Wrench, hue: 'teal', title: 'Мэргэжил' },
  {
    key: 'relation', icon: HeartHandshake, hue: 'pink', title: 'Яаралтай үед хэнтэй холбогдох вэ?',
    choices: [['Эхнэр', Flower2], ['Нөхөр', Mountain], ['Ээж', Sun], ['Аав', Shield], ['Эгч', Gem], ['Ах', TreeDeciduous], ['Дүү', Sprout], ['Хүүхэд', Baby], ['Найз', Handshake]],
  },
  { key: 'name', icon: Phone, hue: 'yellow', title: 'Түүний нэр, утас' },
]
const HUES: Hue[] = ['blue', 'pink', 'orange', 'green', 'purple', 'teal', 'yellow', 'indigo']
const INPUT: Partial<Record<Key, InputHTMLAttributes<HTMLInputElement>>> = {
  regNo: { autoCapitalize: 'characters', spellCheck: false }, email: { type: 'email', autoComplete: 'email' }, phone: { type: 'tel' },
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** As a record keeps them */
const cleaned = (a: Form) =>
  Object.fromEntries(KEYS.map(k => [k, k === 'regNo' ? readRegNo(a[k])?.value ?? a[k].trim() : k === 'phone' ? phoneDigits(a[k].trim()) : a[k].trim().replace(/\s+/g, ' ')])) as Form
/** What is wrong with the answers there. An empty one is only passed over; whom to call goes with their number. */
function faults(a: Form, keys: readonly Key[]) {
  const no: Partial<Form> = {}
  for (const k of keys) {
    if (k === 'regNo' && a.regNo && !readRegNo(a.regNo)) no.regNo = REG_NO
    if (k === 'email' && a.email && !EMAIL.test(a.email)) no.email = 'Имэйл хаягаа зөв бичнэ үү, жишээ нь bold@example.mn.'
    if (k === 'name' && !a.name && (a.relation || a.phone)) no.name = CONTACT_NAME
    if (k === 'phone' && (a.phone ? !isPhone(a.phone) : a.name)) no.phone = CONTACT_PHONE
  }
  return no
}

/** `was`: as their records had it. `at`: the question of `ask`; before the first is the opening, after the last the list. */
interface Draft { was: Form; a: Form; ask: Key[]; at: number }
/** While the page is open: a window closed by mistake loses no answer */
const drafts = new Map<Id, Draft>()

function begin(s: State): Draft {
  const { me } = scoped(s)
  const mine = ownRecords(s, me.id)
  const of = (k: 'clan' | 'regNo' | 'address' | 'education' | 'profession') => mine.find(e => e[k])?.[k] ?? ''
  const { relation = '', name = '', phone = '' } = mine.find(e => e.contact)?.contact ?? {}
  const was = { clan: of('clan'), regNo: of('regNo'), email: me.email ?? '', address: of('address'), education: of('education'), profession: of('profession'), relation, name, phone }
  const ask = QUESTIONS.map(q => q.key).filter(k => !was[k === 'relation' ? 'name' : k])
  return { was, a: was, ask, at: ownMissing(s) ? -1 : ask.length }
}

const PAUSE = 140

export function OwnData({ page, onDone }: { page?: boolean; onDone: (saved: boolean) => void }) {
  const s = useApp()
  const { me } = scoped(s)
  // Once a record has it, only the HR changes it
  const regNo = ownRecords(s, me.id).find(e => e.regNo)?.regNo
  const [d, setD] = useState(() => drafts.get(me.id) ?? begin(s))
  /** A question opened from the list, to which it goes back */
  const [one, setOne] = useState<Key | null>(null)
  const [errors, setErrors] = useState<Partial<Form>>({})
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [back, setBack] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const timer = useRef(0)

  const q = QUESTIONS.find(x => x.key === (one ?? d.ask[d.at]))
  const step = q?.key ?? (d.at < 0 ? 'start' : 'list')
  const keys: Key[] = !q ? [] : q.key === 'name' ? ['name', 'phone'] : [q.key]
  useLayoutEffect(() => root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), [step])
  useEffect(() => () => clearTimeout(timer.current), [])

  const put = (next: Draft) => { drafts.set(me.id, next); setD(next) }
  const show = (key: Key | null, no: Partial<Form> = {}) => { setErrors(no); setFailed(''); setOne(key) }
  const go = (a: Form, by: 1 | -1) => {
    clearTimeout(timer.current)
    const nobody = !a.relation && !a.name // whose name and number would be asked
    let at = d.at
    if (one) show(by > 0 && one === 'relation' && !nobody ? 'name' : by < 0 && one === 'name' ? 'relation' : null)
    else {
      at += by
      if (d.ask[at] === 'name' && nobody) at += by
      show(null)
    }
    setBack(by < 0)
    put({ ...d, a, at })
  }
  const next = (e: FormEvent) => {
    e.preventDefault()
    let a = cleaned(d.a)
    if (q?.key === 'name' && !a.name && !a.phone) a = { ...a, relation: '' }
    const no = faults(a, keys)
    const first = keys.find(k => no[k])
    if (!first) return go(a, 1)
    setErrors(no)
    document.getElementById(`own-${first}`)?.focus()
  }
  // Tapped again, it is taken back
  const choose = (k: Key, v: string) => {
    clearTimeout(timer.current)
    const a = { ...d.a, [k]: d.a[k] === v ? '' : v }
    put({ ...d, a })
    if (a[k]) timer.current = window.setTimeout(() => go(a, 1), PAUSE)
  }
  const write = (k: Key, v: string) => {
    const a = { ...d.a, [k]: v }
    put({ ...d, a })
    if (errors[k] && !faults(cleaned(a), [k])[k]) setErrors(was => ({ ...was, [k]: undefined }))
  }

  const save = async () => {
    const a = cleaned(d.a)
    const no = faults(a, KEYS)
    const first = KEYS.find(k => no[k])
    if (first) return show(first === 'phone' ? 'name' : first, no)
    // Only what they changed: what the HR wrote meanwhile stays
    const data: Answers = {}
    for (const k of ['clan', 'regNo', 'address', 'education', 'profession'] as const) if (a[k] !== d.was[k] && !(k === 'regNo' && regNo)) data[k] = a[k]
    if ((['relation', 'name', 'phone'] as const).some(k => a[k] !== d.was[k])) data.contact = { name: a.name, relation: a.relation, phone: a.phone }
    setBusy(true)
    const bad = Object.keys(data).length ? await actions.saveOwn(data) : null
    setBusy(false)
    if (bad) return bad.field ? show(bad.field === 'contact' ? 'name' : (bad.field as Key), { [bad.field === 'contact' ? 'name' : bad.field]: bad.error }) : setFailed(bad.error)
    if (a.email !== d.was.email) actions.setProfile({ email: a.email })
    drafts.delete(me.id)
    onDone(true)
  }

  const H = page ? 'h1' : 'h2'
  const text = (k: Key, label?: string) => {
    const [id, error] = [`own-${k}`, errors[k]]
    const reg = k === 'regNo' && readRegNo(d.a.regNo)
    const hint = reg && `Төрсөн огноо ${dots(ymd(reg.birth))}, ${ageOn(reg.birth)} настай`
    const props = {
      ...fieldAria(id, error, !!hint), 'aria-labelledby': label ? undefined : 'own-q', 'data-autofocus': k === 'phone' ? undefined : true, value: d.a[k], maxLength: 200,
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => write(k, e.target.value),
      onBlur: () => { if (d.a[k].trim()) setErrors(was => ({ ...was, ...faults(cleaned(d.a), [k]) })) },
    }
    return (
      <div className="field">
        {label && <label className="field__label" htmlFor={id}>{label}</label>}
        {k === 'address'
          ? <textarea rows={3} autoComplete="street-address" {...props} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} />
          : <input autoComplete="off" {...INPUT[k]} {...props} />}
        {hint && <span className="field__hint" id={`${id}-hint`}>{hint}</span>}
        {error && <span className="field__error" id={`${id}-error`}>{error}</span>}
      </div>
    )
  }

  if (q) {
    const [n, all] = [d.ask.indexOf(q.key) + 1, d.ask.length]
    const { [q.key]: was } = d.was
    // An answer the HR wrote in other words is offered, too
    const choices = q.choices && (was && !q.choices.some(([v]) => v === was) ? [[was, q.icon] as [string, Icon], ...q.choices] : q.choices)
    const filled = keys.some(k => d.a[k].trim())
    const typed = (e: KeyboardEvent) => {
      const c = !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && choices?.[Number(e.key) - 1]
      if (c) choose(q.key, c[0])
    }
    return (
      <div className="own" ref={root} onKeyDown={typed}>
        <div className="own__head">
          {!one && (
            <>
              <div className="own__bar" role="progressbar" aria-label="Асуулт" aria-valuemin={0} aria-valuemax={all} aria-valuenow={n} aria-valuetext={`${n} / ${all}`}><i style={{ width: `${(n / all) * 100}%` }} /></div>
              <span className="own__count">{all > 3 && n === Math.floor(all / 2) + 1 && <b>Тал нь боллоо</b>}{n} / {all}</span>
            </>
          )}
        </div>
        <form className="own__form" onSubmit={next} noValidate>
          <div className="own__step" key={q.key} data-back={back || undefined}>
            <span className={`picon picon--lg hue--${q.hue}`} aria-hidden="true"><q.icon className="ico" /></span>
            <H className="own__q" id="own-q" tabIndex={-1} data-autofocus={choices ? true : undefined}>{q.title}</H>
            {choices ? (
              <div className="own__tiles" role="group" aria-labelledby="own-q">
                {choices.map(([v, I], i) => (
                  <button key={v} type="button" className={`own__tile hue--${HUES[i % HUES.length]}`} aria-pressed={d.a[q.key] === v} onClick={() => choose(q.key, v)}>
                    <I className="ico" />{v}{i < 9 && <small aria-hidden="true">{i + 1}</small>}
                  </button>
                ))}
              </div>
            ) : q.key === 'name' ? <>{text('name', 'Нэр')}{text('phone', 'Утас')}</> : text(q.key)}
          </div>
          <div className="own__foot">
            <button type="button" className="btn btn--glass" onClick={() => go(d.a, -1)}>Өмнөх</button>
            <button type="submit" className={`btn ${filled ? 'btn--accent' : 'btn--glass'}`}>{filled ? 'Үргэлжлүүлэх' : 'Алгасах'}</button>
          </div>
        </form>
      </div>
    )
  }

  if (step === 'start') return (
    <div className="own" ref={root}>
      <div className="own__step own__step--start" key={step} data-back={back || undefined}>
        <span className="picon picon--lg hue--indigo" aria-hidden="true"><ClipboardPen className="ico" /></span>
        <H className="own__q" tabIndex={-1} data-autofocus>Миний мэдээлэл</H>
        <p className="own__sub">{d.ask.length} асуулт</p>
        <span className="own__icons" aria-hidden="true">
          {QUESTIONS.filter(x => d.ask.includes(x.key)).map(x => <span key={x.key} className={`picon picon--sm hue--${x.hue}`}><x.icon className="ico" /></span>)}
        </span>
        <button type="button" className="btn btn--accent own__go" onClick={() => go(d.a, 1)}>Эхлэх</button>
        {page && <button type="button" className="btn btn--plain own__go" onClick={() => onDone(false)}>Дараа нь</button>}
      </div>
    </div>
  )

  return (
    <div className="own" ref={root}>
      <div className="own__step own__step--list" key={step} data-back={back || undefined}>
        <H className="own__q" tabIndex={-1} data-autofocus>Мэдээллээ шалгана уу</H>
        <ul className="own__list">
          {QUESTIONS.filter(x => x.key !== 'name').map(x => {
            const v = x.key === 'relation' ? [d.a.relation, d.a.name, d.a.phone].filter(Boolean).join(', ') : x.key === 'regNo' ? regNo ?? d.a.regNo : d.a[x.key]
            const row = (
              <>
                <span className={`picon picon--sm hue--${x.hue}`} aria-hidden="true"><x.icon className="ico" /></span>
                <span className="own__text"><small>{x.key === 'relation' ? 'Яаралтай үед холбоо барих хүн' : x.title}</small>{v ? <b>{v}</b> : <span>Бөглөөгүй</span>}</span>
              </>
            )
            return (
              <li key={x.key}>
                {x.key === 'regNo' && regNo ? <div className="own__row">{row}</div>
                  : <button type="button" className="own__row" onClick={() => { setBack(false); show(x.key) }}>{row}<ChevronRight className="ico" /></button>}
              </li>
            )
          })}
        </ul>
        {failed && <p className="field__error" role="alert">{failed}</p>}
        <button type="button" className="btn btn--accent own__go" disabled={busy} onClick={() => void save()}>{busy ? 'Хадгалж байна…' : 'Дуусгах'}</button>
      </div>
    </div>
  )
}

export function OwnSheet() {
  return <Sheet label="Миний мэдээлэл" onClose={() => closeOnly('ownData')}><InSheet /></Sheet>
}
function InSheet() {
  const close = useCloseSheet()
  return <OwnData onDone={() => { toast('Мэдээллийг хадгаллаа.'); close() }} />
}

/** On Нүүр while something every record should have is missing on theirs */
export function OwnCard() {
  if (!ownMissing(useApp())) return null
  return (
    <section className="card glass own-card hue--indigo" aria-labelledby="own-card" data-enter>
      <span className="picon picon--md" aria-hidden="true"><ClipboardPen className="ico" /></span>
      <h2 className="card__title" id="own-card">Миний мэдээлэл дутуу байна</h2>
      <button type="button" className="btn btn--accent" onClick={() => open({ kind: 'ownData' })}>Бөглөх</button>
    </section>
  )
}
