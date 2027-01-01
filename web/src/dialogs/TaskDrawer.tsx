// Task details: status, people and dates, subtasks, comments, done / reopen, delete.
import { useState } from 'react'
import { Clock, Hourglass, Pencil, RotateCcw, Target, Trash2, User } from 'lucide-react'
import '../styles/screens/tasks.css'
import type { TaskStatus } from '../lib/types'
import { actions, pickable, scoped, useApp } from '../lib/store'
import { setsTask } from '../lib/access'
import { coName } from '../lib/company'
import { link } from '../lib/sync'
import { close, open, toast } from '../lib/ui'
import { go } from '../lib/router'
import { UNSEEN, ago, collator, dateDots, daysFromToday, dueLabel, monthDayDots, parse, short } from '../lib/format'
import { Sheet, useCloseSheet } from '../ui/Sheet'
import { Seg } from '../ui/Seg'
import { Avatar, Prio, ProjectChip, STATUS, STATUSES } from '../ui/bits'
import { PeoplePick } from '../ui/PeoplePick'
import { CompanyTag } from '../ui/Company'
import { mayChange, moveToTop } from '../screens/tasks/TaskCard'

/** "Маргааш (10.30)" near today, otherwise "2026.11.19" */
function dueText(due: string) {
  const label = dueLabel(due)
  return /^\d/.test(label) ? dateDots(parse(due)) : `${label} (${monthDayDots(parse(due))})`
}

export function TaskDrawer({ id }: { id: string }) {
  return (
    <Sheet kind="drawer" label="Ажлын дэлгэрэнгүй" onClose={close}>
      <Body id={id} />
    </Sheet>
  )
}

