// Хүсэлт: a person's requests and those that came to them (docs/decisions.md, 2026-11-01). Ээлжийн амралт, илүү цаг,
// шинэ ажилтан авах and худалдан авах go through their steps (lib/hrRequests.ts); a request for a document goes to the office (lib/docs.ts),
// whose people see every one of the ХХК among those that came. What waits for the person is on top, with a button that says
// what to do; the rest say in words where they are (2027-01-01). An admin may try each step as someone else, as in Гэрээ.
import { useRef, useState, type ReactNode } from 'react'
import { BadgeCheck, CalendarCheck, Check, Clock, Eye, FileText, Inbox, LayoutGrid, PackageCheck, Paperclip, Pencil, Plus, Send, ShoppingCart, Signature, TreePalm, Undo2, User, UserCog, UserPlus, X } from 'lucide-react'
import '../styles/screens/docs.css'
import '../styles/screens/contracts.css'
import type { DocRequest, HrRequest, HrRequestKind, Id, Person, State } from '../lib/types'
import { useApp } from '../lib/store'
import { here, within } from '../lib/company'
import { open } from '../lib/ui'
import { usePageEnter } from '../lib/motion'
import { isOpen, officeTurn } from '../lib/docs'
import { accessOf, docView } from '../lib/access'
import { HR_KIND, STEPS, STEP_SHORT, actorsOf, doOf, doneAt, early, firstStep, hoursText, involves, mayAct, pillOf, spanMinutes, stepOf, totalOf, waitsFor } from '../lib/hrRequests'
import { UNSEEN, ago, dateDots, daysFromToday, dueLabel, num, parse, short, weekday } from '../lib/format'
import { dots } from '../lib/hr'
import { PageHead } from '../ui/PageHead'
import { Seg } from '../ui/Seg'
import { Avatar, Empty } from '../ui/bits'
import { CompanyPick, CompanyTag } from '../ui/Company'
import { DocWay, ReqPill, Way } from './Docs'
import { ActAs, useActor } from './docs/Contracts'

type Tab = 'mine' | 'in'
type Kind = HrRequestKind | 'doc'
type Icon = typeof TreePalm

export const KIND_ICON: Record<Kind, Icon> = { leave: TreePalm, overtime: Clock, hire: UserPlus, purchase: ShoppingCart, doc: FileText }
const KIND_HUE = { leave: 'orange', overtime: 'blue', hire: 'green', purchase: 'purple', doc: 'teal' } as const
const KINDS: [Kind, string][] = [['leave', 'Ээлжийн амралт'], ['overtime', 'Илүү цаг'], ['hire', 'Ажилтан авах'], ['purchase', 'Худалдан авах'], ['doc', 'Бичиг баримт']]
/** How many finished ones show before «Бүгдийг харах» */
const FEW = 5

/** A kind's picture: the same in the list, in the window that asks for one and in the request's own */
export function KindTile({ kind }: { kind: Kind }) {
  const Mark = KIND_ICON[kind]
  return <span className={`rrow__ico hue--${KIND_HUE[kind]}`} aria-hidden="true"><Mark className="ico" /></span>
}
/** The top of a request's window: where it stands, what it is and who asks */
export function ReqHead({ kind, title, person, role, children }: { kind: Kind; title: string; person?: Person; role?: string; children: ReactNode }) {
  return (
    <>
      <div className="tp__top">{children}</div>
      <div className="rq__head">
        <KindTile kind={kind} />
        <h2 className="tp__title">{title}</h2>
        {person && <p className="rq__who"><Avatar person={person} size="sm" /><span>{short(person)}, {role}</span></p>}
      </div>
    </>
  )
}

/** Requests waiting for the person in any of their ХХК: their steps, their own sent back, and the office's */
export function useRequestTodo() {
  const s = useApp()
  const who = useActor()
  const mine = here(s)
  const { edit } = docView(s)
  return s.hrRequests.filter(r => mine.includes(r.company) && waitsFor(s, r, who)).length
    + s.requests.filter(r => mine.includes(r.company) && edit(r.company) && officeTurn(r, s.me)).length
}

/** "2026.11.16–11.20"; "2026.11.07, Бямба, 10:00–14:00"; the position; what to buy */
export function whatOf(r: HrRequest, positions: { id: Id; name: string }[]) {
  if (r.kind === 'leave') return `${dots(r.from)}–${r.to.slice(0, 4) === r.from.slice(0, 4) ? dots(r.to).slice(5) : dots(r.to)}`
  if (r.kind === 'overtime') return `${dots(r.date)}, ${weekday(parse(r.date))}, ${r.start}–${r.end}`
  if (r.kind === 'purchase') return r.items.map(x => x.name).join(' · ')
  return positions.find(p => p.id === r.position)?.name ?? 'Албан тушаал'
}

