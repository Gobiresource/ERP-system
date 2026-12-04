// Сургалт → Тест: the tests a person takes about themself (lib/tests.ts), what their answers came to and, for whoever
// runs the ХХК or its Хүний нөөц, what its people got. The points are counted here, by the test's own rule; AI's reading
// of them is asked of the server (server/assess.ts) and comes back inside the result.
// The owner's request, docs/decisions.md, 2026-12-04.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronLeft, ClipboardList, Info, RotateCcw, Sparkles } from 'lucide-react'
import '../../styles/screens/hr.css'
import '../../styles/screens/settings.css'
import '../../styles/screens/training.css'
import type { Id, TestResult } from '../../lib/types'
import { actions, useApp } from '../../lib/store'
import { go } from '../../lib/router'
import { toast } from '../../lib/ui'
import { usePageEnter } from '../../lib/motion'
import { collator, dateDots, short } from '../../lib/format'
import { assessRemote, link, type Refusal } from '../../lib/sync'
import { MARKS, TESTS, askOrder, lengthOf, levelOf, profileOf, readsResultsOf, resultId, scoresOf, seesResults, shuffled, testOf, type Test } from '../../lib/tests'
import { PageHead } from '../../ui/PageHead'
import { Avatar, Empty } from '../../ui/bits'

const WHO_SEES = 'Үр дүнг та өөрөө, мөн удирдлага болон хүний нөөцийн ажилтан харна.'
const sizeOf = (t: Test) => (t.kind === 'scale' ? `${t.items.length} өгүүлбэр` : `${t.groups.length} бүлэг`)
const back = <a className="ibtn ibtn--glass head__back" href="#training-tests" aria-label="Бүх тест рүү буцах"><ChevronLeft className="ico" /></a>

