import { memo, type Ref } from 'react'
import { Check, Ellipsis, Hourglass, MessageSquare } from 'lucide-react'
import type { Id, Person, Project, Task, TaskStatus } from '../../lib/types'
import { actions, getState } from '../../lib/store'
import { open, toast } from '../../lib/ui'
import { daysFromToday, dueLabel } from '../../lib/format'
import { AvatarStack, Prio, ProjectChip, STATUS, STATUSES } from '../../ui/bits'
import { CompanyTag } from '../../ui/Company'
import { Menu, MenuItem, usePopover } from '../../ui/Popover'

export function DueTag({ task, className = 'tk-due' }: { task: Task; className?: string }) {
  const n = daysFromToday(task.due)
  const done = task.status === 'done'
  const cls = done ? '' : n < 0 ? ' is-late' : n === 0 ? ' is-today' : ''
  return (
    <span className={className + cls}>
      {done ? <Check className="ico" /> : <Hourglass className="ico" />}
      {!done && n < 0 && <span className="sr-only">Хоцорсон: </span>}
      {dueLabel(task.due)}
    </span>
  )
}

/**
 * Only the people responsible (хариуцагч) move a task to another state, finish it and keep its subtasks (the user's
 * choice, 2026-11-02). What it is and whose, whoever gave it changes too (lib/access.ts setsTask); the rest look and comment.
 */
export const mayChange = (t: Task, me: Id) => t.assignees.includes(me)

/** Moves a task (optionally before another one) and offers Undo, like Pane's "Moved to …" message */
export function moveTask(t: Task, status: TaskStatus, before?: string) {
  const list = getState().tasks
  const after = list[list.findIndex(x => x.id === t.id) + 1]?.id
  actions.moveTask(t.id, status, before)
  const undo = () => {
    actions.moveTask(t.id, t.status, after)
    if (t.doneAt) actions.updateTask(t.id, { doneAt: t.doneAt })
  }
  toast(status === 'done' ? `${t.title} дууслаа.` : `${STATUS[status]} төлөвт шилжлээ.`, { undo })
}

/** To the top of the new column, where it is in view on the board (the card menu and the task window) */
export const moveToTop = (t: Task, status: TaskStatus) =>
  moveTask(t, status, getState().tasks.find(x => x.status === status && x.id !== t.id)?.id)

/** The card menu's move, with focus back on the card's menu button */
function moveCard(t: Task, status: TaskStatus) {
  moveToTop(t, status)
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`.tk-card[data-id="${t.id}"] .tk-card__more`)?.focus())
}

/**
 * A task on the board. The menu is the keyboard way to move a card to another column. A `fixed` card is someone else's
 * task: it opens, but does not move and has no menu.
 * Memoised with its project and everyone (the store's people, which a drag does not change) passed in, so a drag only
 * redraws the cards that change.
 */
export const TaskCard = memo(function TaskCard({ task: t, project: p, people, ref, lifted, away, fixed, menu = !fixed }: {
  task: Task
  project?: Project
  people: Person[]
  ref?: Ref<HTMLElement>
  lifted?: boolean
  away?: boolean
  fixed?: boolean
  menu?: boolean
}) {
  const subsDone = t.subtasks.filter(x => x.done).length
  const who = t.assignees.map(id => people.find(x => x.id === id)).filter(x => x !== undefined)
  const pop = usePopover()
  const done = t.status === 'done'

  return (
    <article ref={ref} className={`tk-card${done ? ' is-done' : ''}${lifted ? ' is-lifted' : ''}${away ? ' is-away' : ''}${fixed ? ' is-fixed' : ''}`} data-id={t.id}>
      <div className="tk-card__top">
        {p ? <ProjectChip project={p} /> : <CompanyTag id={t.company} />}
        <Prio prio={t.prio} />
        {menu && (
          <>
            <button ref={pop.anchor} type="button" className="tk-card__more" aria-label={`${t.title}: нэмэлт үйлдэл`} aria-haspopup="menu" aria-expanded={pop.open} onClick={pop.toggle}>
              <Ellipsis className="ico" />
            </button>
            <Menu state={pop} label="Ажлын үйлдэл">
              <MenuItem onSelect={() => { pop.close(); open({ kind: 'task', id: t.id }) }}>Нээх</MenuItem>
              <hr />
              <p className="menu__label" aria-hidden="true">Шилжүүлэх</p>
              {STATUSES.map(st => (
                <MenuItem key={st} checked={t.status === st} onSelect={() => { pop.close(); if (st !== t.status) moveCard(t, st) }}>{STATUS[st]}</MenuItem>
              ))}
            </Menu>
          </>
        )}
      </div>
      <button type="button" className="tk-card__open" onClick={() => open({ kind: 'task', id: t.id })}>
        {done && <span className="tk-card__check" aria-hidden="true"><Check className="ico" /></span>}
        <span className="tk-card__text">{t.title}</span>
        {done && <span className="sr-only">, дууссан</span>}
      </button>
      {p && <CompanyTag id={t.company} />}
      {t.subtasks.length > 0 && (
        <div className={`tk-card__subs hue--${p?.hue ?? 'blue'}`}>
          <span className="tk-meter" aria-hidden="true"><i style={{ transform: `scaleX(${subsDone / t.subtasks.length})` }} /></span>
          <span className="tnum"><span className="sr-only">Дэд ажил </span>{subsDone}/{t.subtasks.length}</span>
        </div>
      )}
      <div className="tk-card__foot">
        <DueTag task={t} />
        {t.comments.length > 0 && (
          <span className="tk-meta"><MessageSquare className="ico" /><span className="tnum">{t.comments.length}</span><span className="sr-only"> сэтгэгдэл</span></span>
        )}
        {who.length > 0 && (
          <span className="tk-card__who">
            <span className="sr-only">Хариуцагч: </span>
            <AvatarStack people={who} max={3} size="xs" />
          </span>
        )}
      </div>
    </article>
  )
})
