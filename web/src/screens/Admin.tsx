// Удирдлага: the ХХК's users, how they sign in, and their rights here (the HR plan, module 1). A ready-made set fills the
// rights in; each can be changed after. Хүний нөөц, Ирц and Бичиг хэрэг reach everyone, or only the people under the
// person by Шууд удирдлага: what a branch director sees (lib/access.ts, docs/decisions.md, 2026-10-31). Admins and
// Хүний нөөц open this page; Хүний нөөц gives no more than its own rights (grants, 2026-12-24).
import { useRef, useState } from 'react'
import { ChevronLeft, Ellipsis, EyeOff, KeyRound, Link2, Power, ShieldCheck, Trash2, UsersRound } from 'lucide-react'
import '../styles/screens/admin.css'
import type { Access, Person, Scope } from '../lib/types'
import { actions, scoped, useApp } from '../lib/store'
import { open, toast } from '../lib/ui'
import { joinUrl, link, linkRemote } from '../lib/sync'
import { go } from '../lib/router'
import { usePageEnter } from '../lib/motion'
import { DOC_SCOPE, NO_ACCESS, PHONE_FORMAT, PRESETS, SCOPE, accessOf, grants, isPhone, loginKey, managesAccount, presetOf, teamOf } from '../lib/access'
import { dots } from '../lib/hr'
import { collator, dayOf, short } from '../lib/format'
import { PageHead } from '../ui/PageHead'
import { Seg } from '../ui/Seg'
import { Avatar, Empty } from '../ui/bits'
import { Menu, MenuItem, usePopover } from '../ui/Popover'

export default function Admin({ id }: { id?: string }) {
  return id ? <User key={id} id={id} /> : <Users />
}

const when = (iso?: string) => (iso ? dots(dayOf(iso)) : 'Нэвтэрч байгаагүй')
const rightsOf = (p: Person, company: string) => p.account?.access[company] ?? NO_ACCESS
const rightsName = (a: Access, sysadmin?: boolean) => (sysadmin ? 'Системийн админ' : presetOf(a)?.name ?? 'Тусгай эрх')

/** Stops the person signing in, or lets them again; Буцаах undoes it */
function toggleActive(p: Person) {
  const was = p.account!.active
  const e = actions.setAccount(p.id, { active: !was })
  if (e) return toast(e, { kind: 'warn' })
  toast(was ? `${short(p)} нэвтрэх боломжгүй боллоо.` : `${short(p)} дахин нэвтэрнэ.`, { undo: () => actions.setAccount(p.id, { active: was }) })
}

/** What can be done to a user right from their row (the owner's wish, docs/decisions.md, 2026-12-14) */
function RowMenu({ p }: { p: Person }) {
  const pop = usePopover()
  return (
    <>
      <button ref={pop.anchor} type="button" className="ibtn ibtn--sm" aria-label={`${short(p)}: нэмэлт үйлдэл`} aria-haspopup="menu" aria-expanded={pop.open} onClick={pop.toggle}>
        <Ellipsis className="ico" />
      </button>
      <Menu state={pop} label="Хэрэглэгчийн үйлдэл">
        <MenuItem icon={<Power className="ico" />} onSelect={() => { pop.close(); toggleActive(p) }}>{p.account?.active ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}</MenuItem>
        <MenuItem danger icon={<Trash2 className="ico" />} onSelect={() => { pop.close(); open({ kind: 'removeUser', id: p.id }) }}>Устгах</MenuItem>
      </Menu>
    </>
  )
}

