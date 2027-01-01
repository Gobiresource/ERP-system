// App state: one object. Components read it with useApp() and change it with the actions below. It is saved in the
// browser, or, with a server behind the app, shared through it (lib/sync.ts): the actions are the same either way.
import { useSyncExternalStore } from 'react'
import type { Access, Account, BoardFile, CalEvent, Chat, Clause, Company, Contract, ContractEvent, ContractStage, Department, Doc, DocRequest, Draft, DraftCard, Employee, FileItem, HrRequest, HrRequestDraft, Id, KpiRules, Lesson, Message, Milestone, MonthReport, Notice, Person, Position, Presence, ProcessRole, Project, ReqStatus, ScanItem, Settings, State, Task, TaskStatus } from './types'
import { blank, seed } from './seed'
import { DEMO } from './demo'
import { seedDrafts } from './draft'
import { seedDocs } from './docs'
import { seedChats } from './chat'
import { REVIEW, STAGE, canEdit, clausesFor, deciders, reviewsOf, rolesOf, seedContracts } from './contracts'
import { bandOf, dueOf, empOf, findReport, kpiOf, managerOf, mayScore, nextMonth, seedReports, seesAll, total, untasked } from './reports'
import { NO_ACCESS, PHONE_TAKEN, PRESETS, accessOf, demoAccounts, grants, hashOf, loginKey, managesAccount, managesCompanies, newSalt, withDocRights } from './access'
import { companyMark, today } from './format'
import { docTypesFor } from './seedHr'
import { seedLessons, teaches } from './training'
import { STEPS, firstStep, leaveMove, mayAct, mayCancel, mayReturn, orderLines, ORDER_NAME, seedHrRequests, seedPurchases, stepOf, withMove } from './hrRequests'
import { attach, changed, found, inviteRemote, leaveRemote, link, loadsRemote, ownRemote, passwordRemote } from './sync'
import { atHome, here } from './company'
import { nextCode, ownPatch, ownRecords, ownWrong, type OwnData } from './hr'
import { loadsOf, passOn } from './leaving'
import { TOLD, keptSince, noticesOf, type Written } from './notices'

/** The system's own data, and apart from it the example data of checks and demonstrations (lib/demo.ts) */
const KEY = DEMO ? 'erp:v1' : 'erp:data'

function load(): State | null {
  try {
    let s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (s?.version !== 1) return null
    // The real system's data starts complete (version 53) and holds nothing made up. Everything below brings example
    // data saved by older versions up to date, some of it by adding example records and example accounts: never for
    // real data. A change to the saved shape made after version 53 goes above this line, for both.
    if (!DEMO) return s
    // Saved before the HR section existed: add its demo data and keep everything else
    if (!s.employees) {
      const fresh = seed()
      const code = (c: Company) => fresh.companies.find(f => f.id === c.id)?.code ?? c.name.slice(0, 2).toUpperCase()
      s = { ...s, companies: s.companies.map((c: Company) => ({ ...c, code: code(c) })), departments: fresh.departments, positions: fresh.positions, docTypes: fresh.docTypes, employees: fresh.employees }
    }
    // A ХХК added before every new one got the personal-file list
    const bare = s.companies.filter((c: Company) => !s.docTypes.some((t: { company: Id }) => t.company === c.id))
    if (bare.length) s = { ...s, docTypes: [...s.docTypes, ...bare.flatMap((c: Company) => docTypesFor(c.id))] }
    // A position moved to another department before its people moved with it
    const deptOf = (e: Employee) => s.positions.find((p: Position) => p.id === e.position)?.dept ?? e.dept
    s = { ...s, employees: s.employees.map((e: Employee) => (deptOf(e) === e.dept ? e : { ...e, dept: deptOf(e) })) }
    // Saved before Ноорог existed
    if (!s.drafts) s = { ...s, drafts: seedDrafts(new Date(), s.me) }
    // Saved before Бичиг хэрэг existed
    if (!s.docs) s = { ...s, ...seedDocs(new Date()) }
    // Saved when a task had one person in charge
    if (s.tasks.some((t: Partial<Task>) => !t.assignees)) {
      s = { ...s, tasks: s.tasks.map(({ assignee, ...t }: Task & { assignee?: Id }) => ({ ...t, assignees: t.assignees ?? (assignee ? [assignee] : []) })) }
    }
    // Saved before Чат existed
    if (!s.chats) s = { ...s, ...seedChats(new Date(), s) }
    // Saved before Гэрээ existed: the lawyer and the office clerk join, with the demo contracts
    if (!s.contracts) {
      // Without the seed's accounts: data this old has none, and everyone gets one below
      const add = seed().people.filter(p => ['u15', 'u16'].includes(p.id) && !s.people.some((x: Person) => x.id === p.id)).map(({ account: _, ...p }) => p)
      s = { ...s, people: [...s.people, ...add], ...seedContracts(new Date()) }
    }
    // Saved before Сарын тайлан existed: department heads, the general director above the reports, and the demo reports
    if (!s.reports) {
      const fresh = seed()
      s = {
        ...s,
        departments: s.departments.map((d: Department) => ({ ...d, head: d.head ?? fresh.departments.find(f => f.id === d.id)?.head })),
        employees: s.employees.map((e: Employee) => ({ ...e, manager: e.manager ?? fresh.employees.find(f => f.id === e.id)?.manager })),
      }
      s = { ...s, ...seedReports(new Date(), s) }
    }
    // Saved before Скан оруулах existed
    if (!s.scans) s = { ...s, scans: [], aiSpent: 0 }
    // Saved before Ирц existed
    if (!s.timely) s = { ...s, timely: {} }
    // Saved before Сургалт existed
    if (!s.lessons) s = { ...s, lessons: seedLessons(new Date()), toursDone: {} }
    // Saved before Хүсэлт had leave, overtime and hiring: their demo requests, the signed leave's order and its history line
    if (!s.hrRequests) s = { ...s, ...seedHrRequests(new Date(), s) }
    // Saved before Хүсэлт had purchases: the supply officer (С.Батзориг where they work, else the director) and the demo ones
    const roles = s.roles as Record<Id, Partial<Record<ProcessRole, Id>>>
    if (Object.values(roles).some(r => !r.supply)) {
      const supply = (c: Id, r: Partial<Record<ProcessRole, Id>>) => (s.people.some((p: Person) => p.id === 'u10' && p.companies.includes(c)) ? 'u10' : r.director)
      s = { ...s, roles: Object.fromEntries(Object.entries(roles).map(([c, r]) => [c, { supply: supply(c, r), ...r }])) }
    }
    if (s.companies.some((c: { id: Id }) => c.id === 'c1') && !s.hrRequests.some((r: { id: Id }) => r.id === 'hq9')) s = { ...s, hrRequests: [...seedPurchases(new Date()), ...s.hrRequests] }
    // Saved by v29–v31, whose example accounts took the e-mail's name as typed: a login with capitals could never sign in,
    // and two people could share one. Each is kept as sign-in reads it, with a number when that is taken (as demoAccounts
    // does now); a login that already works stays as it is.
    const good = (p: Person, i: number) => !p.account || (p.account.login === loginKey(p.account.login) && s.people.findIndex((x: Person) => x.account?.login === p.account!.login) === i)
    if (!s.people.every(good)) {
      const taken = new Set(s.people.filter(good).map((p: Person) => p.account?.login))
      s = {
        ...s,
        people: s.people.map((p: Person, i: number) => {
          if (good(p, i)) return p
          const name = loginKey(p.account!.login)
          let login = name
          for (let n = 2; taken.has(login); n++) login = `${name}${n}`
          taken.add(login)
          return { ...p, account: { ...p.account!, login } }
        }),
      }
    }
    // Saved before anyone signed in, or by v29–v31 from data older than Гэрээ (then only the lawyer and the clerk had
    // accounts): the example accounts for whoever has none
    if (s.people.some((p: Person) => !p.account)) s = { ...s, people: demoAccounts(s) }
    // Saved before Бичиг хэрэг had rights of its own
    if (s.people.some((p: Person) => p.account && Object.values(p.account.access).some(a => !('docs' in a)))) s = { ...s, people: withDocRights(s) }
    // Saved while filed scans went to everyone: they go to the office once, then stay as the office shares them (the flag
    // is saved with them). Scans filed since have 'ds' ids, so one the office shared with everyone in v32 stays shared.
    const everyone = (d: Doc) => !!d.paper && d.to === 'all' && !d.id.startsWith('ds')
    if (!s.scansKept) s = { ...s, scansKept: true, docs: s.docs.map((d: Doc) => (everyone(d) ? { ...d, to: [] } : d)) }
    // Saved when notices and focus sessions belonged to no one: they were Б.Болд's
    if (s.notices.some((n: { to?: Id }) => !n.to) || s.focusLog.some((f: { who?: Id }) => !f.who)) {
      s = { ...s, notices: s.notices.map((n: object) => ({ to: 'u1', ...n })), focusLog: s.focusLog.map((f: object) => ({ who: 'u1', ...f })) }
    }
    // Saved when the look could follow the device («Автомат»): it is Цайвар now unless Бараан was chosen
    if (s.settings.theme !== 'dark' && s.settings.theme !== 'light') s = { ...s, settings: { ...s.settings, theme: 'light' } }
    return s
  } catch {
    return null
  }
}

