// Сургалт → Тест: the tests a person takes about themself (lib/tests.ts), what their answers came to and, for whoever
// runs the ХХК or its Хүний нөөц, what its people got. The points are counted here, by the test's own rule; AI's reading
// of them is asked of the server (server/assess.ts) and comes back inside the result.
// A test is taken one statement to a screen, the next coming by itself once this one is answered. Who took it reads
// what AI made of their answers; the points show only on another person's result, to those who may read it.
// The owner's requests, docs/decisions.md, 2026-12-04 and 2026-12-05.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  Activity, Anchor, Brain, Check, ChevronLeft, ChevronRight, ChevronsRight, CircleCheck, ClipboardList, Compass, HeartHandshake, Info, Keyboard,
  Lightbulb, ListChecks, Lock, Megaphone, MessagesSquare, PartyPopper, Play, RotateCcw, Ruler, Sparkles, Target, ThumbsDown, ThumbsUp,
  type LucideIcon,
} from 'lucide-react'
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

/** An icon and the hue it is drawn in; without a hue it is the page's own grey */
type Look = readonly [LucideIcon, string?]
/** The picture of each test and of each thing it measures. Kept here: lib/tests.ts is the server's too. */
const LOOK: Record<string, Look> = {
  big5: [Brain, 'purple'], 'big5.O': [Lightbulb, 'orange'], 'big5.C': [ListChecks, 'blue'], 'big5.E': [MessagesSquare, 'teal'], 'big5.A': [HeartHandshake, 'pink'], 'big5.N': [Activity, 'indigo'],
  disc: [Compass, 'teal'], 'disc.D': [Target, 'orange'], 'disc.I': [Megaphone, 'pink'], 'disc.S': [Anchor, 'green'], 'disc.C': [Ruler, 'blue'],
}
const lookOf = (key: string): Look => LOOK[key] ?? [ClipboardList]
/** The five marks, from «not like me» to «like me», in two hues that say neither good nor bad: no answer is wrong */
const MARK_HUE = ['purple', 'purple', undefined, 'teal', 'teal']
/**
 * The marks' pictures: the moon from new to full, the more of it lit the more a statement fits. No phase of it is good
 * or bad. Each is the lit side's outline in a box of 40 that fills the round badge: the moon a circle of 11 in its
 * middle, three small stars about it.
 */
