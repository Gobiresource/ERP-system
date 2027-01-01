// Удирдлага windows: a new password an admin gives someone who forgot theirs, and they change after signing in; with a
// server, the sign-in link instead, with which a person makes their own (server/api.ts); taking someone off the system
import { useEffect, useRef, useState } from 'react'
import { FilePen, Network, SquareCheck, Target, UserCog, Users, type LucideIcon } from 'lucide-react'
import '../styles/screens/admin.css'
import type { Id } from '../lib/types'
import { actions, scoped, useApp } from '../lib/store'
import { close, toast } from '../lib/ui'
import { go, useRoute } from '../lib/router'
import { accessOf, isPhone, strongEnough } from '../lib/access'
import { ROLE, rolesOf } from '../lib/contracts'
import type { Load } from '../lib/leaving'
import { bossOf, recordOf } from '../lib/reports'
import { collator, short } from '../lib/format'
import { Field, FormSheet, fieldAria, type Errors } from '../ui/FormSheet'

export function PasswordReset({ id }: { id: Id }) {
  const p = useApp().people.find(x => x.id === id)
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  if (!p) return null
  const submit = () => {
    if (!strongEnough(password)) {
      setErrors({ 'pw-new': password ? 'Нууц үг 8-аас доошгүй тэмдэгттэй, үсэг, тоо хоёулаа орсон байх ёстой.' : 'Шинэ нууц үгийг бичнэ үү.' })
      return false
    }
    actions.setPassword(id, password).then(ok => toast(ok ? 'Нууц үг шинэчлэгдлээ. Шинэ нууц үгийг хэрэглэгчид дамжуулна уу.' : 'Танд нууц үг шинэчлэх эрх алга.', { kind: ok ? 'ok' : 'warn' }))
    return true
  }
  return (
    <FormSheet title="Нууц үг шинэчлэх" sub={short(p)} submit="Хадгалах" onSubmit={submit} onClose={close} errors={errors}>
      <Field id="pw-new" label="Шинэ нууц үг" hint="Хэрэглэгч нэвтэрсний дараа Тохиргооноос солино." error={errors['pw-new']} wide>
        <input {...fieldAria('pw-new', errors['pw-new'], true)} type="text" value={password} onChange={e => { setPassword(e.target.value); setErrors({}) }} autoComplete="new-password" spellCheck={false} data-autofocus />
      </Field>
    </FormSheet>
  )
}

/** A sign-in link to send: copied in one press; or, where the browser will not copy, chosen for the person to copy */
export function SigninLink({ id, url }: { id: Id; url: string }) {
  const p = useApp().people.find(x => x.id === id)
  const field = useRef<HTMLInputElement>(null)
  const copy = () => {
    // No clipboard at all (an address without https): chosen, as when copying is refused
    ;(navigator.clipboard?.writeText(url) ?? Promise.reject()).then(
      () => { toast('Холбоос хуулагдлаа.'); close() },
      () => { field.current?.select(); toast('Хуулж чадсангүй. Холбоосыг сонгосон тул Ctrl+C дарж хуулна уу.', { kind: 'warn' }) },
    )
    return false
  }
  return (
    <FormSheet title="Нэвтрэх холбоос" sub={p ? short(p) : undefined} submit="Хуулах" onSubmit={copy} onClose={close} errors={{}}>
      <Field id="sl-url" label="Холбоос" wide
        hint={`Холбоосыг тухайн хүнд Messenger, имэйл зэргээр илгээнэ үү. Хэрэглэгч холбоосоор орж нууц үгээ өөрөө үүсгээд ${isPhone(p?.account?.login ?? '') ? `${p!.account!.login} дугаараар` : `«${p?.account?.login ?? ''}» нэвтрэх нэрээр`} нэвтэрнэ. Холбоос 7 хоногийн дотор нэг удаа ажиллана. Шинэ холбоос үүсгэвэл өмнөх нь хүчингүй болно.`}>
        <input id="sl-url" ref={field} value={url} readOnly onFocus={e => e.target.select()} spellCheck={false} data-autofocus />
      </Field>
    </FormSheet>
  )
}

/** What others wait for someone to do, and what shows it (lib/leaving.ts) */
const ON_THEM: [Exclude<keyof Load, 'roles'>, LucideIcon, string][] = [
  ['tasks', SquareCheck, 'Дуусаагүй ажил'], ['projects', Target, 'Ахалж буй төсөл'], ['contracts', FilePen, 'Хариуцсан гэрээ'],
  ['departments', Network, 'Удирдаж буй хэлтэс'], ['staff', Users, 'Шууд удирддаг ажилтан'],
]

/**
 * Taking someone off the system, asked first (Удирдлага → Устгах, docs/decisions.md, 2026-12-14): what goes, what stays,
 * and who takes over what is on them. Or, with a `company` they have left (Хүний нөөц), out of that ХХК: whoever works
 * in another keeps it. With nothing on them Буцаах puts them back at once; after that only Нэвтрэх эрх өгөх brings them
 * in again, as someone new.
 */
