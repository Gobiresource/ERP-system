// Who may read and change what, asked on the server: the same rules the screens follow (src/lib/access.ts and each
// part's own rules), where nobody can step around them. A browser is sent only what its person may see, and a change it
// sends is taken only if its person may make it.
//
// Reading follows the screens exactly. Changing is checked by who may touch a record at all (its ХХК, its owner, its
// part in a process); the finer order of a process's steps is still the browser's to keep (docs/decisions.md, 2026-11-15).
import type { CalEvent, Chat, Contract, Doc, DocRequest, Draft, Employee, HrRequest, Id, Message, MonthReport, Person, Project, ScanItem, State, Task } from '../src/lib/types.ts'
import { PHONE_FORMAT, accessOf, changesEvent, changesTask, docView, grants, inProject, managesAccount, managesCompanies, seer, seesTask, teamOf } from '../src/lib/access.ts'
import { rolesOf } from '../src/lib/contracts.ts'
import { OWN_DATA } from '../src/lib/hr.ts'
import { actorsOf, involves } from '../src/lib/hrRequests.ts'
import { managerOf, seesAll } from '../src/lib/reports.ts'
import { teaches } from '../src/lib/training.ts'
import { diff, type Op } from '../src/lib/patch.ts'
import type { Table } from '../src/lib/tables.ts'

/**
 * What the rules read: who works where with which rights, who reports to whom, who holds which role, who is in which
 * chat and which project
 */
export const ORG = ['people', 'companies', 'roles', 'employees', 'departments', 'chats', 'timely', 'projects'] as const
export type Org = Pick<State, (typeof ORG)[number]>

/** A person asking, and what is already known about them */
export interface Ctx {
  me: Id
  /** The organisation as a state the app's own rules read, with this person as `me` */
  s: State
  /** Whoever set the system up: every right in every ХХК */
  sys: boolean
  /** The ХХК the person works in */
  mine: Set<Id>
  /** The chats the person is in */
  chats: Set<Id>
  /** A record of the organisation, already read */
  rec<T>(c: (typeof ORG)[number], id: Id): T | undefined
  sees: Map<Id, (e: Employee) => boolean>
}

export function ctxOf(org: Org, me: Id, rec: Ctx['rec']): Ctx | null {
  const p = org.people.find(x => x.id === me)
  if (!p?.account?.active) return null
  return {
    me, rec, sys: !!p.account.sysadmin, mine: new Set(p.companies), sees: new Map(),
    s: { ...org, me } as unknown as State,
    chats: new Set(org.chats.filter(c => c.members.includes(me)).map(c => c.id)),
  }
}

const member = (x: Ctx, company: Id) => x.sys || x.mine.has(company)
const rights = (x: Ctx, company: Id) => accessOf(x.s, x.me, company)
/** Whether Хүний нөөц's reach lets the person see an employee's record whole */
function whole(x: Ctx, e: Employee) {
  let f = x.sees.get(e.company)
  if (!f) x.sees.set(e.company, (f = seer(x.s, x.me, e.company, rights(x, e.company).hr)))
  return f(e)
}

/**
 * An employee as everyone of the ХХК gets them: their place in the structure, which monthly reports, requests and
 * Шууд удирдлага go by. The registration number, phone, address, contract, history and personal file stay with those
 * Хүний нөөц's rights reach. `card` tells the browser the rest was kept back.
 */
export const card = (e: Employee): Employee => ({
  id: e.id, company: e.company, user: e.user, code: e.code, family: e.family, given: e.given, dept: e.dept, position: e.position, hired: e.hired, status: e.status,
  hue: e.hue, manager: e.manager, regNo: '', phone: '', contract: { kind: 'open', no: '', start: '' }, moves: [], files: [], card: true,
})

/** What the rules read without opening a record: its ХХК, and whose it is or which chat's */
export function cols(c: Table, id: Id, r: unknown): { co: string; k: string } {
  const x = r as { company?: Id; to?: unknown; who?: Id; owner?: Id; chat?: Id; by?: Id }
  const co = c === 'companies' || c === 'roles' || c === 'kpi' || c === 'timely' ? id : c === 'scans' ? ((x.to as ScanItem['to'] | undefined)?.company ?? '') : (x.company ?? '')
  const k = c === 'notices' ? x.to : c === 'focusLog' ? x.who : c === 'drafts' ? x.owner : c === 'messages' ? x.chat : c === 'requests' || c === 'scans' ? x.by : ''
  return { co: String(co), k: typeof k === 'string' ? k : '' }
}

