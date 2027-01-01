// Who works where: each ХХК, its departments and their people. A person shows what they do there and, only when there is
// something to say, that they are away and the work on their hands; the rest is in the window a click opens.
import { useRef, useState } from 'react'
import { ChevronDown, Network, Search, SquareCheck, X } from 'lucide-react'
import '../styles/screens/team.css'
import type { Company, Person, State } from '../lib/types'
import { scoped, useApp } from '../lib/store'
import { coNames, companiesOf, within } from '../lib/company'
import { open } from '../lib/ui'
import { usePageEnter } from '../lib/motion'
import { teamHue } from '../lib/derive'
import { collator, daysFromToday, short } from '../lib/format'
import { PageHead } from '../ui/PageHead'
import { Avatar, Empty } from '../ui/bits'
import { CompanyMark, CompanyPick } from '../ui/Company'
import { Menu, MenuItem, usePopover } from '../ui/Popover'
import { AwayPill } from './Hr'

/** Удирдлага first, then by name; people with no department last */
const byDept = (a: string, b: string) => +!a - +!b || +(b === 'Удирдлага') - +(a === 'Удирдлага') || collator.compare(a, b)

/** People under one heading. `s` is the state of that ХХК alone: position, department and work are those they have there. */
interface Part { co?: Company; s: State; people: Person[] }

/** Those who work in every ХХК once, first; then each ХХК with the rest of its people */
function partsOf(s: State): Part[] {
  const cos = companiesOf(s)
  const everywhere = (p: Person) => cos.length > 1 && cos.every(c => p.companies.includes(c.id))
  return [
    { s, people: scoped(s).people.filter(everywhere) },
    ...cos.map(co => ({ co, s: within(s, co.id), people: scoped(within(s, co.id)).people.filter(p => !everywhere(p)) })),
  ]
}

export default function Team() {
  const app = useApp()
  const [co, setCo] = useState('')
  const s = within(app, co)
  const cos = companiesOf(s)
  const people = scoped(s).people
  const ref = useRef<HTMLDivElement>(null)
  const [team, setTeam] = useState('all')
  const [q, setQ] = useState('')
  const pop = usePopover()
  usePageEnter(ref)

  const all = partsOf(s)
  const teams = [...new Set(all.flatMap(x => x.people.map(p => p.team)).filter(Boolean))].sort(byDept)
  const t = q.trim().toLocaleLowerCase('mn')
  const fits = (p: Person) => (team === 'all' || p.team === team) && (!t || [short(p), p.family, p.role, p.team].some(v => v.toLocaleLowerCase('mn').includes(t)))
  const parts = all.map(x => ({ ...x, people: x.people.filter(fits).sort((a, b) => collator.compare(a.given, b.given)) })).filter(x => x.people.length)
  const clear = () => { setCo(''); setTeam('all'); setQ('') }

  return (
    <div ref={ref}>
      <PageHead title="Баг" sub={`${cos.length > 1 ? `${cos.length} компанид ` : ''}${people.length} хүн ажиллаж байна.`} />

      <div className="tk-bar glass" role="search" aria-label="Хүн шүүх" data-enter>
        <div className="tk-bar__chips">
          <CompanyPick value={co} onChange={c => { setCo(c); setTeam('all') }} />
          {teams.length > 1 && (
            <button ref={pop.anchor} type="button" className={`tk-chip${team !== 'all' ? ' is-on' : ''}`} aria-haspopup="menu" aria-expanded={pop.open} onClick={pop.toggle}>
              <Network className="ico" />
              <span className="tk-chip__label">{team === 'all' ? 'Бүх хэлтэс' : team}</span>
              <ChevronDown className="ico caret" />
            </button>
          )}
        </div>
        <label className="tk-find">
          <Search className="ico" />
          <span className="sr-only">Нэр, албан тушаалаар хайх</span>
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Нэр, албан тушаалаар хайх" />
        </label>
        {(co || team !== 'all' || q) && <button type="button" className="btn btn--glass btn--sm" onClick={clear}><X className="ico" />Шүүлтүүр арилгах</button>}
      </div>
      <Menu state={pop} label="Хэлтсээр шүүх" placement="bottom-start">
        {['all', ...teams].map(x => (
          <MenuItem key={x} checked={team === x} onSelect={() => { pop.close(); setTeam(x) }}>{x === 'all' ? 'Бүх хэлтэс' : x}</MenuItem>
        ))}
      </Menu>

      {parts.length === 0 && (
        <section className="card glass team">
          <Empty icon={<Search className="ico" />} title="Тохирох хүн олдсонгүй" text="Шүүлтүүр эсвэл хайлтаа өөрчилнө үү.">
            <button type="button" className="btn btn--glass" onClick={clear}>Шүүлтүүр арилгах</button>
          </Empty>
        </section>
      )}
      {parts.map(x => <PartCard key={x.co?.id ?? ''} {...x} />)}
    </div>
  )
}

function PartCard({ co, s, people }: Part) {
  const cos = co ? [co] : companiesOf(s)
  const depts = [...new Set(people.map(p => p.team))].sort(byDept)
  // Someone who works in one ХХК has nothing to tell it apart from
  const named = companiesOf(useApp()).length > 1
  const Dept = named ? 'h3' : 'h2'
  return (
    <section className={`card glass team${co ? ` hue--${co.hue}` : ''}`} data-enter>
      {named && (
        <header className="team__head">
          <span className="team__marks">{cos.map(c => <CompanyMark key={c.id} company={c} />)}</span>
          <h2 className="card__title">{co?.name ?? (cos.length > 2 ? 'Бүх компанид ажилладаг' : 'Хоёр компанид ажилладаг')}</h2>
          <span className="muted">{people.length} хүн</span>
        </header>
      )}
      {depts.map(d => {
        const list = people.filter(p => p.team === d)
        return (
          <div key={d} className={`team__dept hue--${teamHue(d)}`}>
            {depts.some(Boolean) && <Dept className="team__name"><i aria-hidden="true" /><span>{d || 'Хэлтэсгүй'} <small className="tnum">{list.length}</small></span></Dept>}
            <ul className="team__list">{list.map(p => <Member key={p.id} s={s} p={p} co={co} />)}</ul>
          </div>
        )
      })}
    </section>
  )
}

function Member({ s, p, co }: { s: State; p: Person; co?: Company }) {
  const app = useApp()
  // Only the work the viewer may see (access.ts seesTask), so that there is none is never said
  const tasks = scoped(s).tasks.filter(t => t.assignees.includes(p.id) && t.status !== 'done')
  const late = tasks.filter(t => daysFromToday(t.due) < 0).length
  // In one ХХК's card, those who work in others too say in which
  const several = co && companiesOf(app).filter(c => p.companies.includes(c.id)).length > 1
  return (
    <li>
      <button type="button" className="mcard" title="Мэдээлэл харах" onClick={() => open({ kind: 'person', id: p.id })}>
        <Avatar person={p} size="lg" />
        <span className="mcard__id">
          <b>{short(p)}{p.id === s.me && <span className="badge">Та</span>}</b>
          <span>{p.role}</span>
          {several && <small>{coNames(app, p)}</small>}
          <span className="mcard__now">
            <AwayPill s={s} p={p} />
            {tasks.length > 0 && <span><SquareCheck className="ico" />{tasks.length} ажил</span>}
            {late > 0 && <span className="is-late">{late} хоцорсон</span>}
          </span>
        </span>
      </button>
    </li>
  )
}
