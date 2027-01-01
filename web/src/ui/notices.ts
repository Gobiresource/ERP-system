// A notice on the screen: its icon, what a click on it opens, and whether its subject is in front of the person already.
// The bell (shell/Toolbar.tsx) and Нүүр's «Үйл ажиллагаа» show the same notices.
import { AtSign, BadgeCheck, CalendarClock, CircleCheck, CircleX, ListChecks, MessageSquare, SquareCheck, Undo2, UserPlus, type LucideIcon } from 'lucide-react'
import type { NoteKind, Notice } from '../lib/types'
import { actions, getState } from '../lib/store'
import { open, type Dialog } from '../lib/ui'
import { go, type Route } from '../lib/router'

export const NOTE_ICON: Record<NoteKind, LucideIcon> = {
  mention: AtSign, review: ListChecks, approval: BadgeCheck, moved: CalendarClock, done: CircleCheck, invite: UserPlus,
  task: SquareCheck, comment: MessageSquare, returned: Undo2, off: CircleX,
}

/** What the notice is about, as the window or page that shows it is named here too; '' when there is nothing to open */
export const subjectOf = (n: Notice) => (n.task ? `task ${n.task}` : n.project ? `project ${n.project}` : !n.about ? '' : n.about.what === 'tasks' ? 'tasks' : `${n.about.what} ${n.about.id}`)
/** What the person is looking at: #docs-contract-ct1 is the contract ct1. A chat says itself that it was read (readChat). */
export const inFront = (d: Dialog, r: Route) => [d && 'id' in d ? `${d.kind} ${d.id}` : '', r.page === 'projects' ? `project ${r.id}` : r.id ? r.id.replace('-', ' ') : r.page].filter(Boolean)

export function openNotice(n: Notice) {
  actions.markRead(n.id)
  const [what, id] = subjectOf(n).split(' ')
  switch (what) {
    case 'task': case 'event': case 'hrRequest': return open({ kind: what, id })
    case 'request': return open({ kind: what, id, office: getState().requests.find(r => r.id === id)?.by !== getState().me })
    case 'project': return go('projects', id)
    case 'contract': return go('docs', `contract-${id}`)
    case 'report': return go('insights', `report-${id}`)
    case 'chat': return go('chat', id)
    case 'employee': return go('hr', `${id}-edit`)
    case 'tasks': return go('tasks')
  }
}
