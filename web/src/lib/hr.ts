// Human resources: labels, the registration number (РД), and the numbers the HR screens show.
import type { ContractKind, DocType, EmpStatus, Employee, FileItem, Hue, Id, MoveKind, State } from './types.ts'
import { here } from './company.ts'
import { daysFromToday, parse, today } from './format.ts'

export const EMP_STATUS: Record<EmpStatus, string> = {
  active: 'Ажиллаж буй', probation: 'Туршилтаар', leave: 'Чөлөөтэй', childcare: 'Хүүхэд асрах чөлөөтэй', left: 'Ажлаас гарсан',
}
export const EMP_STATUSES = Object.keys(EMP_STATUS) as EmpStatus[]
export const CONTRACT: Record<ContractKind, string> = { open: 'Хугацаагүй', fixed: 'Хугацаатай', service: 'Хөлсөөр ажиллах' }
export const MOVE: Record<MoveKind, string> = {
  hired: 'Ажилд орсон', moved: 'Шилжсэн', promoted: 'Албан тушаал дэвшсэн', confirmed: 'Туршилт дууссан', pay: 'Цалин өөрчлөгдсөн',
  vacation: 'Ээлжийн амралт', leave: 'Чөлөө', childcare: 'Хүүхэд асрах чөлөө', back: 'Ажилдаа эргэн орсон', award: 'Шагнал',
  penalty: 'Сахилгын шийтгэл', left: 'Ажлаас чөлөөлөгдсөн',
}
export const MOVE_HUE: Record<MoveKind, Hue> = {
  hired: 'green', moved: 'blue', promoted: 'indigo', confirmed: 'teal', pay: 'blue', vacation: 'orange', leave: 'orange',
  childcare: 'purple', back: 'teal', award: 'yellow', penalty: 'pink', left: 'pink',
}

/** Days before an expiry date when it starts to show as a warning */
export const ALERT_DAYS = 30

/** "2026-10-28" → "2026.10.28" */
export const dots = (ymd: string) => ymd.replaceAll('-', '.')
export const fullName = (e: Pick<Employee, 'family' | 'given'>) => `${e.family} ${e.given}`
/** Still works here (on leave counts: the position stays theirs) */
export const current = (e: Employee) => e.status !== 'left'

/**
 * Reads a registration number: two Cyrillic letters and 8 digits, the first 6 being the birth date (YYMMDD).
 * People born in 2000 or later have 20 added to the month. The second-to-last digit is odd for men, even for women.
 * Small letters and spaces are fine. Returns null when the number cannot be a real one.
 */
export function readRegNo(raw: string) {
  const value = raw.replace(/\s+/g, '').toUpperCase()
  const m = /^([А-ЯЁӨҮ]{2})(\d\d)(\d\d)(\d\d)(\d)(\d)$/.exec(value)
  if (!m) return null
  let year = 1900 + Number(m[2])
  let month = Number(m[3])
  if (month > 20) { year += 100; month -= 20 }
  const day = Number(m[4])
  const birth = new Date(year, month - 1, day)
  if (birth.getMonth() !== month - 1 || birth.getDate() !== day || birth > new Date()) return null
  return { value, birth, male: Number(m[5]) % 2 === 1 }
}

export const ageOn = (birth: Date, on = new Date()) =>
  on.getFullYear() - birth.getFullYear() - (on < new Date(on.getFullYear(), birth.getMonth(), birth.getDate()) ? 1 : 0)

/** How long since a date: "4 жил 2 сар" */
export function tenure(from: string, to = today()) {
  const a = parse(from)
  const b = parse(to)
  const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0)
  if (months < 1) return '1 сар хүрээгүй'
  const y = Math.floor(months / 12)
  const m = months % 12
  return y ? (m ? `${y} жил ${m} сар` : `${y} жил`) : `${m} сар`
}

export type FileState = 'ok' | 'soon' | 'expired' | 'missing'
/** Where one document of the personal file stands: not in place while only its name is kept (docs/decisions.md, 2027-01-01) */
export function fileState(item: FileItem | undefined): { state: FileState; days?: number } {
  if (!item?.id) return { state: 'missing' }
  if (!item.expires) return { state: 'ok' }
  const days = daysFromToday(item.expires)
  return { state: days < 0 ? 'expired' : days <= ALERT_DAYS ? 'soon' : 'ok', days }
}

