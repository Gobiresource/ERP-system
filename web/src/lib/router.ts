// Pages live in the address hash: #tasks, #project-p1, #hr-employees, #draft-b1. Plain names only, so links also work inside a preview page.
import { useSyncExternalStore } from 'react'

export const PAGES = ['home', 'tasks', 'requests', 'chat', 'calendar', 'projects', 'draft', 'insights', 'team', 'hr', 'docs', 'training', 'admin', 'preferences'] as const
export type Page = (typeof PAGES)[number]
export interface Route { page: Page; id?: string }

export function parse(hash: string): Route {
  const h = hash.replace(/^#/, '')
  if (h.startsWith('project-')) return { page: 'projects', id: h.slice(8) }
  // Human resources: #hr, #hr-employees, #hr-structure, #hr-new, #hr-<employee>, #hr-<employee>-edit, #hr-attendance,
  // #hr-attendance-<employee> (or -t<Timely worker number>)
  if (h.startsWith('hr-')) return { page: 'hr', id: h.slice(3) }
  // Хүсэлт: #requests (the office's requests were at #docs-requests)
  if (h === 'docs-requests') return { page: 'requests' }
  // Бичиг хэрэг: #docs, #docs-folder-<company>, #docs-folder-<company>-<kind>, #docs-contract-<contract>,
  // #docs-word-<contract>, #docs-pdf, #docs-pdf-<board>-<card>
  // (the PDF tool was at #draft-pdf before)
  if (h.startsWith('docs-')) return { page: 'docs', id: h.slice(5) }
  if (h === 'draft-pdf' || h.startsWith('draft-pdf-')) return { page: 'docs', id: h.slice(6) }
  // Тайлан: #insights, #insights-reports, #insights-report-<person>-<YYYY-MM>
  if (h.startsWith('insights-')) return { page: 'insights', id: h.slice(9) }
  // Чат: #chat, #chat-<chat>
  if (h.startsWith('chat-')) return { page: 'chat', id: h.slice(5) }
  // Ноорог: #draft, #draft-<board>
  if (h.startsWith('draft-')) return { page: 'draft', id: h.slice(6) }
  // Сургалт: #training, #training-erp (the ERP's guided tours), #training-<lesson>, #training-tests,
  // #training-test-<test> (one's own), #training-test-<test>-<person> (someone's result, for those who may see it)
  if (h.startsWith('training-')) return { page: 'training', id: h.slice(9) }
  // Удирдлага: #admin, #admin-<user>
  if (h.startsWith('admin-')) return { page: 'admin', id: h.slice(6) }
  return { page: (PAGES as readonly string[]).includes(h) ? (h as Page) : 'home' }
}

let cached = { hash: '\0', route: parse('') }
const read = () => {
  if (cached.hash !== location.hash) cached = { hash: location.hash, route: parse(location.hash) }
  return cached.route
}

export const useRoute = () =>
  useSyncExternalStore(
    f => (addEventListener('hashchange', f), () => removeEventListener('hashchange', f)),
    read,
  )

export function go(page: Page, id?: string) {
  const h = id ? (page === 'projects' ? `project-${id}` : `${page}-${id}`) : page
  if (location.hash.slice(1) !== h) location.hash = h
}
