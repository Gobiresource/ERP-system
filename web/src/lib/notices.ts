// Мэдэгдэл: whatever comes to wait for someone, or changes what is theirs, puts a notice under their bell
// (docs/decisions.md, 2027-01-01). Worked out here from the records as they were written, so no screen has to remember
// to tell anyone: by the server for whoever signs in there (server/data.ts), by the store without one (lib/store.ts).
// Nobody is told what they did themselves. The server reads this, so it must load on Node as it is.
import type { CalEvent, Contract, ContractStage, Department, DocRequest, Employee, HrRequest, HrRequestKind, HrStep, Id, LeaveRequest, Message, MonthReport, NoteKind, Notice, ProcessRole, Project, State, Task } from './types.ts'
import { accessOf, seesTask } from './access.ts'
import { ALL_ROLES, ROLE, deciders, rolesOf } from './contracts.ts'
import { cid } from './draft.ts'
import { UNSEEN, short } from './format.ts'
import { current, dots } from './hr.ts'
import { actorsOf, hoursText, stepOf } from './hrRequests.ts'
import { ofMonth } from './reports.ts'
import type { Table } from './tables.ts'

/** A record as it was before a change and as it was written: no `old` when it is new, no `next` when it was removed */
export interface Written { c: Table; id: Id; old?: unknown; next?: unknown; /** It had been removed: Буцаах brought it back */ back?: boolean }
/** The tables whose changes concern someone */
export const TOLD = ['tasks', 'events', 'projects', 'hrRequests', 'requests', 'contracts', 'reports', 'messages', 'departments', 'employees', 'roles'] as const

/** How long a notice stays: nobody goes back further, and each page load brings them all */
const DAYS = 60
/** Notices from before this moment go when new ones come */
export const keptSince = (now = Date.now()) => new Date(now - DAYS * 864e5).toISOString()

const ASKS: Record<HrRequestKind, string> = { leave: 'ээлжийн амралт авах', overtime: 'илүү цагаар ажиллах', hire: 'шинэ ажилтан авах', purchase: 'худалдан авах' }
/** What the person at each step is asked to do */
const PLEASE: Record<HrRequestKind, Partial<Record<HrStep, string>>> = {
  leave: { manager: 'Хянаж батална уу.', director: 'Тушаалд гарын үсэг зурна уу.', hr: 'Timely-д бүртгэнэ үү.' },
  overtime: { manager: 'Хянаж батална уу.', finance: 'Ажилласны дараа хөлс эсвэл нөхөн амралт олгохыг шийднэ үү.' },
  hire: { hr: 'Орон тоог шалгаж батална уу.', finance: 'Цалингийн төсвийг шалгаж батална уу.', director: 'Хянаж батална уу.' },
  purchase: { director: 'Хянаж батална уу.', supply: 'Худалдан аваад тэмдэглэнэ үү.' },
}
const CONTRACT: Partial<Record<ContractStage, string>> = {
  review: 'гэрээг хянана уу.', clerk: 'гэрээг захиралд хүргүүлнэ үү.', director: 'гэрээг батална уу.', register: 'гэрээнд дугаар олгоно уу.', deliver: 'гэрээг харилцагчид хүргүүлнэ үү.',
}

/** Names whoever the receiver may know; a name takes no case ending, so a text has it first or after a colon */
type Text = (name: (id: Id) => string) => string
type Link = Pick<Notice, 'task' | 'project' | 'about'>

/**
 * The notices a round of changes by `by` makes, and the ids of those it takes back (something removed, then put back).
 * `s` is the organisation as it is after them. `hide`: whoever set the system up is not named to anyone else, as on the
 * server nobody else sees them (docs/decisions.md, 2026-11-16).
 */