/** The tests, each with whether the person has taken it; below, for those who may see them, the people's results */
export function TestList({ nav }: { nav: ReactNode }) {
  const s = useApp()
  const ref = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const of = (who: Id, t: Test) => s.testResults.find(r => r.id === resultId(who, t.id))
  const people = seesResults(s, s.me, s.company)
    ? s.people.filter(p => p.account && p.companies.includes(s.company) && readsResultsOf(s, s.me, p.id)).sort((a, b) => collator.compare(a.given, b.given))
    : []
  return (
    <div ref={ref}>
      {nav}
      <PageHead
        title="Тест"
        sub="Өөрийн зан төлөв, ажлын хэв маягийг таних тестүүд. Тест бүрийг нэг удаа бөглөнө."
        stats={[{ label: 'Бөглөсөн тест', value: TESTS.filter(t => of(s.me, t)).length, unit: `/ ${TESTS.length}` }]}
      />
      <ul className="tr-tours tr-tests" data-enter>
        {TESTS.map(t => (
          <li key={t.id}>
            <a className="tr-tour glass" href={`#training-test-${t.id}`}>
              <span className="lead"><ClipboardList className="ico" /></span>
              <span className="tr-tour__text"><b>{t.title}</b><small>{t.sub}</small></span>
              <span className={`tr-tour__meta${of(s.me, t) ? ' is-done' : ''}`}>
                {of(s.me, t) ? <><Check className="ico" />Бөглөсөн</> : `${t.minutes} минут`}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className="sbar" data-enter>
        <Info className="ico" />
        <span>{WHO_SEES} Оноог систем тооцож, тайлбарыг AI бичнэ. AI-д таны нэр очихгүй, зөвхөн оноо очно.</span>
      </p>
      {people.length > 0 && (
        <section className="card glass etable-card tr-people" aria-labelledby="tr-people-h" data-enter>
          <h2 className="card__title" id="tr-people-h">Ажилтнуудын үр дүн</h2>
          <div className="etable-wrap">
            <table className="etable">
              <thead>
                <tr><th scope="col">Ажилтан</th>{TESTS.map(t => <th scope="col" key={t.id}>{t.name}</th>)}</tr>
              </thead>
              <tbody>
                {people.map(p => (
                  <tr key={p.id}>
                    <th scope="row"><span className="etable__who"><Avatar person={p} /><span>{short(p)}<small>{p.role}</small></span></span></th>
                    {TESTS.map(t => {
                      const r = of(p.id, t)
                      const lead = r && t.kind === 'choice' ? profileOf(scoresOf(t, r.answers)).map(x => x.name).join(' / ') : ''
                      return (
                        <td key={t.id}>
                          {r
                            ? <><a href={`#training-test-${t.id}-${p.id}`} aria-label={`${short(p)}, ${t.name}: үр дүн үзэх`}>Үр дүн үзэх</a><small>{[lead, dateDots(new Date(r.at))].filter(Boolean).join(', ')}</small></>
                            : <span className="muted">Бөглөөгүй</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

/** One test: `id` is the test, or the test and whose result (`disc-u7`), for those who may see it */
export function TestPage({ id }: { id: string }) {
  const s = useApp()
  const ref = useRef<HTMLDivElement>(null)
  usePageEnter(ref)
  const [test, ...rest] = id.split('-')
  const who = rest.join('-') || s.me
  const mine = who === s.me
  const t = testOf(test)
  const p = s.people.find(x => x.id === who)
  const r = t && s.testResults.find(x => x.id === resultId(who, t.id))
  if (!t || (!mine && !(p && readsResultsOf(s, s.me, who)))) {
    return (
      <div ref={ref}>
        <PageHead title="Тест олдсонгүй" lead={back} />
        <section className="card glass" data-enter>
          <Empty icon={<ClipboardList className="ico" />} title="Энэ тест алга" text="Хаяг буруу эсвэл танд энэ үр дүнг харах эрх алга.">
            <a className="btn btn--glass" href="#training-tests">Тест рүү буцах</a>
          </Empty>
        </section>
      </div>
    )
  }
  return (
    <div ref={ref}>
      {r ? <Result t={t} r={r} mine={mine} name={mine ? '' : short(p!)} clears={readsResultsOf(s, s.me, who)} />
        : mine ? <Take t={t} me={s.me} />
          : (
            <>
              <PageHead title={t.title} sub={short(p!)} lead={back} />
              <section className="card glass" data-enter>
                <Empty icon={<ClipboardList className="ico" />} title="Бөглөөгүй байна" text="Ажилтан энэ тестийг хараахан бөглөөгүй." />
              </section>
            </>
          )}
    </div>
  )
}

interface Draft { page: number; answers: (number | string)[] }
/** The result handed in a moment ago: its page starts from the top, as a page opened does */
let fresh = ''
/**
 * Answers not handed in yet, by person and test, so that a look at another page loses nothing.
 * shortcut: kept in this page's memory only, so loading the page again starts the test over; answers about oneself are
 * not left in the browser's store. Keep them on the server if people ask to go on another day.
 */
const drafts = new Map<Id, Draft>()

/** Taking a test: what it is, then its statements a few at a time, and handing it in */
function Take({ t, me }: { t: Test; me: Id }) {
  const key = resultId(me, t.id)
  const [d, setD] = useState(() => drafts.get(key))
  // Bumps on a press of the button with something unanswered: only then are the gaps named
  const [tried, setTried] = useState(0)
  const top = useRef<HTMLHeadingElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  const turned = useRef(false)
  const page = d?.page
  useLayoutEffect(() => {
    if (!turned.current) return
    window.scrollTo(0, 0)
    top.current?.focus({ preventScroll: true })
  }, [page])
  useLayoutEffect(() => {
    if (tried) summary.current?.focus()
  }, [tried])
  const keep = (next: Draft) => {
    drafts.set(key, next)
    setD(next)
  }

  if (!d) {
    return (
      <>
        <PageHead title={t.title} sub={t.sub} lead={back} />
        <div className="tr-test">
          <section className="card glass tr-intro" aria-labelledby="tr-intro-h" data-enter>
            <h2 className="card__title" id="tr-intro-h">Эхлэхээс өмнө</h2>
            <p>{t.how}</p>
            <ul>
              <li>{sizeOf(t)}, {t.minutes} орчим минут.</li>
              <li>Тестийг нэг удаа бөглөнө. Дуусгасны дараа хариултаа өөрчлөх боломжгүй.</li>
              <li>{WHO_SEES}</li>
              <li>Оноог систем тооцож, тайлбарыг AI бичнэ. AI-д таны нэр очихгүй, зөвхөн оноо очно.</li>
            </ul>
            <button type="button" className="btn btn--accent" onClick={() => { turned.current = true; keep({ page: 0, answers: Array(lengthOf(t)).fill(t.kind === 'scale' ? 0 : '--') }) }}>Эхлэх</button>
          </section>
        </div>
      </>
    )
  }

  const per = t.kind === 'scale' ? 10 : 4
  const pages = Math.ceil(lengthOf(t) / per)
  const order = t.kind === 'scale' ? askOrder(t) : t.groups.map((_, i) => i)
  const shown = order.slice(d.page * per, (d.page + 1) * per)
  const done = (i: number) => (t.kind === 'scale' ? d.answers[i] !== 0 : !String(d.answers[i]).includes('-'))
  const last = d.page + 1 === pages
  // What the page still lacks, each with the control to go to
  const gaps = tried
    ? shown.flatMap((i, k) => (done(i) ? [] : [t.kind === 'scale'
      ? { id: `tq-${i}`, text: `${d.page * per + k + 1}-р өгүүлбэр: хариултаа сонгоно уу.` }
      : { id: `tq-${i}`, text: `${i + 1}-р бүлэг: хамгийн их, хамгийн бага тохирохыг сонгоно уу.` }]))
    : []
  const set = (i: number, v: number | string) => keep({ ...d, answers: d.answers.map((a, j) => (j === i ? v : a)) })
  const turn = (to: number) => {
    turned.current = true
    setTried(0)
    keep({ ...d, page: to })
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (shown.some(i => !done(i))) return setTried(n => n + 1)
    if (!last) return turn(d.page + 1)
    if (actions.addTestResult(t.id, d.answers as TestResult['answers'])) {
      drafts.delete(key)
      fresh = key
    } else toast('Хариултыг хадгалж чадсангүй. Дахин оролдоно уу.', { kind: 'warn' })
  }
  const count = d.answers.filter((_, i) => done(i)).length

  return (
    <>
      <PageHead title={t.title} sub={t.kind === 'scale' ? 'Өгүүлбэр бүр танд хэр тохирохыг тэмдэглэнэ.' : 'Бүлэг бүрээс танд хамгийн их, хамгийн бага тохирохыг сонгоно.'} lead={back} />
      <form className="tr-test" onSubmit={send} noValidate>
        {gaps.length > 0 && (
          <div className="mform__errors card" role="alert" tabIndex={-1} ref={summary}>
            <b>Дараах зүйлийг бөглөнө үү:</b>
            <ul>
              {gaps.map(g => <li key={g.id}><a href={`#${g.id}`} onClick={e => { e.preventDefault(); document.getElementById(g.id)?.focus() }}>{g.text}</a></li>)}
            </ul>
          </div>
        )}
        <section className="card glass tr-ask" aria-labelledby="tr-ask-h">
          <div className="tr-ask__head">
            <h2 className="card__title" id="tr-ask-h" tabIndex={-1} ref={top}>Хэсэг {d.page + 1} / {pages}</h2>
            <span>Хариулсан: {count} / {lengthOf(t)}</span>
          </div>
          <div className="tr-bar" aria-hidden="true"><i style={{ width: `${(count / lengthOf(t)) * 100}%` }} /></div>
          {shown.map((i, k) => {
            const bad = tried > 0 && !done(i)
            if (t.kind === 'scale') {
              return (
                <fieldset key={i} className="tq" aria-describedby={bad ? `tq-${i}-e` : undefined}>
                  <legend className="tq__text"><span className="tq__n">{d.page * per + k + 1}.</span> {t.items[i].text}</legend>
                  <div className="tq__marks">
                    {MARKS.map((m, v) => (
                      <label key={m} className="tq__mark">
                        <input type="radio" id={v === 0 ? `tq-${i}` : undefined} name={`tq-${i}`} checked={d.answers[i] === v + 1} onChange={() => set(i, v + 1)} />
                        <b>{v + 1}</b><small>{m}</small>
                      </label>
                    ))}
                  </div>
                  <div className="tq__ends" aria-hidden="true"><span>1: {MARKS[0]}</span><span>5: {MARKS[4]}</span></div>
                  {bad && <p className="field__error" id={`tq-${i}-e`}>Хариултаа сонгоно уу.</p>}
                </fieldset>
              )
            }
            const a = String(d.answers[i])
            return (
              <fieldset key={i} className="tq" aria-describedby={bad ? `tq-${i}-e` : undefined}>
                <legend className="tq__text">{i + 1}-р бүлэг</legend>
                <ul className="tg">
                  {shuffled(t.traits.map(x => x.key), `${me}.${i}`).map((key, n) => (
                    <li key={key}>
                      <span>{t.groups[i][key]}</span>
                      <span className="tg__picks">
                        {(['Хамгийн их', 'Хамгийн бага'] as const).map((word, slot) => (
                          <label key={word} className="tg__pick">
                            <input type="radio" id={n === 0 && slot === 0 ? `tq-${i}` : undefined} name={`tq-${i}-${slot}`} checked={a[slot] === key} aria-label={`${word} тохирно: ${t.groups[i][key]}`}
                              // One statement cannot be both: picking it here takes it out of the other
                              onChange={() => set(i, slot === 0 ? key + (a[1] === key ? '-' : a[1]) : (a[0] === key ? '-' : a[0]) + key)} />
                            {word}
                          </label>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
                {bad && <p className="field__error" id={`tq-${i}-e`}>Хамгийн их тохирох нэгийг, хамгийн бага тохирох нэгийг сонгоно уу.</p>}
              </fieldset>
            )
          })}
        </section>
        <div className="tr-foot">
          <button type="submit" className="btn btn--accent">{last ? 'Дуусгах' : 'Үргэлжлүүлэх'}</button>
          {d.page > 0 && <button type="button" className="btn btn--glass" onClick={() => turn(d.page - 1)}>Буцах</button>}
          {last && <span>Дуусгасны дараа хариултаа өөрчлөх боломжгүй.</span>}
        </div>
      </form>
    </>
  )
}

/** What the answers came to: each trait's points with what it means, AI's reading, and clearing it to be taken again */
function Result({ t, r, mine, name, clears }: { t: Test; r: TestResult; mine: boolean; name: string; clears: boolean }) {
  const [confirm, setConfirm] = useState(false)
  // Closing the question takes its focused button away: focus goes back to the button that asked it
  const opener = useRef<HTMLButtonElement>(null)
  const shut = () => { setConfirm(false); opener.current?.focus() }
  const scores = scoresOf(t, r.answers)
  const lead = t.kind === 'choice' ? profileOf(scores) : []
  useLayoutEffect(() => {
    if (fresh !== r.id) return
    fresh = ''
    window.scrollTo(0, 0)
    document.getElementById('page-title')?.focus({ preventScroll: true })
  }, [r.id])
  const clear = () => {
    if (!actions.removeTestResult(r.id)) return
    toast('Тестийн үр дүн устгагдлаа. Тестийг дахин бөглөх боломжтой.')
    if (!mine) go('training', 'tests')
  }
  return (
    <>
      <PageHead
        title={t.title}
        sub={[name, `Бөглөсөн: ${dateDots(new Date(r.at))}`].filter(Boolean).join(', ')}
        lead={back}
        actions={clears && <button type="button" ref={opener} className="btn btn--glass" aria-expanded={confirm} onClick={() => setConfirm(true)}><RotateCcw className="ico" />{mine ? 'Дахин бөглөх' : 'Дахин бөглүүлэх'}</button>}
      />
      <div className="tr-test">
        {confirm && (
          <div className="confirm" role="alertdialog" aria-labelledby="tr-clear-q">
            <p id="tr-clear-q">Энэ тестийн хариулт, үр дүн, AI-ийн тайлбар устана. Дараа нь тестийг дахин бөглөнө. Устгасныг буцаах боломжгүй.</p>
            <div>
              <button type="button" className="btn btn--glass btn--sm" onClick={shut} autoFocus>Болих</button>
              <button type="button" className="btn btn--danger btn--sm" onClick={clear}>Үр дүнг устгах</button>
            </div>
          </div>
        )}
        <section className="card glass tr-result" aria-labelledby="tr-result-h" data-enter>
          <h2 className="card__title" id="tr-result-h">{lead.length ? `Хэв маяг: ${lead.map(x => x.name).join(' / ')}` : 'Үр дүн'}</h2>
          <ul className="tr-scores">
            {scores.map(sc => (
              <li key={sc.trait.key}>
                <div className="tr-score">
                  <b>{sc.trait.name}</b>
                  <span>{t.kind === 'scale' ? `${levelOf(sc.pct)}, ${sc.points} / ${t.items.filter(it => it.trait === sc.trait.key).length * 5}` : `${sc.pct}%`}</span>
                </div>
                <div className="tr-bar" aria-hidden="true"><i style={{ width: `${sc.pct}%` }} /></div>
                <p>{sc.trait.about}</p>
              </li>
            ))}
          </ul>
        </section>
        <Reading r={r} />
        <p className="sbar" data-enter>
          <Info className="ico" />
          <span>Энэ бол өөрийгөө таних хэрэгсэл: онош, ажлын үнэлгээ биш.{mine && ` ${WHO_SEES}`}{mine && !clears && ' Дахин бөглөх бол хүний нөөцийн ажилтанд хандана уу.'}</span>
        </p>
      </div>
    </>
  )
}

/** The readings asked for from this page, by result and when it was handed in: asked once, not on every look */
const asked = new Map<string, Promise<Refusal | null>>()

/** AI's reading of the points: written once, by the server, and kept in the result. Without a server there is none. */
function Reading({ r }: { r: TestResult }) {
  // Why it did not come; null when it did, undefined while it is on its way
  const [why, setWhy] = useState<string | null>()
  const [again, setAgain] = useState(0)
  const has = !!r.ai
  useEffect(() => {
    if (has || !link.on) return
    const key = `${r.id} ${r.at}`
    let here = true
    if (!asked.has(key)) asked.set(key, assessRemote(r.id))
    void asked.get(key)!.then(no => {
      if (no) asked.delete(key)
      if (here) setWhy(no ? no.error : null)
    })
    return () => { here = false }
  }, [r.id, r.at, has, again])
  if (!r.ai && !link.on) return null
  const part = (title: string, lines: string[]) => lines.length > 0 && (
    <>
      <h3>{title}</h3>
      <ul>{lines.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </>
  )
  return (
    <section className="card glass tr-ai" aria-labelledby="tr-ai-h" data-enter>
      <div className="card__head">
        <div>
          <h2 className="card__title" id="tr-ai-h"><Sparkles className="ico" />AI-ийн тайлбар</h2>
          <p className="card__sub">Оноог систем тооцсон. Тайлбарыг AI бичсэн тул алдаатай байж болно.</p>
        </div>
      </div>
      {r.ai ? (
        <div className="tr-text">
          <p>{r.ai.summary}</p>
          {part('Давуу тал', r.ai.strong)}
          {part('Анхаарах зүйл', r.ai.watch)}
          {part('Зөвлөмж', r.ai.tips)}
        </div>
      ) : why ? (
        <div className="tr-ai__no" role="alert">
          <p>{why}</p>
          <button type="button" className="btn btn--glass btn--sm" onClick={() => { setWhy(undefined); setAgain(n => n + 1) }}>Дахин оролдох</button>
        </div>
      ) : <p className="tr-wait" role="status">AI тайлбар бичиж байна. Нэг минут хүртэл үргэлжилж болно.</p>}
    </section>
  )
}