/** A fact of a request, under the name its window gives it */
type Fact = { name: string; value: string; late?: boolean }
const needed = (need: string): Fact => (daysFromToday(need) < 0 ? { name: 'Хэзээ хэрэгтэй', value: 'Хугацаа хэтэрсэн', late: true } : { name: 'Хэзээ хэрэгтэй', value: dueLabel(need) })

function factsOf(s: State, r: HrRequest): Fact[] {
  if (r.kind === 'leave') return [{ name: 'Хугацаа', value: whatOf(r, s.positions) }, { name: 'Ажлын өдөр', value: `${r.days} өдөр` }]
  if (r.kind === 'overtime') return [
    { name: 'Өдөр', value: `${dots(r.date)}, ${weekday(parse(r.date))}` },
    r.minutes === undefined ? { name: 'Хүссэн цаг', value: `${r.start}–${r.end}, ${hoursText(spanMinutes(r.start, r.end))}` } : { name: 'Тооцсон цаг', value: hoursText(r.minutes) },
  ]
  if (r.kind === 'hire') return [{ name: 'Албан тушаал', value: whatOf(r, s.positions) }, { name: 'Хэдэн хүн', value: `${r.count} хүн` }, { name: 'Ажилд орох өдөр', value: dots(r.start) }]
  const sum = r.paid ?? totalOf(r.items)
  const more = r.items.length - 1
  return [
    { name: 'Юу авах', value: `${r.items[0].name}${more ? ` болон өөр ${more} зүйл` : ''}` },
    ...(sum === null ? [] : [{ name: 'Дүн', value: `${num(sum)} ₮` }]),
    ...(r.status === 'done' || r.status === 'canceled' ? [] : [needed(r.need)]),
  ]
}

const TONE: Record<ReturnType<typeof pillOf>['tone'], [string, Icon]> = {
  look: ['', Eye], buy: ['', ShoppingCart], early: ['', BadgeCheck], log: ['', CalendarCheck], ok: [' rpill--ready', Check], bad: [' rpill--declined', Undo2], off: ['', X],
}
/** Where it stands; what there is to do is said by its button. `short` for the person's own turn among the steps. */
export function HrPill({ r, who, short: brief }: { r: HrRequest; who: Id; short?: boolean }) {
  const s = useApp()
  if (mayAct(s, r, who)) return <span className="rpill rpill--todo"><User className="ico" />{brief ? 'Та' : 'Танаас хүлээж буй'}</span>
  const p = pillOf(r)
  const [tone, Mark] = TONE[p.tone]
  return <span className={`rpill${tone}`}><Mark className="ico" />{p.text}</span>
}

function HrWay({ r, who }: { r: HrRequest; who: Id }) {
  const steps = STEPS[r.kind].map(st => STEP_SHORT[st])
  // Overtime approved ahead of its day still stands at that approval
  const at = early(r) ? r.step - 1 : r.step
  return <Way past={steps.slice(firstStep(r.kind, r.manager), Math.max(at, 0))} now={<HrPill r={r} who={who} short />} next={steps.slice(at + 1)} />
}

/** What the person has to do, in the words and icon of its button */
function todoOf(s: State, r: HrRequest, who: Id): [string, Icon] | undefined {
  if (r.status === 'returned' && r.by === who) return ['Засаад илгээх', Pencil]
  if (!mayAct(s, r, who)) return undefined
  const step = stepOf(r)
  return [doOf(r), step === 'supply' ? ShoppingCart : r.kind === 'leave' && step === 'director' ? Signature : r.kind === 'leave' && step === 'hr' ? CalendarCheck : BadgeCheck]
}

