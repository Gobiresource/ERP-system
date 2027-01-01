// Who may see and do what (Удирдлага). Each person signs in with their own account and has rights in each ХХК they
// belong to. Хүний нөөц, Ирц and Бичиг хэрэг reach everyone in the ХХК, or only the people under the person by Шууд
// удирдлага: a branch director's or a department head's own people (docs/decisions.md, 2026-10-31). Screens and actions
// check these, and a server that holds the data asks them again itself (server/rules.ts), so this file must load on Node
// as it is: imports with their .ts ending, and nothing of the browser.
import type { Access, Account, CalEvent, Contract, Doc, Employee, Id, Person, Project, Scope, State, Task } from './types.ts'
import { here } from './company.ts'
import { current, hrScoped, type HrScoped } from './hr.ts'
import { bossOf } from './reports.ts'
import { ROLES, rolesOf } from './contracts.ts'

export const NO_ACCESS: Access = { admin: false, hr: 'none', hrEdit: false, attendance: 'none', docs: 'none', docsEdit: false }

/** Ready-made sets of rights; the admin picks one and may change any right after */
export const PRESETS: { key: string; name: string; hint: string; access: Access }[] = [
  { key: 'director', name: 'Захирал', hint: 'Бүх мэдээллийг харж, хэрэглэгч, эрхийг удирдана.', access: { admin: true, hr: 'all', hrEdit: true, attendance: 'all', docs: 'all', docsEdit: true } },
  { key: 'hr', name: 'Хүний нөөц', hint: 'Бүх ажилтны бүртгэл, бичиг хэргийг хөтөлж, нэвтрэх эрх өгч, ирцийг харна.', access: { admin: false, hr: 'all', hrEdit: true, attendance: 'all', docs: 'all', docsEdit: true } },
  { key: 'clerk', name: 'Бичиг хэрэг', hint: 'Бүх бичиг баримтыг хөтөлж, ирсэн хүсэлтэд хариулж, скан оруулна.', access: { ...NO_ACCESS, docs: 'all', docsEdit: true } },
  { key: 'head', name: 'Салбарын захирал', hint: 'Зөвхөн хариуцсан ажилтныхаа мэдээлэл, ирц, бичиг баримтыг харна.', access: { ...NO_ACCESS, hr: 'team', attendance: 'team', docs: 'team' } },
  { key: 'staff', name: 'Ажилтан', hint: 'Өөрийн ажил, зурвас, өөрт хамаатай бичиг баримтыг харна.', access: NO_ACCESS },
]

export const SCOPE: Record<Scope, string> = { none: 'Харахгүй', team: 'Хариуцсан ажилтан', all: 'Бүх ажилтан' }
/** Бичиг хэрэг's reach: everyone sees what is theirs, so its least is not "none" */
export const DOC_SCOPE: Record<Scope, string> = { none: 'Өөрт хамаатай', team: 'Хариуцсан ажилтны', all: 'Бүх баримт' }

export const sameRights = (a: Access, b: Access) =>
  a.admin === b.admin && a.hr === b.hr && a.hrEdit === b.hrEdit && a.attendance === b.attendance && a.docs === b.docs && a.docsEdit === b.docsEdit
/** The ready-made set the rights are, if any */
export const presetOf = (a: Access) => PRESETS.find(p => sameRights(p.access, a))

/** The person's rights in the ХХК: none without an active account or outside the ХХК; all for whoever sets the system up */
export function accessOf(s: Pick<State, 'people'>, who: Id, company: Id): Access {
  const a = s.people.find(p => p.id === who)?.account
  if (!a?.active) return NO_ACCESS
  if (a.sysadmin) return PRESETS[0].access
  return s.people.find(p => p.id === who)!.companies.includes(company) ? a.access[company] ?? NO_ACCESS : NO_ACCESS
}

const REACH: Record<Scope, number> = { none: 0, team: 1, all: 2 }
/** The most the person may do in any ХХК of the view: for a menu, an «Нэмэх» button or a list of people. A record goes by the rights in its own ХХК (accessOf). */
export function anyAccess(s: State, who = s.me): Access {
  const all = here(s).map(c => accessOf(s, who, c))
  const most = (k: 'hr' | 'attendance' | 'docs') => all.reduce<Scope>((n, a) => (REACH[a[k]] > REACH[n] ? a[k] : n), 'none')
  return { admin: all.some(a => a.admin), hr: most('hr'), hrEdit: all.some(a => a.hrEdit), attendance: most('attendance'), docs: most('docs'), docsEdit: all.some(a => a.docsEdit) }
}
/** The ХХК whose Хүний нөөц the person may open; with `whole`, only those where they see everyone's records */
export const hrCompanies = (s: State, whole = false) =>
  here(s).filter(c => (whole ? accessOf(s, s.me, c).hr === 'all' : accessOf(s, s.me, c).hr !== 'none'))