const LIT = ['', 'M20 9a11 11 0 0 1 0 22 6 11 0 0 0 0-22z', 'M20 9a11 11 0 0 1 0 22z', 'M20 9a11 11 0 0 1 0 22 6 11 0 0 1 0-22z', 'M20 9a11 11 0 1 1 0 22 11 11 0 1 1 0-22z']
const Moon = ({ lit }: { lit: string }) => (
  <svg className="ico" viewBox="0 0 40 40" fill="none" stroke="currentColor" aria-hidden="true">
    <path className="tq__stars" d="M7.5 7.7v3.6M5.7 9.5h3.6M32.2 6.6v2.4M31 7.8h2.4M32 31v3M30.5 32.5h3" />
    <circle cx="20" cy="20" r="11" fill="currentColor" fillOpacity=".16" strokeDasharray={lit ? undefined : '2.6 3.16'} />
    {lit && <path d={lit} fill="currentColor" stroke="none" />}
  </svg>
)
/** The two picks of a group, each with what the page asks while it is still to make */
const PICKS = [
  { word: 'Хамгийн их', look: [ThumbsUp, 'teal'], ask: 'Танд хамгийн их тохирохыг сонгоно уу' },
  { word: 'Хамгийн бага', look: [ThumbsDown, 'purple'], ask: 'Одоо хамгийн бага тохирохыг сонгоно уу' },
] as const
const hueOf = (hue?: string) => (hue ? ` tr-hue hue--${hue}` : '')
const Badge = ({ look: [Icon, hue], big }: { look: Look; big?: boolean }) => (
  <span className={`tr-badge${hueOf(hue)}${big ? ' tr-badge--lg' : ''}`} aria-hidden="true"><Icon className="ico" /></span>
)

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
        {TESTS.map(t => {
          const [Icon, hue] = lookOf(t.id)
          return (
            <li key={t.id}>
              <a className="tr-tour glass" href={`#training-test-${t.id}`}>
                <span className={`lead${hueOf(hue)}`}><Icon className="ico" /></span>
                <span className="tr-tour__text"><b>{t.title}</b><small>{t.sub}</small></span>
                <span className={`tr-tour__meta${of(s.me, t) ? ' is-done' : ''}`}>
                  {of(s.me, t) ? <><Check className="ico" />Бөглөсөн</> : `${t.minutes} минут`}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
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

/** Where the person is in a test (`at` counts the screens passed; past the last one it is the screen that hands in) */
interface Draft { at: number; answers: (number | string)[] }
/** The result handed in a moment ago: its page starts from the top, as a page opened does */
let fresh = ''
/**
 * Answers not handed in yet, by person and test, so that a look at another page loses nothing.
 * shortcut: kept in this page's memory only, so loading the page again starts the test over; answers about oneself are
 * not left in the browser's store. Keep them on the server if people ask to go on another day.
 */
const drafts = new Map<Id, Draft>()
/**
 * How long a chosen answer stays in sight before the next screen comes by itself, in ms: long enough to see what was
 * pressed, and no longer (the owner found 420 «very slow», 2026-12-05). A second press of a double one finds the new
 * screen not yet to be pressed (training.css, tr-hold).
 */
const PAUSE = 140

/** Taking a test: what it is, then one statement (or one group) to a screen, and handing it in */
function Take({ t, me }: { t: Test; me: Id }) {
  const key = resultId(me, t.id)
  const [d, setD] = useState(() => drafts.get(key))
  const [TestIcon, hue] = lookOf(t.id)
  // Which way the last screen was left: 0 until the person has moved, so opening the page does not take the keyboard
  const [way, setWay] = useState(0)
  const card = useRef<HTMLElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const timer = useRef(0)
  const at = d?.at
  useLayoutEffect(() => {
    const el = card.current
    if (!way || !el) return
    // On a phone the screen is the statement and its answers: the card comes up under the top row when part of it is
    // out of sight, above or under the bottom row (its scroll margins say how tall the rows are)
    const box = el.getBoundingClientRect()
    const room = getComputedStyle(el)
    if (box.top < parseFloat(room.scrollMarginTop) - 1 || box.bottom > window.innerHeight - parseFloat(room.scrollMarginBottom)) el.scrollIntoView({ block: 'start' })
    head.current?.focus({ preventScroll: true })
  }, [at, way])
  useEffect(() => () => clearTimeout(timer.current), [])
  const keep = (next: Draft) => {
    drafts.set(key, next)
    setD(next)
  }

  if (!d) {
    const start = () => {
      setWay(1)
      keep({ at: 0, answers: Array(lengthOf(t)).fill(t.kind === 'scale' ? 0 : '--') })
    }
    return (
      <>
        <PageHead title={t.title} sub={t.sub} lead={back} />
        <div className="tr-test">
          <section className="card glass tr-intro" aria-labelledby="tr-intro-h" data-enter>
            <Badge look={lookOf(t.id)} big />
            <h2 className="card__title" id="tr-intro-h">Эхлэхээс өмнө</h2>
            <p>{t.how}</p>
            <ul className={`tr-facts${hueOf(hue)}`}>
              <li><ListChecks className="ico" />{sizeOf(t)}, {t.minutes} орчим минут.</li>
              <li><ChevronsRight className="ico" />{t.kind === 'scale'
                ? 'Нэг дэлгэцэд нэг өгүүлбэр гарна. Хариулмагц дараагийнх нь өөрөө гарч ирнэ.'
                : 'Нэг дэлгэцэд нэг бүлэг гарна. Хоёр сонголтоо хиймэгц дараагийнх нь өөрөө гарч ирнэ.'}</li>
              <li><Lock className="ico" />Тестийг нэг удаа бөглөнө. Дуусгасны дараа хариултаа өөрчлөх боломжгүй.</li>
            </ul>
            <button type="button" className="btn btn--accent" onClick={start}><Play className="ico" />Эхлэх</button>
          </section>
        </div>
      </>
    )
  }

  const n = lengthOf(t)
  const order = t.kind === 'scale' ? askOrder(t) : t.groups.map((_, i) => i)
  const done = (i: number) => (t.kind === 'scale' ? d.answers[i] !== 0 : !String(d.answers[i]).includes('-'))
  const count = d.answers.filter((_, i) => done(i)).length
  /** The statement or group on the screen; none on the screen that hands in */
  const i: number | undefined = order[d.at]
  const turn = (to: number) => {
    clearTimeout(timer.current)
    setWay(to < d.at ? -1 : 1)
    keep({ ...d, at: to })
  }
  const answer = (v: number | string) => {
    clearTimeout(timer.current)
    const next = { ...d, answers: d.answers.map((a, j) => (j === i ? v : a)) }
    keep(next)
    // Answered in full, it stays in sight for a moment and the next screen comes by itself
    if (typeof v === 'number' || !v.includes('-')) {
      timer.current = window.setTimeout(() => {
        setWay(1)
        keep({ ...next, at: next.at + 1 })
      }, PAUSE)
    }
  }
  const finish = () => {
    const gap = order.findIndex(x => !done(x))
    if (gap >= 0) return turn(gap)
    if (actions.addTestResult(t.id, d.answers as TestResult['answers'])) {
      drafts.delete(key)
      fresh = key
    } else toast('Хариултыг хадгалж чадсангүй. Дахин оролдоно уу.', { kind: 'warn' })
  }
  // The keys 1 to 5 answer a statement while the keyboard is in its card (it is taken there on every new screen)
  const onKey = (e: KeyboardEvent) => {
    const v = Number(e.key)
    // A key held down repeats: it would answer statement after statement
    if (t.kind === 'scale' && i !== undefined && v >= 1 && v <= 5 && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey) answer(v)
  }
  const part = d.at / n
  const cheer = part >= 1 ? '' : part >= 0.75 ? 'Бараг дууслаа' : part >= 0.5 ? 'Хагасыг нь давлаа' : part >= 0.25 ? 'Сайн явж байна' : ''

  let screen: ReactNode
  if (i === undefined) {
    screen = (
      <div className="tr-step tr-end" key="end">
        <Badge look={[PartyPopper, 'green']} big />
        <h2 className="tr-step__text" id="tr-ask-h" tabIndex={-1} ref={head}>Бүгдэд хариуллаа</h2>
        <p>«Дуусгах» дээр дарахад хариулт тань хадгалагдана. Дуусгасны дараа хариултаа өөрчлөх боломжгүй.</p>
        <div className="tr-end__do">
          <button type="button" className="btn btn--accent" onClick={finish}><Check className="ico" />Дуусгах</button>
          <button type="button" className="btn btn--glass" onClick={() => turn(n - 1)}><ChevronLeft className="ico" />Буцаж шалгах</button>
        </div>
      </div>
    )
  } else if (t.kind === 'scale') {
    screen = (
      <div className="tr-step" key={d.at} data-back={way < 0 || undefined}>
        <h2 className="tr-step__text" id="tr-ask-h" aria-describedby="tr-ask-n" tabIndex={-1} ref={head}>{t.items[i].text}</h2>
        <div className="tq__marks" role="group" aria-label="Энэ өгүүлбэр танд хэр тохирох вэ">
          {MARKS.map((m, v) => (
            <button type="button" key={m} className={`tq__mark${hueOf(MARK_HUE[v])}`} aria-pressed={d.answers[i] === v + 1} onClick={() => answer(v + 1)}>
              <span className="tr-badge" aria-hidden="true"><Moon lit={LIT[v]} /></span><b>{m}</b><small>{v + 1}</small>
            </button>
          ))}
        </div>
      </div>
    )
  } else {
    const a = String(d.answers[i])
    // Which of the two is still to pick: neither when both are
    const now = a[0] === '-' ? PICKS[0] : a[1] === '-' ? PICKS[1] : null
    // A picked statement pressed again is taken back; another one becomes the pick still to make
    const tap = (k: string) => {
      const next = a[0] === k ? `-${a[1]}` : a[1] === k ? `${a[0]}-` : a[0] === '-' ? k + a[1] : a[1] === '-' ? a[0] + k : a
      if (next !== a) answer(next)
    }
    screen = (
      <div className="tr-step" key={d.at} data-back={way < 0 || undefined}>
        <h2 className="tr-step__ask" id="tr-ask-h" aria-describedby="tr-ask-n" aria-live="polite" tabIndex={-1} ref={head}>
          <Badge look={now ? now.look : [Check, 'green']} />{now ? now.ask : 'Хоёуланг нь сонголоо'}
        </h2>
        <ul className="tg">
          {shuffled(t.traits.map(x => x.key), `${me}.${i}`).map(k => {
            const pick = a[0] === k ? PICKS[0] : a[1] === k ? PICKS[1] : null
            const Icon = pick?.look[0]
            return (
              <li key={k}>
                <button type="button" className={`tg__card${hueOf(pick?.look[1])}`} aria-pressed={!!pick} aria-disabled={(!now && !pick) || undefined} onClick={() => tap(k)}>
                  {t.groups[i][k]}
                  {pick && Icon && <span className="tg__as"><Icon className="ico" />{pick.word}</span>}
                </button>
              </li>
            )
          })}
        </ul>
        <p className="tr-step__hint">Сонголтоо өөрчлөх бол сонгосон өгүүлбэрээ дахин дарна уу.</p>
      </div>
    )
  }

  return (
    <>
      <PageHead title={t.title} sub={t.kind === 'scale' ? 'Өгүүлбэр бүр танд хэр тохирохыг тэмдэглэнэ.' : 'Бүлэг бүрээс танд хамгийн их, хамгийн бага тохирохыг сонгоно.'} lead={back} />
      <div className="tr-test">
        <section className="card glass tr-ask" aria-labelledby="tr-ask-h" ref={card} onKeyDown={onKey}>
          <div className={`tr-ask__top${hueOf(hue)}`}>
            <div className="tr-ask__head">
              <span><TestIcon className="ico" /><span id="tr-ask-n">{t.kind === 'scale' ? 'Өгүүлбэр' : 'Бүлэг'} {Math.min(d.at + 1, n)} / {n}</span></span>
              {cheer && <span><Sparkles className="ico" />{cheer}</span>}
            </div>
            <div className="tr-bar" aria-hidden="true"><i style={{ width: `${(count / n) * 100}%` }} /></div>
          </div>
          {screen}
          {i !== undefined && (
            <div className="tr-foot">
              {d.at > 0 && <button type="button" className="btn btn--glass" onClick={() => turn(d.at - 1)}><ChevronLeft className="ico" />Өмнөх</button>}
              {t.kind === 'scale' && <span className="tr-foot__keys"><Keyboard className="ico" />Гарын 1–5 товчоор хариулж болно.</span>}
              {done(i) && <button type="button" className="btn btn--glass tr-foot__next" onClick={() => turn(d.at + 1)}>Дараагийн<ChevronRight className="ico" /></button>}
            </div>
          )}
        </section>
      </div>
    </>
  )
}

/**
 * A result. Who took the test reads what AI made of their answers; the points, each trait's with what it means, show
 * on another person's result to those who may read it. They may also clear it, for the test to be taken again.
 */
function Result({ t, r, mine, name, clears }: { t: Test; r: TestResult; mine: boolean; name: string; clears: boolean }) {
  const [confirm, setConfirm] = useState(false)
  // Closing the question takes its focused button away: focus goes back to the button that asked it
  const opener = useRef<HTMLButtonElement>(null)
  const shut = () => { setConfirm(false); opener.current?.focus() }
  const scores = mine ? [] : scoresOf(t, r.answers)
  const lead = !mine && t.kind === 'choice' ? profileOf(scores) : []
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
        {mine ? (
          <section className="card glass tr-result tr-end" aria-labelledby="tr-result-h" data-enter>
            <Badge look={[CircleCheck, 'green']} big />
            <h2 className="card__title" id="tr-result-h">Та энэ тестийг бөглөсөн</h2>
            <p>{r.ai || link.on ? 'Хариулт тань хадгалагдсан. AI-ийн тайлбарыг доороос уншина уу.' : 'Хариулт тань хадгалагдсан.'}</p>
          </section>
        ) : (
          <section className="card glass tr-result" aria-labelledby="tr-result-h" data-enter>
            <h2 className="card__title" id="tr-result-h">{lead.length ? `Хэв маяг: ${lead.map(x => x.name).join(' / ')}` : 'Үр дүн'}</h2>
            <ul className="tr-scores">
              {scores.map(sc => {
                const [Icon, hue] = lookOf(`${t.id}.${sc.trait.key}`)
                return (
                  <li key={sc.trait.key} className={hueOf(hue).trim()}>
                    <Badge look={[Icon]} />
                    <div>
                      <div className="tr-score">
                        <b>{sc.trait.name}</b>
                        <span>{t.kind === 'scale' ? `${levelOf(sc.pct)}, ${sc.points} / ${t.items.filter(it => it.trait === sc.trait.key).length * 5}` : `${sc.pct}%`}</span>
                      </div>
                      <div className="tr-bar" aria-hidden="true"><i style={{ width: `${sc.pct}%` }} /></div>
                      <p>{sc.trait.about}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        <Reading r={r} />
        <p className="sbar" data-enter>
          <Info className="ico" />
          <span>Энэ бол өөрийгөө таних хэрэгсэл: онош, ажлын үнэлгээ биш.{mine && !clears && ' Дахин бөглөх бол хүний нөөцийн ажилтанд хандана уу.'}</span>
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
      <h2 className="card__title" id="tr-ai-h"><Sparkles className="ico" />AI-ийн тайлбар</h2>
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
