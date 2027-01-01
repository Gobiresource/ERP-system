// Who works where, drawn: a ХХК, its Удирдлага, the departments under it, each with its people (of three layouts the owner
// chose this one, docs/decisions.md, 2027-01-01). Whoever works in several ХХК picks one of them at the top. A person shows
// what they do and, only when there is something to say, that they are away and the work on their hands; the rest is in the
// window a click opens.
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Search, SquareCheck, TreePalm } from 'lucide-react'
import '../styles/screens/team.css'
import type { Company, Id, Person, State } from '../lib/types'
import { scoped, useApp } from '../lib/store'
import { companiesOf, within } from '../lib/company'
import { leaveNow } from '../lib/hrRequests'
import { recordOf } from '../lib/reports'
import { rolesOf } from '../lib/contracts'
import { open } from '../lib/ui'
import { enter, usePageEnter } from '../lib/motion'
import { teamHue } from '../lib/derive'
import { collator, daysFromToday, short } from '../lib/format'
import { PageHead } from '../ui/PageHead'
import { Avatar, Empty } from '../ui/bits'
import { CompanyMark } from '../ui/Company'
import { awayNow } from './Hr'

const byName = (a: Person, b: Person) => collator.compare(a.given, b.given)
/** How many in each row, at the `most`, so that the rows come out about equal */
const perRow = (n: number, most: number) => Math.ceil(n / Math.ceil(n / Math.max(most, 1)))

/** Who works in a ХХК, as they are there; whoever left it is only in Хүний нөөц */
const staff = (s: State, co: Id) => scoped(within(s, co)).people.filter(p => recordOf(s, co, p.id)?.status !== 'left')

export default function Team() {
  const s = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const [id, setId] = useState('')
  const [q, setQ] = useState('')
  usePageEnter(ref)

  const cos = companiesOf(s)
  const co = cos.find(c => c.id === id) ?? cos[0]
  // Once each, and by what they are in any of their ХХК
  const once = (fits: (p: Person) => boolean = () => true) => [...new Map(cos.flatMap(c => staff(s, c.id)).filter(fits).map(p => [p.id, p])).values()].sort(byName)
  const t = q.trim().toLocaleLowerCase('mn')

  return (
    <div ref={ref}>
      <PageHead title="Баг" sub={`${cos.length > 1 ? `${cos.length} компанид ` : ''}${once().length} хүн ажиллаж байна.`} />
      <label className="tk-find team__find" data-enter>
        <Search className="ico" />
        <span className="sr-only">Нэр, албан тушаалаар хайх</span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Хүн хайх" />
      </label>
      {t
        ? <Found s={s} list={once(p => [short(p), p.family, p.role, p.team].some(v => v.toLocaleLowerCase('mn').includes(t)))} clear={() => setQ('')} />
        : co && <Structure cos={cos} co={co} pick={setId} />}
    </div>
  )
}

/* ---- The structure ---- */

interface Dept { name: string; head?: Id; list: Person[] }

/** The departments of a ХХК by name; in each its head, then directors, then the others by name */
function deptsOf(s: State, co: Id): Dept[] {
  const people = staff(s, co)
  return [...new Set(people.map(p => p.team))].map(name => {
    const head = s.employees.find(e => e.id === s.departments.find(d => d.company === co && d.name === name)?.head)?.user
    const rank = (p: Person) => (p.id === head ? 0 : /(^|\s)захирал$/i.test(p.role) ? 1 : 2)
    return { name, head, list: people.filter(p => p.team === name).sort((a, b) => rank(a) - rank(b) || byName(a, b)) }
  }).sort((a, b) => collator.compare(a.name, b.name))
}

// In px: the least and the most a face with its name takes, the sides of a box, the space between two
const FACE = 108, ROOMY = 150, PAD = 20, GAP = 14
/** A box is never narrower than this many faces: its heading has to fit (team.css has it too) */
const LEAST = 1.5
/** How many faces wide a department of n people would be */
const wide = (n: number) => (n < 4 ? n : n < 5 ? 2 : n < 7 ? 3 : n < 13 ? 4 : Math.max(5, Math.ceil(n / 5)))

/**
 * How departments of these sizes stand under the top in the room there is: side by side (`row`) when they fit, else along a
 * line going down, on both sides of it (`both`), on a phone on one (`down`). `groups` are those standing together, `cols`
 * how many faces wide each is, `face` how wide a face may be.
 */
