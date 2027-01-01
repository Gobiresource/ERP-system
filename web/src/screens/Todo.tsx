// «Таны шийдэх» on Нүүр: what other people wait for the person to do, in all their ХХК, whoever has waited longest on top
// (docs/decisions.md, 2027-01-01). The same things the menu counts on Хүсэлт, Бичиг хэрэг and Тайлан (shell/counts.tsx),
// but for a contract the person is only beginning to write. Nothing waits: no card.
import { useState } from 'react'
import { ChevronRight, FileDown, FilePen, PenLine, type LucideIcon } from 'lucide-react'
import '../styles/screens/home.css'
import type { Hue, Id, Person } from '../lib/types'
import { scoped, useApp } from '../lib/store'
import { here } from '../lib/company'
import { open } from '../lib/ui'
import { go } from '../lib/router'
import { docView } from '../lib/access'
import { HR_KIND, doOf, waitsFor } from '../lib/hrRequests'
import { rolesOf, todo } from '../lib/contracts'
import { dueOf, findReport, monthKey, ofMonth, reportTodo } from '../lib/reports'
import { short } from '../lib/format'
import { Avatar } from '../ui/bits'
import { CompanyTag } from '../ui/Company'
import { KIND_HUE, KIND_ICON, whatOf } from './Requests'
import { useActor } from './docs/Contracts'

interface Item { id: Id; company: Id; from: Person | undefined; icon: LucideIcon; hue: Hue; title: string; sub: string; what: string; since: string; late?: boolean; go: () => void }
/** Rows shown before the rest are asked for */
const FEW = 4

function useTodo(): Item[] {
  const s = useApp()
  const who = useActor()
  const mine = here(s)
  const { person } = scoped(s)
  const { edit } = docView(s)
  /** Whose it is, on top; the person's own by what it is */
  const from = (id: Id) => (id === who ? undefined : person(id))
  const named = (id: Id, kind: string) => { const p = from(id); return p ? short(p) : kind }
  return [
    ...s.hrRequests.filter(r => mine.includes(r.company) && waitsFor(s, r, who)).map((r): Item => ({
      id: r.id, company: r.company, from: from(r.by), icon: KIND_ICON[r.kind], hue: KIND_HUE[r.kind], title: named(r.by, HR_KIND[r.kind]),
      sub: [from(r.by) && HR_KIND[r.kind], whatOf(r, s.positions)].filter(Boolean).join(' · '),
      what: r.status === 'returned' ? 'Засаад илгээх' : doOf(r), since: r.history.at(-1)!.at, go: () => open({ kind: 'hrRequest', id: r.id }),
    })),
    ...s.requests.filter(r => mine.includes(r.company) && r.status === 'sent' && edit(r.company)).map((r): Item => ({
      id: r.id, company: r.company, from: person(r.by), icon: FileDown, hue: 'indigo', title: person(r.by) ? short(person(r.by)!) : r.what,
      sub: `Бичиг баримт · ${r.what}`, what: 'Хүлээн авах', since: r.steps.at(-1)!.at, go: () => open({ kind: 'request', id: r.id, office: true }),
    })),
    ...s.contracts.filter(c => mine.includes(c.company)).flatMap((c): Item[] => {
      const what = todo(c, rolesOf(s, c.company), who)
      if (!what || (c.stage === 'draft' && c.owner === who && !c.resume)) return []
      return [{ id: c.id, company: c.company, from: undefined, icon: FilePen, hue: 'blue', title: c.title, sub: `Гэрээ · ${c.party}`, what, since: c.updated, go: () => go('docs', `contract-${c.id}`) }]
    }),
    ...mine.flatMap(company => reportTodo(s, company, who, monthKey(new Date())).map((t): Item => {
      const r = findReport(s, company, t.person, t.month)
      return {
        id: `${t.person}-${t.month}-${company}`, company, from: from(t.person), icon: PenLine, hue: 'green', title: named(t.person, `Таны ${ofMonth(t.month)} тайлан`),
        sub: from(t.person) ? `${ofMonth(t.month)} тайлан` : 'Сарын тайлан', what: t.what, late: t.what === 'Хугацаа хэтэрсэн',
        since: r?.sent ?? dueOf(t.month), go: () => go('insights', `report-${t.person}-${t.month}-${company}`),
      }
    })),
  ].sort((a, b) => a.since.localeCompare(b.since))
}

export function TodoCard() {
  const list = useTodo()
  const [all, setAll] = useState(false)
  if (!list.length) return null
  const rest = list.length - FEW
  return (
    <section className="card glass todo" aria-labelledby="todo-h" data-enter>
      <div className="card__head">
        <h2 className="card__title" id="todo-h">Таны шийдэх <span className="todo__n tnum">{list.length}</span></h2>
      </div>
      <ul className="todo__list">
        {(all || rest === 1 ? list : list.slice(0, FEW)).map(t => (
          <li key={t.id}>
            <button type="button" className="todo__row" onClick={t.go}>
              {t.from ? <Avatar person={t.from} size="md" /> : <span className={`picon picon--md hue--${t.hue}`} aria-hidden="true"><t.icon className="ico" /></span>}
              <span className="todo__text"><b>{t.title}</b><small>{t.sub}</small></span>
              <CompanyTag id={t.company} />
              <span className={`todo__what${t.late ? ' is-late' : ''}`}>{t.what}</span>
              <ChevronRight className="ico todo__go" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {rest > 1 && <button type="button" className="btn btn--ghost btn--sm todo__more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Хураах' : `Бүгдийг харах (${list.length})`}</button>}
    </section>
  )
}