export function RemoveUser({ id, company }: { id: Id; company?: Id }) {
  const s = useApp()
  const route = useRoute()
  const [on, setOn] = useState<Record<Id, Load>>()
  const [wrong, setWrong] = useState('')
  const [to, setTo] = useState<Record<Id, Id>>({})
  const [errors, setErrors] = useState<Errors>({})
  useEffect(() => void actions.loads(id, company).then(r => ('error' in r ? setWrong(r.error) : setOn(r.on))), [id, company])
  const p = s.people.find(x => x.id === id)
  if (!p?.account || p.account.removed) return null
  const was = p.account
  const named = (c?: Id) => s.companies.find(x => x.id === c)?.name ?? ''
  /** Leaves one ХХК, and goes on working in the others */
  const stays = !!company && p.companies.length > 1
  const places = Object.keys(on ?? {})
  const people = (c: Id) => s.people.filter(x => x.id !== id && x.account?.active && x.companies.includes(c)).sort((a, b) => collator.compare(a.given, b.given))
  /** Whoever was chosen, in another ХХК too if they work in this one; to begin with, whoever they work under, else the director */
  const heir = (c: Id) => {
    const e = recordOf(s, c, id)
    const b = e && bossOf(s, e)
    const first = [to[c], ...Object.values(to), b && b !== 'none' ? b.user : undefined, rolesOf(s, c)?.director]
    return first.find(x => people(c).some(y => y.id === x)) ?? ''
  }
  /** Who decides in the processes is for the ХХК's admin to say (lib/leaving.ts) */
  const hint = (c: Id) => (on![c].roles.length && !accessOf(s, s.me, c).admin ? 'Процессын үүрэг нь захиралд шилжинэ.' : undefined)

  const submit = () => {
    const none = places.filter(c => !heir(c))
    setErrors(Object.fromEntries(none.map(c => [`gone-${c}`, 'Хэнд шилжүүлэхийг сонгоно уу.'])))
    if (none.length) return false
    const takes = Object.fromEntries(places.map(c => [c, heir(c)]))
    actions.removeUser(id, company, takes).then(e => {
      if (e) return toast(e, { kind: 'warn' })
      // Their page is gone with them
      if (!stays && route.page === 'admin' && route.id === id) go('admin')
      const done = stays ? `${short(p)} хасагдлаа: ${named(company)}.` : company ? `${short(p)} нэвтрэх эрхгүй боллоо.` : `${short(p)} устгагдлаа.`
      const names = [...new Set(Object.values(takes))].map(x => short(s.people.find(y => y.id === x)!))
      if (names.length) toast(`${done} Ажлыг нь хүлээж авсан: ${names.join(', ')}.`)
      else toast(done, stays ? {} : { undo: () => { const e = actions.restoreUser(id, was); if (e) toast(e, { kind: 'warn' }) } })
    })
    return true
  }
  return (
    <FormSheet title={company ? 'Нэвтрэх эрхийг хаах' : 'Хэрэглэгчийг устгах'} sub={short(p)} submit={company ? 'Эрхийг хаах' : 'Устгах'} danger busy={!on} onSubmit={submit} onClose={close} errors={errors}>
      {!on && <p className="field field--wide" role={wrong ? 'alert' : 'status'}>{wrong || 'Түүнээс хүлээгдэж буй зүйлийг шалгаж байна…'}</p>}
      {places.map(c => (
        <section key={c} className="field field--wide adm-on" aria-labelledby={`gone-${c}-h`}>
          <h3 className="field__label" id={`gone-${c}-h`}>Хүлээгдэж буй зүйл{p.companies.length > 1 && `: ${named(c)}`}</h3>
          <ul>
            {ON_THEM.map(([k, Icon, label]) => on![c][k] > 0 && <li key={k}><Icon className="ico" /><span>{label}</span><b className="tnum">{on![c][k]}</b></li>)}
            {on![c].roles.length > 0 && <li><UserCog className="ico" /><span>Процессын үүрэг: {on![c].roles.map(r => ROLE[r]).join(', ')}</span></li>}
          </ul>
          <Field id={`gone-${c}`} label="Хэнд шилжүүлэх" hint={hint(c)} error={errors[`gone-${c}`]}>
            <select {...fieldAria(`gone-${c}`, errors[`gone-${c}`], !!hint(c))} value={heir(c)} onChange={e => { setTo({ ...to, [c]: e.target.value }); setErrors({}) }}>
              {!heir(c) && <option value="">Сонгоно уу</option>}
              {people(c).map(x => <option key={x.id} value={x.id}>{[short(x), scoped(s).person(x.id)?.role].filter(Boolean).join(', ')}</option>)}
            </select>
          </Field>
        </section>
      ))}
      <div className="field field--wide adm-gone">
        <ul>
          {places.length > 0 && <li>Ажлыг нь хүлээж авсан хүнд мэдэгдэл очно.</li>}
          {stays ? <li>Зөвхөн энэ компанид нэвтрэх эрхгүй болно: {named(company)}. Бусад компанид эрх нь хэвээр үлдэнэ.</li> : (
            <>
              <li>Нэвтэрч чадахгүй болж, хэрэглэгчдийн жагсаалт, сонголтоос хасагдана.</li>
              <li>Утасны дугаарыг нь өөр хэрэглэгчид өгч болно.</li>
            </>
          )}
          <li>Хийсэн ажил, бичсэн зурвас, бичиг баримт нь нэрээрээ хадгалагдана.{s.employees.some(e => e.user === id) && ' Хүний нөөцийн бүртгэл нь хэвээр үлдэнэ.'}</li>
        </ul>
        <p className="field__hint">{stays ? 'Дараа нь Удирдлага дээр дахин нэмж болно.' : company ? 'Ажилдаа эргэн орвол «Нэвтрэх эрх өгөх»-өөр дахин нэвтрүүлнэ.' : 'Дараа нь сэргээх боломжгүй. Түр хаах бол «Идэвхгүй болгох»-ыг сонгоно уу.'}</p>
      </div>
    </FormSheet>
  )
}