let state: State = atHome(load() ?? (DEMO ? seed() : blank()))
const subs = new Set<() => void>()
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
let saveTimer = 0

/** With a server behind the app (lib/sync.ts) the shared data lives there, and this browser keeps only what is the device's own: how the app looks */
const PREFS = 'erp:prefs'

/** Without a server the store tells those concerned itself (lib/notices.ts); with one, the server does */
function tellThem(was: State, now: State): State {
  const written = TOLD.flatMap((c): Written[] => {
    if (was[c] === now[c]) return []
    const rows = (s: State) => new Map<Id, unknown>(c === 'roles' ? Object.entries(s.roles) : s[c].map(r => [r.id, r]))
    const [before, after] = [rows(was), rows(now)]
    return [
      ...[...after].filter(([id, r]) => before.get(id) !== r).map(([id, r]) => ({ c, id, old: before.get(id), next: r, back: was.notices.some(n => n.id.startsWith(`off-${id}-`)) })),
      ...[...before].filter(([id]) => !after.has(id)).map(([id, r]) => ({ c, id, old: r })),
    ]
  })
  if (!written.length) return now
  const { add, drop } = noticesOf(now, now.me, written)
  return add.length || drop.length ? { ...now, notices: [...add, ...now.notices.filter(n => !drop.includes(n.id) && n.at > keptSince())] } : now
}

function set(fn: (s: State) => State, quiet = false) {
  const was = state
  state = atHome(fn(state))
  if (!link.on && !quiet) state = tellThem(was, state)
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try {
      if (link.on) localStorage.setItem(PREFS, JSON.stringify({ settings: state.settings }))
      else localStorage.setItem(KEY, JSON.stringify(state))
    } catch { /* private window: keep working without saving */ }
  }, 150)
  if (link.on) changed()
  subs.forEach(f => f())
}

attach({
  get: () => state,
  /** The state as the server's answer left it: nothing in it is a change of this browser's to send */
  adopt(next) {
    state = atHome(next)
    subs.forEach(f => f())
  },
  /** Nothing of the shared data here (the server is found, or the person signed out): only the device's own, kept */
  empty() {
    clearTimeout(saveTimer)
    let prefs: Partial<Pick<State, 'settings'>> = {}
    try { prefs = JSON.parse(localStorage.getItem(PREFS) ?? '{}') ?? {} } catch { /* none kept */ }
    state = { ...blank(), settings: { ...blank().settings, ...prefs.settings } }
    subs.forEach(f => f())
  },
})

/** `s` as the person signed in here sees it: still them. ui.ts signs out someone who is not in `s`. */
const asMe = (s: State): State => atHome({ ...s, me: state.me })

/**
 * Another tab saved: this one carries on from that data, migrated like any saved data, and does not save it again.
 * ui.ts calls it from the same 'storage' listener that checks the session, so the screen never draws the new data with
 * a person who is no longer in it.
 */
export function takeSaved(e: StorageEvent) {
  if (link.on || e.key !== KEY || !e.newValue) return
  const next = load()
  if (!next) return
  clearTimeout(saveTimer)
  state = asMe(next)
  subs.forEach(f => f())
}

export const getState = () => state
/** The whole state. Re-renders on every change, which is fine at this size. */
export const useApp = () => useSyncExternalStore(subscribe, () => state)

/** Data of every ХХК the person works in, plus lookups. Cached per state object. */
export interface Scoped {
  tasks: Task[]
  projects: Project[]
  events: CalEvent[]
  notices: State['notices']
  /** My focus sessions (the notices are mine too) */
  focusLog: State['focusLog']
  people: Person[]
  person: (id: Id) => Person | undefined
  project: (id?: Id) => Project | undefined
  me: Person
}
const cache = new WeakMap<State, Scoped>()
/** Whom a picker offers: nobody removed (Удирдлага → Устгах), unless already `chosen`, so that they can be taken off */
export const pickable = (p: Person, chosen: readonly Id[] = []) => !p.account?.removed || chosen.includes(p.id)

/** The person's HR record: in the ХХК a view is narrowed to, else in the first of theirs that has one, their main one before the others */
export const hrRecord = (s: State, p: Person) => [...(s.only ?? []), ...p.companies].map(c => empOf(s, c, p.id)).find(e => e)
/** Position and department have one place, Хүний нөөц: a person shows their record's, and without one no department (docs/decisions.md, 2026-12-23) */
const placed = (s: State, p: Person): Person => {
  const e = hrRecord(s, p)
  return { ...p, role: s.positions.find(x => x.id === e?.position)?.name ?? p.role, team: s.departments.find(d => d.id === e?.dept)?.name ?? '' }
}

export function scoped(s: State): Scoped {
  let v = cache.get(s)
  if (!v) {
    const mine = here(s)
    const all = s.people.map(p => placed(s, p))
    const people = new Map(all.map(p => [p.id, p]))
    const projects = new Map(s.projects.map(p => [p.id, p]))
    v = {
      tasks: s.tasks.filter(t => mine.includes(t.company)),
      projects: s.projects.filter(p => mine.includes(p.company)),
      events: s.events.filter(e => mine.includes(e.company)).sort((a, b) => a.start.localeCompare(b.start)),
      notices: s.notices.filter(x => mine.includes(x.company) && x.to === s.me && (x.kind !== 'mention' || s.settings.notify.mentions)),
      focusLog: s.focusLog.filter(f => f.who === s.me),
      // Someone removed (Удирдлага → Устгах) is in no list or picker; their name still shows on what they did
      people: all.filter(p => p.companies.some(c => mine.includes(c)) && !p.account?.removed),
      person: id => people.get(id),
      project: id => (id ? projects.get(id) : undefined),
      me: people.get(s.me)!,
    }
    cache.set(s, v)
  }
  return v
}

const uid = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
/** Works in the ХХК: only its people change its tasks and meetings, wherever they are opened from (a chat card) */
const worksIn = (company: Id) => !!state.people.find(p => p.id === state.me)?.companies.includes(company)
const patchTask = (id: Id, fn: (t: Task) => Task) => set(s => ({ ...s, tasks: s.tasks.map(t => (t.id === id && worksIn(t.company) ? fn(t) : t)) }))
const patchContract = (id: Id, fn: (c: Contract, s: State) => Contract) => set(s => ({ ...s, contracts: s.contracts.map(c => (c.id === id ? fn(c, s) : c)) }))
const editAccount = (who: Id, patch: Partial<Account>) =>
  set(s => ({ ...s, people: s.people.map(p => (p.id === who && p.account ? { ...p, account: { ...p.account, ...patch } } : p)) }))