function Users() {
  const s = useApp()
  const ref = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const people = [...scoped(s).people].sort((a, b) => collator.compare(a.given, b.given))
  const company = s.companies.find(c => c.id === s.company)?.name
  return (
    <div ref={ref}>
      <PageHead
        title="Удирдлага"
        sub={`${company}-ийн хэрэглэгч, тэдний эрх. Эрхийг ХХК тус бүрээр өгнө.`}
        stats={[
          { label: 'Хэрэглэгч', value: people.length },
          { label: 'Идэвхгүй', value: people.filter(p => !p.account?.active).length },
          { label: 'Удирдлагын эрхтэй', value: people.filter(p => accessOf(s, p.id, s.company).admin).length },
        ]}
        actions={<button type="button" className="btn btn--accent" onClick={() => open({ kind: 'invite' })}><KeyRound className="ico" />Нэвтрэх эрх өгөх</button>}
      />
      <section className="card glass etable-card" aria-labelledby="adm-t" data-enter>
        <div className="card__head">
          <div>
            <h2 className="card__title" id="adm-t">Хэрэглэгчид</h2>
            <p className="card__sub">Мөр дээр дарж эрхийг нь өөрчилнө</p>
          </div>
        </div>
        <div className="etable-wrap">
          <table className="etable adm-table">
            <caption className="sr-only">Энэ ХХК-ийн хэрэглэгчид, эрх</caption>
            <thead>
              <tr>
                <th scope="col">Хэрэглэгч</th>
                <th scope="col" className="hide-sm">Утасны дугаар</th>
                <th scope="col">Эрх</th>
                <th scope="col" className="hide-md">Хүний нөөц</th>
                <th scope="col" className="hide-md">Ирц</th>
                <th scope="col" className="hide-md">Бичиг хэрэг</th>
                <th scope="col" className="hide-sm">Сүүлд нэвтэрсэн</th>
                <th scope="col" className="adm-act hide-sm"><span className="sr-only">Үйлдэл</span></th>
              </tr>
            </thead>
            <tbody>
              {people.map(p => {
                const a = accessOf(s, p.id, s.company)
                return (
                  <tr key={p.id} className={p.account?.active ? undefined : 'is-off'} onClick={ev => { if (!(ev.target as HTMLElement).closest('a, button, .pop')) go('admin', p.id) }}>
                    <th scope="row">
                      <span className="etable__who">
                        <Avatar person={p} size="sm" />
                        <span><a href={`#admin-${p.id}`}>{short(p)}</a><small>{p.role}</small></span>
                      </span>
                    </th>
                    <td className="hide-sm tnum">{p.account && isPhone(p.account.login) ? p.account.login : '—'}</td>
                    <td>
                      {p.account?.active
                        ? <span className={`adm-pill${a.admin ? ' is-admin' : ''}`}>{a.admin && <ShieldCheck className="ico" />}{rightsName(rightsOf(p, s.company), p.account.sysadmin)}</span>
                        : <span className="adm-pill is-off"><Power className="ico" />Идэвхгүй</span>}
                      {/* Only a system admin sees this row at all (server/rules.ts): it says so, lest they think the others see it too */}
                      {link.on && p.account?.sysadmin && <small className="adm-hidden"><EyeOff className="ico" />Бусдад харагдахгүй</small>}
                    </td>
                    <td className="hide-md">{SCOPE[a.hr]}</td>
                    <td className="hide-md">{SCOPE[a.attendance]}</td>
                    <td className="hide-md">{DOC_SCOPE[a.docs]}{a.docsEdit && ', хөтөлнө'}</td>
                    <td className="hide-sm tnum">{when(p.account?.lastLogin)}</td>
                    <td className="adm-act hide-sm">{p.account && p.id !== s.me && managesAccount(s, s.me, p.id) && <RowMenu p={p} />}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

const scopes = (names: Record<Scope, string>) => (['none', 'team', 'all'] as const).map(value => ({ value, label: names[value] }))
const SCOPES = scopes(SCOPE)
const DOC_SCOPES = scopes(DOC_SCOPE)

function User({ id }: { id: string }) {
  const s = useApp()
  const ref = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const p = scoped(s).people.find(x => x.id === id)
  const [login, setLogin] = useState(p?.account && isPhone(p.account.login) ? p.account.login : '')
  const [loginError, setLoginError] = useState<string | null>(null)
  const [pickedCompany, setPickedCompany] = useState(s.company)
  const back = <a className="ibtn ibtn--glass head__back" href="#admin" aria-label="Хэрэглэгчид рүү буцах"><ChevronLeft className="ico" /></a>
  if (!p?.account) {
    return (
      <div ref={ref}>
        <PageHead title="Хэрэглэгч олдсонгүй" lead={back} />
        <section className="card glass"><Empty icon={<UsersRound className="ico" />} title="Энэ ХХК-д уг хэрэглэгч алга" text="Өөр ХХК сонгосон эсвэл хэрэглэгч хасагдсан байж магадгүй." /></section>
      </div>
    )
  }
  const acc = p.account
  const editable = s.companies.filter(c => p.companies.includes(c.id) && grants(accessOf(s, s.me, c.id), rightsOf(p, c.id)))
  const companyId = editable.some(c => c.id === pickedCompany) ? pickedCompany : editable[0]?.id ?? s.company
  const mine = rightsOf(p, companyId)
  const me = id === s.me
  const viewer = accessOf(s, s.me, companyId)
  // Shown but not to change: the system admin's, someone's with more rights than the viewer, and Хүний нөөц's own
  const fixed = acc.sysadmin || !grants(viewer, mine) || (me && !viewer.admin)
  const can = (patch: Partial<Access>) => fixed || grants(viewer, { ...mine, ...patch })
  const company = s.companies.find(c => c.id === companyId)?.name
  // A login and password hold in every ХХК the person works in, so whoever gives access in only some of them leaves them be
  const may = managesAccount(s, s.me, id)
  // One the viewer does not work in is not sent to them, so it has no name here
  const elsewhere = [...new Set(p.companies.filter(c => !grants(accessOf(s, s.me, c))).map(c => s.companies.find(x => x.id === c)?.name ?? 'өөр ХХК'))].join(', ')
  const save = (next: Access, what: string) => {
    const before = mine
    if (!actions.setAccess(id, companyId, next)) return toast(me ? 'Өөрийн удирдлагын эрхийг хасах боломжгүй.' : 'Танд энэ үйлдлийг хийх эрх алга.', { kind: 'warn' })
    toast(what, { undo: () => actions.setAccess(id, companyId, before) })
  }
  /** The ХХК the person works in, the main one first */
  const settle = (next: string[]) => {
    const before = p.companies
    if (!actions.setCompanies(id, next)) return void toast('Танд компанийн харьяаллыг өөрчлөх эрх алга.', { kind: 'warn' })
    toast('Харьяалах компаниуд хадгалагдлаа.', { undo: () => {
      if (actions.setCompanies(id, before)) for (const c of before) actions.setAccess(id, c, rightsOf(p, c))
    } })
    return true
  }
  const membership = (company: string, checked: boolean) => {
    if (!settle(checked ? [...p.companies, company] : p.companies.filter(c => c !== company))) return
    if (checked) setPickedCompany(company)
    else if (company === s.company) go('admin')
  }
  const set = (patch: Partial<Access>) => save({ ...mine, ...patch }, 'Эрх хадгалагдлаа.')
  // The phone number the person signs in with, in place of a login of the time before too
  const rename = () => {
    const phone = loginKey(login)
    if (phone === acc.login) return
    const e = !phone ? 'Утасны дугаарыг бичнэ үү.' : isPhone(phone) ? actions.setAccount(id, { login: phone }) : PHONE_FORMAT
    setLoginError(e)
    if (e) return
    setLogin(phone)
    toast(`${short(p)} одоо ${phone} дугаараар нэвтэрнэ.`)
  }
  // With a server nobody gives anyone a password: a link lets the person make their own
  const sendLink = () => linkRemote(id).then(j => ('error' in j ? toast(j.error, { kind: 'warn' }) : open({ kind: 'signinLink', id, url: joinUrl(j.link) })))
  const preset = presetOf(mine)
  const team = mine.hr === 'team' || mine.attendance === 'team' || mine.docs === 'team' ? [...teamOf(s, id, companyId)].map(x => s.employees.find(e => e.id === x)!).filter(e => e.user !== id) : null
  const hasRecord = s.employees.some(e => e.company === companyId && e.user === id)

  return (
    <div ref={ref} className="adm-user">
      <PageHead
        title={short(p)}
        sub={[p.role, p.team].filter(Boolean).join(', ')}
        lead={<>{back}<span className="head__icon"><Avatar person={p} size="xl" /></span></>}
        stats={[
          isPhone(acc.login) || !acc.login ? { label: 'Утасны дугаар', value: acc.login || '—' } : { label: 'Нэвтрэх нэр', value: acc.login },
          { label: 'Төлөв', value: acc.active ? 'Идэвхтэй' : 'Идэвхгүй', alert: !acc.active },
          { label: 'Сүүлд нэвтэрсэн', value: when(acc.lastLogin) },
        ]}
      />
      <div className="adm-grid">
        <section className="card glass adm-companies" aria-labelledby="adc-t" data-enter>
          <div className="card__head">
            <div>
              <h2 className="card__title" id="adc-t">Харьяалагдах компаниуд</h2>
              <p className="card__sub">Тохирох бүх компанийг сонгоно уу. Өөрчлөлт шууд хадгалагдана.</p>
            </div>
          </div>
          <fieldset className="adm-company-list" disabled={acc.sysadmin || !may || me} aria-describedby="adc-hint">
            <legend className="sr-only">Харьяалагдах компаниуд</legend>
            {s.companies.map(c => {
              const checked = p.companies.includes(c.id)
              const canEdit = grants(accessOf(s, s.me, c.id))
              return (
                <label key={c.id} className="adm-preset">
                  <input type="checkbox" checked={checked} disabled={!canEdit || (checked && p.companies.length === 1)}
                    onChange={e => membership(c.id, e.target.checked)} />
                  <span><b>{c.name}</b><small>{!canEdit ? 'Танд энэ харьяаллыг өөрчлөх эрх алга' : checked ? `${c.id === p.companies[0] && !acc.sysadmin ? 'Үндсэн · ' : ''}${rightsName(rightsOf(p, c.id), acc.sysadmin)}` : 'Нэмэхэд «Ажилтан» эрхтэй болно'}</small></span>
                </label>
              )
            })}
          </fieldset>
          {may && !me && !acc.sysadmin && p.companies.length > 1 && <div className="field adm-company-pick">
            <label className="field__label" htmlFor="adm-main-company">Үндсэн компани</label>
            <select id="adm-main-company" value={p.companies[0]} onChange={e => settle([e.target.value, ...p.companies.filter(c => c !== e.target.value)])}>
              {s.companies.filter(c => p.companies.includes(c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>}
          <p className="adm-note" id="adc-hint">{acc.sysadmin ? 'Системийн админ бүх компанид бүрэн эрхтэй.'
            : me ? 'Өөрийн компанийн харьяаллыг өөрчлөх боломжгүй.'
              : !may ? 'Харьяаллыг энэ хэрэглэгчийн бүх компанид удирдлагын эрхтэй хүн өөрчилнө.'
                : 'Дор хаяж нэг компанид харьяалагдана. Харьяаллаас хасахад тухайн компанид хандах эрх хаагдана. Өмнөх бүртгэл, мэдээлэл хадгалагдана.'}</p>
        </section>
        <section className="card glass adm-rights" aria-labelledby="adr-t" data-enter>
          <div className="card__head">
            <div>
              <h2 className="card__title" id="adr-t">{company} дахь эрх</h2>
              <p className="card__sub">{acc.sysadmin ? (link.on ? 'Системийн админ: бүх ХХК-д бүрэн эрхтэй. Бусдад харагдахгүй.' : 'Системийн админ: бүх ХХК-д бүрэн эрхтэй.') : !fixed ? 'Өөрчлөлт шууд хадгалагдана.' : me ? 'Өөрийн эрхийг өөрчлөх боломжгүй.' : 'Удирдлагын эрхтэй хүн өөрчилнө.'}</p>
            </div>
          </div>
          {editable.length > 1 && <div className="field adm-company-pick">
            <label className="field__label" htmlFor="adm-rights-company">Эрх тохируулах компани</label>
            <select id="adm-rights-company" value={companyId} onChange={e => setPickedCompany(e.target.value)}>
              {editable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>}
          <fieldset className="adm-presets" disabled={fixed}>
            <legend className="field__label">Бэлэн эрх</legend>
            {PRESETS.filter(x => can(x.access)).map(x => (
              <label key={x.key} className={`adm-preset${preset?.key === x.key ? ' is-on' : ''}`}>
                <input type="radio" name="preset" checked={preset?.key === x.key} onChange={() => save({ ...x.access }, `${x.name} эрх өгөгдлөө.`)} />
                <span><b>{x.name}</b><small>{x.hint}</small></span>
              </label>
            ))}
            {!preset && <p className="adm-custom">Одоо: тусгай эрх. Доор тохируулсан.</p>}
          </fieldset>
          <fieldset className="adm-each" disabled={fixed}>
            <legend className="field__label">Эрх тус бүр</legend>
            <div className="adm-row">
              <span><b>Хүний нөөц</b><small>Ажилтны бүртгэл, хувийн хэрэг</small></span>
              <Seg label="Хүний нөөц" small value={mine.hr} onChange={hr => set({ hr, hrEdit: hr === 'none' ? false : mine.hrEdit })} options={SCOPES} />
            </div>
            <label className={`adm-row adm-check${mine.hr === 'none' ? ' is-off' : ''}`}>
              <span><b>Ажилтны бүртгэл засах</b><small>Ажилтан, хэлтэс, албан тушаал нэмэх, засах{mine.hr === 'all' && ', нэвтрэх эрх өгөх'}</small></span>
              <input type="checkbox" checked={mine.hrEdit} disabled={mine.hr === 'none'} onChange={e => set({ hrEdit: e.target.checked })} />
            </label>
            <div className="adm-row">
              <span><b>Ирц</b><small>Timely-ийн ирц, ээлжийн амралт</small></span>
              <Seg label="Ирц" small value={mine.attendance} onChange={attendance => set({ attendance })} options={SCOPES.filter(o => can({ attendance: o.value }))} />
            </div>
            <div className="adm-row">
              <span><b>Бичиг хэрэг</b><small>Бичиг баримт, гэрээ</small></span>
              <Seg label="Бичиг хэрэг" small value={mine.docs} onChange={docs => set({ docs, docsEdit: docs === 'all' ? mine.docsEdit : false })} options={DOC_SCOPES.filter(o => can({ docs: o.value, docsEdit: false }))} />
            </div>
            <label className={`adm-row adm-check${mine.docs !== 'all' ? ' is-off' : ''}`}>
              <span><b>Бичиг хэрэг хөтлөх</b><small>Бичиг баримт нэмэх, засах, ирсэн хүсэлтэд хариулах, скан оруулах</small></span>
              <input type="checkbox" checked={mine.docsEdit} disabled={mine.docs !== 'all' || !can({ docsEdit: true })} onChange={e => set({ docsEdit: e.target.checked })} />
            </label>
            {can({ admin: true }) && <label className="adm-row adm-check">
              <span><b>Удирдлага</b><small>Бүх эрх өгөх, компанийн тохиргоо, бүх ажлыг харах</small></span>
              <input type="checkbox" checked={mine.admin} disabled={me} title={me ? 'Өөрийн удирдлагын эрхийг хасах боломжгүй' : undefined} onChange={e => set({ admin: e.target.checked })} />
            </label>}
          </fieldset>
        </section>

        <section className="card glass adm-side" aria-labelledby="adl-t" data-enter>
          <div className="card__head">
            <div>
              <h2 className="card__title" id="adl-t">Нэвтрэх</h2>
              <p className="card__sub">Утасны дугаар, нууц үг, идэвхгүй болгох, устгах</p>
            </div>
          </div>
          {may ? (
            <>
              <div className="field">
                <label className="field__label" htmlFor="adm-login">Утасны дугаар</label>
                <span className="adm-inline">
                  <input id="adm-login" type="tel" inputMode="tel" value={login} onChange={e => { setLogin(e.target.value); setLoginError(null) }} placeholder="99112233"
                    aria-invalid={loginError ? true : undefined} aria-describedby={[loginError && 'adm-login-error', !isPhone(acc.login) && 'adm-login-hint'].filter(Boolean).join(' ') || undefined}
                    onKeyDown={e => e.key === 'Enter' && rename()} />
                  <button type="button" className="btn btn--glass" onClick={rename}>Хадгалах</button>
                </span>
                {/* Signing in with a login of the time before: the number puts the phone in its place */}
                {!isPhone(acc.login) && <span className="field__hint" id="adm-login-hint">Одоо «{acc.login}» нэвтрэх нэрээр нэвтэрдэг. Утасны дугаарыг нь оруулбал түүгээр нэвтэрнэ.</span>}
                {loginError && <span className="field__error" id="adm-login-error" role="alert">{loginError}</span>}
              </div>
              <div className="adm-acts">
                {!link.on ? <button type="button" className="btn btn--glass" onClick={() => open({ kind: 'password', id })}><KeyRound className="ico" />Нууц үг шинэчлэх</button>
                  : !me && <button type="button" className="btn btn--glass" onClick={sendLink}><Link2 className="ico" />Нэвтрэх холбоос</button>}
                {!me && (
                  <>
                    <button type="button" className={`btn ${acc.active ? 'btn--ghost adm-stop' : 'btn--glass'}`} onClick={() => toggleActive(p)}>
                      <Power className="ico" />{acc.active ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
                    </button>
                    <button type="button" className="btn btn--ghost adm-stop" onClick={() => open({ kind: 'removeUser', id })}>
                      <Trash2 className="ico" />Устгах
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <p className="adm-note">
              {acc.sysadmin
                ? 'Системийн админы утасны дугаар, нууц үгийг зөвхөн системийн админ өөрчилнө.'
                : elsewhere ? `Энэ хэрэглэгч ${elsewhere}-д ч ажилладаг. Утасны дугаар, нууц үгийг нь түүний бүх ХХК-д удирдлагын эрхтэй хүн өөрчилнө.`
                  : 'Энэ хэрэглэгч танаас өндөр эрхтэй. Утасны дугаар, нууц үгийг нь удирдлагын эрхтэй хүн өөрчилнө.'}
            </p>
          )}
        </section>

        {team && (
          <section className="card glass adm-team" aria-labelledby="adt-t" data-enter>
            <div className="card__head">
              <div>
                <h2 className="card__title" id="adt-t">Хариуцсан ажилтан</h2>
                <p className="card__sub">Ажилтны бүртгэлийн «Шууд удирдлага» талбараар энэ хүний доор байгаа ажилтнууд.</p>
              </div>
            </div>
            {!hasRecord ? (
              <Empty title="Энэ ХХК-д ажилтны бүртгэлгүй" text="Хүний нөөцөд бүртгэхдээ «Системийн хэрэглэгч» талбарт энэ хүнийг сонгоно." />
            ) : team.length === 0 ? (
              <Empty title="Хариуцсан ажилтан алга" text="Энэ хэрэглэгчийг шууд удирдлагаар нь сонгосон ажилтан байхгүй. Хүний нөөц хэсгээс тохируулна уу." />
            ) : (
              <ul className="adm-people">
                {team.sort((a, b) => collator.compare(a.given, b.given)).map(e => (
                  <li key={e.id}><b>{short(e)}</b><small>{s.positions.find(x => x.id === e.position)?.name}</small></li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
