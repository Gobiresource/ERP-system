// Someone leaves the system, or one ХХК of theirs (docs/decisions.md, 2027-01-01): their sign-in there is closed, and
// what others still wait for them to do goes to whoever takes it over. Much of it is out of the sight of whoever lets
// them go, so a server does this (server/api.ts, leave), and without one the store (lib/store.ts). It must load on Node
// as it is.
//
// Requests and monthly reports are not handed over here: they wait for the asker's manager of today (reports.ts
// managerOf), and so follow the people and the departments that are.
import type { Id, ProcessRole, State } from './types.ts'
import type { Table } from './tables.ts'
import { accessOf, givenTo, managesAccount, teamOf } from './access.ts'
import { ALL_ROLES, isClosed } from './contracts.ts'
import { current } from './hr.ts'
import { empOf, recordOf } from './reports.ts'

type Kept = Pick<State, 'people' | 'employees' | 'departments' | 'roles' | 'projects' | 'tasks' | 'contracts'>

/** What is on the person in the ХХК and stands still until someone else has it. A task they keep for themself alone is nobody else's to see, and stays. */
function onThem(s: Kept, who: Id, company: Id) {
  const at = <T extends { company: Id }>(list: T[]) => list.filter(x => x.company === company)
  const records = at(s.employees).filter(e => e.user === who).map(e => e.id)
  return {
    tasks: at(s.tasks).filter(t => t.status !== 'done' && (t.by === who || t.assignees.includes(who)) && (t.project || givenTo(t).length > 0)),
    projects: at(s.projects).filter(p => p.status !== 'done' && p.lead === who),
    contracts: at(s.contracts).filter(c => !isClosed(c) && c.owner === who),
    departments: at(s.departments).filter(d => !!d.head && records.includes(d.head)),
    staff: at(s.employees).filter(e => current(e) && !!e.manager && records.includes(e.manager)),
    roles: ALL_ROLES.filter(r => s.roles[company]?.[r] === who),
  }
}

/** The same in numbers, for whoever lets the person go */
export type Load = Record<'tasks' | 'projects' | 'contracts' | 'departments' | 'staff', number> & { roles: ProcessRole[] }

/** Why the person may not be let go by `by` from the ХХК given, or from the system; null when they may */
function barred(s: Kept, by: Id, who: Id, company?: Id): string | null {
  const p = s.people.find(x => x.id === who)
  if (!p?.account || p.account.removed || (company && !p.companies.includes(company))) return 'Энэ хэрэглэгч аль хэдийн хасагдсан байна.'
  if (who === by) return 'Өөрийгөө устгах боломжгүй.'
  return managesAccount(s, by, who) ? null : 'Танд энэ хэрэглэгчийг хасах эрх алга.'
}
const leaves = (s: Kept, who: Id, company?: Id) => (company ? [company] : s.people.find(p => p.id === who)!.companies)

/** What is on the person in each ХХК they leave, where there is anything; or why they may not be let go */
export function loadsOf(s: Kept, by: Id, who: Id, company?: Id): { on: Record<Id, Load> } | { error: string } {
  const error = barred(s, by, who, company)
  if (error) return { error }
  const on: Record<Id, Load> = {}
  for (const c of leaves(s, who, company)) {
    const { roles, ...x } = onThem(s, who, c)
    const n = { tasks: x.tasks.length, projects: x.projects.length, contracts: x.contracts.length, departments: x.departments.length, staff: x.staff.length }
    if (roles.length || Object.values(n).some(Boolean)) on[c] = { ...n, roles }
  }
  return { on }
}

/** A record as it is, and as it is once the person has left */
export interface Passed { c: Table; id: Id; old: unknown; next: unknown }

/** The records that change as the person leaves: `to` names who takes over in each ХХК where anything is on them */
export function passOn(s: Kept, by: Id, who: Id, company: Id | undefined, to: Record<Id, Id>): { passed: Passed[] } | { error: string } {
  const error = barred(s, by, who, company)
  if (error) return { error }
  const out = new Map<string, Passed>()
  /** One record may change for more than one reason */
  const put = <T,>(c: Table, id: Id, old: T, change: (r: T) => T) => {
    const was = out.get(`${c} ${id}`)
    out.set(`${c} ${id}`, { c, id, old, next: change((was?.next as T) ?? old) })
  }
  const p = s.people.find(x => x.id === who)!
  for (const c of leaves(s, who, company)) {
    const on = onThem(s, who, c)
    const heir = s.people.find(x => x.id === to[c])
    if (!Object.values(on).some(x => x.length)) continue
    if (!heir?.account?.active || heir.id === who || !heir.companies.includes(c)) return { error: 'Ажлыг нь хүлээж авах хүнийг сонгоно уу.' }
    for (const t of on.tasks) put('tasks', t.id, t, x => ({ ...x, by: x.by === who ? heir.id : x.by, assignees: [...new Set(x.assignees.map(a => (a === who ? heir.id : a)))] }))
    // Into the projects they now lead or have tasks in, in the person's place
    for (const x of s.projects.filter(x => x.company === c && x.status !== 'done' && (x.lead === who || on.tasks.some(t => t.project === x.id)))) {
      put('projects', x.id, x, r => ({ ...r, lead: r.lead === who ? heir.id : r.lead, members: [...new Set([...r.members.filter(m => m !== who), heir.id])] }))
    }
    for (const k of on.contracts) put('contracts', k.id, k, x => ({ ...x, owner: heir.id }))
    // Without an HR record in the ХХК nobody can head a department or people there: it falls to the department's head, then the director
    const [theirs, mine] = [recordOf(s, c, who), empOf(s, c, heir.id)]
    for (const d of on.departments) put('departments', d.id, d, x => ({ ...x, head: mine?.id }))
    for (const e of on.staff) put('employees', e.id, e, x => ({ ...x, manager: mine?.id }))
    // Someone who worked under them takes their place, and so works under whoever they worked under
    const before = { ...s, employees: s.employees.map(e => (e.id === theirs?.id ? { ...e, status: 'active' as const } : e)) }
    if (mine && teamOf(before, who, c).has(mine.id)) put('employees', mine.id, mine, x => ({ ...x, manager: theirs?.manager === 'none' || theirs?.manager === mine.id ? undefined : theirs?.manager }))
    if (on.roles.length) {
      // Who decides in the ХХК's processes is for its admin to say (store.ts setRoles): from anyone else these go to its director
      const head = accessOf(s, by, c).admin ? heir.id : s.roles[c].director
      if (!head || head === who) return { error: 'Гүйцэтгэх захирлын үүрэгтэй хүнийг удирдлагын эрхтэй хүн хасна.' }
      put('roles', c, s.roles[c], x => ({ ...x, ...Object.fromEntries(on.roles.map(r => [r, head])) }))
    }
  }
  const { access, ...account } = p.account!
  const rest = p.companies.filter(c => c !== company)
  put('people', who, p, x => (company && rest.length
    ? { ...x, companies: rest, account: { ...account, access: Object.fromEntries(Object.entries(access).filter(([c]) => c !== company)) } }
    : { ...x, account: { ...account, access, removed: new Date().toISOString(), active: false, login: '' } }))
  return { passed: [...out.values()] }
}
