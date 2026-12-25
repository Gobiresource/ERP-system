// Сарын тайлан, of every ХХК of the person's or of one: whoever writes one sees theirs on top, a manager the ones to
// score; the table shows a month of the team, or of everyone for the director and HR, who take it to Excel for the bonus
// (docs/decisions.md, 2026-10-30).
import { useRef, useState } from 'react'
import { ClipboardList, Download, PenLine, SlidersHorizontal } from 'lucide-react'
import '../../styles/screens/contracts.css'
import '../../styles/screens/hr.css'
import '../../styles/screens/reports.css'
import type { Id, MonthReport, State } from '../../lib/types'
import { scoped, useApp } from '../../lib/store'
import { coName, here, within } from '../../lib/company'
import { open } from '../../lib/ui'
import { go } from '../../lib/router'
import { usePageEnter } from '../../lib/motion'
import { downloadCsv } from '../../lib/insights'
import { STATE_PILL, dueName, findReport, isLate, kpiOf, managerOf, monthKey, monthName, ofMonth, prevMonth, readable, recordOf, reportTodo, seesAll, stateOf, total, writers, type RowState } from '../../lib/reports'
import { collator, dateDots, short, today } from '../../lib/format'
import { accessOf } from '../../lib/access'
import { PageHead } from '../../ui/PageHead'
import { Seg } from '../../ui/Seg'
import { Avatar, Empty } from '../../ui/bits'
import { CompanyPick, CompanyTag } from '../../ui/Company'
import { ActAs, useActor } from '../docs/Contracts'
import { InsightsNav } from '../Insights'

/** The month whose reports are written now */
export const thisMonth = () => monthKey(new Date())

/** What waits for the person in all their ХХК: their own reports to write or fix, and the ones to score */
const todoOf = (s: State, who: Id) => here(s).flatMap(company => reportTodo(s, company, who, thisMonth()).map(t => ({ ...t, company })))
/** How many (the menu shows it) */
export function useReportTodo() {
  const s = useApp()
  return todoOf(s, useActor()).length
}

/** Demo: the people of the main ХХК's report chain to work as, managers first */
export function reportActors(s: State) {
  const w = writers(s, s.company, thisMonth())
  return [...new Set<Id>([s.me, ...w.map(p => managerOf(s, s.company, p)!), ...w])]
}

/** Whose report of which month, and the ХХК it is for: a person may write one in each of theirs */
type Of = { company: Id; person: Id; month: string }
const page = (x: Of) => `report-${x.person}-${x.month}-${x.company}`