function Body({ id }: { id: string }) {
  const s = useApp()
  const sc = scoped(s)
  const closeSheet = useCloseSheet()
  const t = s.tasks.find(x => x.id === id)
  const [sub, setSub] = useState('')
  const [comment, setComment] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [pickWho, setPickWho] = useState(false)
  if (!t) return <p className="tp-none">Ажил устгагдсан байна.</p>

  const p = sc.project(t.project)
  /** One of the people responsible: only they move and finish the task (TaskCard.mayChange) */
  const can = mayChange(t, s.me)
  /** Whoever gave it: they change what it is and by when */
  const sets = setsTask(s, s.me, t)
  const who = t.assignees.map(x => sc.person(x)).filter(x => x !== undefined)
  // Its ХХК never changes, so only the people of that one can be responsible
  const people = s.people.filter(x => x.companies.includes(t.company) && pickable(x, t.assignees)).sort((a, b) => collator.compare(a.given, b.given))
  const toggleWho = (x: string) => actions.updateTask(t.id, { assignees: t.assignees.includes(x) ? t.assignees.filter(y => y !== x) : [...t.assignees, x] })
  const late = t.status !== 'done' && daysFromToday(t.due) < 0
  const subsDone = t.subtasks.filter(x => x.done).length

  const addSub = () => {
    if (!sub.trim()) return
    actions.addSubtask(t.id, sub.trim())
    setSub('')
  }
  const addComment = () => {
    if (!comment.trim()) return
    actions.addComment(t.id, comment.trim())
    setComment('')
  }
  const remove = () => {
    const undo = actions.removeTask(t.id)
    closeSheet()
    // The server takes a task back only from whoever made it (server/rules.ts)
    toast(`${t.title} устгагдлаа.`, !link.on || t.by === s.me ? { undo } : {})
  }

  return (
    <div className="tp">
      <div className="tp__top">
        <ProjectChip project={p} />
        <Prio prio={t.prio} always />
        {late && <span className="prio prio--urgent">Хоцорсон</span>}
      </div>
      <h2 className="tp__title">{t.title}</h2>

      <div className="tp__seg">
        {can ? (
          <Seg<TaskStatus> label="Төлөв" value={t.status} onChange={st => { if (st !== t.status) moveToTop(t, st) }} options={STATUSES.map(st => ({ value: st, label: STATUS[st] }))} />
        ) : (
          <p className="tp__state">
            <span className={`tk-dot tk-dot--${t.status}`} aria-hidden="true" />
            <b>{STATUS[t.status]}</b>
            <span>Төлвийг зөвхөн хариуцагч өөрчилнө.</span>
          </p>
        )}
      </div>

      <dl className="meta tp__meta">
        <div>
          <dt>Хариуцагч</dt>
          <dd className="tp__who">
            {who.length ? who.map(w => (
              <button key={w.id} type="button" className="row" style={{ gap: 8 }} onClick={() => open({ kind: 'person', id: w.id })}>
                <Avatar person={w} size="xs" />
                <span>{short(w)}</span>
              </button>
            )) : <><User className="ico" /><span>Оноогоогүй</span></>}
            {(can || sets) && <button type="button" className="btn btn--ghost btn--sm" aria-expanded={pickWho} onClick={() => setPickWho(!pickWho)}>{pickWho ? 'Хураах' : 'Сонгох'}</button>}
          </dd>
        </div>
        <div>
          <dt>Дуусах өдөр</dt>
          <dd className={late ? 'tk-due is-late' : undefined}><Hourglass className="ico" /><span className="tnum">{dueText(t.due)}</span></dd>
        </div>
        <div>
          <dt>Төсөл</dt>
          <dd>
            <Target className="ico" />
            {p ? <button type="button" onClick={() => { close(); go('projects', p.id) }}>{p.name}</button> : <span>Төсөлгүй</span>}
          </dd>
        </div>
        {coName(s, t.company) && <div><dt>Компани</dt><dd><CompanyTag id={t.company} /></dd></div>}
        <div>
          <dt>Төлөвлөсөн цаг</dt>
          <dd><Clock className="ico" /><span className="tnum">{t.estimate} цаг</span></dd>
        </div>
      </dl>
      {(can || sets) && pickWho && <PeoplePick people={people} value={t.assignees} onToggle={toggleWho} />}

      <section className="block" aria-labelledby="tp-subs">
        <header><h3 id="tp-subs">Дэд ажил</h3><span className="badge tnum">{subsDone}/{t.subtasks.length}</span></header>
        {t.subtasks.length === 0 && <p className="tp-none">{can ? 'Дэд ажил алга. Доор нэмж болно.' : 'Дэд ажил алга.'}</p>}
        <div className="tp__subs">
          {t.subtasks.map(x => (
            <div className="tp-sub" key={x.id}>
              <label>
                <input type="checkbox" className="check" checked={x.done} disabled={!can} onChange={() => actions.toggleSubtask(t.id, x.id)} />
                <span>{x.title}</span>
              </label>
            </div>
          ))}
        </div>
        {can && (
          <form className="tp__add" onSubmit={e => { e.preventDefault(); addSub() }}>
            <label className="sr-only" htmlFor="tp-new-sub">Шинэ дэд ажил</label>
            <input id="tp-new-sub" className="input" value={sub} onChange={e => setSub(e.target.value)} placeholder="Дэд ажил нэмэх" />
            <button type="submit" className="btn btn--glass btn--sm">Нэмэх</button>
          </form>
        )}
      </section>

      <section className="block" aria-labelledby="tp-comments">
        <header><h3 id="tp-comments">Сэтгэгдэл</h3><span className="badge tnum">{t.comments.length}</span></header>
        <div className="tp__comments">
          {t.comments.length === 0 && <p className="tp-none">Сэтгэгдэл алга.</p>}
          {t.comments.map(c => {
            const a = sc.person(c.author) ?? s.people.find(x => x.id === c.author)
            return (
              <div className="tp-comment" key={c.id}>
                {a && <Avatar person={a} size="sm" />}
                <div>
                  <small><b style={{ color: 'var(--text)' }}>{a ? short(a) : UNSEEN}</b> · {ago(c.at)}</small>
                  <p>{c.text}</p>
                </div>
              </div>
            )
          })}
        </div>
        <form className="tp__add" onSubmit={e => { e.preventDefault(); addComment() }}>
          <label className="sr-only" htmlFor="tp-new-comment">Сэтгэгдэл бичих</label>
          <input id="tp-new-comment" className="input" value={comment} onChange={e => setComment(e.target.value)} placeholder="Сэтгэгдэл бичих" />
          <button type="submit" className="btn btn--glass btn--sm">Илгээх</button>
        </form>
      </section>

      {!can && !sets ? null : confirm ? (
        <div className="tp__confirm" role="alertdialog" aria-labelledby="tp-del-q">
          <p id="tp-del-q">Энэ ажлыг устгах уу? Дэд ажил, сэтгэгдэл нь хамт устна.</p>
          <div>
            <button type="button" className="btn btn--glass btn--sm" onClick={() => setConfirm(false)} autoFocus>Болих</button>
            <button type="button" className="btn btn--danger btn--sm" onClick={remove}>Устгах</button>
          </div>
        </div>
      ) : (
        <div className="tp__foot">
          {can && (t.status === 'done' ? (
            <button type="button" className="btn btn--glass" onClick={() => moveToTop(t, 'todo')}><RotateCcw className="ico" />Дахин нээх</button>
          ) : (
            <button type="button" className="btn btn--accent" onClick={() => moveToTop(t, 'done')}>Дуусгах</button>
          ))}
          {sets && <button type="button" className="btn btn--glass" onClick={() => open({ kind: 'editTask', id: t.id })}><Pencil className="ico" />Засах</button>}
          <button type="button" className="btn btn--ghost tp__del" style={{ color: 'var(--bad-ink)' }} onClick={() => setConfirm(true)}>
            <Trash2 className="ico" />
            Устгах
          </button>
        </div>
      )}
    </div>
  )
}
