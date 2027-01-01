import { CalendarDays, ChartColumn, FolderOpen, GraduationCap, House, IdCard, Inbox, MessagesSquare, NotebookPen, Settings, ShieldCheck, SquareCheck, Target, Users } from 'lucide-react'
import type { Page } from '../lib/router'
import type { State } from '../lib/types'
import { accessOf, anyAccess, grants } from '../lib/access'
import { here } from '../lib/company'

export const NAV: { page: Page; label: string; icon: typeof House; key: string }[] = [
  { page: 'home', label: 'Нүүр', icon: House, key: 'H' },
  { page: 'tasks', label: 'Ажил', icon: SquareCheck, key: 'T' },
  { page: 'requests', label: 'Хүсэлт', icon: Inbox, key: 'Q' },
  { page: 'chat', label: 'Зурвас', icon: MessagesSquare, key: 'J' },
  { page: 'calendar', label: 'Календарь', icon: CalendarDays, key: 'C' },
  { page: 'projects', label: 'Төсөл', icon: Target, key: 'P' },
  { page: 'draft', label: 'Ноорог', icon: NotebookPen, key: 'D' },
  { page: 'insights', label: 'Тайлан', icon: ChartColumn, key: 'I' },
  { page: 'team', label: 'Баг', icon: Users, key: 'M' },
  { page: 'hr', label: 'Хүний нөөц', icon: IdCard, key: 'R' },
  { page: 'docs', label: 'Бичиг хэрэг', icon: FolderOpen, key: 'B' },
  { page: 'training', label: 'Сургалт', icon: GraduationCap, key: 'L' },
  { page: 'admin', label: 'Удирдлага', icon: ShieldCheck, key: 'U' },
  { page: 'preferences', label: 'Тохиргоо', icon: Settings, key: 'S' },
]

export const pageLabel = (page: Page) => NAV.find(n => n.page === page)!.label

/** The pages the signed-in person may open: Хүний нөөц with a right to records or attendance in any of their ХХК, Удирдлага for who gives access in one */
export function navFor(s: State) {
  const a = anyAccess(s)
  const admin = here(s).some(c => grants(accessOf(s, s.me, c)))
  return NAV.filter(n => (n.page === 'hr' ? a.hr !== 'none' || a.attendance !== 'none' : n.page === 'admin' ? admin : true))
}
