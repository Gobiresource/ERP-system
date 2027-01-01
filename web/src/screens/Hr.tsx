// Human resources (Хүний нөөц): overview, employees, one employee, the employee form, attendance from Timely, and
// structure with headcount.
// Built from the HR plan the user brought (docs/decisions.md, 2026-10-29). Every ХХК whose records the person keeps, together, or one
// picked on the page.
import { useState } from 'react'
import '../styles/screens/hr.css'
import type { EmpStatus, Employee, Person, State } from '../lib/types'
import { hrRecord, useApp } from '../lib/store'
import { EMP_STATUS } from '../lib/hr'
import { leaveNow } from '../lib/hrRequests'
import { monthDayDots, parse } from '../lib/format'
import { accessOf, anyAccess, hrCompanies, hrView } from '../lib/access'
import { coName, here, within } from '../lib/company'
import { Avatar, NoAccess } from '../ui/bits'
import { SubNav } from '../ui/SubNav'
import Overview from './hr/Overview'
import Employees from './hr/Employees'
import EmployeePage from './hr/EmployeePage'
import EmployeeForm from './hr/EmployeeForm'
import Structure from './hr/Structure'
import Attendance, { AttendanceOne } from './hr/Attendance'

export default function Hr({ id }: { id?: string }) {
  const s = useApp()
  const a = anyAccess(s)
  // Each page within the person's right: records, all of them for the structure, editing, and attendance apart
  const att = a.attendance !== 'none'
  if (id === 'attendance' || (!id && a.hr === 'none' && att)) return att ? <Attendance /> : <NoAccess />
  if (id?.startsWith('attendance-')) return att ? <AttendanceOne key={id} id={id.slice(11)} /> : <NoAccess />
  if (a.hr === 'none') return <NoAccess />
  if (!id) return <Overview />
  if (id === 'employees') return <Employees />
  if (id === 'structure') return a.hr === 'all' ? <Structure /> : <NoAccess />
  if (id === 'new') return a.hrEdit ? <EmployeeForm /> : <NoAccess />
  if (id.endsWith('-edit')) {
    const e = s.employees.find(x => x.id === id.slice(0, -5))
    return (e ? accessOf(s, s.me, e.company) : a).hrEdit ? <EmployeeForm id={id.slice(0, -5)} /> : <NoAccess />
  }
  return <EmployeePage id={id} />
}

/** The records a page shows, of every ХХК whose Хүний нөөц the person may open or of the one picked on it (CompanyPick) */
export function useHr(whole = false) {
  const app = useApp()
  const among = hrCompanies(app, whole)
  const [co, setCo] = useState('')
  const s = within(app, co || among)
  return { app, s, hr: hrView(s), co, setCo, among }
}
/** «7 компанид 40 ажилтан ажиллаж байна.», or the ХХК shown by its name, for someone who works in several */
export function staffLine(app: State, s: State, n: number) {
  const name = coName(app, s.company)
  return `${here(s).length > 1 ? `${here(s).length} компанид ` : name ? `${name}: ` : ''}${n} ажилтан ажиллаж байна.`
}

const TABS = [['', 'Тойм'], ['employees', 'Ажилтан'], ['attendance', 'Ирц'], ['structure', 'Бүтэц, орон тоо']] as const

/** The HR pages within the person's rights, above each page title */
export function HrNav({ at }: { at: (typeof TABS)[number][0] }) {
  const a = anyAccess(useApp())
  const tabs = TABS.filter(([k]) => (k === 'attendance' ? a.attendance !== 'none' : k === 'structure' ? a.hr === 'all' : a.hr !== 'none'))
  return tabs.length > 1 ? <SubNav label="Хүний нөөц" base="hr" tabs={tabs} at={at} /> : null
}

/** The user's own avatar when the employee uses the ERP, otherwise initials */
export function EmpAvatar({ e, size = 'sm' }: { e: Employee; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' }) {
  const user = useApp().people.find(p => p.id === e.user)
  return <Avatar person={user ?? { id: e.id, given: e.given, family: e.family, hue: e.hue, presence: 'online', avatar: 'letters' }} size={size} />
}

export function EmpStatusPill({ status }: { status: EmpStatus }) {
  return <span className={`pstatus estatus--${status}`}><i aria-hidden="true" />{EMP_STATUS[status]}</span>
}
/**
 * For colleagues: that someone is not at work, by their signed leave («01.05 хүртэл», its last day) or by their record
 * («Чөлөөтэй»). What kind of long leave it is stays with Хүний нөөц.
 */
export function awayNow(s: State, p: Person): string | undefined {
  const leave = leaveNow(s, p.id)
  const status = hrRecord(s, p)?.status
  return leave ? `${monthDayDots(parse(leave.to))} хүртэл` : status === 'leave' || status === 'childcare' ? EMP_STATUS.leave : undefined
}
export function AwayPill({ s, p }: { s: State; p: Person }) {
  const away = awayNow(s, p)
  return away ? <span className="pstatus estatus--leave"><i aria-hidden="true" />{away}{leaveNow(s, p.id) && ' амралттай'}</span> : null
}