function plan(sizes: number[], room: number) {
  const cols = sizes.map(wide), all = sizes.map((_, i) => i), half = sizes.length >> 1
  const faces = (list: number[]) => list.reduce((sum, i) => sum + Math.max(cols[i], LEAST), 0)
  // An odd one in the middle stands right under the top, so the others take the same room on both sides of it
  const row = sizes.length % 2 ? [all.slice(0, half), [half], all.slice(half + 1)] : [all]
  for (;;) {
    const across = row.length > 1 ? 2 * Math.max(faces(row[0]), faces(row[2])) + faces(row[1]) : faces(all)
    const face = (room + GAP - sizes.length * (PAD + GAP)) / across
    if (face >= FACE) return { way: 'row', groups: row, cols, face: Math.min(face, ROOMY) }
    // The widest gives up a place, unless it would be over 4 rows deep; the only one there is goes as deep as it has to
    const deep = (j: number) => all.length > 1 && sizes[j] > 4 * (cols[j] - 1)
    const i = all.reduce((best, j) => (cols[j] > 2 && !deep(j) && cols[j] > (cols[best] ?? 0) ? j : best), -1)
    if (i < 0) break
    cols[i]--
  }
  const both = room >= 560
  const inner = (both ? (room - 56) / 2 : room - 32) - PAD
  const most = Math.floor(inner / FACE)
  const fit = sizes.map(n => perRow(n, both ? Math.min(wide(n), most) : most))
  const groups: number[][] = both ? [[], []] : [all], deep = [0, 0]
  // Each goes to the shorter side; a heading is about a third of a row of faces
  if (both) for (const i of all) {
    const k = deep[0] <= deep[1] ? 0 : 1
    groups[k].push(i)
    deep[k] += 1 + 3 * Math.ceil(sizes[i] / fit[i])
  }
  return { way: both ? 'both' : 'down', groups, cols: fit, face: Math.min(inner / most, ROOMY) }
}

function Structure({ cos, co, pick }: { cos: Company[]; co: Company; pick: (id: Id) => void }) {
  const app = useApp()
  const s = within(app, co.id)
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [lines, setLines] = useState('')

  const all = deptsOf(app, co.id)
  const director = rolesOf(app, co.id)?.director
  const top = all.find(d => d.name === 'Удирдлага') ?? all.find(d => d.name && d.list.some(p => p.id === director))
  // Those with no department stand apart, unless nobody has one
  const none = all.length > 1 ? all.find(d => !d.name) : undefined
  const depts = all.filter(d => d !== top && d !== none)
  const p = plan(depts.map(d => d.list.length), room)

  // After every render, and whenever a box changes its size: the lines follow the boxes
  useLayoutEffect(() => {
    const el = box.current!
    const see = () => {
      // As if the page had a scrollbar: were it to come and go with the height, so would the layout, for ever
      setRoom(el.clientWidth + Math.max(0, innerWidth - document.documentElement.clientWidth) - 17)
      setLines(linesOf(el))
    }
    see()
    const ro = new ResizeObserver(see)
    for (const x of [el, ...el.querySelectorAll('.org__dept')]) ro.observe(x)
    return () => ro.disconnect()
  })
  useLayoutEffect(() => {
    enter(box.current!.querySelectorAll('.org__dept'), { opacity: 0, transform: 'translateY(14px) scale(.98)' }, { duration: 0.5, ease: 'power3.out', delay: 0.1, stagger: 0.05 })
  }, [co.id, room > 0])

  return (
    <div className={`org org--${p.way} hue--${co.hue}`} ref={box} style={{ '--face': `${p.face}px` } as CSSProperties}>
      {cos.length > 1 ? (
        <div className="org__root org__tabs" role="group" aria-label="Компани сонгох" style={{ '--per': perRow(cos.length, Math.floor(room / (room < 730 ? 104 : 190))) } as CSSProperties} data-enter>
          {cos.map(c => (
            <button key={c.id} type="button" aria-pressed={c === co} onClick={() => pick(c.id)}>
              <CompanyMark company={c} /><b>{c.name}</b><span className="badge tnum">{staff(app, c.id).length}<span className="sr-only"> хүн</span></span>
            </button>
          ))}
        </div>
      ) : <div className="org__root org__one" data-enter><CompanyMark company={co} /><b>{co.name}</b></div>}
      {room > 0 && (
        <>
          <svg aria-hidden="true">{lines.split('|').map((d, i) => <path key={co.id + i} d={d} pathLength={1} />)}</svg>
          {top && <Box s={s} d={top} cols={perRow(top.list.length, Math.min(Math.floor((room - PAD) / 120), 6))} top />}
          {depts.length > 0 && (
            <div className="org__depts">
              {p.groups.map((g, k) => <div key={k}>{g.map(i => <Box key={depts[i].name} s={s} d={depts[i]} cols={p.cols[i]} />)}</div>)}
            </div>
          )}
          {none && <div className="org__none"><Box s={s} d={{ ...none, name: 'Хэлтэсгүй' }} cols={perRow(none.list.length, Math.min(Math.floor((room - PAD - 32) / FACE), 6))} /></div>}
        </>
      )}
    </div>
  )
}

/** A department with its people */
function Box({ s, d, cols, top }: { s: State; d: Dept; cols: number; top?: boolean }) {
  return (
    <section className={`org__dept${top ? ' org__top' : ''} hue--${teamHue(d.name)}`} style={{ '--c': cols } as CSSProperties}>
      {d.name && <h2><i aria-hidden="true" />{d.name} <span className="badge tnum">{d.list.length}</span></h2>}
      <ul>{d.list.map(p => <Member key={p.id} s={s} p={p} lead={!top && p.id === d.head} />)}</ul>
    </section>
  )
}