export function noticesOf(s: State, by: Id, written: Written[], hide = false): { add: Notice[]; drop: Id[] } {
  const now = new Date()
  const add: Notice[] = []
  const drop: Id[] = []
  const person = (id?: Id) => s.people.find(p => p.id === id)
  /** Tells people about one record, each of them once: the first thing said to a person is the one that matters most */
  const teller = (company: Id, link: Link) => {
    const told = new Set<Id>([by])
    return (to: Id | undefined, kind: NoteKind, text: Text, more: { link?: Link; id?: Id } = {}) => {
      const p = person(to)
      if (!p?.account?.active || told.has(p.id) || !p.companies.includes(company)) return
      told.add(p.id)
      const name = (id: Id) => {
        const x = person(id)
        return !x || (hide && x.account?.sysadmin && !p.account?.sysadmin && id !== p.id) ? UNSEEN : short(x)
      }
      add.push({ id: more.id ?? `n${cid()}`, company, to: p.id, kind, text: text(name), at: now.toISOString(), read: false, ...(more.link ?? link) })
    }
  }
  /** A removal's notice has an id of its own, so that Буцаах takes it back instead of telling the thing anew */
  const offId = (id: Id, to?: Id) => `off-${id}-${to}`

  /**
   * What each person is told of together when there is more than one: tasks newly given to them (a report's plan), tasks
   * that wait for them in place of whoever gave them (lib/leaving.ts), and people who work under them from now on
   */
  const [given, taken, staff] = [new Map<Id, Task[]>(), new Map<Id, Task[]>(), new Map<Id, Employee[]>()]
  const pile = <T,>(m: Map<Id, T[]>, to: Id, x: T) => void m.set(to, [...(m.get(to) ?? []), x])
  const task = (o?: Task, t?: Task, back?: boolean) => {
    if (!t) {
      const tell = teller(o!.company, {})
      if (o!.status !== 'done') for (const to of [o!.by, ...o!.assignees]) tell(to, 'off', n => `${n(by)} «${o!.title}» ажлыг устгалаа.`, { id: offId(o!.id, to) })
      return
    }
    if (back) return void drop.push(...[t.by, ...t.assignees].map(to => offId(t.id, to)))
    const had = o?.assignees ?? []
    const fresh = t.status === 'done' ? [] : t.assignees.filter(a => !had.includes(a))
    for (const to of fresh) pile(given, to, t)
    if (!o) return
    if (t.by && t.by !== o.by && !fresh.includes(t.by)) pile(taken, t.by, t)
    const tell = teller(t.company, { task: t.id })
    const [q, stay, off] = [`«${t.title}»`, t.assignees.filter(a => had.includes(a)), had.filter(a => !t.assignees.includes(a))]
    for (const to of off) tell(to, 'off', n => `${n(by)} таныг ${q} ажлын хариуцагчаас хаслаа.`, { link: seesTask(s, to, t) ? { task: t.id } : {} })
    if ((fresh.length || off.length) && t.by && !fresh.includes(t.by)) tell(t.by, 'task', n => `${n(by)} ${q} ажлын хариуцагчийг солилоо.`)
    if (t.status !== o.status && t.status === 'review') tell(t.by, 'review', n => `${n(by)} ${q} ажлыг танд хянуулахаар илгээлээ.`)
    if (t.status !== o.status && t.status === 'done') tell(t.by, 'done', n => `${n(by)} ${q} ажлыг дуусгалаа.`)
    if (t.due !== o.due && t.status !== 'done') for (const to of [t.by, ...stay]) tell(to, 'moved', n => `${n(by)} ${q} ажлын дуусах өдрийг өөрчиллөө: ${dots(t.due)}.`)
    if (t.comments.some(k => !o.comments.some(x => x.id === k.id))) {
      // Whoever wrote on it before hears the answer, while they still see it
      for (const to of [t.by, ...t.assignees, ...o.comments.map(k => k.author)]) if (to && seesTask(s, to, t)) tell(to, 'comment', n => `${n(by)} ${q} ажилд сэтгэгдэл бичлээ.`)
    }
  }

  const event = (o?: CalEvent, e?: CalEvent, back?: boolean) => {
    const x = (e ?? o)!
    // Nobody need hear of what is over. An entry's time is Ulaanbaatar's, wherever this runs.
    if (Date.parse(`${x.start}:00Z`) + x.minutes * 6e4 <= now.getTime() + 8 * 36e5) return
    const tell = teller(x.company, e ? { about: { what: 'event', id: x.id } } : {})
    const [q, when, where] = [`«${x.title}»`, `${dots(x.start.slice(0, 10))}, ${x.start.slice(11)}`, x.where ? `. Байршил: ${x.where}` : '']
    if (!e) return o!.attendees.forEach(to => tell(to, 'off', n => `${n(by)} ${q} товыг цуцаллаа: ${when}.`, { id: offId(x.id, to) }))
    if (back) return void drop.push(...e.attendees.map(to => offId(e.id, to)))
    const had = o?.attendees ?? []
    for (const to of e.attendees) if (!had.includes(to)) tell(to, 'invite', n => `${n(by)} таныг ${q} товд урилаа: ${when}${where}.`)
    if (!o) return
    for (const to of had) if (!e.attendees.includes(to)) tell(to, 'off', n => `${n(by)} таныг ${q} товоос хаслаа: ${when}.`)
    if (o.start !== e.start || o.minutes !== e.minutes || (o.where ?? '') !== (e.where ?? '')) for (const to of [e.by, ...e.attendees]) tell(to, 'moved', n => `${n(by)} ${q} товыг өөрчиллөө: ${when}${where}.`)
    if (had.includes(by) && !e.attendees.includes(by)) tell(e.by, 'off', n => `${n(by)} ${q} товд оролцохгүй боллоо: ${when}.`)
  }

  const project = (o?: Project, p?: Project) => {
    if (!p) return
    const tell = teller(p.company, { project: p.id })
    if (p.lead !== o?.lead) tell(p.lead, 'invite', n => `${n(by)} таныг «${p.name}» төслийн ахлахаар сонголоо.`)
    for (const to of p.members) if (!o?.members.includes(to)) tell(to, 'invite', n => `${n(by)} таныг «${p.name}» төсөлд нэмлээ.`)
    for (const to of o?.members ?? []) if (!p.members.includes(to)) tell(to, 'off', n => `${n(by)} таныг «${p.name}» төслөөс хаслаа.`, { link: {} })
  }

  const hrRequest = (o?: HrRequest, r?: HrRequest) => {
    if (!r || r.history.length === (o?.history.length ?? 0)) return
    const tell = teller(r.company, { about: { what: 'hrRequest', id: r.id } })
    const asks = ASKS[r.kind]
    const waiting = (q?: HrRequest) => (q?.status === 'open' ? actorsOf(s, q, stepOf(q)) : [])
    if (r.status === 'canceled') return waiting(o).forEach(to => tell(to, 'off', n => `${n(r.by)} ${asks} хүсэлтээ цуцалсан.`))
    if (r.status === 'returned') return tell(r.by, 'returned', n => `${n(by)} таны ${asks} хүсэлтийг буцаалаа. Засаад дахин илгээнэ үү.`)
    const passed = r.history.at(-1)!
    if (r.kind === 'leave' && r.order && !(o as LeaveRequest | undefined)?.order) {
      const days = `${dots(r.from)}–${dots(r.to)}`
      tell(r.by, 'approval', () => `Таны ээлжийн амралт батлагдлаа: ${days}.`)
      // The request itself is not theirs to open
      tell(s.employees.find(e => e.id === r.stand)?.user, 'invite', n => `${n(r.by)} ээлжийн амралт авна: ${days}. Та орлож ажиллана.`, { link: {} })
    }
    if (r.kind === 'overtime' && passed.step === 'manager') tell(r.by, 'approval', n => `${n(by)} таны ${asks} хүсэлтийг баталлаа.`)
    if (r.kind === 'overtime' && r.status === 'done') tell(r.by, 'done', () => `Таны илүү цагийг шийдвэрлэлээ: ${r.pay === 'rest' ? 'нөхөн амралт' : 'илүү цагийн хөлс'}, ${hoursText(r.minutes ?? 0)}.`)
    if ((r.kind === 'hire' || r.kind === 'purchase') && passed.step === 'director') tell(r.by, 'approval', () => `Таны ${asks} хүсэлт батлагдлаа.`)
    if (r.kind === 'hire' && r.status === 'done') for (const to of actorsOf(s, r, 'hr')) tell(to, 'task', n => `Шинэ ажилтан авах хүсэлт батлагдлаа: ${n(r.by)}. Сонгон шалгаруулалтыг эхлүүлнэ үү.`)
    if (r.kind === 'purchase' && r.status === 'done') tell(r.by, 'done', n => `${n(by)} таны хүссэн зүйлийг худалдан авлаа.`)
    for (const to of waiting(r)) tell(to, 'approval', n => `${n(r.by)} ${asks} хүсэлт гаргасан. ${PLEASE[r.kind][stepOf(r)]}`)
  }

  /** A document asked of the office */
  const request = (o?: DocRequest, r?: DocRequest) => {
    if (!r || r.status === o?.status) return
    const tell = teller(r.company, { about: { what: 'request', id: r.id } })
    if (r.status === 'sent') {
      // The office's own people; the directors, who may do its work too, only when it has nobody else
      const keep = s.people.filter(p => p.companies.includes(r.company) && accessOf(s, p.id, r.company).docsEdit)
      const office = keep.filter(p => !accessOf(s, p.id, r.company).admin)
      for (const p of office.length ? office : keep) tell(p.id, 'approval', n => `${n(r.by)} бичиг баримт хүссэн: «${r.what}». Хэрэгтэй өдөр: ${dots(r.need)}.`)
    }
    const note = r.steps.at(-1)?.note
    if (r.status === 'ready') tell(r.by, 'done', () => `Таны хүссэн «${r.what}» бэлэн боллоо. Ирж авах газар: ${note}.`)
    if (r.status === 'done' && r.doc) tell(r.by, 'done', () => `Таны хүссэн «${r.what}» ирлээ.`)
    if (r.status === 'declined') tell(r.by, 'off', () => `Таны хүссэн «${r.what}» баримтыг гаргахаас татгалзлаа: ${note}`)
  }

  const contract = (o?: Contract, c?: Contract) => {
    if (!o || !c) return // a new one waits only for whoever began it
    const tell = teller(c.company, { about: { what: 'contract', id: c.id } })
    const q = `«${c.title}»`
    if (c.owner !== o.owner) tell(c.owner, 'task', n => `${n(by)} танд ${q} гэрээг хариуцууллаа.`)
    if (c.stage !== o.stage) {
      if (c.stage === 'draft') tell(c.owner, 'returned', n => `${n(by)} ${q} гэрээг буцаалаа. Засаад дахин илгээнэ үү.`)
      else for (const to of deciders(c, rolesOf(s, c.company))) tell(to, 'approval', () => `${q} ${CONTRACT[c.stage]}`)
      if (c.stage === 'deliver') tell(c.owner, 'approval', () => `${q} гэрээ батлагдаж, дугаар авлаа: ${c.number}.`)
      if (c.stage === 'done') tell(c.owner, 'done', () => `${q} гэрээг харилцагчид хүргүүллээ.`)
    }
    for (const a of c.asked) if (!a.done && !o.asked.some(x => x.to === a.to && !x.done)) tell(a.to, 'comment', n => `${n(by)} ${q} гэрээнд таны санал хүсэж байна.`)
    const wrote = c.events.filter(e => !o.events.some(x => x.id === e.id))
    if (wrote.some(e => e.kind === 'opinion')) tell(c.owner, 'comment', n => `${n(by)} ${q} гэрээнд саналаа бичлээ.`)
    if (wrote.some(e => e.kind === 'note')) tell(c.owner, 'comment', n => `${n(by)} ${q} гэрээнд тэмдэглэл бичлээ.`)
  }

  const report = (o?: MonthReport, r?: MonthReport) => {
    if (!r) return
    const tell = teller(r.company, { about: { what: 'report', id: `${r.person}-${r.month}-${r.company}` } })
    const month = ofMonth(r.month)
    if (r.status !== o?.status) {
      if (r.status === 'sent') tell(r.manager, 'review', n => `${n(r.person)} ${month} тайлангаа илгээлээ. Үнэлнэ үү.`)
      if (r.status === 'returned') tell(r.person, 'returned', n => `${n(by)} таны ${month} тайланг буцаалаа. Засаад дахин илгээнэ үү.`)
      if (r.status === 'scored') tell(r.person, 'approval', n => `${n(by)} таны ${month} тайланг үнэллээ.`)
    } else if (r.status === 'scored' && JSON.stringify(r.scores) !== JSON.stringify(o.scores)) tell(r.person, 'approval', n => `${n(by)} таны ${month} тайлангийн үнэлгээг өөрчиллөө.`)
  }

  /** Someone named in a group; a chat of two shows its new messages itself */
  const message = (o?: Message, m?: Message) => {
    const chat = !o && m && s.chats.find(c => c.id === m.chat)
    if (!chat || chat.kind !== 'group') return
    for (const r of m.refs) {
      const main = r.kind === 'person' && chat.members.includes(r.id) && person(r.id)?.companies[0]
      if (main) teller(main, { about: { what: 'chat', id: chat.id } })(r.id, 'mention', n => `${n(by)} таныг «${chat.name}» бүлгийн зурваст дурдлаа.`)
    }
  }

  /** Who heads a department, whom people work under and who has a role in a ХХК's processes: what others ask for comes to them */
  const department = (o?: Department, d?: Department) => {
    if (d?.head && d.head !== o?.head) teller(d.company, {})(s.employees.find(e => e.id === d.head)?.user, 'task', n => `${n(by)} таныг хэлтсийн даргаар томиллоо: ${d.name}. Ажилтнуудын хүсэлт, сарын тайлан танд ирнэ.`)
  }
  const employee = (o?: Employee, e?: Employee) => {
    // Made with the access someone else gave (store.ts invite): its place in the structure is Хүний нөөц's to set
    if (e && !o && !e.dept) for (const to of actorsOf(s, { company: e.company }, 'hr')) teller(e.company, { about: { what: 'employee', id: e.id } })(to, 'task', () => `Шинэ ажилтан бүртгэгдлээ: ${short(e)}. Хэлтэс, шууд удирдлагыг нь сонгоно уу.`)
    const to = e && current(e) && e.manager !== o?.manager && s.employees.find(x => x.id === e.manager)?.user
    if (to) pile(staff, to, e)
  }
  const roles = (o: Record<ProcessRole, Id> | undefined, r: Record<ProcessRole, Id> | undefined, _: boolean | undefined, company: Id) => {
    const tell = teller(company, {})
    for (const to of new Set(Object.values(r ?? {}))) {
      const now = ALL_ROLES.filter(k => r![k] === to && o?.[k] !== to)
      if (now.length) tell(to, 'task', n => `${n(by)} танд процессын үүрэг оноолоо: ${now.map(k => ROLE[k]).join(', ')}.`)
    }
  }

  const by_ = { tasks: task, events: event, projects: project, hrRequests: hrRequest, requests: request, contracts: contract, reports: report, messages: message, departments: department, employees: employee, roles } as Record<string, (o: unknown, n: unknown, back: boolean | undefined, id: Id) => void>
  for (const w of written) by_[w.c]?.(w.old, w.next, w.back, w.id)
  for (const [to, list] of given) {
    const [t] = list
    if (list.length === 1) teller(t.company, { task: t.id })(to, 'task', n => `${n(by)} танд «${t.title}» ажлыг оноолоо. Дуусах өдөр: ${dots(t.due)}.`)
    else teller(t.company, { about: { what: 'tasks' } })(to, 'task', n => `${n(by)} танд ${list.length} ажил оноолоо.`)
  }
  for (const [to, list] of taken) {
    const [t] = list
    if (list.length === 1) teller(t.company, { task: t.id })(to, 'task', n => `${n(by)} танд «${t.title}» ажлын хяналтыг шилжүүллээ. Хариуцагч: ${t.assignees.map(n).join(', ')}.`)
    else teller(t.company, { about: { what: 'tasks' } })(to, 'task', n => `${n(by)} танд ${list.length} ажлын хяналтыг шилжүүллээ.`)
  }
  for (const [to, list] of staff) teller(list[0].company, {})(to, 'task', n => `${n(by)} танд ${list.length > 3 ? `${list.length} ажилтан хариуцууллаа` : `ажилтан хариуцууллаа: ${list.map(short).join(', ')}`}. Хүсэлт, сарын тайлан нь танд ирнэ.`)
  return { add, drop }
}
