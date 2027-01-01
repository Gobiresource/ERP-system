// One employee: general details, employment history and the personal file
import { useRef, useState } from 'react'
import { CalendarCheck, ChevronLeft, CircleDashed, Download, FileCheck2, FileClock, FileX2, KeyRound, Pencil, Stamp, TriangleAlert, Upload, UserRound, X } from 'lucide-react'
import type { DocType, Employee, Id } from '../../lib/types'
import { actions, useApp } from '../../lib/store'
import { open, toast } from '../../lib/ui'
import { usePageEnter } from '../../lib/motion'
import { ALERT_DAYS, CONTRACT, MOVE, MOVE_HUE, ageOn, alertsOf, current, dots, fileScore, fileState, isLate, readRegNo, tenure, userOf, whenEnds, type FileState } from '../../lib/hr'
import { accessOf, docView, grants, hrView, managesAccount, noLogin } from '../../lib/access'
import { coName } from '../../lib/company'
import { addDays, daysFromToday, short, today, ymd } from '../../lib/format'
import { bossOf } from '../../lib/reports'
import { cid } from '../../lib/draft'
import { fileMissing, getFile, putFile, saveBlob } from '../../lib/files'
import { Tool, Viewer } from '../../dialogs/Viewer'
import { PageHead } from '../../ui/PageHead'
import { Seg } from '../../ui/Seg'
import { Empty, NoAccess } from '../../ui/bits'
import { EmpAvatar, EmpStatusPill } from '../Hr'

type Tab = 'general' | 'history' | 'file'

export default function EmployeePage({ id }: { id: string }) {
  const s = useApp()
  const hr = hrView(s)
  const e = hr.employee(id)
  const ref = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Tab>('general')
  usePageEnter(ref)

  // Someone outside the person's right: said so, without their name
  if (!e && hr.all.some(x => x.id === id)) return <NoAccess text="Та зөвхөн хариуцсан ажилтныхаа мэдээллийг харах эрхтэй." />
  if (!e) {
    return (
      <div ref={ref}>
        <PageHead title="Ажилтан олдсонгүй" />
        <div className="card glass">
          <Empty icon={<UserRound className="ico" />} title="Ийм ажилтан алга" text="Бүртгэл нь устсан эсвэл танд харагдахгүй байж магадгүй.">
            <a className="btn btn--glass" href="#hr-employees">Бүх ажилтан</a>
          </Empty>
        </div>
      </div>
    )
  }

  // Rights are those in the employee's own ХХК
  const may = accessOf(s, s.me, e.company)
  const types = hr.docTypes.filter(t => t.company === e.company)
  const pos = hr.position(e.position)
  const dept = hr.dept(e.dept)
  const f = fileScore(e, types)
  const end = e.contract.end ? daysFromToday(e.contract.end) : null
  const alerts = alertsOf(s, [e], types)
  const user = s.people.find(p => p.id === e.user && !p.account?.removed)

  return (
    <div ref={ref}>
      <div className="emp-head">
        <PageHead
          title={short(e)}
          sub={[pos?.name, dept?.name, coName(s, e.company)].filter(Boolean).join(', ')}
          lead={
            <>
              <a className="ibtn ibtn--glass head__back" href="#hr-employees" aria-label="Бүх ажилтан руу буцах"><ChevronLeft className="ico" /></a>
              <span className="head__icon"><EmpAvatar e={e} size="xl" /></span>
            </>
          }
          stats={[
            { label: 'Ажилласан', value: tenure(e.hired, e.status === 'left' ? e.moves.find(m => m.kind === 'left')?.date : undefined) },
            { label: 'Хувийн хэрэг', value: f.done, unit: `/ ${f.total}` },
            e.contract.end
              ? { label: 'Гэрээ дуусах', value: dots(e.contract.end), alert: end !== null && end <= ALERT_DAYS && e.status !== 'left' }
              : { label: 'Хөдөлмөрийн гэрээ', value: CONTRACT.open },
          ]}
          actions={
            <>
              {may.attendance !== 'none' && <a className="btn btn--glass" href={`#hr-attendance-${e.id}`}><CalendarCheck className="ico" />Ирц</a>}
              {may.hrEdit && <a className="btn btn--glass" href={`#hr-${e.id}-edit`}><Pencil className="ico" />Засах</a>}
              {grants(may) && current(e) && noLogin(s, e) && <button type="button" className="btn btn--glass" onClick={() => open({ kind: 'invite', employee: e.id })}><KeyRound className="ico" />Нэвтрэх эрх өгөх</button>}
              {/* Left, with the way in still theirs, or things on them: closed here, and those handed over (lib/leaving.ts) */}
              {!current(e) && userOf(s, e) && e.user !== s.me && managesAccount(s, s.me, e.user!) && <button type="button" className="btn btn--glass" onClick={() => open({ kind: 'removeUser', id: e.user!, company: e.company })}><KeyRound className="ico" />Нэвтрэх эрхийг хаах</button>}
            </>
          }
        />
      </div>

      <div className="emp-strip" data-enter>
        <EmpStatusPill status={e.status} />
        <span className="badge tnum">{e.code}</span>
        {user && (
          <button type="button" className="emp-user" onClick={() => open({ kind: 'person', id: user.id })}>
            Системийн хэрэглэгч
          </button>
        )}
      </div>

      {alerts.length > 0 && (
        <div className="emp-alerts" role="note" data-enter>
          {alerts.map(a => (
            <p key={`${a.kind}-${a.what}`} className={isLate(a) ? 'is-late' : undefined}>
              <TriangleAlert className="ico" />
              <span><b>{a.what}</b>{a.ends && ` ${whenEnds(a.ends.days).toLowerCase()} (${dots(a.ends.date)})`}</span>
            </p>
          ))}
        </div>
      )}

      <div className="emp-tabs" data-enter>
        <Seg label="Ажилтны мэдээлэл" value={tab} onChange={setTab}
          options={[{ value: 'general', label: 'Ерөнхий' }, { value: 'history', label: 'Түүх' }, { value: 'file', label: `Хувийн хэрэг ${f.done}/${f.total}` }]} />
      </div>

      {tab === 'general' && <General e={e} />}
      {tab === 'history' && <History e={e} />}
      {tab === 'file' && <PersonalFile e={e} types={types} edit={may.hrEdit} />}
    </div>
  )
}