/**
 * Whether someone with the rights `mine` gives others access, and may give or take the rights `other`: an admin any;
 * Хүний нөөц, who gives every employee theirs (the owner's wish, docs/decisions.md, 2026-12-24), none beyond their own.
 */
export function grants(mine: Access, other?: Access | null): boolean {
  const a = other ?? NO_ACCESS
  return mine.admin || (mine.hr === 'all' && mine.hrEdit && !a.admin && (mine.docsEdit || !a.docsEdit)
    && REACH[a.attendance] <= REACH[mine.attendance] && REACH[a.docs] <= REACH[mine.docs])
}

/**
 * Whether the person may change someone's login, password and whether they sign in. These hold in every ХХК, so it takes
 * whoever sets the system up, or someone who may give the other their rights in each ХХК they work in, stopped or not;
 * the system admin's own, only a system admin.
 */
export function managesAccount(s: Pick<State, 'people'>, who: Id, other: Id): boolean {
  if (s.people.find(p => p.id === who)?.account?.sysadmin) return true
  const p = s.people.find(x => x.id === other)
  return !!p?.companies.length && !p.account?.sysadmin && p.companies.every(c => grants(accessOf(s, who, c), p.account?.access[c]))
}

/** Changing where someone works takes management of their old and new ХХК; nobody removes their own way in. */
export function managesCompanies(s: Pick<State, 'people' | 'companies'>, who: Id, other: Id, companies: Id[]): boolean {
  const p = s.people.find(x => x.id === other)
  return !!p?.account && !p.account.sysadmin && who !== other && managesAccount(s, who, other)
    && companies.length > 0 && new Set(companies).size === companies.length
    && companies.every(c => s.companies.some(x => x.id === c) && grants(accessOf(s, who, c)))
}

/**
 * An employee nobody signs in as: no user on their record, or one removed since (Удирдлага → Устгах). A user not found
 * is one the viewer may not see, such as the system admin (server/rules.ts): they do sign in.
 */
export const noLogin = (s: Pick<State, 'people'>, e: Employee) => !e.user || !!s.people.find(p => p.id === e.user)?.account?.removed

type Org = Pick<State, 'employees' | 'departments' | 'roles'>

/** The ХХК's employees under the person by Шууд удирдлага, all the way down, and the person's own record */
export function teamOf(s: Org, who: Id, company: Id): Set<Id> {
  const staff = s.employees.filter(e => e.company === company && current(e))
  const under = new Map<Id, Id[]>()
  for (const e of staff) {
    const b = bossOf(s, e)
    if (b && b !== 'none') under.set(b.id, [...(under.get(b.id) ?? []), e.id])
  }
  const mine = staff.filter(e => e.user === who).map(e => e.id)
  const team = new Set(mine)
  for (const todo = [...mine]; todo.length; ) for (const id of under.get(todo.pop()!) ?? []) if (!team.has(id)) (team.add(id), todo.push(id))
  return team
}

/** Whether a right that reaches so far lets the person see an employee */
export function seer(s: Org, who: Id, company: Id, scope: Scope): (e: Employee) => boolean {
  if (scope === 'all') return () => true
  if (scope === 'none') return () => false
  const team = teamOf(s, who, company)
  return e => team.has(e.id)
}

/**
 * Хүний нөөц as the signed-in person may see it, each employee by the person's rights in that employee's ХХК; everyone
 * stays in `all`, for codes, Шууд удирдлага and headcount. `access` is the most they may do in any of the ХХК (anyAccess).
 */
export interface HrView extends HrScoped { all: Employee[]; access: Access }
const views = new WeakMap<State, HrView>()
export function hrView(s: State): HrView {
  let v = views.get(s)
  if (!v) {
    const base = hrScoped(s)
    const access = anyAccess(s)
    const sees = new Map(here(s).map(c => [c, seer(s, s.me, c, accessOf(s, s.me, c).hr)]))
    const employees = base.employees.filter(e => sees.get(e.company)!(e))
    const ids = new Set(employees.map(e => e.id))
    v = { ...base, employees, all: base.employees, access, employee: id => (ids.has(id) ? base.employee(id) : undefined) }
    views.set(s, v)
  }
  return v
}

/** The people under the person, as the users they sign in as (documents and contracts name users, not records) */
const teamUsers = (s: Org, who: Id, company: Id) => {
  const team = teamOf(s, who, company)
  return new Set(s.employees.filter(e => team.has(e.id) && e.user).map(e => e.user!))
}

