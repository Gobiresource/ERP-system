// The numbers in the menus, the same in the side menu (Sidebar) and the phone's tab bar (TabBar).
import { scoped, useApp } from '../lib/store'
import type { Page } from '../lib/router'
import { myChats, unread } from '../lib/chat'
import { useContractTodo } from '../screens/docs/Contracts'
import { useRequestTodo } from '../screens/Requests'
import { useReportTodo } from '../screens/insights/Reports'

const WHAT: Partial<Record<Page, string>> = { tasks: 'дуусаагүй ажил', requests: 'хийх хүсэлт', chat: 'шинэ зурвас', insights: 'хийх тайлан', docs: 'хийх гэрээ' }

/** My open tasks, and what waits for me on the other pages */
export function useCounts(): Partial<Record<Page, number>> {
  const s = useApp()
  return {
    tasks: scoped(s).tasks.filter(t => t.assignees.includes(s.me) && t.status !== 'done').length,
    requests: useRequestTodo(),
    chat: myChats(s).reduce((n, c) => n + unread(c, s.messages, s.me), 0),
    insights: useReportTodo(),
    docs: useContractTodo(),
  }
}

/** A page's number beside its name; on a tablet and a phone, in red on its icon (styles/shell.css). The open tasks show
    beside the name only: they are not news, and their mark would never go out. Without a page: several pages together. */
export function Count({ page, n }: { page?: Page; n?: number }) {
  if (!n) return null
  const waits = page !== 'tasks'
  return <span className={`nav__count${waits ? ' is-waiting' : ''}`}>{waits && n > 99 ? '99+' : n}<span className="sr-only"> {page ? WHAT[page] : 'хийх'}</span></span>
}