function Row({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="erow">
      <dt>{label}</dt>
      <dd>{children || <span className="muted">Бөглөөгүй</span>}</dd>
    </div>
  )
}

/** One sheet of ruled rows, a topic per heading: reads like the paper form, not a wall of boxes */
function General({ e }: { e: Employee }) {
  const s = useApp()
  const hr = hrView(s)
  const boss = bossOf(s, e)
  const reg = readRegNo(e.regNo)
  const prob = e.probationEnd ? daysFromToday(e.probationEnd) : null
  return (
    <section className="card glass esheet" aria-label="Ажилтны мэдээлэл" data-enter>
      <div>
        <h2 className="esheet__h">Хувийн мэдээлэл</h2>
        <dl>
          <Row label="Ургийн овог">{e.clan}</Row>
          <Row label="Эцэг/эхийн нэр">{e.family}</Row>
          <Row label="Нэр">{e.given}</Row>
          <Row label="Регистрийн дугаар">{e.regNo && <span className="tnum">{e.regNo}</span>}</Row>
          <Row label="Төрсөн огноо">{reg && <span className="tnum">{dots(ymd(reg.birth))}</span>}</Row>
          <Row label="Нас, хүйс">{reg && `${ageOn(reg.birth)} нас, ${reg.male ? 'эрэгтэй' : 'эмэгтэй'}`}</Row>
          <Row label="Утас">{e.phone && <span className="tnum">{e.phone}</span>}</Row>
          <Row label="Имэйл">{e.email}</Row>
          <Row label="Хаяг">{e.address}</Row>
          <Row label="Боловсрол">{e.education}</Row>
          <Row label="Мэргэжил">{e.profession}</Row>
        </dl>
      </div>
      <div>
        <h2 className="esheet__h">Ажлын мэдээлэл</h2>
        <dl>
          <Row label="Ажилтны код"><span className="tnum">{e.code}</span></Row>
          <Row label="Хэлтэс">{hr.dept(e.dept)?.name}</Row>
          <Row label="Албан тушаал">{hr.position(e.position)?.name}</Row>
          <Row label="Шууд удирдлага">{boss === 'none' ? e.noBoss && 'Байхгүй, сарын тайлан өгөхгүй' : boss && `${short(boss)}, ${hr.position(boss.position)?.name}`}</Row>
          <Row label="Ажилд орсон огноо"><span className="tnum">{dots(e.hired)}</span></Row>
          <Row label="Туршилтын хугацаа">
            {e.probationEnd ? <span className="tnum">{dots(e.probationEnd)}{prob !== null && prob >= 0 ? ` хүртэл` : ''}</span> : e.moves.some(m => m.kind === 'confirmed') ? 'Дууссан' : e.status === 'probation' ? null : 'Туршилтгүй'}
          </Row>
        </dl>
        <h2 className="esheet__h">Хөдөлмөрийн гэрээ</h2>
        <dl>
          <Row label="Төрөл">{CONTRACT[e.contract.kind]}</Row>
          <Row label="Дугаар">{e.contract.no && <span className="tnum">{e.contract.no}</span>}</Row>
          <Row label="Эхэлсэн огноо"><span className="tnum">{dots(e.contract.start)}</span></Row>
          <Row label="Дуусах огноо">{e.contract.end ? <span className="tnum">{dots(e.contract.end)}</span> : CONTRACT.open}</Row>
        </dl>
        <h2 className="esheet__h">Яаралтай үед холбоо барих хүн</h2>
        {e.contact ? (
          <dl>
            <Row label="Нэр">{e.contact.name}</Row>
            <Row label="Хамаарал">{e.contact.relation}</Row>
            <Row label="Утас"><span className="tnum">{e.contact.phone}</span></Row>
          </dl>
        ) : <p className="muted esheet__none">Бөглөөгүй</p>}
      </div>
    </section>
  )
}