/** Adds and edits employees, departments and positions in the ХХК of the record */
const mayEditHr = (r?: { company: Id }) => !!r && accessOf(state, state.me, r.company).hrEdit
const HUES = ['blue', 'purple', 'pink', 'orange', 'green', 'teal', 'indigo'] as const
/** A new HR record of a ХХК, its history beginning with the hire */
const newEmployee = (e: Omit<Employee, 'id' | 'company' | 'moves' | 'files' | 'hue'>, company: Id): Employee => ({
  ...e, id: uid('e'), company, files: [], hue: HUES[state.employees.length % HUES.length],
  moves: [{ id: uid('m'), date: e.hired, kind: 'hired', note: state.positions.find(p => p.id === e.position)?.name }],
})
const employee = (id: Id) => state.employees.find(e => e.id === id)
const dept = (id: Id) => state.departments.find(d => d.id === id)
const position = (id: Id) => state.positions.find(p => p.id === id)
/** Whoever sets the system up, or gives access in every ХХК the person works in: a login and password reach them all */
const manages = (who: Id) => managesAccount(state, state.me, who)
/** Keeps the office of the ХХК: its documents, requests and scans */
const keepsDocs = (company: Id) => accessOf(state, state.me, company).docsEdit
/** Whoever sets the system up */
const sysadmin = () => !!state.people.find(p => p.id === state.me)?.account?.sysadmin
/** No one else signs in with this login */
const loginFree = (login: string, who?: Id) => !!loginKey(login) && !state.people.some(p => p.id !== who && p.account?.login === loginKey(login))