/** A request as a line of the list */
interface Line {
  id: Id; kind: Kind; by: Id; company: Id; title: string; facts: Fact[]
  todo?: [string, Icon]; open: boolean; way: ReactNode; pill: ReactNode
  /** Why it came back or was declined, in the words of who did it */
  why?: string
  /** When it last moved */
  at: string
  show: () => void
}
function hrLine(s: State, r: HrRequest, who: Id): Line {
  const back = r.status === 'returned' ? doneAt(r, stepOf(r)) : undefined
  return {
    id: r.id, kind: r.kind, by: r.by, company: r.company, title: HR_KIND[r.kind], facts: factsOf(s, r),
    todo: todoOf(s, r, who), open: r.status === 'open' || r.status === 'returned', way: <HrWay r={r} who={who} />, pill: <HrPill r={r} who={who} />,
    why: back?.note, at: r.history[r.history.length - 1].at, show: () => open({ kind: 'hrRequest', id: r.id }),
  }
}
/** `keeper`: who keeps the office, for the line among those that came */
function docLine(r: DocRequest, keeper?: Id): Line {
  const last = r.steps[r.steps.length - 1]
  const todo: [string, Icon] = r.status === 'sent' ? ['Хүлээн авах', Inbox] : r.paper ? ['Бэлэн болгох', PackageCheck] : ['Файл илгээх', Paperclip]
  return {
    id: r.id, kind: 'doc', by: r.by, company: r.company, title: r.what,
    facts: [
      { name: 'Юунд ашиглах', value: r.purpose },
      r.status === 'ready' && last.note ? { name: 'Ирж авах газар', value: last.note } : { name: 'Хэлбэр', value: r.paper ? `Цаасаар, ${r.copies} хувь` : 'Цахимаар' },
      ...(isOpen(r) ? [needed(r.need)] : []),
    ],
    todo: keeper && officeTurn(r, keeper) ? todo : undefined, open: isOpen(r), way: <DocWay r={r} />, pill: <ReqPill r={r} />,
    why: r.status === 'declined' ? last.note : undefined, at: last.at, show: () => open({ kind: 'request', id: r.id, office: !!keeper }),
  }
}

export default function Requests() {
  const [co, setCo] = useState('')
  const s = within(useApp(), co)
  const who = useActor()
  const ref = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const companies = here(s)
  const admin = companies.filter(c => accessOf(s, s.me, c).admin)
  const keeps = companies.filter(docView(s).edit)
  const hr = s.hrRequests.filter(r => companies.includes(r.company) && involves(s, r, who))
  const docs = s.requests.filter(r => companies.includes(r.company))
  // The latest to move on top
  const order = (a: Line, b: Line) => b.at.localeCompare(a.at)
  const mine = [...hr.filter(r => r.by === who).map(r => hrLine(s, r, who)), ...docs.filter(r => r.by === s.me).map(r => docLine(r))].sort(order)
  const came = [...hr.filter(r => r.by !== who).map(r => hrLine(s, r, who)), ...docs.filter(r => keeps.includes(r.company)).map(r => docLine(r, s.me))].sort(order)
  const waiting = { mine: mine.filter(l => l.todo).length, in: came.filter(l => l.todo).length }
  const going = mine.filter(l => l.open).length
  const [pick, setTab] = useState<Tab>(waiting.in > 0 ? 'in' : 'mine')
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [more, setMore] = useState(false)
  // Ирсэн хүсэлт only for someone things come to: whoever keeps the office, or has a step in a request
  const twoTabs = came.length > 0 || keeps.length > 0
  const tab = twoTabs ? pick : 'mine'
  const all = tab === 'mine' ? mine : came
  // Only the kinds there are, and only once there is more than one to choose from
  const kinds = KINDS.filter(([k]) => all.some(l => l.kind === k))
  const on = kinds.length > 1 && kinds.some(([k]) => k === kind) ? kind : 'all'
  const list = on === 'all' ? all : all.filter(l => l.kind === on)
  const groups = [
    { id: 'todo', title: 'Миний хийх', list: list.filter(l => l.todo) },
    { id: 'open', title: 'Явагдаж буй', list: list.filter(l => !l.todo && l.open) },
    { id: 'done', title: 'Дууссан', list: list.filter(l => !l.open) },
  ].filter(g => g.list.length)
  // Whoever takes part in these requests, for an admin to try their steps
  const people = [...new Set<Id>([s.me, ...s.hrRequests.filter(r => companies.includes(r.company)).flatMap(r => [r.by, ...STEPS[r.kind].flatMap(st => actorsOf(s, r, st))])])]
  const count = (n: number) => n > 0 && <><span className="rtabs__count" aria-hidden="true">{n}</span><span className="sr-only">({n})</span></>

  return (
    <div ref={ref} className="rpage">
      <PageHead
        title="Хүсэлт"
        sub={waiting.mine + waiting.in ? `${waiting.mine + waiting.in} хүсэлт таныг хүлээж байна.` : going ? `Таны ${going} хүсэлт хянагдаж байна.` : 'Таныг хүлээж буй хүсэлт алга.'}
        actions={(
          <>
            <CompanyPick value={co} onChange={setCo} />
            <button type="button" className="btn btn--accent" onClick={() => open({ kind: 'newRequest' })}><Plus className="ico" />Хүсэлт гаргах</button>
            {/* Who approves and who buys: the same settings as Гэрээ's */}
            {admin.length > 0 && <button type="button" className="ibtn ibtn--glass" aria-label="Үүрэг тохируулах" title="Үүрэг тохируулах" onClick={() => open({ kind: 'processRoles', company: admin[0] })}><UserCog className="ico" /></button>}
          </>
        )}
      />
      {admin.length > 0 && <ActAs ids={people} />}
      {(twoTabs || kinds.length > 1) && (
        <div className="rtabs rtabs--split" data-enter>
          {twoTabs && (
            <Seg label="Хүсэлт" value={tab} onChange={setTab} options={[
              { value: 'mine', label: <>Миний хүсэлт{count(waiting.mine)}</> },
              { value: 'in', label: <>Ирсэн хүсэлт{count(waiting.in)}</> },
            ]} />
          )}
          {kinds.length > 1 && (
            <Seg small className="rkinds" label="Хүсэлтийн төрөл" value={on} onChange={setKind} options={[
              { value: 'all', icon: <LayoutGrid className="ico" />, label: <span className="rkinds__t">Бүгд</span> },
              ...kinds.map(([k, text]) => { const Mark = KIND_ICON[k]; return { value: k, icon: <Mark className="ico" />, label: <span className="rkinds__t">{text}</span> } }),
            ]} />
          )}
        </div>
      )}
      <div className="rlists">
        {groups.map(g => (
          <section key={g.id} className="card glass rlist" aria-labelledby={`rq-${g.id}`} data-enter>
            <h2 className="card__title rlist__title" id={`rq-${g.id}`}>{g.title}<span className={g.id === 'todo' ? 'rtabs__count' : 'badge tnum'}>{g.list.length}</span></h2>
            <ul>{(g.id === 'done' && !more ? g.list.slice(0, FEW) : g.list).map(l => <Row key={l.id} l={l} came={tab === 'in'} />)}</ul>
            {g.id === 'done' && g.list.length > FEW && (
              <button type="button" className="btn btn--ghost btn--sm rlist__more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Хураах' : `Бүгдийг харах (${g.list.length})`}</button>
            )}
          </section>
        ))}
        {!groups.length && (
          <section className="card glass" aria-label={tab === 'mine' ? 'Миний хүсэлт' : 'Ирсэн хүсэлт'} data-enter>
            {tab === 'mine'
              ? <Empty icon={<Send className="ico" />} title="Хүсэлт алга" text="Ээлжийн амралт, илүү цаг, шинэ ажилтан авах, худалдан авах, бичиг баримтын хүсэлтээ эндээс гаргана." />
              : <Empty icon={<Inbox className="ico" />} title="Ирсэн хүсэлт алга" text="Таны батлах хүсэлт энд харагдана." />}
          </section>
        )}
      </div>
    </div>
  )
}