/** Each person once: someone who works in two ХХК has a record in both, known by their sign-in or registration number */
export const persons = (staff: Employee[]) =>
  staff.filter((e, i) => !staff.slice(0, i).some(x => (!!e.user && x.user === e.user) || (!!e.regNo && x.regNo === e.regNo)))

/** Required documents in place (and not expired) out of all required ones: "9 / 12" */
export function fileScore(e: Employee, types: DocType[]) {
  const req = types.filter(t => t.required && t.company === e.company)
  const done = req.filter(t => {
    const st = fileState(e.files.find(f => f.type === t.id)).state
    return st === 'ok' || st === 'soon'
  }).length
  return { done, total: req.length }
}

/** The person of an HR record, while they have a way into its ХХК; lib/leaving.ts takes it away */
export const userOf = (s: Pick<State, 'people'>, e: Employee) => s.people.find(p => p.id === e.user && !!p.account && !p.account.removed && p.companies.includes(e.company))

export type AlertKind = 'contract' | 'probation' | 'file' | 'place' | 'access'
export interface Alert {
  kind: AlertKind
  employee: Employee
  what: string
  /** What ends, and the days left: below zero once the date has passed. What is missing or wrong today has neither. */
  ends?: { date: string; days: number }
}
/** Red, before the rest: it has ended, or someone who left can still sign in */
export const isLate = (a: Alert) => a.kind === 'access' || (!!a.ends && a.ends.days < 0)

/**
 * What of these employees waits for Хүний нөөц: someone who left and can still sign in, contracts, probations and
 * documents that have ended, a record without its place in the structure, then what ends within ALERT_DAYS, soonest
 * first. Access makes a record without that place (store.ts invite): until it is set, no manager sees the person's
 * requests and no monthly report is asked (docs/decisions.md, 2027-01-01).
 */
export function alertsOf(s: Pick<State, 'people' | 'employees' | 'roles'>, employees: Employee[], types: DocType[]): Alert[] {
  const out: Alert[] = []
  for (const e of employees) {
    const user = userOf(s, e)
    if (!current(e)) {
      if (user?.account?.active && !s.employees.some(x => x.user === e.user && x.company === e.company && current(x))) out.push({ kind: 'access', employee: e, what: 'Ажлаас гарсан ч нэвтрэх эрхтэй' })
      continue
    }
    const place = [!e.dept && 'хэлтэс', !e.position && 'албан тушаал', user && e.manager === 'none' && !e.noBoss && s.roles[e.company]?.director !== user.id && 'шууд удирдлага'].filter(Boolean).join(', ')
    if (place) out.push({ kind: 'place', employee: e, what: `${place[0].toUpperCase()}${place.slice(1)} сонгоогүй` })
    const add = (kind: AlertKind, what: string, date: string) => {
      const days = daysFromToday(date)
      if (days <= ALERT_DAYS) out.push({ kind, employee: e, what, ends: { date, days } })
    }
    if (e.contract.kind !== 'open' && e.contract.end) add('contract', 'Хөдөлмөрийн гэрээ', e.contract.end)
    if (e.status === 'probation' && e.probationEnd) add('probation', 'Туршилтын хугацаа', e.probationEnd)
    for (const f of e.files) if (f.expires) add('file', types.find(t => t.id === f.type)?.name ?? 'Баримт', f.expires)
  }
  const order = (a: Alert) => (a.kind === 'access' ? -1e6 : a.ends?.days ?? -0.5)
  return out.sort((a, b) => order(a) - order(b))
}

/** "9 хоногийн дараа дуусна", "Өнөөдөр дуусна", "3 хоногийн өмнө дууссан" */
export const whenEnds = (days: number) => (days > 0 ? `${days} хоногийн дараа дуусна` : days === 0 ? 'Өнөөдөр дуусна' : `${-days} хоногийн өмнө дууссан`)

/** The next free employee code in a ХХК: "ГР-026" */
export function nextCode(prefix: string, employees: Employee[]) {
  const n = Math.max(0, ...employees.map(e => Number(e.code.split('-')[1]) || 0)) + 1
  return `${prefix}-${String(n).padStart(3, '0')}`
}

/**
 * What someone fills in about themself once they are in (screens/OwnData.tsx; docs/decisions.md, 2026-12-28): their HR
 * record came with the sign-in they were given. The rest of the record is the HR's to keep.
 */
