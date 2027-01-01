// Reminders of the day in the island, each once a day to a person on this device (Тохиргоо → Мэдэгдэл): a meeting five
// minutes ahead, the tasks due today, and the day's summary from 9:00. Only while the app is open and looked at: nothing
// reaches a closed one yet (docs/decisions.md, 2027-01-01).
import { getState, scoped } from './store'
import { getUi, toast } from './ui'
import { parse, today } from './format'

const KEY = 'erp:reminded'
let told: { day: string; keys: string[] } = { day: '', keys: [] }
try { told = JSON.parse(localStorage.getItem(KEY) ?? '') } catch { /* none yet */ }

/** The island asks every half minute, and when the person comes back to the tab (shell/Island.tsx) */
export function remind() {
  const { session, note, tour, dialog, focus } = getUi()
  const s = getState()
  // A message already on the island is read first
  if (!session || document.hidden || note || tour || dialog?.kind === 'welcome') return
  const on = s.settings.notify
  const day = today()
  const fresh = (key: string) => told.day !== day || !told.keys.includes(`${s.me} ${key}`)
  const tell = (text: string, ...keys: string[]) => {
    told = { day, keys: [...(told.day === day ? told.keys : []), ...keys.map(k => `${s.me} ${k}`)] }
    try { localStorage.setItem(KEY, JSON.stringify(told)) } catch { /* private window: until the tab closes */ }
    toast(text, { kind: 'info', stay: 7000 })
  }
  const sc = scoped(s)
  const events = sc.events.filter(e => e.attendees.includes(s.me) && e.start.startsWith(day) && e.kind !== 'deadline' && e.kind !== 'focus')
  const ahead = (start: string) => Math.ceil((parse(start).getTime() - Date.now()) / 6e4)
  const soon = on.meetings && events.find(e => ahead(e.start) > 0 && ahead(e.start) <= 5 && fresh(`${e.id} ${e.start}`))
  // A meeting waits for nobody; the rest waits for the focus timer to end, as its start says (ui.ts focus.start)
  if (soon) return tell(`«${soon.title}» ${ahead(soon.start)} минутын дараа эхэлнэ.`, `${soon.id} ${soon.start}`)
  if (focus.status === 'running') return
  const due = sc.tasks.filter(t => t.assignees.includes(s.me) && t.status !== 'done' && t.due === day)
  const left = events.filter(e => ahead(e.start) > 0).length
  const both = [left && `${left} тов`, due.length && `дуусгах ${due.length} ажил`].filter(Boolean).join(', ')
  if (on.digest && new Date().getHours() >= 9 && fresh('digest') && both) return tell(`Өнөөдөр ${both} байна.`, 'digest', 'due')
  if (on.due && fresh('due') && due.length) tell(due.length === 1 ? `Өнөөдөр «${due[0].title}» ажил дуусна.` : `Өнөөдөр дуусгах ${due.length} ажил байна.`, 'due')
}