type Point = [number, number]

/** The lines between the boxes as they stand: from the ХХК to Удирдлага and from there to every department, or straight to them */
function linesOf(org: HTMLElement) {
  const one = (sel: string) => org.querySelector<HTMLElement>(sel)
  const mid = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2
  const foot = (el: HTMLElement) => el.offsetTop + el.offsetHeight
  const root = one('.org__root')!, tab = one('[aria-pressed="true"]') ?? root, top = one('.org__top')
  const lines: Point[][] = []
  const go = ([x, y]: Point, to: number, end: number) => {
    const turn = (y + end) / 2, at = Math.abs(to - x) < 2 ? to : x // straight down, not half a pixel aside
    lines.push([[at, y], [at, turn], [to, turn], [to, end]])
  }
  // From under all of them when there is another row of ХХК below the chosen one
  let from: Point = [mid(foot(tab) < foot(root) - 4 ? root : tab), foot(root)]
  if (top) {
    go(from, mid(top), top.offsetTop)
    from = [mid(top), foot(top)]
  }
  const row = org.classList.contains('org--row'), trunk = org.classList.contains('org--both') ? org.offsetWidth / 2 : 12
  for (const d of org.querySelectorAll<HTMLElement>('.org__depts .org__dept')) {
    if (row) go(from, mid(d), d.offsetTop)
    else {
      // Into its side, at the height of its heading
      const y = d.offsetTop + 26, turn = from[1] + GAP
      lines.push([from, [from[0], turn], [trunk, turn], [trunk, y], [mid(d) < trunk ? d.offsetLeft + d.offsetWidth : d.offsetLeft, y]])
    }
  }
  return lines.map(rounded).join('|')
}

/** The path through these points, its corners rounded */
const rounded = (points: Point[]) => points.map((p, i) => {
  const a = points[i - 1], b = points[i + 1]
  if (!a || !b) return `${a ? 'L' : 'M'}${p.join(' ')}`
  const far = (q: Point) => Math.hypot(q[0] - p[0], q[1] - p[1])
  const r = Math.min(14, far(a) / 2, far(b) / 2)
  const near = (q: Point) => p.map((v, k) => v + (q[k] - v) * r / (far(q) || 1)).join(' ')
  return `L${near(a)}Q${p.join(' ')} ${near(b)}`
}).join('')

/* ---- People ---- */

/** Whoever the search finds, in every ХХК */
function Found({ s, list, clear }: { s: State; list: Person[]; clear: () => void }) {
  return (
    <section className="org__dept team__found">
      {list.length > 0 ? <ul>{list.map(p => <Member key={p.id} s={s} p={p} where />)}</ul> : (
        <Empty icon={<Search className="ico" />} title="Тохирох хүн олдсонгүй" text="Өөр нэр, албан тушаалаар хайна уу.">
          <button type="button" className="btn btn--glass" onClick={clear}>Хайлт арилгах</button>
        </Empty>
      )}
    </section>
  )
}

/** Someone: the face, the name, the work; `lead` heads the department, `where` adds the ХХК they work in */
function Member({ s, p, lead, where }: { s: State; p: Person; lead?: boolean; where?: boolean }) {
  const away = awayNow(s, p)
  // Only the work the viewer may see (access.ts seesTask), so that there is none is never said
  const tasks = scoped(s).tasks.filter(t => t.assignees.includes(p.id) && t.status !== 'done')
  const late = tasks.filter(t => daysFromToday(t.due) < 0).length
  const cos = companiesOf(s).length > 1 && where ? companiesOf(s).filter(c => p.companies.includes(c.id)) : []
  const names = cos.map(c => c.name).join(', ')
  return (
    <li>
      <button type="button" className="mcard" title="Мэдээлэл харах" onClick={() => open({ kind: 'person', id: p.id })}>
        <Avatar person={p} size="xl" />
        <b className={short(p).length > 13 ? 'is-long' : undefined}>{short(p)}</b>
        <span>{p.role}</span>
        {p.id === s.me && <span className="badge">Та</span>}
        {lead && <span className="badge mcard__lead">Дарга</span>}
        {names && <span className="mcard__cos" title={names}><span className="sr-only">{names}</span>{cos.map(c => <CompanyMark key={c.id} company={c} />)}</span>}
        {(away || tasks.length > 0) && (
          <span className="mcard__now">
            {away && <span className="is-away"><TreePalm className="ico" />{away}{leaveNow(s, p.id) && <span className="sr-only"> амралттай</span>}</span>}
            {tasks.length > 0 && <span><SquareCheck className="ico" />{tasks.length} ажил</span>}
            {late > 0 && <span className="is-late">{late} хоцорсон</span>}
          </span>
        )}
      </button>
    </li>
  )
}