/**
 * Бичиг хэрэг as the signed-in person may see it, in each ХХК by their rights there. Everyone sees the documents shared
 * with everyone or with them, and the contracts they take part in: as the writer, asked for an opinion, or one of the
 * process (finance, the lawyer, the office, the director, who see them all). Reaching their people adds those of the
 * people under them; reaching everyone, all of the ХХК's. `edit` is keeping the office there.
 */
export interface DocView { doc: (d: Doc) => boolean; contract: (c: Contract) => boolean; edit: (company: Id) => boolean }
const docViews = new WeakMap<State, DocView>()
export function docView(s: State): DocView {
  let v = docViews.get(s)
  if (!v) {
    const reach = new Map<Id, { scope: Scope; edit: boolean; team: Set<Id> }>()
    const of = (company: Id) => {
      let r = reach.get(company)
      if (!r) {
        const a = accessOf(s, s.me, company)
        r = { scope: a.docs, edit: a.docsEdit, team: a.docs === 'team' ? teamUsers(s, s.me, company) : new Set() }
        reach.set(company, r)
      }
      return r
    }
    // 'all' is everyone of the document's ХХК, not people of other ХХК
    const mine = s.people.find(p => p.id === s.me)?.companies ?? []
    v = {
      doc: d => {
        if (d.to === 'all' ? mine.includes(d.company) : d.to.includes(s.me)) return true
        const r = of(d.company)
        return r.scope === 'all' || (r.scope === 'team' && d.to !== 'all' && d.to.some(id => r.team.has(id)))
      },
      contract: c => {
        const r = of(c.company)
        const roles = rolesOf(s, c.company)
        return r.scope === 'all' || c.owner === s.me || c.asked.some(a => a.to === s.me) || ROLES.some(x => roles?.[x] === s.me) || (r.scope === 'team' && r.team.has(c.owner))
      },
      edit: company => of(company).edit,
    }
    docViews.set(s, v)
  }
  return v
}

// Passwords: PBKDF2-SHA256 with a salt of its own, 600,000 rounds (OWASP 2023), worked out in the browser. A server
// behind the app keeps SHA-256 of the result and never the result itself (server/api.ts).
const ROUNDS = 600_000
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

export async function hashOf(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: ROUNDS }, key, 256)))
}
export const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)))
/** At least 8 characters, letters and figures both */
export const strongEnough = (p: string) => p.length >= 8 && /\p{L}/u.test(p) && /\d/.test(p)
/** A PIN for one device (server/api.ts): four figures, and not those anyone would try first, all alike or counting up or down */
export const pinOk = (pin: string) => /^\d{4}$/.test(pin) && !/^(\d)\1+$/.test(pin) && !'01234567890 09876543210'.includes(pin)
/**
 * A phone number as typed, without its spaces, dashes, brackets and the +976 before 8 digits: "+976 9911-2233" is
 * "99112233". 976 only as a country code, as 9761 2345 is a number itself.
 */
export const phoneDigits = (v: string) => v.replace(/[\s()-]/g, '').replace(/^\+?976(?=\d{8}$)/, '')
/** A Mongolian phone number: 8 digits */
export const isPhone = (v: string) => /^\d{8}$/.test(phoneDigits(v))
/**
 * What a person signs in with: their phone number (the owner's wish, docs/decisions.md, 2026-12-13), or a login of the
 * time before, in lower case without spaces at its ends: "+976 9911 2233" signs in as "99112233", "Bold " as "bold"
 */
export const loginKey = (login: string) => (isPhone(login) ? phoneDigits(login) : login.trim().toLowerCase())
/** What the screens and the server say of a phone number to sign in with */
export const PHONE_FORMAT = 'Утасны дугаарыг 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.'
export const PHONE_TAKEN = 'Энэ утасны дугаар өөр хүнд бүртгэлтэй байна.'

/** The example password of the example accounts, already hashed (the same for all of them; the real system has none) */
export const DEMO_PASSWORD = 'erp2026'
const DEMO = { salt: 'ZXJwLWRlbW8tc2FsdC12MQ==', hash: '0xWuK0wKKs7aEqDWFT5dvrFxDFRNaNbYY18QpJqd/+Y=' }
/** Still on the example password: the sign-in page offers it to try the preview */
export const isDemo = (a?: Account) => a?.hash === DEMO.hash

/**
 * The example people's rights by what each does: the directors run everything, Хүний нөөц keeps the records, the office
 * clerk of Гэрээ keeps Бичиг хэрэг, those with people under them see those people.
 */