/** What the person gets of a record: its JSON as kept, a lesser version, or null when it is not theirs to see */
export function see(x: Ctx, c: Table, r: { id: Id; co: string; k: string; data: string | null }): string | null {
  if (r.data === null) return null
  // Leaving a ХХК closes even records still addressed to or owned by this person there.
  if (r.co && !member(x, r.co)) return null
  const ok = (yes: boolean) => (yes ? r.data : null)
  switch (c) {
    case 'companies': case 'roles': case 'kpi': case 'timely':
      return ok(member(x, r.id))
    case 'events': case 'departments': case 'positions': case 'docTypes': case 'lessons':
      return ok(member(x, r.co))
    // A project and its tasks are for the people in it; a task also for whoever made it, is given it, or manages them
    case 'projects':
      return ok(member(x, r.co) && (x.sys || inProject(x.rec<Project>('projects', r.id), x.me)))
    case 'tasks':
      return ok(member(x, r.co) && seesTask(x.s, x.me, JSON.parse(r.data) as Task))
    case 'notices': case 'drafts': case 'focusLog':
      return ok(r.k === x.me)
    case 'toursDone':
      return ok(r.id === x.me)
    case 'people': {
      const p = x.rec<Person>('people', r.id)
      // Whoever set the system up is the owner's own way in, out of everyone else's sight (the owner's wish,
      // docs/decisions.md, 2026-11-16): no list or picker of anyone else's ever shows them
      if (p?.account?.sysadmin && p.id !== x.me && !x.sys) return null
      if (!p || !(x.sys || p.id === x.me || p.companies.some(co => x.mine.has(co)))) return null
      // The login is the person's phone number (docs/decisions.md, 2026-12-13): only they and whoever manages their
      // account get it, as only Хүний нөөц's rights reach an employee's phone (card)
      return p.account?.login && p.id !== x.me && !managesAccount(x.s, x.me, p.id) ? JSON.stringify({ ...p, account: { ...p.account, login: '' } }) : r.data
    }
    case 'chats':
      return ok(x.chats.has(r.id))
    case 'messages':
      return ok(x.chats.has(r.k))
    case 'employees': {
      const e = x.rec<Employee>('employees', r.id)
      if (!e || !member(x, e.company)) return null
      if (whole(x, e)) return r.data
      // One's own card has what one filled in about oneself, too (api.ts, own)
      return JSON.stringify(e.user === x.me ? { ...card(e), ...Object.fromEntries(OWN_DATA.map(k => [k, e[k]])) } : card(e))
    }
    case 'requests': case 'scans':
      return ok(r.k === x.me || rights(x, r.co).docsEdit)
    case 'docs':
      return ok(docView(x.s).doc(JSON.parse(r.data) as Doc))
    case 'contracts':
      return ok(docView(x.s).contract(JSON.parse(r.data) as Contract))
    case 'reports': {
      const m = JSON.parse(r.data) as MonthReport
      return ok(m.person === x.me || m.manager === x.me || seesAll(x.s, m.company, x.me) || managerOf(x.s, m.company, m.person) === x.me)
    }
    case 'hrRequests': {
      const q = JSON.parse(r.data) as HrRequest
      if (involves(x.s, q, x.me)) return r.data
      // A leave the director has signed shows in Календарь to everyone of the ХХК: who is away and when, nothing more
      if (q.kind !== 'leave' || !q.order || q.status === 'canceled' || !member(x, q.company)) return null
      return JSON.stringify({ id: q.id, company: q.company, by: q.by, kind: q.kind, status: q.status, step: q.step, from: q.from, to: q.to, days: q.days, order: q.order, history: [] })
    }
  }
}

/**
 * What decides which records the person may see, as one short word. A browser sends back the word it was last given;
 * when it differs (rights, people under them or a role changed), old records may have come into reach or gone out of
 * it, so the browser is sent everything afresh.
 */
export function scopeOf(x: Ctx): string {
  const p = x.rec<Person>('people', x.me)!
  const per = p.companies.map(c => {
    const team = teamOf(x.s, x.me, c)
    const staff = x.s.employees.filter(e => e.company === c && e.user)
    return [
      c, rights(x, c), [...team].sort(),
      staff.filter(e => team.has(e.id)).map(e => e.user).sort(),
      staff.filter(e => managerOf(x.s, c, e.user!) === x.me).map(e => e.user).sort(),
      Object.entries(x.s.roles[c] ?? {}).filter(([, who]) => who === x.me).map(([role]) => role).sort(),
      actorsOf(x.s, { company: c }, 'hr').includes(x.me),
      // Whose project tasks come: being added to a project brings its tasks so far
      x.s.projects.filter(p => p.company === c && inProject(p, x.me)).map(p => p.id).sort(),
    ]
  })
  const text = JSON.stringify([x.sys, per])
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return `${text.length.toString(36)}.${(h >>> 0).toString(36)}`
}

// Changing

