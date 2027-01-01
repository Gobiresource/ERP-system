// Add or edit an employee. A long form, so it is a page with sections and a bar at the bottom.
// Checks follow our rules: empty fields on save, formats when leaving a field, and again on every change once wrong.
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, Network } from 'lucide-react'
import type { ContractKind, EmpStatus, Employee, Id } from '../../lib/types'
import { actions, pickable, useApp } from '../../lib/store'
import { go } from '../../lib/router'
import { within } from '../../lib/company'
import { open, toast } from '../../lib/ui'
import { usePageEnter } from '../../lib/motion'
import { CONTRACT, EMP_STATUS, EMP_STATUSES, ageOn, current, dots, nextCode, readRegNo, userOf } from '../../lib/hr'
import { accessOf, hrView, managesAccount, phoneDigits, type HrView } from '../../lib/access'
import { bossOf, empOf } from '../../lib/reports'
import { collator, short, today, ymd } from '../../lib/format'
import { PageHead } from '../../ui/PageHead'
import { Empty } from '../../ui/bits'
import { Field, fieldAria, type Errors } from '../../ui/FormSheet'
import EmployeePage from './EmployeePage'

interface Form {
  user: string
  clan: string; family: string; given: string; regNo: string; phone: string; email: string; address: string; education: string; profession: string
  cName: string; cRelation: string; cPhone: string
  /** An employee; '' for the one the structure gives, 'none' for nobody, 'later' while Хүний нөөц has not chosen */
  manager: string
  code: string; dept: string; position: string; hired: string; probationEnd: string; status: EmpStatus
  kind: ContractKind; cNo: string; cStart: string; cEnd: string
}
type Key = keyof Form

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const REQUIRED: Partial<Record<Key, string>> = {
  family: 'Эцэг/эхийн нэрийг бичнэ үү.', given: 'Нэрийг бичнэ үү.', regNo: 'Регистрийн дугаарыг бичнэ үү.', phone: 'Утасны дугаарыг бичнэ үү.',
  code: 'Ажилтны кодыг бичнэ үү.', dept: 'Хэлтсийг сонгоно уу.', position: 'Албан тушаалыг сонгоно уу.', hired: 'Ажилд орсон огноог сонгоно уу.',
  cNo: 'Гэрээний дугаарыг бичнэ үү.', cStart: 'Гэрээ эхэлсэн огноог сонгоно уу.', cEnd: 'Гэрээ дуусах огноог сонгоно уу.',
}
/** What a record made by giving access (dialogs/Invite.tsx) may lack: saving another change does not wait for it */
const LATER: Key[] = ['regNo', 'phone', 'dept', 'position', 'cNo']

/** Where a new employee of an ХХК starts: its first department, a free position there, and its next code */
const startIn = (hr: HrView, prefix: string) => {
  const dept = hr.departments[0]?.id ?? ''
  const free = hr.positions.find(p => p.dept === dept && (hr.filled.get(p.id) ?? 0) < p.quota) ?? hr.positions.find(p => p.dept === dept)
  return { dept, position: free?.id ?? '', manager: '', code: nextCode(prefix, hr.all) }
}