export const OWN_DATA = ['clan', 'regNo', 'address', 'education', 'profession', 'contact'] as const
export type OwnData = Partial<Pick<Employee, (typeof OWN_DATA)[number]>>
export const REG_NO = 'Регистрийн дугаараа зөв бичнэ үү, жишээ нь УБ90010112.'
export const CONTACT_NAME = 'Холбоо барих хүний нэрийг бичнэ үү.'
export const CONTACT_PHONE = 'Утасны дугаарыг 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.'

/** A person's own HR records of now, the main ХХК's first: what they fill in goes on each */
export const ownRecords = (s: Pick<State, 'people' | 'employees'>, me: Id) =>
  (s.people.find(p => p.id === me)?.companies ?? []).flatMap(c => s.employees.filter(e => e.company === c && e.user === me && current(e)))

/** What every record should have is still on none of theirs. A clan name, a trade: only for whoever has one. */
export function ownMissing(s: State) {
  const mine = ownRecords(s, s.me)
  return mine.length > 0 && (['regNo', 'address', 'education', 'contact'] as const).some(k => mine.every(e => !e[k]))
}

/** Why what they filled in cannot be kept, and at which answer; null when it can. The server asks this too (api.ts, own). */
export function ownWrong(s: Pick<State, 'people' | 'employees'>, me: Id, data: unknown): { error: string; field?: string } | null {
  const mine = ownRecords(s, me)
  if (!mine.length) return { error: 'Таны бүртгэл Хүний нөөцөд алга. Хүний нөөцдөө хандана уу.' }
  const bad = { error: 'Хүсэлт буруу байна.' }
  const map = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const line = (v: unknown) => typeof v === 'string' && v === v.trim() && v.length <= 200
  if (!map(data)) return bad
  const { contact, ...rest } = data
  if (!Object.entries(rest).every(([k, v]) => (OWN_DATA as readonly string[]).includes(k) && line(v))) return bad
  if ('contact' in data) {
    if (!map(contact) || Object.keys(contact).sort().join() !== 'name,phone,relation' || !Object.values(contact).every(line)) return bad
    if (Object.values(contact).some(Boolean)) {
      if (!contact.name) return { error: CONTACT_NAME, field: 'contact' }
      if (!/^\d{8}$/.test(contact.phone as string)) return { error: CONTACT_PHONE, field: 'contact' }
    }
  }
  if ('regNo' in data) {
    // Written once: attendance finds a person by it (server/api.ts, gateOf)
    if (mine.some(e => e.regNo)) return { error: 'Регистрийн дугаарыг Хүний нөөц өөрчилнө.', field: 'regNo' }
    if (readRegNo(data.regNo as string)?.value !== data.regNo) return { error: REG_NO, field: 'regNo' }
    if (s.employees.some(e => e.regNo === data.regNo && mine.some(m => m.company === e.company)))
      return { error: 'Энэ регистрийн дугаар өөр ажилтанд бүртгэлтэй байна. Хүний нөөцдөө хандана уу.', field: 'regNo' }
  }
  return null
}

/** As the record keeps it: an emptied answer is taken out of it */
export const ownPatch = (d: OwnData): OwnData =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (typeof v === 'string' ? v : v?.name) ? v : undefined]))

/** HR data of the person's ХХК, plus lookups. Cached per state object, like scoped(). */
export interface HrScoped {
  employees: Employee[]
  departments: State['departments']
  positions: State['positions']
  docTypes: DocType[]
  dept: (id: Id) => State['departments'][number] | undefined
  position: (id: Id) => State['positions'][number] | undefined
  employee: (id: Id) => Employee | undefined
  /** People holding each position now */
  filled: Map<Id, number>
}
const cache = new WeakMap<State, HrScoped>()
export function hrScoped(s: State): HrScoped {
  let v = cache.get(s)
  if (!v) {
    const mine = here(s)
    const departments = s.departments.filter(d => mine.includes(d.company))
    const positions = s.positions.filter(p => mine.includes(p.company))
    const employees = s.employees.filter(e => mine.includes(e.company))
    const filled = new Map<Id, number>()
    for (const e of employees) if (current(e)) filled.set(e.position, (filled.get(e.position) ?? 0) + 1)
    v = {
      employees, departments, positions, filled,
      docTypes: s.docTypes.filter(t => mine.includes(t.company)),
      dept: id => departments.find(d => d.id === id),
      position: id => positions.find(p => p.id === id),
      employee: id => employees.find(e => e.id === id),
    }
    cache.set(s, v)
  }
  return v
}