/** Why a change was not taken, as the person reads it (lib/ui.ts shows it as it is) */
export const NO = 'Танд энэ өөрчлөлтийг хийх эрх алга. Өөрчлөлт хадгалагдсангүй.'
/** Records nothing ever removes */
const KEPT: Table[] = ['companies', 'people', 'employees', 'notices', 'focusLog', 'requests', 'hrRequests', 'chats', 'messages', 'contracts', 'reports', 'roles', 'kpi', 'toursDone']

/** A person's own fields, theirs to change */
const OWN = ['role', 'avatar', 'presence', 'tz', 'capacity', 'team', 'hue']
/** The name and e-mail, which Хүний нөөц's keeper changes with the HR record too */
const NAME = ['given', 'family', 'email']
/** A phone number's 8 digits, or a login of the time before them: Latin letters, figures, dot, dash and underscore */
export const LOGIN = /^[a-z0-9._-]{3,32}$/

/** A change to a person: each place by its own rule; null when all may be made */
function person(x: Ctx, old: Person, next: Person, ops: Op[]): string | null {
  for (const [path] of ops) {
    const [a, b, c] = path
    if (NAME.includes(a) && path.length === 1) {
      if (old.id !== x.me && !old.companies.some(co => rights(x, co).hrEdit)) return NO
    } else if (OWN.includes(a)) {
      if (old.id !== x.me) return NO
    } else if (a === 'companies' && path.length === 1) {
      // The founder still joins a newly made ХХК in the same round, before it exists in this context.
      const founding = x.sys && old.id === x.me && old.companies.every(co => next.companies.includes(co))
      if (!founding && !managesCompanies(x.s, x.me, old.id, next.companies)) return NO
    } else if (a === 'account' && old.account && next.account) {
      if (b === 'toured' || b === 'lastLogin') {
        if (old.id !== x.me) return NO
      } else if (b === 'access' && c) {
        // Both as they were and as they will be: Хүний нөөц neither gives nor takes rights beyond its own
        if (!grants(rights(x, c), old.account.access[c]) || !grants(rights(x, c), next.account.access[c]) || (old.account.sysadmin && !x.sys)) return NO
        if (!next.companies.includes(c) && !(old.companies.includes(c) && !(c in next.account.access))) return NO
        if (old.id === x.me && !x.sys && !next.account.access[c]?.admin) return 'Өөрийн удирдлагын эрхийг хасах боломжгүй.'
      } else if (b === 'login' && path.length === 2) {
        if (!managesAccount(x.s, x.me, old.id)) return NO
        // Someone removed lets their number go, for someone new to sign in with
        if (!LOGIN.test(next.account.login) && !(next.account.removed && next.account.login === '')) return PHONE_FORMAT
      } else if ((b === 'active' || b === 'removed') && path.length === 2) {
        if (!managesAccount(x.s, x.me, old.id)) return NO
        if (old.id === x.me && next.account.removed) return 'Өөрийгөө устгах боломжгүй.'
        if (old.id === x.me && !next.account.active) return 'Өөрийгөө идэвхгүй болгох боломжгүй.'
      } else return NO
    } else return NO
  }
  // Someone removed (Удирдлага → Устгах) never signs in, and holds no number: they come back whole or not at all
  return next.account?.removed && (next.account.active || next.account.login) ? NO : null
}

/**
 * Whether the person may make this change: `old` is the record as kept (undefined when new), `next` as it would be
 * (undefined when removed), `ops` the places that change, `back` when it had been removed and comes back (Буцаах).
 * Null when they may; else why not, to show them.
 */