export default function EmployeeForm({ id }: { id?: string }) {
  const s = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const editing = id ? hrView(s).employee(id) : undefined
  // A new employee goes to any ХХК whose HR records the person keeps, picked here (the owner's wish, docs/decisions.md,
  // 2026-12-13); one being edited stays in theirs
  const choices = editing ? [] : s.companies.filter(c => accessOf(s, s.me, c.id).hrEdit)
  const ready = (c: Id) => s.positions.some(p => p.company === c)
  const [co, setCo] = useState(() => editing?.company ?? (choices.find(c => c.id === s.company && ready(c.id)) ?? choices.find(c => ready(c.id)) ?? choices[0])?.id ?? s.company)
  // Хүний нөөц of the chosen ХХК: its departments, positions, people and codes
  const at = within(s, co)
  const hr = hrView(at)
  const company = s.companies.find(c => c.id === co)!
  /** Who signs in already and has no other record in the ХХК: this one can be theirs */
  const usersAt = (c: Id) => s.people.filter(p => p.companies.includes(c) && pickable(p) && !p.account?.sysadmin && (empOf(s, c, p.id)?.id ?? id) === id)
    .sort((a, b) => collator.compare(a.given, b.given))
  const users = usersAt(co)

  const [f, setF] = useState<Form>(() => {
    const e = editing
    return {
      // In the order of the page, so the error list follows it too
      user: users.find(p => p.id === e?.user)?.id ?? '',
      clan: e?.clan ?? '', family: e?.family ?? '', given: e?.given ?? '', regNo: e?.regNo ?? '', phone: e?.phone ?? '', email: e?.email ?? '',
      education: e?.education ?? '', profession: e?.profession ?? '', address: e?.address ?? '',
      cName: e?.contact?.name ?? '', cRelation: e?.contact?.relation ?? '', cPhone: e?.contact?.phone ?? '',
      ...(e ? { dept: e.dept, position: e.position, manager: e.manager === 'none' && !e.noBoss ? 'later' : e.manager ?? '', code: e.code } : startIn(hr, company.code)),
      status: e?.status ?? 'active', hired: e?.hired ?? today(), probationEnd: e?.probationEnd ?? '',
      kind: e?.contract.kind ?? 'open', cNo: e?.contract.no ?? '', cStart: e?.contract.start ?? today(), cEnd: e?.contract.end ?? '',
    }
  })
  const [began] = useState(f)
  const later = (k: Key) => !!editing && LATER.includes(k) && !began[k]
  const [errors, setErrors] = useState<Errors>({})
  const [shown, setShown] = useState(0) // bumps when the summary should take focus

  useLayoutEffect(() => {
    if (shown) summary.current?.focus()
  }, [shown])

  // Not found, or outside the person's right: the employee page says which
  if (id && !editing) return <EmployeePage id={id} />

  /** The problem with one field, or '' */
  const check = (k: Key, v: Form, empty: boolean): string => {
    const val = v[k].trim()
    // The contact is kept only with a name, so a relation or phone without one would be lost
    if (!val && k === 'cName' && (v.cRelation.trim() || v.cPhone.trim())) return empty ? 'Холбоо барих хүний нэрийг бичнэ үү.' : ''
    if (!val) return empty && REQUIRED[k] && !later(k) && (k !== 'cEnd' || v.kind !== 'open') ? REQUIRED[k]! : ''
    switch (k) {
      case 'regNo': {
        const r = readRegNo(val)
        if (!r) return 'Регистрийн дугаарыг зөв бичнэ үү, жишээ нь УБ90010112.'
        if (hr.all.some(e => e.id !== id && e.regNo === r.value)) return 'Энэ регистрийн дугаартай ажилтан бүртгэлтэй байна.'
        return ''
      }
      case 'phone':
      case 'cPhone':
        return /^\d{8}$/.test(phoneDigits(val)) ? '' : 'Утасны дугаарыг 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.'
      case 'email':
        return EMAIL.test(val) ? '' : 'Имэйл хаягийг зөв бичнэ үү, жишээ нь bold@example.mn.'
      case 'code':
        return hr.all.some(e => e.id !== id && e.code === val) ? 'Энэ кодтой ажилтан бүртгэлтэй байна.' : ''
      case 'probationEnd':
        return v.hired && val <= v.hired ? 'Туршилтын хугацаа дуусах огноо ажилд орсон огнооноос хойш байх ёстой.' : ''
      case 'cEnd':
        return v.kind !== 'open' && v.cStart && val <= v.cStart ? 'Гэрээ дуусах огноо эхэлсэн огнооноос хойш байх ёстой.' : ''
    }
    return ''
  }
  const setError = (k: Key, msg: string) => setErrors(prev => {
    const { [`ef-${k}`]: _, ...rest } = prev
    return msg ? { ...prev, [`ef-${k}`]: msg } : rest
  })

  const set = (k: Key) => (ev: { target: { value: string } }) => {
    const next = { ...f, [k]: ev.target.value }
    if (k === 'dept') {
      const free = hr.positions.find(p => p.dept === next.dept && (hr.filled.get(p.id) ?? 0) < p.quota) ?? hr.positions.find(p => p.dept === next.dept)
      // Back in their own department, the employee keeps their own position, which counts as filled by them
      const own = hr.positions.find(p => p.id === editing?.position && p.dept === next.dept)
      next.position = (own ?? free)?.id ?? ''
      // The first department brings its head as the manager, as for a new employee
      if (next.dept && next.manager === 'later') next.manager = ''
    }
    setF(next)
    if (errors[`ef-${k}`]) setError(k, check(k, next, true))
    // A field checked against this one is checked again: an open-ended contract has no end date to fix, the end follows
    // the start, the probation the hire date, and the contact's name its relation and phone
    const other = ({ kind: 'cEnd', cStart: 'cEnd', hired: 'probationEnd', cRelation: 'cName', cPhone: 'cName' } as Partial<Record<Key, Key>>)[k]
    if (other && errors[`ef-${other}`]) setError(other, check(other, next, true))
  }
  /** Another ХХК: the work fields start afresh from its structure, and what was wrong with them goes */
  const pick = (ev: { target: { value: string } }) => {
    const next = ev.target.value
    setCo(next)
    setF(x => ({ ...x, user: usersAt(next).some(p => p.id === x.user) ? x.user : '', ...startIn(hrView(within(s, next)), s.companies.find(c => c.id === next)!.code) }))
    setErrors(({ 'ef-dept': _d, 'ef-position': _p, 'ef-code': _c, ...rest }) => rest)
  }
  /** Someone who signs in already: a new record starts with the name and e-mail of their account */
  const link = (ev: { target: { value: string } }) => {
    const p = editing ? undefined : users.find(x => x.id === ev.target.value)
    setF(x => ({ ...x, user: ev.target.value, ...(p && { given: p.given, family: p.family, email: p.email }) }))
    if (p) setErrors(({ 'ef-given': _g, 'ef-family': _f, 'ef-email': _e, ...rest }) => rest)
  }
  const blur = (k: Key) => () => setError(k, check(k, f, false))
  const err = (k: Key) => errors[`ef-${k}`]
  const aria = (k: Key, hint?: boolean) => ({ ...fieldAria(`ef-${k}`, err(k), hint), onBlur: blur(k) })

  /** Whoever signs in with the record, once it says they have left */
  const gone = editing && f.status === 'left' && editing.status !== 'left' && editing.user !== s.me && userOf(s, editing) ? editing.user : undefined
  const closes = !!gone && managesAccount(s, s.me, gone)

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const e: Errors = {}
    for (const k of Object.keys(f) as Key[]) {
      const msg = check(k, f, true)
      if (msg) e[`ef-${k}`] = msg
    }
    setErrors(e)
    if (Object.keys(e).length) { setShown(n => n + 1); return }

    const opt = (v: string) => v.trim() || undefined
    const data: Omit<Employee, 'id' | 'company' | 'moves' | 'files' | 'hue'> = {
      // A user the form does not list (removed since, or the hidden system admin) stays on the record
      user: f.user || (users.some(p => p.id === editing?.user) ? undefined : editing?.user), code: f.code.trim(), clan: opt(f.clan), family: f.family.trim(), given: f.given.trim(),
      regNo: readRegNo(f.regNo)?.value ?? '', phone: phoneDigits(f.phone.trim()), email: opt(f.email), address: opt(f.address),
      education: opt(f.education), profession: opt(f.profession),
      contact: f.cName.trim() ? { name: f.cName.trim(), relation: f.cRelation.trim(), phone: phoneDigits(f.cPhone.trim()) } : undefined,
      dept: f.dept, position: f.position, manager: f.manager === 'later' ? 'none' : f.manager || undefined, noBoss: f.manager === 'none' || undefined, hired: f.hired, probationEnd: opt(f.probationEnd),
      contract: { kind: f.kind, no: f.cNo.trim(), start: f.cStart, end: f.kind === 'open' ? undefined : f.cEnd },
      status: editing ? f.status : f.probationEnd && f.probationEnd >= today() ? 'probation' : 'active',
    }
    if (editing) {
      actions.updateEmployee(editing.id, data)
      go('hr', editing.id)
      // Their sign-in does not end with the record: closed next, and what is on them goes to someone else
      if (closes) return open({ kind: 'removeUser', id: gone, company: editing.company })
      toast(gone ? 'Өөрчлөлт хадгалагдлаа. Нэвтрэх эрхийг нь удирдлагын эрхтэй хүн хаана.' : 'Өөрчлөлт хадгалагдлаа.')
    } else {
      const emp = actions.addEmployee(data, co)
      if (!emp) return toast('Танд ажилтан нэмэх эрх алга.', { kind: 'warn' })
      toast('Ажилтан нэмэгдлээ.')
      go('hr', emp.id)
    }
  }

  const reg = readRegNo(f.regNo)
  // Who scores the monthly report when nobody is set: the head of the chosen department, else the director
  const found = bossOf(at, { ...(editing ?? { id: '', company: co }), dept: f.dept, manager: undefined } as Employee)
  const auto = found === 'none' ? undefined : found
  const bosses = hr.all.filter(x => current(x) && x.id !== editing?.id && x.id !== auto?.id).sort((a, b) => collator.compare(a.given, b.given))
  const pos = hr.positions.find(p => p.id === f.position)
  const free = pos ? pos.quota - (hr.filled.get(pos.id) ?? 0) + (editing?.position === pos.id && editing.status !== 'left' ? 1 : 0) : 0
  const posHint = pos ? (free > 0 ? `${free} сул орон тоо байна` : 'Сул орон тоо байхгүй. Орон тоо хэтэрнэ.')
    : f.dept && !hr.positions.some(p => p.dept === f.dept) ? 'Энэ хэлтэст албан тушаал бүртгэгдээгүй байна. «Бүтэц, орон тоо» хэсэгт нэмнэ үү.' : undefined
  const back = editing ? `#hr-${editing.id}` : '#hr-employees'

  // An employee belongs to a position of a department: without any in any ХХК to choose, there is nothing to save
  if (!editing && !ready(co) && !choices.some(c => ready(c.id))) {
    return (
      <div ref={ref}>
        <PageHead title="Ажилтан нэмэх" lead={<a className="ibtn ibtn--glass head__back" href={back} aria-label="Буцах"><ChevronLeft className="ico" /></a>} />
        <section className="card glass" data-enter>
          <Empty icon={<Network className="ico" />} title="Эхлээд бүтцээ бүртгэнэ үү" text="Ажилтан бүр хэлтэс, албан тушаалд харьяалагдана. Хэлтэс, албан тушаалаа нэмсний дараа ажилтнаа бүртгэх боломжтой.">
            <a className="btn btn--accent" href="#hr-structure">Бүтэц, орон тоо руу очих</a>
          </Empty>
        </section>
      </div>
    )
  }

  return (
    <div ref={ref}>
      <PageHead
        title={editing ? 'Ажилтны мэдээлэл засах' : 'Ажилтан нэмэх'}
        sub={editing ? `${short(editing)}, ${editing.code}` : 'Хадгалсны дараа хувийн хэргийн баримтыг ажилтны хуудсанд хавсаргана.'}
        lead={<a className="ibtn ibtn--glass head__back" href={back} aria-label="Буцах"><ChevronLeft className="ico" /></a>}
      />
      <form className="eform" onSubmit={submit} noValidate>
        {Object.keys(errors).length > 0 && (
          <div className="mform__errors card" role="alert" tabIndex={-1} ref={summary}>
            <b>Дараах зүйлийг засна уу:</b>
            <ul>
              {Object.entries(errors).map(([fid, msg]) => (
                <li key={fid}><a href={`#${fid}`} onClick={e => { e.preventDefault(); document.getElementById(fid)?.focus() }}>{msg}</a></li>
              ))}
            </ul>
          </div>
        )}

        <fieldset className="card glass eform__sec" data-enter>
          <legend className="card__title">Хувийн мэдээлэл</legend>
          {users.length > 0 && (
            <div className="eform__grid eform__grid--3">
              <Field id="ef-user" label="Системийн хэрэглэгч" hint="Аль хэдийн нэвтрэх эрхтэй хүн бол сонгоно." optional>
                <select {...fieldAria('ef-user', undefined, true)} value={f.user} onChange={link}>
                  <option value="">Сонгоогүй</option>
                  {users.map(p => <option key={p.id} value={p.id}>{short(p)}</option>)}
                </select>
              </Field>
            </div>
          )}
          <div className="eform__grid eform__grid--3">
            <Field id="ef-clan" label="Ургийн овог" optional>
              <input {...aria('clan')} value={f.clan} onChange={set('clan')} spellCheck={false} />
            </Field>
            <Field id="ef-family" label="Эцэг/эхийн нэр" error={err('family')}>
              <input {...aria('family')} value={f.family} onChange={set('family')} autoComplete="off" spellCheck={false} />
            </Field>
            <Field id="ef-given" label="Нэр" error={err('given')}>
              <input {...aria('given')} value={f.given} onChange={set('given')} autoComplete="off" spellCheck={false} />
            </Field>
          </div>
          <div className="eform__grid eform__grid--3">
            <Field id="ef-regNo" label="Регистрийн дугаар" error={err('regNo')} optional={later('regNo')}
              hint={reg ? `Төрсөн огноо ${dots(ymd(reg.birth))}, ${ageOn(reg.birth)} настай, ${reg.male ? 'эрэгтэй' : 'эмэгтэй'}` : 'Жишээ нь: УБ90010112'}>
              <input {...aria('regNo', true)} className="eform__w10" value={f.regNo} onChange={set('regNo')} autoComplete="off" spellCheck={false} />
            </Field>
            <Field id="ef-phone" label="Утас" error={err('phone')} optional={later('phone')}>
              <input {...aria('phone')} className="eform__w10" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="off" />
            </Field>
            <Field id="ef-email" label="Имэйл" error={err('email')} optional>
              <input {...aria('email')} type="email" inputMode="email" value={f.email} onChange={set('email')} autoComplete="off" />
            </Field>
          </div>
          <div className="eform__grid">
            <Field id="ef-education" label="Боловсрол" optional>
              <input {...aria('education')} value={f.education} onChange={set('education')} />
            </Field>
            <Field id="ef-profession" label="Мэргэжил" optional>
              <input {...aria('profession')} value={f.profession} onChange={set('profession')} />
            </Field>
            <Field id="ef-address" label="Хаяг" optional wide>
              <input {...aria('address')} value={f.address} onChange={set('address')} />
            </Field>
          </div>
        </fieldset>

        <fieldset className="card glass eform__sec" data-enter>
          <legend className="card__title">Яаралтай үед холбоо барих хүн <span className="muted">(заавал биш)</span></legend>
          <div className="eform__grid eform__grid--3">
            <Field id="ef-cName" label="Нэр" error={err('cName')}>
              <input {...aria('cName')} value={f.cName} onChange={set('cName')} />
            </Field>
            <Field id="ef-cRelation" label="Хамаарал">
              <input {...aria('cRelation')} value={f.cRelation} onChange={set('cRelation')} />
            </Field>
            <Field id="ef-cPhone" label="Утас" error={err('cPhone')}>
              <input {...aria('cPhone')} type="tel" inputMode="tel" value={f.cPhone} onChange={set('cPhone')} />
            </Field>
          </div>
        </fieldset>

        <fieldset className="card glass eform__sec" data-enter>
          <legend className="card__title">Ажлын мэдээлэл</legend>
          <div className="eform__grid">
            {choices.length > 1 && (
              <Field id="ef-company" label="Компани" wide
                hint={ready(co) ? 'Хэлтэс, албан тушаал, ажилтны код сонгосон компанийнхаар солигдоно.' : 'Энэ компанид хэлтэс, албан тушаал бүртгэгдээгүй байна. Эхлээд «Бүтэц, орон тоо» хэсэгт нэмнэ үү.'}>
                <select {...fieldAria('ef-company', undefined, true)} value={co} onChange={pick}>
                  {choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            )}
            <Field id="ef-dept" label="Хэлтэс" error={err('dept')} optional={later('dept')}>
              <select {...aria('dept')} value={f.dept} onChange={set('dept')}>
                {later('dept') && <option value="">Сонгоогүй</option>}
                {hr.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field id="ef-position" label="Албан тушаал" error={err('position')} optional={later('position')} hint={posHint}>
              <select {...aria('position', !!posHint)} value={f.position} onChange={set('position')}>
                {later('position') && <option value="">Сонгоогүй</option>}
                {hr.positions.filter(p => p.dept === f.dept).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field id="ef-manager" label="Шууд удирдлага" hint={f.manager === 'later' ? 'Сонгох хүртэл хүсэлтийг нь удирдлага хянахгүй, сарын тайлан өгөхгүй.' : 'Хүсэлтийг нь хянаж, сарын тайланг үнэлнэ.'}>
              <select id="ef-manager" aria-describedby="ef-manager-hint" value={f.manager} onChange={set('manager')}>
                {began.manager === 'later' && <option value="later">Сонгоогүй</option>}
                <option value="">{auto ? `${short(auto)}, ${f.dept && hr.dept(f.dept)?.head === auto.id ? 'хэлтсийн дарга' : 'захирал'}` : 'Сонгоогүй'}</option>
                {bosses.map(x => <option key={x.id} value={x.id}>{short(x)}, {hr.position(x.position)?.name}</option>)}
                <option value="none">Байхгүй, сарын тайлан өгөхгүй</option>
              </select>
            </Field>
            <Field id="ef-code" label="Ажилтны код" error={err('code')}>
              <input {...aria('code')} className="eform__w10" value={f.code} onChange={set('code')} spellCheck={false} />
            </Field>
            {editing && (
              <Field id="ef-status" label="Төлөв" hint={gone && (closes ? 'Хадгалсны дараа нэвтрэх эрхийг нь хааж, ажлыг нь өөр хүнд шилжүүлнэ.' : 'Нэвтрэх эрхийг нь удирдлагын эрхтэй хүн хаана.')}>
                <select {...aria('status', !!gone)} value={f.status} onChange={set('status')}>
                  {EMP_STATUSES.map(st => <option key={st} value={st}>{EMP_STATUS[st]}</option>)}
                </select>
              </Field>
            )}
            <Field id="ef-hired" label="Ажилд орсон огноо" error={err('hired')}>
              <input {...aria('hired')} type="date" value={f.hired} onChange={set('hired')} />
            </Field>
            <Field id="ef-probationEnd" label="Туршилтын хугацаа дуусах огноо" error={err('probationEnd')} optional>
              <input {...aria('probationEnd')} type="date" value={f.probationEnd} onChange={set('probationEnd')} />
            </Field>
          </div>
        </fieldset>

        <fieldset className="card glass eform__sec" data-enter>
          <legend className="card__title">Хөдөлмөрийн гэрээ</legend>
          <fieldset className="eform__radios">
            <legend className="field__label">Гэрээний төрөл</legend>
            {(Object.keys(CONTRACT) as ContractKind[]).map(k => (
              <label key={k} className="eform__radio">
                <input type="radio" name="ef-kind" value={k} checked={f.kind === k} onChange={set('kind')} />
                {CONTRACT[k]}
              </label>
            ))}
          </fieldset>
          <div className="eform__grid eform__grid--3">
            <Field id="ef-cNo" label="Гэрээний дугаар" error={err('cNo')} optional={later('cNo')}>
              <input {...aria('cNo')} value={f.cNo} onChange={set('cNo')} spellCheck={false} />
            </Field>
            <Field id="ef-cStart" label="Эхэлсэн огноо" error={err('cStart')}>
              <input {...aria('cStart')} type="date" value={f.cStart} onChange={set('cStart')} />
            </Field>
            {f.kind !== 'open' && (
              <Field id="ef-cEnd" label="Дуусах огноо" error={err('cEnd')}>
                <input {...aria('cEnd')} type="date" value={f.cEnd} onChange={set('cEnd')} />
              </Field>
            )}
          </div>
        </fieldset>

        <div className="eform__bar glass">
          <button type="submit" className="btn btn--accent">Хадгалах</button>
          <a className="btn btn--ghost" href={back}>Болих</a>
        </div>
      </form>
    </div>
  )
}