function Row({ l, came }: { l: Line; came: boolean }) {
  const s = useApp()
  const p = came ? s.people.find(x => x.id === l.by) : undefined
  const Mark = KIND_ICON[l.kind]
  const Do = l.todo?.[1]
  return (
    <li>
      <div className="rrow">
        {p ? (
          <span className="rwho" aria-hidden="true"><Avatar person={p} size="md" /><span className={`rwho__kind hue--${KIND_HUE[l.kind]}`}><Mark className="ico" /></span></span>
        ) : (
          <KindTile kind={l.kind} />
        )}
        <div className="rrow__text">
          {/* Pressed anywhere on the row (docs.css) */}
          <button type="button" className="rrow__open" onClick={l.show}>{l.title}{l.todo && <span className="sr-only">: {l.todo[0]}</span>}</button>
          <div className="rrow__by">
            {came && <b>{p ? short(p) : UNSEEN}</b>}
            <CompanyTag id={l.company} />
            <time className="tnum" dateTime={l.at}>{l.open ? ago(l.at) : dateDots(new Date(l.at))}</time>
          </div>
        </div>
        <dl className="rrow__facts tnum">{l.facts.map(f => <div key={f.name}><dt>{f.name}</dt><dd className={f.late ? 'is-late' : undefined}>{f.value}</dd></div>)}</dl>
        {l.open && l.way}
        {l.why && <p className="rrow__why"><b>Шалтгаан:</b> {l.why}</p>}
        {Do && <span className="btn btn--accent btn--sm rrow__act" aria-hidden="true"><Do className="ico" />{l.todo![0]}</span>}
        {!l.open && <div className="rrow__act">{l.pill}</div>}
      </div>
    </li>
  )
}