export const actions = {
  /**
   * The system's first ХХК and the person who sets it up: they hold every right in it, as whoever sets the system up
   * does anywhere. Only while nobody can sign in yet (screens/Setup.tsx).
   */
  async setUp(company: string, p: Pick<Person, 'given' | 'family' | 'role'>, login: string, password: string, code = ''): Promise<Person | { error: string; field?: string } | null> {
    if (link.on ? link.started : state.people.some(x => x.account)) return null
    const c: Company = { id: uid('c'), name: company, hue: 'blue', code: companyMark(company) }
    const rights = { login: loginKey(login), active: true, sysadmin: true, access: { [c.id]: { ...PRESETS.find(x => x.key === 'director')!.access } } }
    const person = { ...p, id: uid('u'), team: '', email: '', companies: [c.id], presence: 'online' as const, hue: 'indigo' as const, capacity: 40 }
    const first = (s: State, me: Person): State => ({ ...s, me: me.id, company: c.id, companies: [c], people: [me], docTypes: docTypesFor(c.id), roles: { [c.id]: { finance: me.id, legal: me.id, clerk: me.id, director: me.id, supply: me.id } } })
    if (link.on) {
      // On the server (lib/sync.ts): it keeps what signs the person in, apart from their record, and sends the data back
      const me = { ...person, account: rights } as Person
      const bad = await found(first(blank(), me), rights.login, password, code)
      if (bad) return bad
      set(s => ({ ...s, me: me.id, company: c.id }))
      return state.people.find(x => x.id === me.id) ?? null
    }
    const salt = newSalt()
    const me: Person = { ...person, account: { ...rights, salt, hash: await hashOf(password, salt) } }
    set(s => first(s, me))
    return me
  },
  /**
   * A new ХХК, with its folder in Бичиг хэрэг. I work in it from the start, and hold its contract roles (Үүрэг
   * тохируулах) as its only person. Only whoever sets the system up adds one.
   */
  addCompany(c: Pick<Company, 'name' | 'hue' | 'logo'>) {
    if (!sysadmin()) return null
    const company: Company = { ...c, id: uid('c'), code: companyMark(c.name) }
    set(s => ({ ...s, companies: [...s.companies, company], docTypes: [...s.docTypes, ...docTypesFor(company.id)], people: s.people.map(p => (p.id === s.me ? { ...p, companies: [...p.companies, company.id] } : p)), roles: { ...s.roles, [company.id]: { finance: s.me, legal: s.me, clerk: s.me, director: s.me, supply: s.me } } }))
    return company
  },
  /** Its name, logo and colour, by an admin of the ХХК */
  updateCompany: (id: Id, patch: Pick<Company, 'name' | 'hue' | 'logo'>) => accessOf(state, state.me, id).admin && set(s => ({ ...s, companies: s.companies.map(c => (c.id === id ? { ...c, ...patch } : c)) })),

  addTask({ company = state.company, ...t }: Omit<Task, 'id' | 'company' | 'subtasks' | 'comments' | 'createdAt'> & { company?: Id }) {
    const task: Task = { ...t, id: uid('t'), company, subtasks: [], comments: [], createdAt: new Date().toISOString(), by: state.me }
    if (task.status === 'done') task.doneAt = task.createdAt
    set(s => ({ ...s, tasks: [task, ...s.tasks] }))
    return task
  },
  updateTask: (id: Id, patch: Partial<Task>) => patchTask(id, t => ({ ...t, ...patch })),
  setStatus: (id: Id, status: TaskStatus) =>
    patchTask(id, t => ({ ...t, status, doneAt: status === 'done' ? (t.doneAt ?? new Date().toISOString()) : undefined })),
  /** Moves a task to another column, before the task `before` (or to the end) */
  moveTask(id: Id, status: TaskStatus, before?: Id) {
    if (!worksIn(state.tasks.find(x => x.id === id)?.company ?? '')) return
    set(s => {
      const t = s.tasks.find(x => x.id === id)!
      const moved = { ...t, status, doneAt: status === 'done' ? (t.doneAt ?? new Date().toISOString()) : undefined }
      const rest = s.tasks.filter(x => x.id !== id)
      const i = before ? rest.findIndex(x => x.id === before) : -1
      if (i < 0) rest.push(moved)
      else rest.splice(i, 0, moved)
      return { ...s, tasks: rest }
    })
  },
  removeTask(id: Id) {
    const i = state.tasks.findIndex(t => t.id === id)
    const t = state.tasks[i]
    if (!t || !worksIn(t.company)) return () => {}
    set(s => ({ ...s, tasks: s.tasks.filter(x => x.id !== id) }))
    return () => set(s => ({ ...s, tasks: [...s.tasks.slice(0, i), t, ...s.tasks.slice(i)] }))
  },
  toggleSubtask: (id: Id, sub: Id) =>
    patchTask(id, t => ({ ...t, subtasks: t.subtasks.map(x => (x.id === sub ? { ...x, done: !x.done } : x)) })),
  addSubtask: (id: Id, title: string) =>
    patchTask(id, t => ({ ...t, subtasks: [...t.subtasks, { id: uid('s'), title, done: false }] })),
  addComment: (id: Id, text: string) =>
    patchTask(id, t => ({ ...t, comments: [...t.comments, { id: uid('k'), author: state.me, text, at: new Date().toISOString() }] })),

  addEvent({ company = state.company, ...e }: Omit<CalEvent, 'id' | 'company' | 'by'> & { company?: Id }) {
    const ev = { ...e, id: uid('e'), company, by: state.me }
    set(s => ({ ...s, events: [...s.events, ev] }))
    return ev
  },
  updateEvent: (id: Id, patch: Partial<CalEvent>) =>
    set(s => ({ ...s, events: s.events.map(e => (e.id === id && worksIn(e.company) ? { ...e, ...patch } : e)) })),
  removeEvent(id: Id) {
    const e = state.events.find(x => x.id === id)!
    if (!e || !worksIn(e.company)) return () => {}
    set(s => ({ ...s, events: s.events.filter(x => x.id !== id) }))
    return () => set(s => ({ ...s, events: [...s.events, e] }))
  },

  addProject({ company = state.company, ...p }: Omit<Project, 'id' | 'company' | 'pinned' | 'milestones' | 'members'> & { company?: Id; members?: Id[] }) {
    // Whoever makes it is in it: a project is seen only by its people (lib/access.ts inProject)
    const project: Project = { ...p, id: uid('p'), company, pinned: false, milestones: [], members: [...new Set([...(p.members ?? [p.lead]), state.me])] }
    set(s => ({ ...s, projects: [...s.projects, project] }))
    return project
  },
  updateProject: (id: Id, patch: Partial<Project>) =>
    set(s => ({ ...s, projects: s.projects.map(p => (p.id === id ? { ...p, ...patch } : p)) })),
  togglePin: (id: Id) => set(s => ({ ...s, projects: s.projects.map(p => (p.id === id ? { ...p, pinned: !p.pinned } : p)) })),
  /** A milestone of the project (Үе шат), new or with its name and day changed */
  saveMilestone(project: Id, m: Pick<Milestone, 'name' | 'date'> & { id?: Id }) {
    set(s => ({
      ...s,
      projects: s.projects.map(p => (p.id !== project ? p : {
        ...p,
        milestones: m.id ? p.milestones.map(x => (x.id === m.id ? { ...x, name: m.name, date: m.date } : x)) : [...p.milestones, { id: uid('m'), name: m.name, date: m.date, done: false }],
      })),
    }))
  },
  /** The project's milestones as given: one taken away, or put back by Буцаах */
  setMilestones: (project: Id, milestones: Milestone[]) => set(s => ({ ...s, projects: s.projects.map(p => (p.id === project ? { ...p, milestones } : p)) })),
  toggleMilestone: (id: Id, m: Id) =>
    set(s => ({ ...s, projects: s.projects.map(p => (p.id === id ? { ...p, milestones: p.milestones.map(x => (x.id === m ? { ...x, done: !x.done } : x)) } : p)) })),

  setPresence: (id: Id, presence: Presence) => set(s => ({ ...s, people: s.people.map(p => (p.id === id ? { ...p, presence } : p)) })),
  /**
   * A new user, who signs in with the login and password given: their main ХХК first, with `access` in every one of
   * them; only someone who may give that in each adds them. `hr` is their HR record, which names the user: one that is
   * there already, or the place in the main ХХК a new one starts with; none for someone who is not an employee. With a
   * server the password may be left out: the person comes with the sign-in link (`link`) they set their own with.
   */
  async invite(p: Pick<Person, 'given' | 'family' | 'email'>, login: string, password: string, access: Access, companies = [state.company], hr?: Id | Pick<Employee, 'dept' | 'position'>): Promise<(Person & { link?: string }) | { error: string } | null> {
    if (!companies.every(c => grants(accessOf(state, state.me, c), access)) || !loginFree(login)) return null
    const rights = { login: loginKey(login), active: true, access: Object.fromEntries(companies.map(c => [c, { ...access }])) }
    const person = { ...p, id: uid('u'), role: 'Ажилтан', team: '', companies, presence: 'away' as const, hue: HUES[state.people.length % HUES.length], capacity: 40 }
    const [main] = companies
    // The rest of the record is the person's to fill in once they sign in (saveOwn), and Хүний нөөц's: whom they work
    // under, too. Until that is set, no monthly report is asked of them.
    const hire = typeof hr !== 'object' ? undefined : newEmployee({
      ...hr, user: person.id, family: p.family, given: p.given, regNo: '', phone: rights.login, status: 'active',
      code: nextCode(state.companies.find(c => c.id === main)!.code, state.employees.filter(e => e.company === main)),
      hired: today(), manager: 'none', contract: { kind: 'open', no: '', start: today() },
    }, main)
    const employee = typeof hr === 'string' ? hr : undefined
    if (link.on) {
      // The server makes the person with what signs them in, or says why not (a login taken in a ХХК not seen from here)
      const j = await inviteRemote({ ...person, account: rights } as Person, password, employee, hire)
      if ('error' in j) return j
      const made = state.people.find(x => x.id === person.id)
      return made ? { ...made, link: j.link } : null
    }
    const salt = newSalt()
    const made: Person = { ...person, account: { ...rights, salt, hash: await hashOf(password, salt) } }
    set(s => ({ ...s, people: [...s.people, made], employees: [...s.employees.map(e => (e.id === employee ? { ...e, user: made.id, phone: e.phone || rights.login } : e)), ...(hire ? [hire] : [])] }))
    return made
  },

  // Удирдлага: accounts and rights. Only who gives access in the ХХК changes them there (access.ts grants); whoever sets the system up, anywhere.
  setMe: (me: Id) => set(s => ({ ...s, me })),
  /** When the person signed in last */
  /** Notes the sign-in. True the first time, when the person is to be welcomed (lib/auth.ts). */
  signedIn(who: Id) {
    const first = !state.people.find(p => p.id === who)?.account?.toured
    editAccount(who, { lastLogin: new Date().toISOString(), toured: true })
    return first
  },
  /**
   * The person's rights in these ХХК, all of them given or none. An admin keeps their own Удирдлага right, so the ХХК never loses its last admin, and
   * nobody else changes their own. The system admin's are only a system admin's to change.
   */
  setAccess(who: Id, rights: Record<Id, Access>) {
    const p = state.people.find(p => p.id === who)
    const a = p?.account
    if (!a || (a.sysadmin && !sysadmin())) return false
    for (const [company, access] of Object.entries(rights)) {
      const mine = accessOf(state, state.me, company)
      if (!p.companies.includes(company) || !grants(mine, access) || !grants(mine, a.access[company])) return false
      if (who === state.me && !access.admin && !a.sysadmin) return false
    }
    editAccount(who, { access: { ...a.access, ...rights } })
    return true
  },
  /** One account in several ХХК: a new membership starts as staff; leaving it drops its rights, not its records. */
  setCompanies(who: Id, companies: Id[]) {
    if (!managesCompanies(state, state.me, who, companies)) return false
    set(s => ({ ...s, people: s.people.map(p => p.id !== who ? p : {
      ...p, companies,
      account: { ...p.account!, access: Object.fromEntries(companies.map(c => [c, p.companies.includes(c) ? p.account!.access[c] ?? { ...NO_ACCESS } : { ...NO_ACCESS }])) },
    }) }))
    return true
  },
  /** A new phone number (login) to sign in with, or stops and lets again someone signing in; never oneself */
  setAccount(who: Id, patch: Partial<Pick<Account, 'login' | 'active'>>): string | null {
    if (!manages(who)) return 'Танд энэ хэрэглэгчийг өөрчлөх эрх алга.'
    if (patch.active === false && who === state.me) return 'Өөрийгөө идэвхгүй болгох боломжгүй.'
    if (patch.login !== undefined && !loginFree(patch.login, who)) return PHONE_TAKEN
    editAccount(who, { ...patch, ...(patch.login !== undefined ? { login: loginKey(patch.login) } : {}) })
    return null
  },
  /**
   * Takes the person off the system (Удирдлага → Устгах), or out of one ХХК of theirs while they work in others: out of
   * every list, never signing in again, their number free for someone new; their record stays for what they did. What is
   * on them goes to the people of `to`, one for each ХХК (lib/leaving.ts). Never oneself. Null when done, else why not.
   */
  async removeUser(who: Id, company?: Id, to: Record<Id, Id> = {}): Promise<string | null> {
    if (link.on) return (await leaveRemote(who, company, to))?.error ?? null
    const r = passOn(state, state.me, who, company, to)
    if ('error' in r) return r.error
    set(s => r.passed.reduce<State>((out, { c, id, next }) => {
      const was = out[c] as { id: Id }[] | Record<Id, unknown>
      return { ...out, [c]: Array.isArray(was) ? was.map(x => (x.id === id ? next : x)) : { ...was, [id]: next } }
    }, s))
    return null
  },
  /** What is on the person, in numbers, in each ХХК they would leave so */
  loads: async (who: Id, company?: Id) => (link.on ? loadsRemote(who, company) : loadsOf(state, state.me, who, company)),
  /** Undoes removeUser: the account as it `was` */
  restoreUser(who: Id, was: Account): string | null {
    if (!manages(who)) return 'Танд энэ хэрэглэгчийг өөрчлөх эрх алга.'
    if (was.login && !loginFree(was.login, who)) return PHONE_TAKEN
    editAccount(who, { removed: undefined, active: was.active, login: was.login })
    return null
  },
  /**
   * A new password: the person's own, with the present one (`now`), or one an admin sets for them to change later.
   * False when it may not be set, or the present one is wrong.
   */
  async setPassword(who: Id, password: string, now?: string) {
    if (who !== state.me && !manages(who)) return false
    const a = state.people.find(p => p.id === who)?.account
    if (!a) return false
    if (link.on) return !(await passwordRemote(who, a.login, password, who === state.me ? now ?? '' : undefined))
    if (now !== undefined && (await hashOf(now, a.salt)) !== a.hash) return false
    const salt = newSalt()
    const hash = await hashOf(password, salt)
    editAccount(who, { salt, hash })
    return true
  },

  // Each person reads only their own notices
  markRead: (...ids: Id[]) => set(s => ({ ...s, notices: s.notices.map(n => (ids.includes(n.id) && n.to === s.me ? { ...n, read: true } : n)) })),
  markAllRead: () => set(s => ({ ...s, notices: s.notices.map(n => (n.to === s.me && !n.read ? { ...n, read: true } : n)) })),

  setSettings: (patch: Partial<Settings>) => set(s => ({ ...s, settings: { ...s.settings, ...patch } })),
  setProfile: (patch: Partial<Pick<Person, 'given' | 'family' | 'email' | 'role' | 'avatar'>>) =>
    set(s => {
      // The HR records of this user keep the same name and e-mail
      const { given, family, email } = patch
      const hr = Object.fromEntries(Object.entries({ given, family, email }).filter(([, v]) => v !== undefined))
      return {
        ...s,
        people: s.people.map(p => (p.id === s.me ? { ...p, ...patch } : p)),
        employees: Object.keys(hr).length ? s.employees.map(e => (e.user === s.me ? { ...e, ...hr } : e)) : s.employees,
      }
    }),
  /** What someone fills in about themself, on each HR record of theirs; or why it cannot be kept (lib/hr.ts, ownWrong) */
  async saveOwn(data: OwnData): Promise<{ error: string; field?: string } | null> {
    if (link.on) return ownRemote(data)
    const wrong = ownWrong(state, state.me, data)
    if (wrong) return wrong
    const mine = ownRecords(state, state.me)
    set(s => ({ ...s, employees: s.employees.map(e => (mine.includes(e) ? { ...e, ...ownPatch(data) } : e)) }))
    return null
  },
  logFocus: (minutes: number) => set(s => ({ ...s, focusLog: [...s.focusLog, { at: new Date().toISOString(), minutes, who: s.me }] })),

  // Human resources
  /**
   * A new employee of a ХХК whose HR records the person keeps (screens/hr/EmployeeForm.tsx). For someone who signs in
   * already (`user`), the name and e-mail also change on their account.
   */
  addEmployee(e: Omit<Employee, 'id' | 'company' | 'moves' | 'files' | 'hue'>, company: Id) {
    if (!mayEditHr({ company })) return null
    const emp = newEmployee(e, company)
    const { given, family, email } = emp
    set(s => ({ ...s, employees: [...s.employees, emp], people: s.people.map(p => (p.id === emp.user ? { ...p, given, family, email: email ?? p.email } : p)) }))
    return emp
  },
  /**
   * Saves an employee. For an ERP user, the name and e-mail also change on their account and their other HR records.
   * Ажлын түүх, which the HR overview counts from, keeps up: the hire line moves with the hire date, and a new status
   * writes its line, dated the day it is saved.
   */
  updateEmployee: (id: Id, patch: Partial<Employee>) =>
    mayEditHr(employee(id)) &&
    set(s => {
      const user = 'user' in patch ? patch.user : s.employees.find(e => e.id === id)?.user
      const same = user ? { given: patch.given, family: patch.family, email: patch.email } : {}
      const keep = Object.fromEntries(Object.entries(same).filter(([, v]) => v !== undefined))
      const history = (e: Employee): Pick<Employee, 'moves' | 'dayStart'> => {
        const { hired, status } = patch
        const day = today()
        let moves = hired && hired !== e.hired ? e.moves.map(m => (m.kind === 'hired' ? { ...m, date: hired } : m)).sort((a, b) => b.date.localeCompare(a.date)) : e.moves
        if (!status || status === e.status) return { moves }
        // Left, on leave and on childcare leave have a line of the same name; coming back from them is 'back'
        const away = (st: string) => (['left', 'leave', 'childcare'] as const).find(k => k === st)
        const line = (from: Employee['status'], to: Employee['status']) => (from === to ? undefined : away(to) ?? (from === 'probation' ? 'confirmed' : away(from) && 'back'))
        // Changed again the same day: the earlier change was a slip, so its line goes and the change counts from the status the day began with
        const began = e.dayStart?.date === day ? e.dayStart.status : e.status
        const slip = moves.findIndex(m => m.date === day && m.kind === line(began, e.status))
        if (slip >= 0) moves = moves.filter((_, i) => i !== slip)
        const kind = line(began, status)
        return { moves: kind ? [{ id: uid('m'), date: day, kind }, ...moves] : moves, dayStart: { date: day, status: began } }
      }
      return {
        ...s,
        employees: s.employees.map(e => (e.id === id ? { ...e, ...patch, ...history(e) } : user && e.user === user ? { ...e, ...keep } : e)),
        people: user ? s.people.map(p => (p.id === user ? { ...p, ...keep } : p)) : s.people,
      }
    }),
  /** Adds or replaces one document of the personal file */
  setFile: (id: Id, item: FileItem) =>
    mayEditHr(employee(id)) &&
    set(s => ({ ...s, employees: s.employees.map(e => (e.id === id ? { ...e, files: [...e.files.filter(f => f.type !== item.type), item] } : e)) })),
  removeFile(id: Id, type: Id) {
    if (!mayEditHr(employee(id))) return () => {}
    const item = employee(id)?.files.find(f => f.type === type)
    set(s => ({ ...s, employees: s.employees.map(e => (e.id === id ? { ...e, files: e.files.filter(f => f.type !== type) } : e)) }))
    return () => item && actions.setFile(id, item)
  },
  addDept(d: Pick<Department, 'name' | 'code' | 'company'>) {
    if (!mayEditHr(d)) return null
    const made: Department = { ...d, id: uid('d') }
    set(s => ({ ...s, departments: [...s.departments, made] }))
    return made
  },
  updateDept: (id: Id, patch: Partial<Department>) =>
    mayEditHr(dept(id)) &&
    set(s => ({ ...s, departments: s.departments.map(d => (d.id === id ? { ...d, ...patch } : d)) })),
  /** Removes an empty department with its positions; returns undo */
  removeDept(id: Id) {
    // Kept while any record names it or one of its positions, a former employee's too
    if (!mayEditHr(dept(id)) || state.employees.some(e => e.dept === id || position(e.position)?.dept === id)) return () => {}
    const before = { departments: state.departments, positions: state.positions }
    set(s => ({ ...s, departments: s.departments.filter(d => d.id !== id), positions: s.positions.filter(p => p.dept !== id) }))
    return () => set(s => ({ ...s, ...before }))
  },
  /** Into the department's ХХК */
  addPosition(p: Pick<Position, 'dept' | 'name' | 'quota'>) {
    const d = dept(p.dept)
    if (!d || !mayEditHr(d)) return null
    const pos: Position = { ...p, id: uid('o'), company: d.company }
    set(s => ({ ...s, positions: [...s.positions, pos] }))
    return pos
  },
  /** Saves a position. Moved to another department, the people who hold it or held it move with it. */
  updatePosition: (id: Id, patch: Partial<Position>) =>
    mayEditHr(position(id)) &&
    set(s => ({
      ...s,
      positions: s.positions.map(p => (p.id === id ? { ...p, ...patch } : p)),
      employees: s.employees.map(e => (e.position === id && patch.dept ? { ...e, dept: patch.dept } : e)),
    })),
  removePosition(id: Id) {
    // Kept while any record names it, a former employee's too
    if (!mayEditHr(position(id)) || state.employees.some(e => e.position === id)) return () => {}
    const before = state.positions
    set(s => ({ ...s, positions: s.positions.filter(p => p.id !== id) }))
    return () => set(s => ({ ...s, positions: before }))
  },

  // Ноорог
  addDraft(name: string, cards: DraftCard[] = [], company = state.company) {
    const d: Draft = { id: uid('b'), company, owner: state.me, name, cards, view: { x: 40, y: 40, z: 1 }, updated: new Date().toISOString() }
    set(s => ({ ...s, drafts: [d, ...s.drafts] }))
    return d
  },
  /** Saves a board. Looking around (the view) does not count as a change. */
  updateDraft: (id: Id, patch: Partial<Pick<Draft, 'name' | 'cards' | 'view'>>) =>
    set(s => ({ ...s, drafts: s.drafts.map(d => (d.id === id ? { ...d, ...patch, updated: patch.name !== undefined || patch.cards ? new Date().toISOString() : d.updated } : d)) })),
  removeDraft(id: Id) {
    const i = state.drafts.findIndex(d => d.id === id)
    const d = state.drafts[i]
    set(s => ({ ...s, drafts: s.drafts.filter(x => x.id !== id) }))
    return () => set(s => ({ ...s, drafts: [...s.drafts.slice(0, i), d, ...s.drafts.slice(i)] }))
  },

  // Чат
  /** My chat with this person, made the first time */
  directChat(person: Id) {
    const found = state.chats.find(c => c.kind === 'direct' && c.members.includes(person) && c.members.includes(state.me))
    if (found) return found
    const at = new Date().toISOString()
    const chat: Chat = { id: uid('ch'), kind: 'direct', members: [state.me, person], by: state.me, created: at, read: { [state.me]: at } }
    set(s => ({ ...s, chats: [...s.chats, chat] }))
    return chat
  },
  addGroup(g: Pick<Chat, 'name' | 'hue' | 'icon' | 'members'>) {
    const at = new Date().toISOString()
    const chat: Chat = { ...g, id: uid('ch'), kind: 'group', by: state.me, created: at, read: { [state.me]: at } }
    set(s => ({ ...s, chats: [...s.chats, chat] }))
    return chat
  },
  updateChat: (id: Id, patch: Pick<Chat, 'name' | 'icon' | 'members'>) => set(s => ({ ...s, chats: s.chats.map(c => (c.id === id ? { ...c, ...patch } : c)) })),
  /** Sending also marks the chat read up to now. With the example data only, the people who are on (Идэвхтэй) read it 3 seconds later. */
  sendMessage(chat: Id, m: Pick<Message, 'text' | 'refs' | 'files'>) {
    const at = new Date().toISOString()
    const msg: Message = { ...m, id: uid('cm'), chat, by: state.me, at }
    set(s => ({ ...s, messages: [...s.messages, msg], chats: s.chats.map(c => (c.id === chat ? { ...c, read: { ...c.read, [s.me]: at } } : c)) }))
    const on = state.chats.find(c => c.id === chat)?.members.filter(id => id !== state.me && state.people.find(p => p.id === id)?.presence === 'online') ?? []
    if (DEMO && on.length) setTimeout(() => on.forEach(id => actions.readChat(chat, id)), 3000)
    return msg
  },
  /** With it, the notices that the person was named in it */
  readChat: (chat: Id, who = state.me) => set(s => {
    const named = (n: Notice) => !n.read && n.to === who && n.about?.what === 'chat' && n.about.id === chat
    return {
      ...s,
      chats: s.chats.map(c => (c.id === chat ? { ...c, read: { ...c.read, [who]: new Date().toISOString() } } : c)),
      notices: s.notices.some(named) ? s.notices.map(n => (named(n) ? { ...n, read: true } : n)) : s.notices,
    }
  }),
  /** My reaction to a message; the same emoji again takes it off */
  react: (id: Id, emoji: string) => set(s => ({
    ...s,
    messages: s.messages.map(m => {
      if (m.id !== id) return m
      const { [s.me]: mine, ...rest } = m.reactions ?? {}
      return { ...m, reactions: mine === emoji ? rest : { ...rest, [s.me]: emoji } }
    }),
  })),
  /** Takes my message back from everyone. Returns it as it was, for undo. */
  recallMessage(id: Id) {
    const was = state.messages.find(m => m.id === id && m.by === state.me)
    if (was) set(s => ({ ...s, messages: s.messages.map(m => (m.id === id ? { ...m, text: '', refs: [], files: [], reactions: undefined, recalled: true } : m)) }))
    return was
  },
  restoreMessage: (was: Message) => set(s => ({ ...s, messages: s.messages.map(m => (m.id === was.id ? was : m)) })),

  // Гэрээ. Who may do a step is checked here, as a server would: a hidden button is not enough (the user's HR system does
  // the same). `who` is the person acting, which the demo lets one change.
  /** Starts a contract from its kind's text; whoever starts it writes it (Хариуцсан ажилтан) */
  addContract(c: Pick<Contract, 'company' | 'title' | 'party' | 'kind' | 'amount'>, who: Id) {
    const at = new Date().toISOString()
    const clauses = clausesFor(c.kind, c.party, c.amount)
    const contract: Contract = {
      ...c, id: uid('ct'), owner: who, stage: 'draft', agreed: [], asked: [], clauses,
      versions: [{ id: uid('cv'), by: who, at, clauses }], events: [{ id: uid('ce'), by: who, at, kind: 'start' }], created: at, updated: at,
    }
    set(s => ({ ...s, contracts: [contract, ...s.contracts] }))
    return contract
  },
  /** The text as it is typed. One person's edits stay one version until the next step of the process. */
  editContract(id: Id, who: Id, clauses: Clause[]) {
    patchContract(id, (c, s) => {
      if (!canEdit(c, rolesOf(s, c.company), who)) return c
      const at = new Date().toISOString()
      const last = c.versions.at(-1)
      const step = c.events.filter(e => e.kind !== 'note' && e.kind !== 'opinion' && e.kind !== 'ask' && e.kind !== 'word').at(-1)
      const same = last && last.by === who && (!step || step.at < last.at)
      return { ...c, clauses, updated: at, versions: same ? [...c.versions.slice(0, -1), { ...last, at, clauses }] : [...c.versions, { id: uid('cv'), by: who, at, clauses }] }
    })
  },
  /**
   * A step of the process; true when it was allowed. Sending and approving go back to where the contract was sent back
   * from, if it was, else to the next stage. Sending back goes to the writer (the director may choose the office) and
   * remembers where from, so that those who already agreed are not asked again.
   */
  contractStep(id: Id, who: Id, step: 'send' | 'approve' | 'return' | 'deliver' | 'cancel', o: { text?: string; to?: ContractStage } = {}) {
    let done = false
    patchContract(id, (c, s) => {
      const roles = rolesOf(s, c.company)
      const may = deciders(c, roles).includes(who)
      const at = new Date().toISOString()
      const ev = (e: Omit<ContractEvent, 'id' | 'by' | 'at'>): ContractEvent => ({ id: uid('ce'), by: who, at, ...e })
      const to = (stage: ContractStage, events: ContractEvent[], more: Partial<Contract> = {}) => {
        done = true
        return { ...c, stage, ...more, events: [...c.events, ...events], updated: at }
      }
      if (step === 'send' && c.stage === 'draft' && may) {
        const next = c.resume ?? 'review'
        return to(next, [ev({ kind: 'send', to: next })], { resume: undefined })
      }
      if (step === 'approve' && may && c.stage === 'review') {
        // Finance and the lawyer agree each on their own; the contract moves on once both have
        const mine = reviewsOf(c, roles, who)
        const agreed = [...c.agreed, ...mine]
        return to(REVIEW.every(r => agreed.includes(r)) ? STAGE.review.next! : 'review', mine.map(role => ev({ kind: 'approve', role, text: o.text })), { agreed })
      }
      if (step === 'approve' && may && (c.stage === 'clerk' || c.stage === 'director')) {
        const role: ProcessRole = c.stage
        return to(c.resume ?? STAGE[c.stage].next!, [ev({ kind: 'approve', role, text: o.text })], { resume: undefined })
      }
      if (step === 'return' && may && (c.stage === 'review' || c.stage === 'clerk' || c.stage === 'director')) {
        const back = c.stage === 'director' && o.to === 'clerk' ? 'clerk' : 'draft'
        return to(back, [ev({ kind: 'return', to: back, text: o.text })], { resume: c.stage })
      }
      if (step === 'deliver' && may && c.stage === 'deliver') return to('done', [ev({ kind: 'deliver' })])
      if (step === 'cancel' && c.stage === 'draft' && c.owner === who) return to('canceled', [ev({ kind: 'cancel', text: o.text })])
      return c
    })
    return done
  },
  /**
   * The office numbers the approved contract; the number must be new in its company, among its contracts and the paper
   * contracts filed from scans. Returns what is wrong, or null.
   */
  registerContract(id: Id, who: Id, r: { number: string; date: string; scan?: BoardFile }) {
    const c = state.contracts.find(x => x.id === id)
    if (!c || c.stage !== 'register' || rolesOf(state, c.company).clerk !== who) return 'Танд энэ алхмыг хийх эрх алга.'
    const number = r.number.trim()
    if (state.contracts.some(x => x.company === c.company && x.id !== id && x.number === number) || state.docs.some(d => d.company === c.company && d.kind === 'contract' && d.paper?.number === number)) {
      return 'Энэ дугаарыг өөр гэрээнд олгосон байна. Өөр дугаар бичнэ үү.'
    }
    const at = new Date().toISOString()
    patchContract(id, x => ({ ...x, number, regDate: r.date, scan: r.scan ?? x.scan, stage: 'deliver', events: [...x.events, { id: uid('ce'), by: who, at, kind: 'register', text: number }], updated: at }))
    return null
  },
  /** While drafting, the writer asks colleagues what they think */
  askOpinion(id: Id, who: Id, people: Id[], text: string) {
    patchContract(id, c => {
      if (c.stage !== 'draft' || c.owner !== who || !people.length) return c
      const at = new Date().toISOString()
      return { ...c, asked: [...c.asked.filter(a => !people.includes(a.to)), ...people.map(to => ({ to }))], events: [...c.events, { id: uid('ce'), by: who, at, kind: 'ask', people, text: text || undefined }], updated: at }
    })
  },
  /** Notes a saved Word file (put in the file store first) of someone who may edit the text now; one history line per person */
  saveContractWord(id: Id, who: Id, file: Id) {
    patchContract(id, (c, s) => {
      if (!canEdit(c, rolesOf(s, c.company), who)) return c
      const at = new Date().toISOString()
      const last = c.events.at(-1)
      const events = last?.kind === 'word' && last.by === who ? [...c.events.slice(0, -1), { ...last, at }] : [...c.events, { id: uid('ce'), by: who, at, kind: 'word' as const }]
      return { ...c, word: { file, by: who, at }, events, updated: at }
    })
  },
  /** Anyone may write a note; from someone who was asked, it is their opinion */
  contractNote(id: Id, who: Id, text: string) {
    patchContract(id, c => {
      const at = new Date().toISOString()
      const opinion = c.asked.some(a => a.to === who && !a.done)
      return { ...c, asked: c.asked.map(a => (a.to === who ? { ...a, done: true } : a)), events: [...c.events, { id: uid('ce'), by: who, at, kind: opinion ? 'opinion' : 'note', text }], updated: at }
    })
  },
  /** Only one's own note or opinion comes off; the steps of the process stay */
  dropContractNote: (id: Id, who: Id, event: Id) =>
    patchContract(id, c => ({ ...c, events: c.events.filter(e => !(e.id === event && e.by === who && (e.kind === 'note' || e.kind === 'opinion'))) })),
  /** A company's people for the process, set by its admin */
  setRoles: (company: Id, roles: Record<ProcessRole, Id>) => accessOf(state, state.me, company).admin && set(s => ({ ...s, roles: { ...s.roles, [company]: roles } })),

  // Сарын тайлан
  /** Saves what a person writes in their report while it is theirs to write (a draft, or one sent back); the first save makes it */
  saveReport(company: Id, person: Id, month: string, text: Pick<MonthReport, 'done' | 'issues' | 'plan'>) {
    set(s => {
      const r = findReport(s, company, person, month)
      const updated = new Date().toISOString()
      if (!r) return { ...s, reports: [{ id: uid('mr'), company, person, month, ...text, status: 'draft', updated }, ...s.reports] }
      if (r.status !== 'draft' && r.status !== 'returned') return s
      return { ...s, reports: s.reports.map(x => (x.id === r.id ? { ...x, ...text, updated } : x)) }
    })
  },
  /** The writer sends their report to their manager; false when it cannot go */
  sendReport(company: Id, person: Id, month: string, who: Id) {
    const r = findReport(state, company, person, month)
    const manager = managerOf(state, company, person)
    if (who !== person || !r || !manager || (r.status !== 'draft' && r.status !== 'returned')) return false
    const at = new Date().toISOString()
    // Sent again after it came back, it keeps the day it was first sent: being late goes by that
    set(s => ({ ...s, reports: s.reports.map(x => (x.id === r.id ? { ...x, status: 'sent', manager, sent: r.sent ?? at, updated: at } : x)) }))
    return true
  },
  /**
   * The manager scores a sent report, or changes the score: points 1–5 for each criterion. A report keeps the criteria it
   * was first scored on. With `tasks`, each plan line that is not one yet becomes the writer's task, given by the
   * manager and due at the end of next month.
   */
  scoreReport(id: Id, who: Id, points: Record<Id, number>, comment: string, tasks: boolean) {
    const r = state.reports.find(x => x.id === id)
    if (!r || !mayScore(state, r, who) || (r.status !== 'sent' && r.status !== 'scored')) return false
    const scores = (r.scores ?? kpiOf(state, r.company).criteria).map(c => ({ ...c, points: points[c.id] }))
    if (scores.some(c => !(c.points >= 1 && c.points <= 5))) return false
    const at = new Date().toISOString()
    const open = tasks ? untasked(state, r) : []
    const plan = r.plan.map(l => (open.includes(l) ? { ...l, task: uid('t') } : l))
    const made: Task[] = plan.filter((l, i) => l !== r.plan[i]).map(l => ({
      id: l.task!, company: r.company, title: l.text.trim(), status: 'todo', prio: 'medium', assignees: [r.person],
      due: dueOf(nextMonth(r.month)), estimate: 4, subtasks: [], comments: [], createdAt: at, by: who,
    }))
    const scored: MonthReport = { ...r, manager: who, plan, status: 'scored', scores, band: bandOf(kpiOf(state, r.company).bands, total(scores)), comment: comment || undefined, scored: at, updated: at }
    set(s => ({ ...s, tasks: [...made, ...s.tasks], reports: s.reports.map(x => (x.id === id ? scored : x)) }))
    return true
  },
  /** The manager sends a report back to its writer with the reason */
  returnReport(id: Id, who: Id, reason: string) {
    const r = state.reports.find(x => x.id === id)
    if (!r || !mayScore(state, r, who) || r.status !== 'sent' || !reason) return false
    const at = new Date().toISOString()
    set(s => ({ ...s, reports: s.reports.map(x => (x.id === id ? { ...x, manager: who, status: 'returned', reason, updated: at } : x)) }))
    return true
  },
  /** Whoever reads every report of the ХХК sets its criteria and bonus grades */
  setKpi: (company: Id, rules: KpiRules, who: Id) => seesAll(state, company, who) && set(s => ({ ...s, kpi: { ...s.kpi, [company]: rules } })),

  // Скан оруулах: the office's, like the rest of Бичиг хэрэг's keeping
  /** New scans go last: AI reads them in the order they came, like the paper stack */
  addScans: (items: ScanItem[]) => items.every(x => keepsDocs(x.to.company)) && set(s => ({ ...s, scans: [...s.scans, ...items] })),
  /** A stack's place in the inbox goes to the papers cut from it */
  replaceScan: (id: Id, items: ScanItem[]) => set(s => ({ ...s, scans: s.scans.flatMap(x => (x.id === id ? items : [x])) })),
  setScan: (id: Id, patch: Partial<ScanItem>) => set(s => ({ ...s, scans: s.scans.map(x => (x.id === id ? { ...x, ...patch } : x)) })),
  /** Which Timely company a ХХК's attendance comes from; null goes back to finding it by name */
  linkTimely: (company: Id, id: number | null) =>
    accessOf(state, state.me, company).admin &&
    set(s => {
      const timely = { ...s.timely }
      if (id === null) delete timely[company]
      else timely[company] = id
      return { ...s, timely }
    }),
  addAiCost: (usd: number) => set(s => ({ ...s, aiSpent: s.aiSpent + usd })),
  /** Takes a scan out of the inbox; returns undo */
  dropScan(id: Id) {
    const i = state.scans.findIndex(x => x.id === id)
    const it = state.scans[i]
    if (!it || !keepsDocs(it.to.company)) return () => {}
    set(s => ({ ...s, scans: s.scans.filter(x => x.id !== id) }))
    return () => set(s => ({ ...s, scans: [...s.scans.slice(0, i), it, ...s.scans.slice(i)] }))
  },
  /**
   * Files a scan into its ХХК's folder, in the category of its kind; returns the document and undo. A paper may be about
   * one person, so only the office and those who see every document see it until the office shares it (Мэдээлэл засах).
   * Its 'ds' id tells load() it was filed so.
   */
  fileScan(id: Id, who: Id) {
    const i = state.scans.findIndex(x => x.id === id)
    const it = state.scans[i]
    if (!it || !keepsDocs(it.to.company)) return null
    const f = it.to
    const amount = Number(f.amount.replace(/[\s,]/g, ''))
    const doc: Doc = {
      id: uid('ds'), company: f.company, name: f.title.trim(), kind: f.kind, file: it.file, to: [], by: who, added: new Date().toISOString(),
      paper: { number: f.number.trim() || undefined, date: f.date || undefined, party: f.party.trim() || undefined, amount: amount > 0 ? amount : undefined },
    }
    set(s => ({ ...s, docs: [doc, ...s.docs], scans: s.scans.filter(x => x.id !== id) }))
    return { doc, undo: () => set(s => ({ ...s, docs: s.docs.filter(d => d.id !== doc.id), scans: [...s.scans.slice(0, i), it, ...s.scans.slice(i)] })) }
  },

  // Бичиг хэрэг
  /** Into a company's folder: by the office, or Гэрээ's clerk filing a contract */
  addDoc(d: Pick<Doc, 'company' | 'name' | 'kind' | 'file' | 'to'>) {
    if (!keepsDocs(d.company) && rolesOf(state, d.company)?.clerk !== state.me) return null
    const doc: Doc = { ...d, id: uid('dc'), by: state.me, added: new Date().toISOString() }
    set(s => ({ ...s, docs: [doc, ...s.docs] }))
    return doc
  },
  updateDoc: (id: Id, patch: Partial<Doc>) => keepsDocs(state.docs.find(d => d.id === id)?.company ?? '') && set(s => ({ ...s, docs: s.docs.map(d => (d.id === id ? { ...d, ...patch } : d)) })),
  addRequest(r: Pick<DocRequest, 'company' | 'what' | 'purpose' | 'where' | 'paper' | 'copies' | 'need' | 'note'>) {
    const at = new Date().toISOString()
    const req: DocRequest = { ...r, id: uid('rq'), by: state.me, status: 'sent', steps: [{ status: 'sent', at, by: state.me }] }
    set(s => ({ ...s, requests: [req, ...s.requests] }))
    return req
  },
  /** Moves a request to its next step; `doc` is the file sent back */
  stepRequest: (id: Id, status: ReqStatus, more: { note?: string; doc?: Id } = {}) =>
    keepsDocs(state.requests.find(r => r.id === id)?.company ?? '') && set(s => ({
      ...s,
      requests: s.requests.map(r => (r.id === id
        ? { ...r, status, doc: more.doc ?? r.doc, steps: [...r.steps, { status, at: new Date().toISOString(), by: s.me, note: more.note }] }
        : r)),
    })),

  // Хүсэлт: ээлжийн амралт, илүү цаг, шинэ ажилтан авах (lib/hrRequests.ts). `who` acts: me, or whoever an admin tries
  // the steps as, as in Гэрээ.
  /** A new request in the ХХК, or one sent back, fixed and sent again: from the first step either way */
  sendHrRequest(d: HrRequestDraft, who: Id, into: Id, id?: Id): HrRequest | null {
    const old = id ? state.hrRequests.find(r => r.id === id) : undefined
    if (id && (!old || old.by !== who || old.status !== 'returned' || old.kind !== d.kind)) return null
    const company = old?.company ?? into
    const manager = STEPS[d.kind].includes('manager') ? managerOf(state, company, who) : undefined
    const at = new Date().toISOString()
    const r = { ...old, ...d, id: old?.id ?? uid('hq'), company, by: who, status: 'open', step: firstStep(d.kind, manager), manager, history: [...(old?.history ?? []), { what: 'sent', by: who, at }] } as HrRequest
    set(s => ({ ...s, hrRequests: old ? s.hrRequests.map(x => (x.id === r.id ? r : x)) : [r, ...s.hrRequests] }))
    return r
  },
  /**
   * The person at the step agrees, and it goes on to the next step or is done. A leave signed by the director becomes its
   * order in Бичиг хэрэг and a line in the employee's history; finance closes an overtime with how it is paid; the supply
   * officer closes a purchase, with what was paid when they write it.
   */
  approveHrRequest(id: Id, who: Id, more: { note?: string; pay?: 'pay' | 'rest'; minutes?: number; paid?: number } = {}) {
    const r = state.hrRequests.find(x => x.id === id)
    if (!r || !mayAct(state, r, who)) return false
    const step = stepOf(r)
    const decides = r.kind === 'overtime' && step === 'finance'
    if (decides && (!more.pay || !(Number.isInteger(more.minutes) && more.minutes! > 0))) return false
    const at = new Date().toISOString()
    const last = r.step === STEPS[r.kind].length - 1
    let next = { ...r, manager: step === 'manager' ? who : r.manager, step: last ? r.step : r.step + 1, status: last ? 'done' : 'open', history: [...r.history, { what: 'approved', by: who, at, step, note: more.note || undefined }] } as HrRequest
    if (decides) next = { ...next, pay: more.pay, minutes: more.minutes } as HrRequest
    if (next.kind === 'purchase' && step === 'supply' && more.paid !== undefined && Number.isFinite(more.paid) && more.paid >= 0) next = { ...next, paid: more.paid }
    let doc: Doc | undefined
    if (next.kind === 'leave' && step === 'director') {
      doc = { id: uid('dc'), company: r.company, name: ORDER_NAME, kind: 'order', text: orderLines(state, next), to: [r.by], by: who, added: at }
      next = { ...next, order: doc.id }
    }
    const e = doc && empOf(state, r.company, r.by)
    // Not on a record whose history the server kept back from whoever signs (types.ts Employee.card): it would write over it
    const line = e && !e.card && next.kind === 'leave' ? leaveMove(next, uid('mv'), doc!.id) : undefined
    set(s => ({
      ...s,
      hrRequests: s.hrRequests.map(x => (x.id === id ? next : x)),
      docs: doc ? [doc, ...s.docs] : s.docs,
      employees: line ? s.employees.map(x => (x.id === e!.id ? { ...x, moves: withMove(x.moves, line) } : x)) : s.employees,
    }))
    return true
  },
  /** The person at the step sends it back to the asker with the reason */
  returnHrRequest(id: Id, who: Id, reason: string) {
    const r = state.hrRequests.find(x => x.id === id)
    if (!r || !mayReturn(state, r, who) || !reason.trim()) return false
    const at = new Date().toISOString()
    set(s => ({ ...s, hrRequests: s.hrRequests.map(x => (x.id === id ? { ...x, manager: stepOf(x) === 'manager' ? who : x.manager, status: 'returned', history: [...x.history, { what: 'returned', by: who, at, step: stepOf(x), note: reason.trim() }] } : x)) }))
    return true
  },
  /** The asker calls it off */
  cancelHrRequest(id: Id, who: Id) {
    const r = state.hrRequests.find(x => x.id === id)
    if (!r || !mayCancel(r, who)) return false
    const at = new Date().toISOString()
    set(s => ({ ...s, hrRequests: s.hrRequests.map(x => (x.id === id ? { ...x, status: 'canceled', history: [...x.history, { what: 'canceled', by: who, at }] } : x)) }))
    return true
  },

  // Сургалт
  /** By whoever keeps the ХХК's records or runs it */
  addLesson(l: Pick<Lesson, 'company' | 'title' | 'topic' | 'text' | 'files'>) {
    if (!teaches(state, state.me, l.company)) return null
    const lesson: Lesson = { ...l, id: uid('ls'), by: state.me, added: new Date().toISOString() }
    set(s => ({ ...s, lessons: [lesson, ...s.lessons] }))
    return lesson
  },
  updateLesson: (id: Id, patch: Pick<Lesson, 'title' | 'topic' | 'text' | 'files'>) =>
    teaches(state, state.me, state.lessons.find(l => l.id === id)?.company ?? '') &&
    set(s => ({ ...s, lessons: s.lessons.map(l => (l.id === id ? { ...l, ...patch, updated: new Date().toISOString() } : l)) })),
  /** Returns a function that puts it back where it was; its files stay in the file store */
  removeLesson(id: Id) {
    const i = state.lessons.findIndex(l => l.id === id)
    const was = state.lessons[i]
    if (!was || !teaches(state, state.me, was.company)) return undefined
    set(s => ({ ...s, lessons: s.lessons.filter(l => l.id !== id) }))
    return () => set(s => ({ ...s, lessons: [...s.lessons.slice(0, i), was, ...s.lessons.slice(i)] }))
  },
  /** The signed-in person went through a guided tour to its end */
  tourDone: (tour: string) =>
    set(s => (s.toursDone[s.me]?.includes(tour) ? s : { ...s, toursDone: { ...s.toursDone, [s.me]: [...(s.toursDone[s.me] ?? []), tour] } })),

  /** Puts back fresh demo data, for the same person, and returns a function that undoes it */
  reset() {
    const before = state
    set(() => asMe({ ...seed(), settings: state.settings }), true)
    return () => set(() => before, true)
  },
}