function History({ e }: { e: Employee }) {
  return (
    <section className="card glass" aria-labelledby="eh-t" data-enter>
      <div className="card__head"><h2 className="card__title" id="eh-t">Ажлын түүх</h2></div>
      <ol className="etime">
        {e.moves.map(m => (
          <li key={m.id} className={`hue--${MOVE_HUE[m.kind]}`}>
            <span className="etime__date tnum">{dots(m.date)}</span>
            <span className="etime__dot" aria-hidden="true" />
            <div className="etime__body">
              <p>
                <b>{MOVE[m.kind]}</b>{m.order && <span className="badge tnum">Тушаал {m.order}</span>}
                {m.doc && <button type="button" className="btn btn--ghost btn--sm" onClick={() => open({ kind: 'doc', id: m.doc! })}>Тушаал харах</button>}
              </p>
              {m.note && <p className="etime__note">{m.note}</p>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

const FILE_ICON: Record<FileState, typeof FileCheck2> = { ok: FileCheck2, soon: FileClock, expired: FileX2, missing: CircleDashed }

function PersonalFile({ e, types, edit }: { e: Employee; types: DocType[]; edit: boolean }) {
  const s = useApp()
  // Orders the system made for the person (a signed leave), as far as the viewer may open them
  const orders = e.moves.flatMap(m => s.docs.filter(d => d.id === m.doc && docView(s).doc(d)).map(d => ({ m, d })))
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<DocType | null>(null)
  /** The file being looked at */
  const [view, setView] = useState<{ id: Id; name: string; sub: string } | null>(null)
  const f = fileScore(e, types)
  const sorted = [...types.filter(t => t.required), ...types.filter(t => !t.required)]

  const pick = (t: DocType) => {
    setPending(t)
    input.current?.click()
  }
  const chosen = async (file?: File) => {
    if (!file || !pending) return
    if (input.current) input.current.value = ''
    // The picker can still be switched to any file
    if (file.size > 20 * 2 ** 20 || !/\.(pdf|jpe?g|png)$/i.test(file.name)) return toast('20 MB хүртэлх PDF, JPG эсвэл PNG файл сонгоно уу.', { kind: 'warn' })
    // The file first: a record never names one that is not kept. Each has an id of its own, a replacement too.
    const id = `f${cid()}`
    try {
      await putFile(id, file)
    } catch {
      return toast('Энэ хөтөч дээр файл хадгалах боломжгүй байна.', { kind: 'warn' })
    }
    const old = e.files.find(x => x.type === pending.id)
    actions.setFile(e.id, { type: pending.id, id, file: file.name, added: today(), expires: pending.expires ? (old?.expires && daysFromToday(old.expires) > ALERT_DAYS ? old.expires : ymd(addDays(new Date(), 365))) : undefined })
    toast('Файл нэмэгдлээ.')
  }

  return (
    <section className="card glass" aria-labelledby="ef-t" data-enter>
      <div className="card__head">
        <div>
          <h2 className="card__title" id="ef-t">Хувийн хэрэг</h2>
          <p className="card__sub">Заавал бүрдүүлэх {f.total} баримтаас {f.done} нь бүрдсэн. PDF, JPG, PNG файл, 20 MB хүртэл.</p>
        </div>
        <span className="efiles efiles--lg" aria-hidden="true"><span className="efiles__bar"><i style={{ transform: `scaleX(${f.done / Math.max(1, f.total)})` }} /></span></span>
      </div>
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={ev => chosen(ev.target.files?.[0])} />
      <ul className="efile-list">
        {sorted.map(t => {
          const item = e.files.find(x => x.type === t.id)
          const st = fileState(item)
          const Icon = FILE_ICON[st.state]
          return (
            <li key={t.id} className={`efile is-${st.state}`}>
              <span className="efile__icon"><Icon className="ico" /></span>
              <span className="efile__main">
                <b>{t.name}{!t.required && <small> (заавал биш)</small>}</b>
                <small>
                  {!item || (!item.id && !edit) ? 'Бүрдээгүй'
                    : !item.id ? `«${item.file}» файл хадгалагдаагүй байна. Дахин хавсаргана уу.`
                    : st.state === 'ok' ? `${item.file}, ${dots(item.added)}`
                    : whenEnds(st.days!)}
                </small>
              </span>
              {t.expires && item && (
                <label className="efile__exp">
                  <span>Хүчинтэй хугацаа</span>
                  <input type="date" value={item.expires ?? ''} disabled={!edit} onChange={ev => ev.target.value && actions.setFile(e.id, { ...item, expires: ev.target.value })} />
                </label>
              )}
              {(edit || item?.id) && <span className="efile__acts">
                {item?.id && <button type="button" className="btn btn--glass btn--sm" onClick={() => setView({ id: item.id!, name: item.file, sub: `${short(e)}, ${t.name}` })}>Харах<span className="sr-only">: {t.name}</span></button>}
                {edit && (
                  <button type="button" className="btn btn--glass btn--sm" onClick={() => pick(t)}>
                    <Upload className="ico" />{item?.id ? 'Солих' : 'Хавсаргах'}<span className="sr-only">: {t.name}</span>
                  </button>
                )}
                {!edit ? null : item ? (
                  <button type="button" className="ibtn ibtn--sm" aria-label={`${t.name}: хасах`}
                    onClick={() => toast(`${t.name} хасагдлаа.`, { undo: actions.removeFile(e.id, t.id) })}>
                    <X className="ico" />
                  </button>
                ) : <span className="ibtn ibtn--sm efile__nox" aria-hidden="true" />}
              </span>}
            </li>
          )
        })}
      </ul>
      {orders.length > 0 && (
        <>
          <h3 className="efile-h">Тушаал</h3>
          <ul className="efile-list">
            {orders.map(({ m, d }) => (
              <li key={m.id} className="efile is-ok">
                <span className="efile__icon"><Stamp className="ico" /></span>
                <span className="efile__main"><b>{d.name}</b><small>{m.note ?? dots(m.date)}</small></span>
                <span className="efile__acts"><button type="button" className="btn btn--glass btn--sm" onClick={() => open({ kind: 'doc', id: d.id })}>Харах<span className="sr-only">: {d.name}</span></button></span>
              </li>
            ))}
          </ul>
        </>
      )}
      {view && (
        <Viewer name={view.name} sub={view.sub} load={() => getFile(view.id)} onClose={() => setView(null)}
          tools={<Tool icon={Download} label="Татах" onClick={() => getFile(view.id).then(b => (b ? saveBlob(view.name, b) : toast(fileMissing(), { kind: 'warn' })))} />} />
      )}
    </section>
  )
}