export function may(x: Ctx, c: Table, id: Id, old: unknown, next: unknown, ops: Op[], back = false): string | null {
  if (!next && (!old || KEPT.includes(c))) return NO
  /** The rule holds for the record as it was and as it will be: nobody moves a record out of, or into, their reach */
  const both = <T>(f: (r: T) => boolean) => ((!old || f(old as T)) && (!next || f(next as T)) ? null : NO)
  const co = (r: { company: Id }) => r.company
  switch (c) {
    case 'companies':
      // A new ХХК by whoever set the system up; its name and colour by its admin
      return old ? (rights(x, id).admin && (next as { code: string }).code === (old as { code: string }).code ? null : NO) : x.sys ? null : NO
    case 'people':
      // New people come through Нэвтрэх эрх өгөх (server/api.ts), with what they sign in with
      return old && next ? person(x, old as Person, next as Person, ops) : NO
    case 'events': {
      const [o, e] = [old as CalEvent | undefined, next as CalEvent | undefined]
      // Who makes an entry is noted on it and stays, also when someone else takes their own removal of it back. It is
      // changed by whoever made it or is in it. Who may remove it the owner has not said: anyone of the ХХК, as before.
      if (e && (o ? e.by !== o.by || !changesEvent(x.me, o) : !!e.by && e.by !== x.me && !back)) return NO
      return both<CalEvent>(r => member(x, co(r)))
    }
    case 'projects':
      // Its people change it; a new one has whoever makes it in it, or they could not see their own project
      return both<Project>(p => member(x, p.company) && (x.sys || inProject(p, x.me)))
    case 'tasks': {
      const [o, t] = [old as Task | undefined, next as Task | undefined]
      const inIt = (project?: Id) => !project || x.sys || inProject(x.rec<Project>('projects', project), x.me)
      // A new task is its maker's, and goes into a project only by someone in it
      if (!o) return t && t.by === x.me && member(x, t.company) && inIt(t.project) ? null : NO
      // Everyone who sees a task writes on it, in their own name; what is written stays (docs/decisions.md, 2027-01-01)
      const said = !t || (o.comments.every((k, i) => !!t.comments[i] && !diff(k, t.comments[i]).length) && t.comments.slice(o.comments.length).every(k => k.author === x.me))
      if (!member(x, o.company) || !said) return NO
      if (t && ops.length && ops.every(([path]) => path.join() === 'comments')) return null
      // The rest is changed, and a task removed, by whoever made it, is given it, or leads its project: given away too, so
      // not checked after
      if (!changesTask(x.s, x.me, o)) return NO
      return !t || (t.by === o.by && t.company === o.company && (t.project === o.project || inIt(t.project))) ? null : NO
    }
    case 'notices':
      return old && ops.every(([path]) => path.join() === 'read') && (old as { to: Id }).to === x.me ? null : NO
    case 'focusLog':
      return !old && (next as { who: Id }).who === x.me ? null : NO
    case 'drafts':
      return both<Draft>(r => r.owner === x.me && member(x, r.company))
    case 'departments': case 'positions': case 'docTypes':
      return both<{ company: Id }>(r => rights(x, co(r)).hrEdit)
    case 'employees': {
      if (both<Employee>(e => rights(x, e.company).hrEdit && whole(x, e)) === null) return null
      const e = old as Employee | undefined
      if (!e || !next) return NO
      // Their own name and e-mail follow their profile; a leave the director signs adds its line to the history
      const mine = e.user === x.me && ops.every(([path]) => path.length === 1 && NAME.includes(path[0]))
      const signed = rolesOf(x.s, e.company)?.director === x.me && whole(x, e) && ops.every(([path]) => path.join() === 'moves')
      return mine || signed ? null : NO
    }
    case 'docs':
      // The office keeps them; Гэрээ's clerk files a contract, and the director's signature makes a leave's order
      return both<Doc>(d => rights(x, d.company).docsEdit || (!old && [rolesOf(x.s, d.company)?.clerk, rolesOf(x.s, d.company)?.director].includes(x.me) && d.by === x.me))
    case 'requests':
      return both<DocRequest>(r => (old ? rights(x, r.company).docsEdit : r.by === x.me && member(x, r.company)))
    case 'scans':
      return both<ScanItem>(r => rights(x, r.to.company).docsEdit)
    case 'hrRequests':
      return both<HrRequest>(r => member(x, r.company) && (old ? involves(x.s, r, x.me) : r.by === x.me))
    case 'chats':
      // A member changes it; when each one read it is theirs alone to say
      if (old) return (old as Chat).members.includes(x.me) && ops.every(([path]) => path[0] !== 'read' || path[1] === x.me) ? null : NO
      return (next as Chat).by === x.me && (next as Chat).members.includes(x.me) ? null : NO
    case 'messages': {
      const m = (old ?? next) as Message
      if (!x.chats.has(m.chat) || (next as Message).chat !== m.chat) return NO
      // Someone else's message takes only one's own reaction
      return m.by === x.me || (!!old && ops.every(([path]) => path.length === 2 && path[0] === 'reactions' && path[1] === x.me)) ? null : NO
    }
    case 'contracts':
      return both<Contract>(k => member(x, k.company) && (old ? docView(x.s).contract(k) : k.owner === x.me))
    case 'reports': {
      const r = (old ?? next) as MonthReport
      const n = next as MonthReport
      if (n.company !== r.company || n.person !== r.person || n.month !== r.month || !member(x, r.company)) return NO
      return r.person === x.me || (!!old && (r.manager === x.me || managerOf(x.s, r.company, r.person) === x.me)) ? null : NO
    }
    case 'roles': case 'timely':
      return rights(x, id).admin ? null : NO
    case 'kpi':
      return seesAll(x.s, id, x.me) ? null : NO
    case 'lessons':
      return both<{ company: Id }>(r => teaches(x.s, x.me, co(r)))
    case 'toursDone':
      return id === x.me ? null : NO
  }
}