function presetFor(s: Org, p: Person, company: Id): Access {
  // Ерөнхий, Гүйцэтгэх, Дэд захирал run the ХХК; Санхүү хариуцсан захирал heads a branch
  const key = /захирал$/i.test(p.role) && !/хариуцсан/i.test(p.role) ? 'director'
    : p.team === 'Хүний нөөц' ? 'hr'
      : rolesOf(s, company)?.clerk === p.id ? 'clerk'
        : teamOf(s, p.id, company).size > 1 ? 'head' : 'staff'
  return { ...PRESETS.find(x => x.key === key)!.access }
}

/**
 * Accounts for the example people: the e-mail's name to sign in with, the example password, and their rights. The login is
 * kept as sign-in reads it, and a name already taken gets a number (people added before sign-in existed may share one).
 */
export function demoAccounts(s: Pick<State, 'people' | 'companies'> & Org): Person[] {
  const taken = new Set(s.people.map(p => p.account?.login))
  return s.people.map(p => {
    if (p.account) return p
    const name = loginKey(p.email.split('@')[0])
    let login = name
    for (let n = 2; taken.has(login); n++) login = `${name}${n}`
    taken.add(login)
    const access: Account['access'] = {}
    for (const c of p.companies) access[c] = presetFor(s, p, c)
    return { ...p, account: { login, ...DEMO, active: true, sysadmin: p.id === 'u1' || undefined, access } }
  })
}

/** Accounts saved before Бичиг хэрэг had rights of its own get them by what each does; the rest stays as set */
export function withDocRights(s: Pick<State, 'people'> & Org): Person[] {
  return s.people.map(p => {
    if (!p.account) return p
    const access = Object.fromEntries(Object.entries(p.account.access).map(([c, a]) => {
      const { docs, docsEdit } = presetFor(s, p, c)
      return [c, { ...a, docs: a.docs ?? docs, docsEdit: a.docsEdit ?? docsEdit }]
    }))
    return { ...p, account: { ...p.account, access } }
  })
}

// Ажил (the owner's rule, docs/decisions.md, 2026-11-16): a task someone keeps for themself is theirs alone; one given
// to someone is also seen by whoever gave it and by management; a project's tasks by everyone in the project.

/** Whether the person takes part in the project: its lead or one of its people */
export const inProject = (p: Pick<Project, 'lead' | 'members'> | undefined, who: Id) => !!p && (p.lead === who || p.members.includes(who))

/** The people a task was given to by someone else. A task from before its maker was noted is its people's own. */
export const givenTo = (t: Pick<Task, 'by' | 'assignees'>) => (t.by ? t.assignees.filter(a => a !== t.by) : [])

/**
 * Whether the person sees the task: whoever made it and whoever it is given to; everyone in its project; and, for what
 * someone else gave a person, the ХХК's management (Удирдлага) and whoever that person works under (Шууд удирдлага).
 * Whoever set the system up sees every task.
 */
export function seesTask(s: Pick<State, 'people' | 'projects' | 'employees' | 'departments' | 'roles'>, who: Id, t: Task) {
  if (t.by === who || t.assignees.includes(who)) return true
  if (s.people.find(p => p.id === who)?.account?.sysadmin) return true
  if (t.project && inProject(s.projects.find(p => p.id === t.project), who)) return true
  const given = givenTo(t)
  if (!given.length) return false
  if (accessOf(s, who, t.company).admin) return true
  const team = teamOf(s, who, t.company)
  return s.employees.some(e => e.company === t.company && !!e.user && e.user !== who && given.includes(e.user) && team.has(e.id))
}

/** Whether the person may change the task: whoever made it, whoever it is given to, its project's lead */
export function changesTask(s: Pick<State, 'people' | 'projects'>, who: Id, t: Task) {
  if (t.by === who || t.assignees.includes(who)) return true
  if (s.people.find(p => p.id === who)?.account?.sysadmin) return true
  return !!t.project && s.projects.find(p => p.id === t.project)?.lead === who
}

/**
 * Whether the person says what the task is and by when: whoever gave it, its project's lead (the owner's choice,
 * docs/decisions.md, 2027-01-01). Whoever it is given to does it, and moves no one else's day; a task from before its
 * maker was noted is its people's own.
 */
export const setsTask = (s: Pick<State, 'people' | 'projects'>, who: Id, t: Task) => changesTask(s, who, t.by ? { ...t, assignees: [] } : t)

/** Whether the person may change a calendar entry (Засах): whoever made it, and whoever is in it */
export const changesEvent = (who: Id, e: CalEvent) => e.by === who || e.attendees.includes(who)