export default function Reports() {
  const app = useApp()
  const who = useActor()
  const [co, setCo] = useState<Id>('')
  const s = within(app, co)
  const ref = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const cur = thisMonth()
  const months = [cur, prevMonth(cur), prevMonth(cur, 2)]
  const [month, setMonth] = useState(cur)
  const read = (m: string) => here(s).flatMap(company => readable(s, company, who, m).map(person => ({ company, person, month: m })))
  // The ХХК whose every report the person reads, and the ones where there is any for them
  const whole = here(s).filter(c => seesAll(s, c, who))
  const among = here(app).filter(c => seesAll(app, c, who) || months.some(m => readable(app, c, who, m).length))
  const all = whole.length > 0
  const todo = todoOf(s, who)
  // A manager or the director looks at people in one month, themselves among them; anyone else at their own months.
  // Any of the three months counts, so the reports sent to a manager stay listed after their writer left or moved.
  const byPeople = all || months.some(m => read(m).some(x => x.person !== who))
  const rows = byPeople ? sorted(s, read(month)) : months.flatMap(read)
  const reps = rows.map(x => ({ ...x, r: findReport(s, x.company, x.person, x.month) }))
  const people = new Set(rows.map(x => x.person)).size
  const sent = reps.filter(x => x.r && x.r.status !== 'draft').length
  const scored = reps.filter(x => x.r?.status === 'scored')
  const late = reps.filter(x => stateOf(x.r, x.month) === 'overdue' || (x.r && isLate(x.r))).length
  const avg = scored.length ? Math.round(scored.reduce((n, x) => n + total(x.r!.scores!), 0) / scored.length) : 0

  const exportCsv = () => {
    // A scored report keeps the criteria and weights it was scored on, so each weight of a criterion gets its own column;
    // the rules now are for the ones still to score
    const used = reps.flatMap(x => x.r?.scores ?? [])
    const crits = [...new Map((used.length ? used : here(s).flatMap(c => kpiOf(s, c).criteria)).map(c => [`${c.id}:${c.weight}`, c])).values()]
    const several = here(s).length > 1
    const head = [...(several ? ['Компани'] : []), 'Код', 'Ажилтан', 'Хэлтэс', 'Албан тушаал', 'Шууд удирдлага', 'Төлөв', 'Илгээсэн огноо', 'Хоцорч илгээсэн', ...crits.map(c => `${c.name} (${c.weight}%)`), 'Оноо', 'Үнэлгээ', 'Урамшуулал, %', 'Санал, зөвлөмж']
    downloadCsv(`sariin-tailan-${month}-${today()}.csv`, [head, ...reps.map(({ company, person, r }) => {
      const e = recordOf(s, company, person)
      const m = s.people.find(p => p.id === (r?.manager ?? managerOf(s, company, person)))
      return [
        ...(several ? [coName(s, company) ?? ''] : []), e?.code ?? '', name(s, person), s.departments.find(d => d.id === e?.dept)?.name ?? '', s.positions.find(x => x.id === e?.position)?.name ?? '', m ? short(m) : '',
        STATE_PILL[stateOf(r, month)], r?.sent ? dateDots(new Date(r.sent)) : '', r && isLate(r) ? 'Тийм' : '',
        ...crits.map(c => r?.scores?.find(x => x.id === c.id && x.weight === c.weight)?.points ?? ''),
        r?.scores ? total(r.scores) : '', r?.band?.name ?? '', r?.band?.bonus ?? '', r?.comment ?? '',
      ]
    })])
  }

  return (
    <div ref={ref}>
      <InsightsNav at="reports" />
      <PageHead
        title="Сарын тайлан"
        sub={`Ажилтан бүр сарын сүүлийн өдөр тайлангаа илгээж, шууд удирдлага нь KPI шалгуураар үнэлнэ. Энэ сарын эцсийн хугацаа: ${dueName(cur)}.`}
        stats={byPeople && rows.length > 0 ? [
          { label: 'Илгээсэн', value: sent, unit: `/ ${rows.length}` },
          { label: 'Үнэлсэн', value: scored.length },
          { label: 'Хугацаа хэтэрсэн', value: late, alert: late > 0 },
          { label: 'Дундаж оноо', value: avg || '—' },
        ] : undefined}
        actions={<>
          <CompanyPick value={co} onChange={setCo} among={among} />
          {byPeople && rows.length > 0 && <button type="button" className="btn btn--glass" onClick={exportCsv}><Download className="ico" />Excel-ээр татах</button>}
        </>}
      />
      {accessOf(app, app.me, app.company).admin && <ActAs ids={reportActors(app)} />}
      {todo.length > 0 && (
        <section className="card glass ctlist rtodo" aria-labelledby="rtodo-h" data-enter>
          <h2 className="rtodo__h" id="rtodo-h">Миний хийх</h2>
          <ul>
            {todo.map(t => {
              const p = scoped(s).person(t.person)
              const mine = t.person === who
              const r = findReport(s, t.company, t.person, t.month)
              return (
                <li key={page(t)}>
                  <a className="ctrow ctrow--report" href={`#insights-${page(t)}`} onClick={e => { e.preventDefault(); go('insights', page(t)) }}>
                    {mine || !p ? <span className="ctrow__ico" aria-hidden="true"><PenLine className="ico" /></span> : <Avatar person={p} size="md" />}
                    <span className="ctrow__text">
                      <b>{mine ? `Таны ${ofMonth(t.month)} тайлан` : `${p ? short(p) : ''}, ${ofMonth(t.month)} тайлан`}</b>
                      <small>{(mine
                        ? [r?.status !== 'returned' && `Хугацаа: ${dueName(t.month)}`, coName(app, t.company), r?.status === 'returned' && `Буцаасан шалтгаан: ${r.reason}`]
                        : [p?.role, coName(app, t.company), r?.sent && `илгээсэн ${dateDots(new Date(r.sent))}`]).filter(Boolean).join(', ')}</small>
                    </span>
                    <span className={`ctrow__todo${t.what === 'Хугацаа хэтэрсэн' ? ' is-late' : ''}`}>{t.what}</span>
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <section className="card glass etable-card rtable" aria-labelledby="rt-h" data-enter>
        <div className="card__head">
          <div>
            <h2 className="card__title" id="rt-h">{all ? 'Ажилтнуудын тайлан' : byPeople ? 'Багийн тайлан' : 'Миний тайлан'}</h2>
            <p className="card__sub">{byPeople ? `${monthName(month)}, ${people} ажилтан` : 'Сүүлийн 3 сар'}</p>
          </div>
          {byPeople && <Seg label="Сар" small value={month} onChange={setMonth} options={months.map(m => ({ value: m, label: monthName(m) }))} />}
        </div>
        {rows.length === 0 ? (
          <Empty icon={<ClipboardList className="ico" />} title="Тайлан алга" text="Танд илгээх болон үнэлэх тайлан байхгүй." />
        ) : (
          <div className="etable-wrap">
            <table className="etable">
              <caption className="sr-only">{byPeople ? `${ofMonth(month)} тайлан, ажилтан бүрээр` : 'Миний тайлан, сар бүрээр'}. Мөр дээр дарж тайланг нээнэ.</caption>
              <thead>
                <tr>
                  <th scope="col">{byPeople ? 'Ажилтан' : 'Сар'}</th>
                  {byPeople && <th scope="col" className="hide-md">Хэлтэс</th>}
                  {all && <th scope="col" className="hide-md">Шууд удирдлага</th>}
                  <th scope="col">Төлөв</th>
                  <th scope="col" className="num hide-sm">Илгээсэн огноо</th>
                  <th scope="col" className="num">Оноо</th>
                  <th scope="col" className="hide-sm">Үнэлгээ</th>
                  {all && <th scope="col" className="num hide-sm">Урамшуулал</th>}
                </tr>
              </thead>
              <tbody>
                {reps.map(({ r, ...x }) => <Row key={page(x)} of={x} r={r} byPeople={byPeople} all={all} />)}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {/* Each ХХК has its own: the main one's, when the person reads reports there */}
      <Rules company={[s.company, ...whole, ...among].find(c => co === c || (all ? whole : among).includes(c)) ?? s.company} edit={all} />
    </div>
  )
}

const name = (s: State, id: Id) => {
  const p = s.people.find(x => x.id === id)
  return p ? `${p.family} ${p.given}` : ''
}

/** Each ХХК by department, then by name */
function sorted(s: State, list: Of[]) {
  const dept = (x: Of) => s.departments.find(d => d.id === recordOf(s, x.company, x.person)?.dept)?.name ?? ''
  const given = (x: Of) => s.people.find(p => p.id === x.person)?.given ?? ''
  const at = (x: Of) => here(s).indexOf(x.company)
  return [...list].sort((a, b) => at(a) - at(b) || collator.compare(dept(a), dept(b)) || collator.compare(given(a), given(b)))
}

/** A report's state in a word */
export function ReportPill({ st }: { st: RowState }) {
  return <span className={`ctpill rpill--${st}`}>{STATE_PILL[st]}</span>
}

function Row({ of, r, byPeople, all }: { of: Of; r?: MonthReport; byPeople: boolean; all: boolean }) {
  const s = useApp()
  const { company, person, month } = of
  const p = s.people.find(x => x.id === person)
  const e = recordOf(s, company, person)
  const m = s.people.find(x => x.id === (r?.manager ?? managerOf(s, company, person)))
  const st = stateOf(r, month)
  const sub = [byPeople && s.positions.find(x => x.id === e?.position)?.name, coName(s, company)].filter(Boolean).join(', ')
  return (
    <tr onClick={ev => { if (!(ev.target as HTMLElement).closest('a')) go('insights', page(of)) }}>
      <th scope="row">
        <span className="etable__who">
          {byPeople && p && <Avatar person={p} size="sm" />}
          <span>
            <a href={`#insights-${page(of)}`}>{byPeople ? p && short(p) : monthName(month)}</a>
            {sub && <small>{sub}</small>}
          </span>
        </span>
      </th>
      {byPeople && <td className="hide-md">{s.departments.find(d => d.id === e?.dept)?.name}</td>}
      {all && <td className="hide-md">{m ? short(m) : ''}</td>}
      <td><span className="rstate"><ReportPill st={st} />{r && isLate(r) && <span className="rlate">Хоцорч илгээсэн</span>}</span></td>
      <td className="num tnum hide-sm">{r?.sent && r.status !== 'draft' ? dateDots(new Date(r.sent)) : <span className="muted">—</span>}</td>
      <td className="num">{r?.scores ? <b className="rscore-n tnum">{total(r.scores)}</b> : <span className="muted">—</span>}</td>
      <td className="hide-sm">{r?.band?.name ?? <span className="muted">—</span>}</td>
      {all && <td className="num tnum hide-sm">{r?.band ? `${r.band.bonus}%` : <span className="muted">—</span>}</td>}
    </tr>
  )
}

/** A ХХК's criteria and grades, for everyone to see; the director and HR change them */
function Rules({ company, edit }: { company: Id; edit: boolean }) {
  const rules = kpiOf(useApp(), company)
  const bands = [...rules.bands].sort((a, b) => b.min - a.min)
  return (
    <section className="card glass rrules" aria-labelledby="rrules-h" data-enter>
      <div className="card__head">
        <div>
          <h2 className="card__title" id="rrules-h">Үнэлгээний журам</h2>
          <CompanyTag id={company} />
          <p className="card__sub">Шууд удирдлага шалгуур бүрийг 1–5 оноогоор үнэлж, жингийн харьцаагаар 100 оноонд шилжүүлнэ.</p>
        </div>
        {edit && <button type="button" className="btn btn--glass btn--sm" onClick={() => open({ kind: 'kpiRules', company })}><SlidersHorizontal className="ico" />Журам өөрчлөх</button>}
      </div>
      <div className="rrules__cols">
        <div>
          <h3 className="rrules__h">Шалгуур</h3>
          <ul className="rcrits">
            {rules.criteria.map(c => (
              <li key={c.id}>
                <span className="rcrits__text"><b>{c.name}</b><small>{c.hint}</small></span>
                <span className="rcrits__w tnum">{c.weight}%</span>
                <span className="rcrits__bar" aria-hidden="true"><i style={{ width: `${c.weight}%` }} /></span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="rrules__h">Урамшуулал</h3>
          <table className="rbands">
            <caption className="sr-only">Оноогоор олгох урамшууллын хувь</caption>
            <thead><tr><th scope="col">Оноо</th><th scope="col">Үнэлгээ</th><th scope="col" className="num">Урамшуулал</th></tr></thead>
            <tbody>
              {bands.map((b, i) => (
                <tr key={b.min}>
                  <td className="tnum">{i === 0 ? `${b.min}–100` : `${b.min}–${bands[i - 1].min - 1}`}</td>
                  <th scope="row">{b.name}</th>
                  <td className="num tnum">{b.bonus}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="rrules__note">Урамшууллын хувь нь жишээ. Танай дотоод журмаар тохируулна.</p>
        </div>
      </div>
    </section>
  )
}
