// Checks the server (server/api.ts) by itself, with a database in memory: founding, signing in, who gets which records,
// who may change what, two people changing one record, Ирц by rights (Timely is made up here), and the browser's side of
// sharing (src/lib/merge.ts) against it. No browser and no network:
//   node web/scripts/server-test.ts
// Before a deploy that changes a query, the same checks against Cloudflare's own database (scripts/d1-rest.ts), in an
// empty one made for the test and removed after:
//   NODE_USE_ENV_PROXY=1 node web/scripts/server-test.ts --d1=gobi-erp-test
import { createHash, randomBytes } from 'node:crypto'
import { handleApi, type ApiEnv } from '../server/api.ts'
import type { About, FileStore } from '../server/files.ts'
import { openDb } from '../server/sqlite.ts'
import { forget } from '../server/timely.ts'
import { restDb } from './d1-rest.ts'
import { PRESETS, NO_ACCESS, grants } from '../src/lib/access.ts'
import { Mirror, type Answer, type Change } from '../src/lib/merge.ts'
import { diff, type Op } from '../src/lib/patch.ts'
import { alertsOf } from '../src/lib/hr.ts'
import { LISTS, MAPS, type Shared, type Table } from '../src/lib/tables.ts'
import type { Access, Employee, Person, State } from '../src/lib/types.ts'

let failed = 0
let passed = 0
function ok(cond: unknown, what: string) {
  if (cond) passed++
  else {
    failed++
    console.log(`  FAIL ${what}`)
  }
}

const CODE = 'test-code-0123456789abcdef'
const b64 = (n: number, fill: number) => Buffer.alloc(n, fill).toString('base64')
/** What a browser would send for a password: here any 32 bytes, the same for the same word */
const hashOf = (password: string) => Buffer.from(password.padEnd(32, '.').slice(0, 32)).toString('base64')
const SALT = b64(16, 7)

type Row = [c: Table, id: string, pos: number, data: unknown]
/** A browser as far as the server sees one: its cookies, the last change it saw, and the records it holds */
class Browser {
  cookies = new Map<string, string>()
  since = 0
  scope = ''
  recs = new Map<string, unknown>()
  env: ApiEnv
  constructor(env: ApiEnv) {
    this.env = env
  }
  async call(method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}) {
    const req = new Request(`https://erp.test/api/${path}`, { method, headers: { ...this.cookie(), 'sec-fetch-site': 'same-origin', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const res = (await handleApi(req, this.env))!
    const set = res.headers.getSetCookie()
    for (const c of set) {
      const [, name, value] = /^(\w+)=([^;]*)/.exec(c)!
      if (/Max-Age=0\b/.test(c)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    const j = await res.json().catch(() => null)
    return { status: res.status, j, set }
  }
  cookie = () => ({ cookie: [...this.cookies].map(c => c.join('=')).join('; ') })
  /** A file as it goes up or comes down: its bytes, not JSON */
  async file(method: 'GET' | 'PUT', id: string, body?: Uint8Array, headers: Record<string, string> = {}) {
    const req = new Request(`https://erp.test/api/files/${id}`, { method, headers: { ...this.cookie(), 'sec-fetch-site': 'same-origin', ...headers }, body })
    const res = (await handleApi(req, this.env))!
    return { status: res.status, bytes: res.status === 200 && method === 'GET' ? new Uint8Array(await res.arrayBuffer()) : undefined, type: res.headers.get('content-type'), tag: res.headers.get('etag'), j: res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => null) : null }
  }
  take(j: { seq: number; scope: string; full: boolean; rows: Row[] }) {
    if (j.full) this.recs.clear()
    for (const [c, id, , data] of j.rows) {
      if (data === null) this.recs.delete(`${c} ${id}`)
      else this.recs.set(`${c} ${id}`, data)
    }
    this.since = j.seq
    this.scope = j.scope
  }
  async pull() {
    const r = await this.call('GET', `sync?since=${this.since}&scope=${encodeURIComponent(this.scope)}`)
    if (r.status === 200) this.take(r.j)
    return r
  }
  /** Sends changes; returns what was refused */
  async push(changes: { c: Table; id: string; ops?: Op[]; gone?: true; pos?: number }[]) {
    const r = await this.call('POST', 'sync', { since: this.since, scope: this.scope, changes })
    if (r.status === 200) this.take(r.j)
    return r
  }
  put = (c: Table, rec: { id: string }, pos = 0) => this.push([{ c, id: rec.id, ops: [[[], rec]], pos }])
  /** Changes a record it holds, sending only what differs */
  edit<T>(c: Table, id: string, f: (r: T) => T) {
    const old = this.recs.get(`${c} ${id}`) as T
    return this.push([{ c, id, ops: diff(old, f(old)) }])
  }
  get = <T>(c: Table, id: string) => this.recs.get(`${c} ${id}`) as T | undefined
  ids = (c: Table) => [...this.recs.keys()].filter(k => k.startsWith(`${c} `)).map(k => k.slice(c.length + 1)).sort()
  async login(login: string, password: string) {
    return this.call('POST', 'login', { login, hash: hashOf(password) })
  }
}

/** The app as it runs in a browser, as far as sharing goes: its state, and the mirror of the server's records (lib/merge.ts) */
class App extends Browser {
  mirror = new Mirror()
  state = { ...Object.fromEntries(LISTS.map(c => [c, []])), ...Object.fromEntries(MAPS.map(c => [c, {}])) } as unknown as Shared
  /** How many changes the last round sent */
  sentCount = 0
  /** One round: sends what is unsent, takes the answer in. `during` runs while the request is on its way. */
  async sync(during?: () => void) {
    const changes: Change[] = this.mirror.pending(this.state)
    const sent = this.mirror.sentOf(this.state, changes)
    this.sentCount = changes.length
    const asked = changes.length
      ? this.call('POST', 'sync', { since: this.mirror.since, scope: this.mirror.scope, changes })
      : this.call('GET', `sync?since=${this.mirror.since}&scope=${encodeURIComponent(this.mirror.scope)}`)
    during?.()
    const r = await asked
    if (r.status === 200) this.state = this.mirror.merge(this.state, r.j as Answer, sent)
    return r
  }
  /** Changes one list of the state, as an action of the store does */
  list<T>(c: Table, f: (list: T[]) => T[]) {
    this.state = { ...this.state, [c]: f((this.state as unknown as Record<string, T[]>)[c]) }
  }
  titles = () => (this.state.tasks as { title: string; company: string }[]).filter(t => t.company === 'c1').map(t => t.title).join(' ')
}

const person = (id: string, given: string, company: string, login: string, access: Access): Person =>
  ({ id, given, family: 'Туршилт', role: 'Ажилтан', team: 'Баг', email: '', companies: [company], presence: 'away', hue: 'blue', capacity: 40, account: { login, active: true, access: { [company]: access } } as Person['account'] })
const preset = (key: string) => ({ ...PRESETS.find(p => p.key === key)!.access })
const employee = (id: string, company: string, user: string | undefined, given: string, more: Partial<Employee> = {}): Employee =>
  ({ id, company, user, code: `Т-${id}`, family: 'Овог', given, regNo: `УБ900101${id.replace(/\D/g, '').padStart(2, '0')}`, phone: '99112233', dept: 'd1', position: 'o1', hired: '2025-01-01', contract: { kind: 'open', no: '1', start: '2025-01-01' }, status: 'active', moves: [], files: [], hue: 'blue', ...more })

async function main() {
  const d1 = process.argv.find(a => a.startsWith('--d1='))?.slice(5)
  // The files in memory, as a store keeps them
  const kept = new Map<string, { body: ArrayBuffer; about: About }>()
  const FILES: FileStore = { get: async id => kept.get(id) ?? null, put: async (id, body, about) => void kept.set(id, { body, about }) }
  const env: ApiEnv = { DB: d1 ? await restDb(d1) : openDb(':memory:'), ATTENDANCE_CODE: CODE, FILES }
  const admin = new Browser(env)

  console.log('Founding')
  let r = await admin.call('GET', 'state')
  ok(r.status === 200 && r.j.server && !r.j.started && r.j.me === null && r.j.code === true, 'a fresh database says: a server, not started, nobody signed in, a code is needed')
  const founder = person('u1', 'Админ', 'c1', 'admin', preset('director'))
  const founding = [
    { c: 'companies', id: 'c1', ops: [[[], { id: 'c1', name: 'Туршилт ХХК', hue: 'blue', code: 'ТУ' }]], pos: 1 },
    { c: 'people', id: 'u1', ops: [[[], founder]], pos: 1 },
    { c: 'roles', id: 'c1', ops: [[[], { finance: 'u1', legal: 'u1', clerk: 'u1', director: 'u1', supply: 'u1' }]] },
    { c: 'docTypes', id: 'dt1', ops: [[[], { id: 'dt1', company: 'c1', name: 'Иргэний үнэмлэх', required: true, expires: true }]], pos: 1 },
  ]
  r = await admin.call('POST', 'setup', { code: 'wrong', login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding })
  ok(r.status === 401 && r.j.field === 'code', 'the wrong code founds nothing')
  r = await admin.call('POST', 'setup', { login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding })
  ok(r.status === 401, 'no code founds nothing')
  r = await new Browser({ ...env, ATTENDANCE_CODE: '' }).call('POST', 'setup', { code: '', login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding })
  ok(r.status === 503, 'a server with no code set cannot be founded at all')
  r = await admin.call('POST', 'setup', { code: 'TEST-code 0123456789abcdef', login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding }, { 'sec-fetch-site': 'cross-site' })
  ok(r.status === 403, 'another site cannot found it')
  r = await admin.call('POST', 'setup', { code: 'TEST-code 0123456789abcdef', login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding })
  ok(r.status === 200 && r.j.me === 'u1' && /HttpOnly/.test(r.set[0]) && /Secure/.test(r.set[0]) && /SameSite=Strict/.test(r.set[0]), 'the right code (however typed) founds it and signs the founder in with a cookie scripts cannot read')
  r = await new Browser(env).call('POST', 'setup', { code: CODE, login: 'other', salt: SALT, hash: hashOf('pass1234'), changes: founding.map(ch => (ch.c === 'people' ? { ...ch, id: 'u9', ops: [[[], { ...founder, id: 'u9' }]] } : ch)) })
  ok(r.status === 409, 'it is founded once only')
  r = await admin.call('GET', 'state')
  ok(r.j.started && r.j.me === 'u1', 'state: started, the founder signed in')
  r = await admin.pull()
  ok(r.status === 200 && r.j.full && admin.ids('companies').length === 1 && admin.ids('docTypes').length === 1 && admin.get<Record<string, string>>('roles', 'c1')?.director === 'u1', 'the founder gets the founding records')
  const me = admin.get<Person>('people', 'u1')!
  ok(me.account?.sysadmin === true && me.account.active && !('hash' in me.account) && !('salt' in me.account), 'the founder is the system admin; no password hash or salt in the record')

  // The owner may have the door opened for a while: then no code is asked, until the time is up
  {
    const open: ApiEnv = { DB: openDb(':memory:'), ATTENDANCE_CODE: CODE }
    const first = new Browser(open)
    await first.call('GET', 'state')
    const until = (n: number) => open.DB!.prepare(`INSERT INTO meta (k, v) VALUES ('open', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`).bind(Math.floor(Date.now() / 1000) + n).all()
    await until(-60)
    ok((await first.call('GET', 'state')).j.code === true && (await first.call('POST', 'setup', { login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding })).status === 401, 'a door whose time is up asks for the code again')
    await until(3600)
    ok((await first.call('GET', 'state')).j.code === false, 'while the door is open, the page is told no code is needed')
    r = await first.call('POST', 'setup', { login: 'admin', salt: SALT, hash: hashOf('pass1234'), changes: founding })
    ok(r.status === 200 && r.j.me === 'u1', 'and the system is founded without one')
    r = await new Browser(open).call('POST', 'setup', { login: 'other', salt: SALT, hash: hashOf('pass1234'), changes: founding.map(ch => (ch.c === 'people' ? { ...ch, id: 'u9', ops: [[[], { ...founder, id: 'u9' }]] } : ch)) })
    ok(r.status === 409 && (await new Browser(open).call('GET', 'state')).j.code === false, 'still once only: the open door lets nobody found it a second time')
  }

  console.log('Signing in')
  const anon = new Browser(env)
  r = await anon.pull()
  ok(r.status === 401 && r.j.signedOut, 'nobody signed in gets no data')
  r = await anon.call('POST', 'login/salt', { login: 'admin' })
  ok(r.j.salt === SALT, 'a login gets its salt')
  const fake1 = (await anon.call('POST', 'login/salt', { login: 'nobody' })).j.salt
  const fake2 = (await anon.call('POST', 'login/salt', { login: 'nobody' })).j.salt
  ok(/^[A-Za-z0-9+/]{22}==$/.test(fake1) && fake1 === fake2 && fake1 !== SALT, 'a login nobody has gets a salt too, the same each time')
  r = await anon.login('admin', 'wrong')
  ok(r.status === 401 && r.j.wrong && !r.j.wait, 'a wrong password is refused')
  r = await anon.login('nobody', 'pass1234')
  ok(r.status === 401 && r.j.wrong, 'a wrong login is refused the same way')
  for (let i = 0; i < 3; i++) await anon.login('admin', 'wrong')
  r = await anon.login('admin', 'wrong')
  ok(r.status === 401 && r.j.wait === 30, 'the fifth wrong password makes the next try wait 30 seconds')
  r = await anon.login('admin', 'pass1234')
  ok(r.status === 429 && r.j.wait > 0, 'while waiting, even the right password is not tried')
  await env.DB!.prepare(`UPDATE accounts SET until = 0 WHERE login = 'admin'`).all()
  r = await anon.login('admin', 'pass1234')
  ok(r.status === 200 && r.j.me === 'u1', 'the right password signs in')
  r = await anon.pull()
  ok(r.status === 200 && anon.ids('people').length === 1, 'and the data comes')
  r = await anon.call('POST', 'logout', {})
  ok(r.status === 200 && (await anon.pull()).status === 401, 'signed out: no data any more')
  r = await admin.call('POST', 'sync', { since: 0, scope: '', changes: [] }, { 'content-type': 'text/plain' })
  ok(r.status === 403, 'a request that is not JSON changes nothing')

  console.log('People and rights')
  const invite = (who: Browser, p: Person, password = 'pass1234') => who.call('POST', 'invite', { person: p, salt: SALT, hash: hashOf(password), pos: 5 })
  r = await invite(admin, person('u2', 'Хүний нөөц', 'c1', 'keeper', preset('hr')))
  ok(r.status === 200, 'the admin adds a person')
  r = await invite(admin, person('u3', 'Ажилтан', 'c1', 'staff', NO_ACCESS))
  ok(r.status === 200, 'and another')
  r = await invite(admin, person('u4', 'Давхар', 'c1', 'staff', NO_ACCESS))
  ok(r.status === 409, 'a login already taken is refused')
  r = await invite(admin, { ...person('u5', 'Хуурамч', 'c1', 'fake', preset('director')), account: { login: 'fake', active: true, sysadmin: true, access: { c1: preset('director'), c2: preset('director') } } as Person['account'] })
  await admin.pull()
  const u5 = admin.get<Person>('people', 'u5')
  ok(r.status === 200 && !u5?.account?.sysadmin && Object.keys(u5?.account?.access ?? {}).join() === 'c1', 'an invited person never comes as a system admin, nor with rights in another ХХК')
  const hr = new Browser(env)
  const staff = new Browser(env)
  ok((await hr.login('keeper', 'pass1234')).status === 200 && (await staff.login('staff', 'pass1234')).status === 200, 'both sign in')
  await hr.pull()
  await staff.pull()
  r = await invite(staff, person('u6', 'Зөвшөөрөлгүй', 'c1', 'nope', NO_ACCESS))
  ok(r.status === 403, 'a person without the right adds nobody')
  ok(staff.ids('people').join() === 'u2,u3,u5' && hr.ids('people').join() === 'u2,u3,u5', 'everyone of the ХХК sees its people, but not the system admin: the owner\'s own way in')
  ok((await admin.pull()).status === 200 && admin.ids('people').join() === 'u1,u2,u3,u5', 'the system admin sees everyone')
  const loginOf = (b: Browser, id: string) => b.get<Person>('people', id)?.account?.login
  ok(loginOf(staff, 'u3') === 'staff' && loginOf(staff, 'u2') === '' && loginOf(hr, 'u3') === 'staff' && loginOf(hr, 'u5') === '' && loginOf(admin, 'u2') === 'keeper',
    'a login, now the phone number, goes only to its person and whoever manages their account (docs/decisions.md, 2026-12-13)')
  r = await staff.edit<Person>('people', 'u3', p => ({ ...p, account: { ...p.account!, access: { c1: preset('director') } } }))
  ok(r.j.refused.length === 1 && !staff.get<Person>('people', 'u3')?.account?.access.c1.admin, 'nobody gives themself rights; the record comes back as it is')
  r = await staff.edit<Person>('people', 'u3', p => ({ ...p, account: { ...p.account!, sysadmin: true } }))
  ok(r.j.refused.length === 1, 'nor makes themself the system admin')
  r = await staff.edit<Person>('people', 'u2', p => ({ ...p, given: 'Өөр' }))
  ok(r.j.refused.length === 1, "nor changes someone else's name")
  r = await staff.edit<Person>('people', 'u3', p => ({ ...p, given: 'Шинэ нэр', presence: 'online', account: { ...p.account!, toured: true } }))
  ok(r.j.refused.length === 0 && staff.get<Person>('people', 'u3')?.given === 'Шинэ нэр', 'but their own name, presence and first sign-in mark, yes')
  await admin.pull()
  r = await admin.edit<Person>('people', 'u3', p => ({ ...p, account: { ...p.account!, access: { c1: preset('head') } } }))
  ok(r.j.refused.length === 0, 'the admin changes their rights')
  r = await staff.pull()
  ok(r.j.full === true && staff.get<Person>('people', 'u3')?.account?.access.c1.hr === 'team', 'whose rights changed is sent everything afresh')
  r = await admin.edit<Person>('people', 'u1', p => ({ ...p, account: { ...p.account!, active: false } }))
  ok(r.j.refused[0]?.[2] === 'Өөрийгөө идэвхгүй болгох боломжгүй.', 'nobody stops themself from signing in')
  r = await admin.edit<Person>('people', 'u5', p => ({ ...p, account: { ...p.account!, login: 'keeper' } }))
  ok(r.j.refused[0]?.[2] === 'Энэ утасны дугаар өөр хүнд бүртгэлтэй байна.', "a login is not renamed to someone else's")
  r = await admin.edit<Person>('people', 'u5', p => ({ ...p, account: { ...p.account!, login: 'renamed' } }))
  const fake = new Browser(env)
  ok(r.j.refused.length === 0 && (await fake.login('fake', 'pass1234')).status === 401 && (await fake.login('renamed', 'pass1234')).status === 200, 'renamed, the person signs in with the new login only')
  r = await admin.edit<Person>('people', 'u5', p => ({ ...p, account: { ...p.account!, active: false } }))
  ok(r.j.refused.length === 0 && (await fake.pull()).status === 401 && (await fake.login('renamed', 'pass1234')).status === 403, 'made inactive, they are signed out at once and cannot sign in')
  r = await invite(admin, person('u40', 'Утастай', 'c1', '88110066', NO_ACCESS))
  ok(r.status === 200 && (await new Browser(env).login('88110066', 'pass1234')).status === 200, 'a phone number signs in as a login of the time before does')
  await admin.pull()
  r = await admin.edit<Person>('people', 'u40', p => ({ ...p, account: { ...p.account!, login: '9911 22' } }))
  ok(r.j.refused[0]?.[2] === 'Утасны дугаарыг 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.', 'a number in a shape no login has is refused, said in phone words')

  // Taken off the system (Удирдлага → Устгах, docs/decisions.md, 2026-12-14): the record stays, the number goes free
  r = await invite(admin, person('u41', 'Устгах', 'c1', '88110077', NO_ACCESS))
  const removed = new Browser(env)
  ok(r.status === 200 && (await removed.login('88110077', 'pass1234')).status === 200, 'someone to remove signs in')
  await admin.pull()
  await staff.pull()
  const removal = (p: Person): Person => ({ ...p, account: { ...p.account!, removed: '2026-12-14T09:00:00.000Z', active: false, login: '' } })
  const back = (p: Person): Person => ({ ...p, account: { ...p.account!, removed: undefined, active: true, login: '88110077' } })
  r = await staff.edit<Person>('people', 'u41', removal)
  ok(r.j.refused.length === 1 && (await removed.pull()).status === 200, 'a person without the right removes nobody')
  r = await admin.edit<Person>('people', 'u1', removal)
  ok(r.j.refused[0]?.[2] === 'Өөрийгөө устгах боломжгүй.', 'nobody removes themself')
  r = await admin.edit<Person>('people', 'u41', p => ({ ...p, account: { ...p.account!, removed: '2026-12-14T09:00:00.000Z' } }))
  ok(r.j.refused.length === 1 && (await removed.pull()).status === 200, 'removed yet still let in: refused')
  r = await admin.edit<Person>('people', 'u41', p => ({ ...p, account: { ...p.account!, removed: '2026-12-14T09:00:00.000Z', active: false } }))
  ok(r.j.refused.length === 1, 'removed yet still holding the number: refused')
  r = await admin.edit<Person>('people', 'u41', p => ({ ...p, account: { ...p.account!, login: '' } }))
  ok(r.j.refused[0]?.[2] === 'Утасны дугаарыг 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.', 'only someone removed is left without a number')
  r = await admin.edit<Person>('people', 'u41', removal)
  ok(r.j.refused.length === 0 && (await removed.pull()).status === 401 && (await removed.login('88110077', 'pass1234')).status === 401 && (await removed.login('removed:u41', 'pass1234')).status !== 200,
    'removed: signed out at once, and neither their number nor anything else signs them in')
  await staff.pull()
  ok(staff.get<Person>('people', 'u41')?.account?.removed && staff.get<Person>('people', 'u41')?.given === 'Устгах', 'the others keep the record, so the name stays on what they did')
  r = await admin.edit<Person>('people', 'u41', back)
  ok(r.j.refused.length === 0 && !admin.get<Person>('people', 'u41')?.account?.removed && (await removed.login('88110077', 'pass1234')).status === 200, 'brought straight back (Буцаах), they sign in with their number again')
  r = await admin.edit<Person>('people', 'u41', removal)
  ok(r.j.refused.length === 0, 'and removed again')
  r = await invite(admin, person('u42', 'Шинэ', 'c1', '88110077', NO_ACCESS))
  ok(r.status === 200 && (await new Browser(env).login('88110077', 'pass1234')).status === 200, 'their number is free for someone new')
  await admin.pull()
  r = await admin.edit<Person>('people', 'u41', back)
  ok(r.j.refused[0]?.[2] === 'Энэ утасны дугаар өөр хүнд бүртгэлтэй байна.' && admin.get<Person>('people', 'u41')?.account?.removed, 'once the number is someone else\'s, they do not come back with it')

  console.log('Access given by Хүний нөөц (docs/decisions.md, 2026-12-24)')
  {
    const byLink = (who: Browser, id: string, login: string, access: Access) => who.call('POST', 'invite', { person: person(id, 'Хүний нөөцөөс', 'c1', login, access), pos: 9 })
    const refused = async (who: Browser, id: string, at: string[], value: unknown) => (await who.push([{ c: 'people', id, ops: [[['account', ...at], value]] }])).j.refused.length === 1
    const status = async (who: Browser, id: string) => (await who.call('POST', 'link/new', { who: id })).status
    const setPassword = async (who: Browser, id: string) => (await who.call('POST', 'password', { who: id, salt: SALT, hash: hashOf('taken1234') })).status
    await hr.pull()
    r = await byLink(hr, 'u43', '88110088', NO_ACCESS)
    const newcomer = new Browser(env)
    ok(r.status === 200 && /^[A-Za-z0-9]{12}$/.test(r.j.link) && (await newcomer.call('POST', 'link/use', { token: r.j.link, salt: SALT, hash: hashOf('mine1234') })).status === 200, 'Хүний нөөц gives an employee access, and the link it hands over lets them in')
    ok((await byLink(hr, 'u44', '88110099', preset('director'))).status === 403, "but nobody a director's rights")
    await hr.pull()
    ok(loginOf(hr, 'u43') === '88110088' && !hr.get('people', 'u44'), 'it sees the number it gave access with')
    ok(!(await refused(hr, 'u43', ['access', 'c1'], preset('clerk'))) && !(await refused(hr, 'u43', ['access', 'c1'], preset('hr'))) && (await refused(hr, 'u43', ['access', 'c1'], preset('director'))), 'it changes rights up to its own, never to Удирдлага')
    ok((await refused(hr, 'u43', ['access', 'c2'], NO_ACCESS)) && (await refused(hr, 'u43', ['sysadmin'], true)), 'nor in a ХХК it does not work in, nor to the system admin')
    ok((await refused(hr, 'u2', ['access', 'c1'], preset('director'))) && (await refused(hr, 'u2', ['access', 'c1'], NO_ACCESS)), 'nor its own, up or down')
    ok((await refused(hr, 'u5', ['active'], true)) && (await refused(hr, 'u5', ['access', 'c1'], NO_ACCESS)) && (await refused(hr, 'u5', ['login'], '88110055')) && (await status(hr, 'u5')) === 403 && (await setPassword(hr, 'u5')) === 403,
      'a director, stopped or not, stays out of its reach: rights, number, link and password')
    ok((await status(hr, 'u1')) === 403 && (await setPassword(hr, 'u1')) === 403, 'so does the system admin')
    ok(!(await refused(hr, 'u43', ['login'], '88110099')) && !(await refused(hr, 'u43', ['active'], false)) && !(await refused(hr, 'u43', ['active'], true)) && (await status(hr, 'u43')) === 200, 'for anyone else it changes the number, stops and lets sign in, and makes a new link')
    await admin.pull()
    ok(!(await refused(admin, 'u43', ['access', 'c1'], { ...NO_ACCESS, hr: 'team', hrEdit: true })) && (await newcomer.login('88110099', 'mine1234')).status === 200 && (await byLink(newcomer, 'u44', '88110044', NO_ACCESS)).status === 403 && (await status(newcomer, 'u3')) === 403,
      "someone who keeps only their team's records gives nobody access")
    ok(!(await refused(admin, 'u43', ['access', 'c1'], { ...preset('hr'), docs: 'none', docsEdit: false })) && (await byLink(newcomer, 'u44', '88110044', preset('clerk'))).status === 403 && (await status(newcomer, 'u2')) === 403 && (await byLink(newcomer, 'u44', '88110044', NO_ACCESS)).status === 200,
      'without the right to documents it gives nobody that right, nor makes a link for someone who has it')
    const keeper = { ...preset('hr'), docsEdit: false }
    ok(!grants({ ...keeper, docs: 'team' }, { ...NO_ACCESS, docs: 'all' }) && !grants({ ...keeper, attendance: 'team' }, { ...NO_ACCESS, attendance: 'all' }) && !grants(keeper, { ...NO_ACCESS, docsEdit: true })
      && !grants({ ...keeper, hrEdit: false }) && grants(keeper, { ...NO_ACCESS, docs: 'all', attendance: 'all' }), 'each right by itself: none wider than its own, and only from someone who keeps the records')
    await hr.pull()
    r = await hr.edit<Person>('people', 'u43', p => ({ ...p, account: { ...p.account!, removed: '2026-12-24T09:00:00.000Z', active: false, login: '' } }))
    ok(r.j.refused.length === 0 && (await newcomer.pull()).status === 401, 'it takes someone who left off the system')
  }

  console.log('Passwords')
  r = await staff.call('POST', 'password', { who: 'u3', salt: SALT, hash: hashOf('newpass99'), old: hashOf('wrong') })
  ok(r.status === 401 && r.j.field === 'old', 'a new password of one\'s own needs the present one')
  const staff2 = new Browser(env)
  await staff2.login('staff', 'pass1234')
  r = await staff.call('POST', 'password', { who: 'u3', salt: SALT, hash: hashOf('newpass99'), old: hashOf('pass1234') })
  ok(r.status === 200 && (await staff.pull()).status === 200 && (await staff2.pull()).status === 401, 'changed: this browser stays signed in, the others are signed out')
  ok((await staff2.login('staff', 'pass1234')).status === 401 && (await staff2.login('staff', 'newpass99')).status === 200, 'the old password no longer signs in; the new one does')
  r = await staff.call('POST', 'password', { who: 'u2', salt: SALT, hash: hashOf('hacked123') })
  ok(r.status === 403, "nobody sets someone else's password without managing their account")
  r = await admin.call('POST', 'password', { who: 'u2', salt: SALT, hash: hashOf('byadmin12') })
  ok(r.status === 200 && (await hr.pull()).status === 401 && (await hr.login('keeper', 'byadmin12')).status === 200, 'the admin sets one for them: they are signed out and sign in with it')
  await hr.pull()


  console.log('Who gets which records')
  // u1 admin (director), u2 Хүний нөөц, u3 a branch head, u7 plain staff under u3, u8 staff of another ХХК
  r = await invite(admin, person('u7', 'Доор', 'c1', 'under', NO_ACCESS))
  const under = new Browser(env)
  await under.login('under', 'pass1234')
  await under.pull()
  r = await admin.push([
    { c: 'departments', id: 'd1', ops: [[[], { id: 'd1', company: 'c1', name: 'Борлуулалт', code: 'БОР' }]], pos: 1 },
    { c: 'positions', id: 'o1', ops: [[[], { id: 'o1', company: 'c1', dept: 'd1', name: 'Менежер', quota: 3 }]], pos: 1 },
    { c: 'employees', id: 'e1', ops: [[[], employee('e1', 'c1', 'u1', 'Админ', { manager: 'none' })]], pos: 1 },
    { c: 'employees', id: 'e3', ops: [[[], employee('e3', 'c1', 'u3', 'Дарга', { manager: 'e1' })]], pos: 2 },
    { c: 'employees', id: 'e7', ops: [[[], employee('e7', 'c1', 'u7', 'Доор', { manager: 'e3' })]], pos: 3 },
    { c: 'employees', id: 'e9', ops: [[[], employee('e9', 'c1', undefined, 'Бүртгэлгүй', { manager: 'e1' })]], pos: 4 },
  ])
  ok(r.j.refused.length === 0, 'the admin fills in the structure and the employees')
  await hr.pull()
  ok(hr.ids('employees').length === 4 && hr.get<Employee>('employees', 'e7')?.regNo !== '', 'Хүний нөөц gets every record whole')
  r = await staff.pull()
  ok(r.j.full === true, 'the head, who got people under them, is sent everything afresh')
  const [h3, h7, h9] = ['e3', 'e7', 'e9'].map(id => staff.get<Employee>('employees', id)!)
  ok(h3.regNo && h7.regNo && !h3.card && !h7.card, 'the head gets their own record and their people\'s whole')
  ok(h9.card === true && h9.regNo === '' && h9.phone === '' && h9.moves.length === 0 && h9.given === 'Бүртгэлгүй' && h9.manager === 'e1', 'and of the others only their place in the structure')
  await under.pull()
  ok(under.ids('employees').length === 4 && ['e1', 'e3', 'e7', 'e9'].every(id => under.get<Employee>('employees', id)?.card), 'plain staff get only places in the structure, of their own record too')
  r = await under.edit<Employee>('employees', 'e7', e => ({ ...e, phone: '88001122' }))
  ok(r.j.refused.length === 1, 'and change no record')
  r = await under.edit<Employee>('employees', 'e7', e => ({ ...e, given: 'Шинэ' }))
  ok(r.j.refused.length === 0, 'except their own name, which follows their profile')
  r = await staff.edit<Employee>('employees', 'e7', e => ({ ...e, phone: '88001122' }))
  ok(r.j.refused.length === 1, 'seeing a record is not keeping it: the head changes nothing')
  r = await hr.edit<Employee>('employees', 'e7', e => ({ ...e, phone: '88001122' }))
  ok(r.j.refused.length === 0, 'Хүний нөөц does')
  r = await hr.push([{ c: 'employees', id: 'e7', ops: [[[], { ...employee('e7', 'c1', 'u7', 'Доор'), card: true }]] }])
  ok(r.j.refused.length === 1, 'a record with the personal fields kept back is never written over the whole one')

  // A second ХХК with one person who is nowhere else
  r = await admin.push([
    { c: 'companies', id: 'c2', ops: [[[], { id: 'c2', name: 'Хоёр ХХК', hue: 'green', code: 'ХО' }]], pos: 2 },
    { c: 'people', id: 'u1', ops: [[['companies'], ['c1', 'c2']]] },
    { c: 'roles', id: 'c2', ops: [[[], { finance: 'u1', legal: 'u1', clerk: 'u1', director: 'u1', supply: 'u1' }]] },
    { c: 'tasks', id: 't2', ops: [[[], { id: 't2', company: 'c2', title: 'Хоёрын ажил', status: 'todo', prio: 'low', assignees: ['u8'], due: '2026-12-01', estimate: 1, subtasks: [], comments: [], createdAt: '2026-11-15T00:00:00Z', by: 'u1' }]], pos: 1 },
  ])
  ok(r.j.refused.length === 0, 'the system admin adds a second ХХК, joins it, and adds a task there')
  r = await invite(admin, person('u8', 'Хоёрын', 'c2', 'second', NO_ACCESS))
  const second = new Browser(env)
  await second.login('second', 'pass1234')
  await second.pull()
  ok(second.ids('companies').join() === 'c2' && second.ids('tasks').join() === 't2' && second.ids('people').sort().join() === 'u8' && second.ids('employees').length === 0, 'someone of the second ХХК gets it, its task and its people, and nothing of the first')
  r = await second.call('GET', 'sync?since=0&scope=')
  ok(r.j.full && r.j.rows.length === 4 && (r.j.rows as Row[]).every(([c, id, , v]) => v !== null && !(c === 'companies' && id === 'c1')), 'and an answer with everything does not so much as name a record beyond their reach')
  await staff.pull()
  ok(!staff.get('companies', 'c2') && !staff.get('tasks', 't2') && !staff.get('people', 'u8'), 'and the first one\'s people get nothing of the second')
  r = await staff.push([{ c: 'companies', id: 'c3', ops: [[[], { id: 'c3', name: 'Гурав', hue: 'pink', code: 'ГУ' }]] }])
  ok(r.j.refused.length === 1, 'only the system admin adds a ХХК')
  r = await staff.push([{ c: 'tasks', id: 't2', ops: [[['title'], 'Эвдсэн']] }])
  ok(r.j.refused.length === 1 && !staff.get('tasks', 't2'), 'a task of a ХХК one is not in cannot be changed, though its id is known')
  r = await staff.push([{ c: 'tasks', id: 't9', ops: [[[], { id: 't9', company: 'c2', title: 'Тэнд', status: 'todo', prio: 'low', assignees: [], due: '2026-12-01', estimate: 1, subtasks: [], comments: [], createdAt: '', by: 'u3' }]] }])
  ok(r.j.refused.length === 1, 'nor a task added there')

  console.log('Work shared between two people')
  // Given by one to both: each sees it (who sees which task is checked under «Ажил: whose tasks»)
  const task = (id: string, title: string) => ({ id, company: 'c1', title, status: 'todo', prio: 'low', assignees: ['u3', 'u7'], due: '2026-12-01', estimate: 1, subtasks: [], comments: [], createdAt: '2026-11-15T00:00:00Z', by: 'u3' })
  await staff.put('tasks', task('t1', 'Нэг'), 10)
  await under.pull()
  ok(under.get<{ title: string }>('tasks', 't1')?.title === 'Нэг', 'a task one person gives another reaches them')
  // Two people change different parts of one task without seeing each other's change
  const mine = under.push([{ c: 'tasks', id: 't1', ops: [[['status'], 'doing']] }])
  const theirs = staff.push([{ c: 'tasks', id: 't1', ops: [[['title'], 'Нэг, засав']] }])
  await Promise.all([mine, theirs])
  await under.pull()
  await staff.pull()
  const t1 = under.get<{ title: string; status: string }>('tasks', 't1')!
  ok(t1.title === 'Нэг, засав' && t1.status === 'doing' && JSON.stringify(staff.get('tasks', 't1')) === JSON.stringify(t1), 'changes to different parts of one record both stay, and both browsers end alike')
  r = await under.push([{ c: 'tasks', id: 't1', gone: true }])
  await staff.pull()
  ok(r.j.refused.length === 0 && !staff.get('tasks', 't1') && !under.get('tasks', 't1'), 'a removed task goes from the others too')
  r = await staff.push([{ c: 'tasks', id: 't1', ops: [[[], task('t1', 'Буцаасан')]], pos: 10 }])
  await under.pull()
  ok(r.j.refused.length === 0 && under.get<{ title: string }>('tasks', 't1')?.title === 'Буцаасан', 'and comes back when the removal is undone')
  r = await staff.push([{ c: 'tasks', id: 't1', ops: [], pos: 3.5 }])
  const fresh = new Browser(env)
  await fresh.login('under', 'pass1234')
  r = await fresh.pull()
  ok((r.j.rows as Row[]).find(x => x[0] === 'tasks' && x[1] === 't1')?.[2] === 3.5, 'a record\'s place in its list is kept and sent')

  console.log('Chats, boards, notices')
  const chat = { id: 'ch1', kind: 'direct', members: ['u3', 'u7'], by: 'u3', created: '2026-11-15T00:00:00Z', read: {} }
  r = await staff.push([{ c: 'chats', id: 'ch1', ops: [[[], chat]], pos: 1 }, { c: 'messages', id: 'm1', ops: [[[], { id: 'm1', chat: 'ch1', by: 'u3', at: '2026-11-15T00:00:01Z', text: 'Сайн уу', refs: [], files: [] }]], pos: 1 }])
  ok(r.j.refused.length === 0, 'a new chat and its first message go together')
  await under.pull()
  await hr.pull()
  ok(under.get('chats', 'ch1') && under.get('messages', 'm1') && !hr.get('chats', 'ch1') && !hr.get('messages', 'm1'), 'the chat and its message reach its members only')
  r = await hr.push([{ c: 'messages', id: 'm9', ops: [[[], { id: 'm9', chat: 'ch1', by: 'u2', at: '2026-11-15T00:00:02Z', text: 'Сэм', refs: [], files: [] }]] }])
  ok(r.j.refused.length === 1, 'nobody writes into a chat they are not in')
  r = await hr.push([{ c: 'chats', id: 'ch1', ops: [[['members'], ['u3', 'u7', 'u2']]] }])
  ok(r.j.refused.length === 1, 'nor adds themself to it')
  // Each marks it read at the same moment: both marks stay
  await Promise.all([under.push([{ c: 'chats', id: 'ch1', ops: [[['read', 'u7'], 'T7']] }]), staff.push([{ c: 'chats', id: 'ch1', ops: [[['read', 'u3'], 'T3']] }])])
  await under.pull()
  ok(JSON.stringify(under.get<{ read: object }>('chats', 'ch1')?.read) === JSON.stringify({ u7: 'T7', u3: 'T3' }) || JSON.stringify(under.get<{ read: object }>('chats', 'ch1')?.read) === JSON.stringify({ u3: 'T3', u7: 'T7' }), 'two members marking a chat read at once both keep their mark')
  r = await under.push([{ c: 'chats', id: 'ch1', ops: [[['read', 'u3'], 'T9']] }])
  ok(r.j.refused.length === 1, "nobody marks a chat read in someone else's name")
  r = await under.push([{ c: 'messages', id: 'm1', ops: [[['text'], 'Эвдсэн']] }])
  ok(r.j.refused.length === 1, "someone else's message is not rewritten")
  r = await under.push([{ c: 'messages', id: 'm1', ops: [[['reactions', 'u7'], '👍']] }])
  ok(r.j.refused.length === 0, 'but takes one\'s own reaction')
  r = await under.push([{ c: 'messages', id: 'm1', ops: [[['reactions', 'u3'], '👎']] }])
  ok(r.j.refused.length === 1, "and not a reaction in someone else's name")
  // A member added to a running chat gets its earlier messages
  await hr.pull()
  const before = hr.since
  r = await staff.push([{ c: 'chats', id: 'ch1', ops: [[['members'], ['u3', 'u7', 'u2']], [['kind'], 'group'], [['name'], 'Гурвуулаа']] }])
  r = await hr.pull()
  ok(before > 0 && r.j.full === true && hr.get('chats', 'ch1') && hr.get('messages', 'm1'), 'someone added to a running chat is sent everything afresh, its earlier messages with it')
  r = await staff.put('drafts', { id: 'b1', company: 'c1', owner: 'u3', name: 'Миний самбар', cards: [], view: { x: 0, y: 0, z: 1 }, updated: '' } as never)
  await under.pull()
  await admin.pull()
  ok(r.j.refused.length === 0 && !under.get('drafts', 'b1') && !admin.get('drafts', 'b1'), 'a board is its owner\'s alone: not even the admin gets it')
  r = await under.put('drafts', { id: 'b2', company: 'c1', owner: 'u3', name: 'Бусдын нэрээр', cards: [], view: { x: 0, y: 0, z: 1 }, updated: '' } as never)
  ok(r.j.refused.length === 1, "nobody makes a board in someone else's name")
  r = await under.push([{ c: 'toursDone', id: 'u7', ops: [[[], ['first']]] }, { c: 'toursDone', id: 'u3', ops: [[[], ['first']]] }, { c: 'focusLog', id: 'u7|2026-11-15T01:00:00Z', ops: [[[], { at: '2026-11-15T01:00:00Z', minutes: 25, who: 'u7' }]] }])
  ok(r.j.refused.length === 1 && r.j.refused[0][1] === 'u3' && under.get('toursDone', 'u7') && under.get('focusLog', 'u7|2026-11-15T01:00:00Z'), 'the tours gone through and the focus sessions are each person\'s own')

  console.log('Documents, contracts, requests, reports')
  const doc = (id: string, to: 'all' | string[], by = 'u1') => ({ id, company: 'c1', name: `Баримт ${id}`, kind: 'order', to, by, added: '2026-11-15T00:00:00Z' })
  r = await admin.push([{ c: 'docs', id: 'dc1', ops: [[[], doc('dc1', 'all')]], pos: 1 }, { c: 'docs', id: 'dc2', ops: [[[], doc('dc2', ['u7'])]], pos: 2 }, { c: 'docs', id: 'dc3', ops: [[[], doc('dc3', [])]], pos: 3 }])
  ok(r.j.refused.length === 0, 'the office files documents')
  await under.pull(); await staff.pull(); await hr.pull(); await second.pull()
  ok(under.ids('docs').join() === 'dc1,dc2', 'staff get what is shared with everyone or with them')
  ok(staff.ids('docs').join() === 'dc1,dc2', 'the head gets their people\'s too (Бичиг хэрэг: хариуцсан ажилтны)')
  ok(hr.ids('docs').join() === 'dc1,dc2,dc3' && second.ids('docs').length === 0, 'whoever sees every document gets them all; another ХХК none')
  r = await under.push([{ c: 'docs', id: 'dc2', ops: [[['to'], 'all']] }])
  ok(r.j.refused.length === 1, 'only the office changes whom a document is shared with')
  r = await under.put('docs', doc('dc9', 'all', 'u7') as never)
  ok(r.j.refused.length === 1, 'and only the office files one')
  r = await admin.push([{ c: 'docs', id: 'dc2', ops: [[['to'], []]] }])
  await under.pull()
  ok(!under.get('docs', 'dc2'), 'a document no longer shared with someone goes from their browser')
  const contract = { id: 'ct1', company: 'c1', title: 'Гэрээ', party: 'Нөгөө тал', kind: 'work', owner: 'u7', stage: 'draft', agreed: [], asked: [], clauses: [], versions: [], events: [], created: '', updated: '' }
  r = await under.put('contracts', contract as never)
  await staff.pull(); await hr.pull(); await admin.pull()
  ok(r.j.refused.length === 0 && staff.get('contracts', 'ct1') && hr.get('contracts', 'ct1') && admin.get('contracts', 'ct1'), 'a contract reaches its writer, their head, the office and the process\'s people')
  r = await invite(admin, person('u10', 'Гадна', 'c1', 'outside', NO_ACCESS))
  const outside = new Browser(env)
  await outside.login('outside', 'pass1234')
  await outside.pull()
  ok(!outside.get('contracts', 'ct1'), 'and nobody else')
  r = await outside.push([{ c: 'contracts', id: 'ct1', ops: [[['title'], 'Эвдсэн']] }])
  ok(r.j.refused.length === 1, 'who cannot see a contract cannot change it')
  r = await under.push([{ c: 'contracts', id: 'ct1', ops: [[['asked'], [{ to: 'u10' }]]] }])
  await outside.pull()
  ok(outside.get('contracts', 'ct1'), 'asked for an opinion, they get it')
  const leave = { id: 'hq1', company: 'c1', by: 'u7', kind: 'leave', status: 'open', step: 0, manager: 'u3', from: '2026-12-01', to: '2026-12-05', days: 5, note: 'Хувийн шалтгаан', history: [{ what: 'sent', by: 'u7', at: '' }] }
  r = await under.put('hrRequests', leave as never)
  await staff.pull(); await outside.pull(); await admin.pull()
  ok(r.j.refused.length === 0 && staff.get('hrRequests', 'hq1') && admin.get('hrRequests', 'hq1') && !outside.get('hrRequests', 'hq1'), 'a leave request reaches the asker, their manager and the steps\' people')
  r = await admin.push([{ c: 'hrRequests', id: 'hq1', ops: [[['order'], 'dc5'], [['step'], 2]] }])
  await outside.pull()
  const away = outside.get<{ note?: string; from: string; history: unknown[] }>('hrRequests', 'hq1')
  ok(away && away.note === undefined && away.from === '2026-12-01' && away.history.length === 0, 'once the director has signed it, everyone of the ХХК gets when the person is away, without the note or the history')
  r = await outside.push([{ c: 'hrRequests', id: 'hq1', ops: [[['status'], 'canceled']] }])
  ok(r.j.refused.length === 1, 'and cannot change it')
  const report = { id: 'mr1', company: 'c1', person: 'u7', month: '2026-11', done: [], issues: 'Асуудал', plan: [], status: 'draft', updated: '' }
  r = await under.put('reports', report as never)
  await staff.pull(); await outside.pull(); await hr.pull()
  ok(r.j.refused.length === 0 && staff.get('reports', 'mr1') && hr.get('reports', 'mr1') && !outside.get('reports', 'mr1'), 'a monthly report reaches its writer, their manager and whoever reads every report')
  r = await outside.put('reports', { ...report, id: 'mr2' } as never)
  ok(r.j.refused.length === 1, "nobody writes a report in someone else's name")
  r = await under.put('requests', { id: 'rq1', company: 'c1', by: 'u7', what: 'Тодорхойлолт', purpose: 'Банк', paper: false, copies: 1, need: '2026-12-01', status: 'sent', steps: [] } as never)
  await outside.pull(); await admin.pull()
  ok(r.j.refused.length === 0 && admin.get('requests', 'rq1') && !outside.get('requests', 'rq1'), 'a request to the office reaches the office, not the others')
  r = await under.push([{ c: 'requests', id: 'rq1', ops: [[['status'], 'done']] }])
  ok(r.j.refused.length === 1, 'and only the office moves it on')
  r = await under.push([{ c: 'roles', id: 'c1', ops: [[['director'], 'u7']] }, { c: 'timely', id: 'c1', ops: [[[], 5]] }, { c: 'kpi', id: 'c1', ops: [[[], { criteria: [], bands: [] }]] }])
  ok(r.j.refused.length === 3, 'the process\'s people, the Timely link and the report criteria are the admin\'s to set')
  r = await admin.push([{ c: 'timely', id: 'c1', ops: [[[], 77]] }])
  ok(r.j.refused.length === 0, 'and the admin sets them')

  console.log('Ирц by rights')
  // Timely itself, made up: one company under another name, four people of ours by registration number and two only it knows
  const timelyPeople = [[101, 'УБ90010101'], [103, 'УБ90010103'], [107, 'уб 900 10107'], [109, 'УБ90010109'], [150, 'ТТ99999999'], [151, '']] as const
  const asked: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input instanceof Request ? input.url : input))
    if (u.hostname !== 'api.timely.mn') return real(input, init)
    asked.push(u.pathname.replace('/openapi', ''))
    const result = (v: unknown) => new Response(JSON.stringify({ success: true, result: v }), { headers: { 'content-type': 'application/json' } })
    const path = u.pathname.replace('/openapi', '')
    if (path === '/auth/token') return result({ accessToken: 'made-up', expiresIn: 3600, scopes: [] })
    if (path === '/company') return result({ id: 77, name: 'Өөр нэртэй байгууллага ХХК', register: '1234567' })
    if (path === '/employees') return result(timelyPeople.map(([workerId, register]) => ({ workerId, firstname: `Нэр${workerId}`, lastname: 'Овог', register, position: 'Ажилтан', division: { name: 'Хэлтэс' }, annualLeave: null })))
    if (path === '/employees/attendance-summary') return result({ supposedWorkDays: 10, supposedWorkHours: 80, workedDays: 10, workedHours: 80 })
    if (path === '/attendance/total' || path === '/request-types') return result([])
    if (path === '/employees/attendance') return result({ attendance: [{ date: '2026-11-03', clockIn: '08:50', clockOut: '18:05', statusDetail: [] }] })
    return new Response('{}', { status: 404 })
  }) as typeof fetch
  env.TIMELY_API_KEYS = 'made-up-key'
  forget()
  const month = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7)
  type TRow = { workerId: number; register: string; emp?: string }
  const monthOf = async (who: Browser) => { const x = await who.call('GET', `attendance/month?company=77&month=${month}`); return { status: x.status, rows: (x.j?.employees ?? []) as TRow[] } }
  const days = async (who: Browser, worker: number) => (await who.call('GET', `attendance/days?company=77&worker=${worker}&month=${month}`)).status
  r = await new Browser(env).call('GET', 'attendance')
  ok(r.status === 401 && !r.j.locked, 'nobody signed in sees nothing of Ирц; no code is asked for any more')
  r = await under.call('GET', 'attendance')
  ok(r.status === 200 && r.j.ready && r.j.companies.length === 1 && !r.j.locked, 'signed in, the Timely company shows without a code')
  let m = await monthOf(admin)
  ok(m.status === 200 && m.rows.length === 6 && m.rows.find(t => t.workerId === 107)?.emp === 'e7' && m.rows.find(t => t.workerId === 107)?.register && m.rows.find(t => t.workerId === 150)?.emp === undefined && m.rows.find(t => t.workerId === 150)?.register === 'ТТ99999999', 'whoever sees everyone gets every row: ours matched by registration number (however it is typed), and those only Timely knows');
  m = await monthOf(staff)
  ok(m.status === 200 && m.rows.map(t => t.workerId).join() === '103,107' && m.rows.every(t => t.emp && t.register), 'a head gets their own row and their people\'s, with the numbers Хүний нөөц\'s rights let them see')
  m = await monthOf(under)
  ok(m.status === 200 && m.rows.length === 1 && m.rows[0].emp === 'e7' && m.rows[0].register === '', 'plain staff get their own row only, and not even their own registration number from here')
  m = await monthOf(outside)
  ok(m.status === 200 && m.rows.length === 0, 'someone of the ХХК with no employee record gets no row')
  m = await monthOf(second)
  ok(m.status === 403 && m.rows.length === 0, 'someone of another ХХК gets nothing of this one\'s attendance')
  ok((await days(under, 107)) === 200 && (await days(under, 103)) === 403 && (await days(under, 150)) === 403, 'days: one\'s own, not a colleague\'s, not a stranger\'s')
  ok((await days(staff, 107)) === 200 && (await days(staff, 109)) === 403, 'a head: their people\'s days, not the others\'')
  ok((await days(admin, 109)) === 200 && (await days(admin, 151)) === 200, 'whoever sees everyone: anyone\'s')
  r = await under.call('POST', 'attendance/unlock', { code: CODE })
  ok(r.status !== 200 || !r.set.length, 'the code opens nothing by itself any more')
  ok(!asked.includes('/employees/info'), 'salaries and bank details are never asked of Timely')
  globalThis.fetch = real
  delete env.TIMELY_API_KEYS

  console.log('Large records')
  // A long contract in Cyrillic: several of them in one round are more than the database takes in one value
  const long = (id: string, n: number) => ({ ...contract, id, owner: 'u7', title: `Урт гэрээ ${id}`, clauses: [{ id: 'cl1', title: 'Нэг', body: 'Гэрээний заалт. '.repeat(n) }] })
  r = await under.push([1, 2, 3, 4].map(i => ({ c: 'contracts' as Table, id: `big${i}`, ops: [[[], long(`big${i}`, 20_000)]] as Op[], pos: 10 + i })))
  ok(r.j.refused.length === 0 && [1, 2, 3, 4].every(i => under.get<{ clauses: { body: string }[] }>('contracts', `big${i}`)?.clauses[0].body.length === 320_000), 'four long contracts (2.4 MB together) sent at once are all kept, whole')
  r = await under.push([{ c: 'contracts', id: 'huge', ops: [[[], long('huge', 45_000)]] }, { c: 'tasks', id: 'tsmall', ops: [[[], { ...task('tsmall', 'Жижиг'), by: 'u7' }]] }])
  ok(r.j.refused.length === 1 && r.j.refused[0][1] === 'huge' && r.j.refused[0][2].includes('хэт том') && under.get('tasks', 'tsmall'), 'a record too large for the database is refused with why, and the rest of the round is kept')
  await under.push([{ c: 'tasks', id: 'tsmall', gone: true }])

  console.log('Files')
  const pdf = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 1, 2, 3])
  ok((await new Browser(env).file('PUT', 'fk1', pdf)).status === 401 && (await new Browser(env).file('GET', 'fk1')).status === 401, 'nobody signed in puts or gets a file')
  let f = await under.file('PUT', 'fk1', pdf, { 'content-type': 'application/pdf' })
  ok(f.status === 200 && f.j.v, 'someone signed in puts a file')
  f = await staff.file('GET', 'fk1')
  ok(f.status === 200 && f.type === 'application/pdf' && f.bytes?.join() === pdf.join(), 'and anyone signed in who has its id gets it, byte for byte')
  const tag = f.tag!
  ok((await staff.file('GET', 'fk1', undefined, { 'if-none-match': tag })).status === 304, 'a browser that has it already is told it has not changed')
  ok((await staff.file('PUT', 'fk1', new Uint8Array([9, 9]), { 'content-type': 'application/pdf' })).status === 409 && (await staff.file('GET', 'fk1')).bytes?.join() === pdf.join(), "nobody replaces someone else's file")
  f = await under.file('PUT', 'fk1', new Uint8Array([1, 2, 3, 4]), { 'content-type': 'application/pdf' })
  await new Promise(done => setTimeout(done, 5))
  ok(f.status === 200 && (await staff.file('GET', 'fk1', undefined, { 'if-none-match': tag })).status === 200, 'whoever put it there replaces it, and the others then get the new one')
  ok((await under.file('GET', 'fk-none')).status === 404 && (await under.file('GET', '..%2Fsecret')).status === 400 && (await under.file('PUT', 'fk2', new Uint8Array(0))).status === 400, 'a file that is not there, a name that is not an id and an empty file are each answered as such')
  ok((await under.file('PUT', 'fk3', pdf, { 'content-length': String(30 * 1024 * 1024) })).status === 413, 'a file over 25 MB is not taken')
  ok((await under.file('PUT', 'fk4', pdf, { 'sec-fetch-site': 'cross-site' })).status === 403, 'another site cannot put a file')

  console.log('What must never get in')
  r = await staff.call('POST', 'sync', { since: staff.since, scope: staff.scope, changes: [{ c: 'tasks', id: 't1', ops: [[['__proto__', 'x'], 1]] }] })
  ok(r.status === 400, 'a path into an object\'s workings is not read as a change')
  r = await staff.call('POST', 'sync', { since: staff.since, scope: staff.scope, changes: [{ c: 'accounts', id: 'u1', ops: [[['hash'], 'x']] }] })
  ok(r.status === 400, 'only the shared tables can be named')
  r = await staff.push([{ c: 'chats', id: 'ch1', ops: [[['members'], null]] }])
  ok(r.j.refused.length === 1 && (await under.pull()).status === 200, 'a chat without a list of members is refused, and everyone works on')
  r = await staff.push([{ c: 'tasks', id: 't1', ops: [[['id'], 'other']] }])
  ok(r.j.refused.length === 1, "a record's id is not changed")
  r = await admin.push([{ c: 'people', id: 'u3', ops: [[['account', 'hash'], 'x']] }])
  ok(r.j.refused.length === 1, 'no password hash goes into a record')
  r = await staff.push([{ c: 'people', id: 'u3', gone: true }, { c: 'chats', id: 'ch1', gone: true }, { c: 'employees', id: 'e3', gone: true }])
  ok(r.j.refused.length === 3, 'people, chats and employees are never removed')
  const rows = await env.DB!.prepare(`SELECT c, id, data FROM rows`).all<{ c: string; id: string; data: string | null }>()
  ok(rows.results.every(x => !/"hash"|"salt"/.test(x.data ?? '')), 'nothing kept for the browsers holds a password hash or salt')
  const accounts = await env.DB!.prepare(`SELECT hash FROM accounts`).all<{ hash: string }>()
  ok(accounts.results.every(a => a.hash !== hashOf('pass1234') && a.hash.length === 43), 'what is kept of a password is not what the browser sent')


  console.log('Two browsers, as the app runs them')
  type T = { id: string; company: string; title: string; status: string; subtasks: { id: string; title: string; done: boolean }[]; comments: { id: string; author: string; text: string; at: string }[]; doneAt?: string }
  const [a, b] = [new App(env), new App(env)]
  await a.login('staff', 'newpass99')
  await b.login('under', 'pass1234')
  await a.sync(); await b.sync()
  ok(a.titles() === 'Буцаасан' && a.mirror.pending(a.state).length === 0, 'a browser starts with what the server has, and nothing to send')
  const mk = (id: string, title: string): T => ({ ...(task(id, title) as unknown as T) })
  a.list<T>('tasks', l => [mk('ta', 'А'), ...l])
  a.list<T>('tasks', l => [mk('tb', 'Б'), ...l])
  a.list<T>('tasks', l => [...l, mk('tc', 'В')])
  ok(a.titles() === 'Б А Буцаасан В', 'new tasks show at once, before anything is sent')
  await a.sync()
  ok(a.sentCount === 3 && a.titles() === 'Б А Буцаасан В' && a.mirror.pending(a.state).length === 0, 'three records are sent; nothing moves on the screen, and nothing is left to send')
  await b.sync()
  ok(b.titles() === 'Б А Буцаасан В', 'the other browser gets them in the same order')
  // Moving one task changes one record
  a.list<T>('tasks', l => { const x = l.find(t => t.id === 'tc')!; return [x, ...l.filter(t => t !== x)] })
  await a.sync()
  await b.sync()
  ok(a.sentCount === 1 && a.titles() === 'В Б А Буцаасан' && b.titles() === a.titles(), 'a task moved to the top is one change, and the order follows in the other browser')
  a.list<T>('tasks', l => { const x = l.find(t => t.id === 'tb')!; const rest = l.filter(t => t !== x); const i = rest.findIndex(t => t.id === 't1'); return [...rest.slice(0, i), x, ...rest.slice(i)] })
  await a.sync(); await b.sync()
  ok(a.sentCount === 1 && a.titles() === 'В А Б Буцаасан' && b.titles() === a.titles(), 'and one moved into the middle, too')
  // Both change one task without having heard of the other's change
  a.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, title: 'А (засав)' } : t)))
  b.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, status: 'done', doneAt: 'X' } : t)))
  await a.sync(); await b.sync(); await a.sync()
  const [ta, tb2] = [a, b].map(x => (x.state.tasks as T[]).find(t => t.id === 'ta')!)
  ok(ta.title === 'А (засав)' && ta.status === 'done' && JSON.stringify(ta) === JSON.stringify(tb2), 'each keeps their change to the same task, and both end alike')
  // Both write on it at the same moment
  const write = (x: App, id: string, author: string) => x.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, comments: [...t.comments, { id, author, text: id, at: '' }] } : t)))
  write(a, 'k1', 'u3'); write(b, 'k2', 'u7')
  await a.sync(); await b.sync(); await a.sync()
  ok([a, b].every(x => (x.state.tasks as T[]).find(t => t.id === 'ta')!.comments.map(k => k.id).join() === 'k1,k2' && x.mirror.pending(x.state).length === 0), 'two comments written at once both stay, in both browsers')
  // A change made while the request is on its way
  a.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, title: 'Эхний' } : t)))
  await a.sync(() => a.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, status: 'review' } : t))))
  const mid = (a.state.tasks as T[]).find(t => t.id === 'ta')!
  const left = a.mirror.pending(a.state)
  ok(mid.title === 'Эхний' && mid.status === 'review' && left.length === 1 && JSON.stringify(left[0].ops) === JSON.stringify([[['status'], 'review']]), 'a change made while the first is being sent stays, and is the only thing left to send')
  await a.sync()
  // The later change of someone else is not undone by what this browser sent before
  b.list<T>('tasks', l => l) // nothing
  await b.sync()
  b.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, title: 'Сүүлийн' } : t)))
  await b.sync(); await a.sync()
  ok((a.state.tasks as T[]).find(t => t.id === 'ta')!.title === 'Сүүлийн' && a.mirror.pending(a.state).length === 0, "someone's later change comes in, and nothing sent earlier writes over it again")
  // Undefined fields and lists: nothing bounces back and forth
  a.list<T>('tasks', l => l.map(t => (t.id === 'ta' ? { ...t, doneAt: undefined, subtasks: [{ id: 's1', title: 'Дэд', done: false }] } : t)))
  await a.sync()
  ok(a.sentCount === 1 && a.mirror.pending(a.state).length === 0, 'a field taken out and a list changed are sent once')
  await a.sync()
  ok(a.sentCount === 0, 'and not again')
  // A refused change goes back as it was, and is not tried for ever
  const names = () => (a.state.people as Person[]).find(p => p.id === 'u2')!.given
  const was = names()
  a.list<Person>('people', l => l.map(p => (p.id === 'u2' ? { ...p, given: 'Булаав' } : p)))
  r = await a.sync()
  ok(r.j.refused.length === 1 && r.j.refused[0][2].length > 0 && names() === was && a.mirror.pending(a.state).length === 0, 'a refused change is put back as the server has it, with why, and nothing is left to send')
  // Removing, and undoing it
  const gone = (a.state.tasks as T[]).find(t => t.id === 'tb')!
  const at = (a.state.tasks as T[]).indexOf(gone)
  a.list<T>('tasks', l => l.filter(t => t.id !== 'tb'))
  await a.sync(); await b.sync()
  ok(!(b.state.tasks as T[]).some(t => t.id === 'tb'), 'a removed task goes from the other browser')
  a.list<T>('tasks', l => [...l.slice(0, at), gone, ...l.slice(at)])
  await a.sync(); await b.sync()
  ok(b.titles() === a.titles() && b.titles().includes('Б'), 'undone, it is back in its place in both')
  // Removing here what was already removed there does not loop
  a.list<T>('tasks', l => l.filter(t => t.id !== 'tc'))
  b.list<T>('tasks', l => l.filter(t => t.id !== 'tc'))
  await a.sync(); await b.sync(); await a.sync(); await b.sync()
  ok(a.mirror.pending(a.state).length === 0 && b.mirror.pending(b.state).length === 0 && b.sentCount === 0, 'both removing the same task ends with nothing left to send')
  // Maps: one record for each person or ХХК
  b.state = { ...b.state, toursDone: { ...b.state.toursDone, u7: ['first', 'tasks'] } }
  await b.sync()
  const b3 = new App(env)
  await b3.login('under', 'pass1234')
  await b3.sync()
  ok(JSON.stringify(b3.state.toursDone) === JSON.stringify({ u7: ['first', 'tasks'] }) && b3.titles() === b.titles(), 'a fresh browser of the same person gets their tours and the same lists')
  // Everything afresh keeps what this browser has not sent yet
  b3.list<T>('tasks', l => [{ ...mk('td', 'Шинэ'), by: 'u7' } as T, ...l])
  b3.mirror.scope = 'stale'
  r = await b3.sync()
  ok(r.j.full === true && b3.titles().startsWith('Шинэ') && b3.mirror.pending(b3.state).length === 0, 'sent everything afresh, a browser keeps the record it was just sending')
  // Signed out on the server
  await b3.call('POST', 'logout', {})
  r = await b3.sync()
  ok(r.status === 401 && r.j.signedOut === true, 'a browser signed out elsewhere hears so at its next round')

  console.log('Sign-in links')
  {
    const BAD = 'Энэ холбоос хүчингүй болсон байна. Удирдлагадаа хандаж шинэ холбоос авна уу.'
    r = await admin.call('POST', 'invite', { person: person('u20', 'Холбоостой', 'c1', 'linked', preset('director')), pos: 9 })
    const token = String(r.j?.link)
    ok(r.status === 200 && /^[A-Za-z0-9]{12}$/.test(token), 'added without a password, the person comes with a short sign-in link: 12 letters and figures')
    const guest = new Browser(env)
    ok((await guest.login('linked', 'pass1234')).status === 401, 'nobody signs in as them before the link is used')
    r = await guest.call('POST', 'link/who', { token })
    ok(r.status === 200 && r.j.given === 'Холбоостой' && r.j.login === 'linked' && Object.keys(r.j).sort().join() === 'family,given,login', 'the link says whose it is: the name and the login, nothing more')
    r = await guest.call('POST', 'link/who', { token: token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A') })
    ok(r.status === 404 && r.j.error === BAD, 'a link one letter off is no link, and the page says what to do')
    ok((await guest.call('POST', 'link/who', { token: `u1.${token}` })).status === 404 && (await guest.call('POST', 'link/who', { token: 'nonsense' })).status === 404, "nor is its secret with someone else's id, or a made-up one")
    r = await guest.call('POST', 'link/use', { token, salt: SALT, hash: hashOf('mine1234') })
    ok(r.status === 200 && r.j.me === 'u20' && /HttpOnly/.test(r.set[0]), 'with it, the person makes their own password and is signed in')
    ok((await guest.pull()).status === 200 && guest.ids('companies').join() === 'c1', 'and gets their data')
    ok(!guest.get('people', 'u1') && guest.ids('people').includes('u20'), 'an admin of the ХХК does not see the system admin either')
    ok((await new Browser(env).call('POST', 'link/use', { token, salt: SALT, hash: hashOf('again1234') })).status === 404, 'a link works once')
    ok((await new Browser(env).login('linked', 'mine1234')).status === 200, 'from then on they sign in with their own password')
    ok((await staff.call('POST', 'link/new', { who: 'u20' })).status === 403, 'nobody but whoever manages their account makes them a link')
    ok((await guest.call('POST', 'link/new', { who: 'u1' })).status === 403, "an admin of the ХХК makes none for the system admin's account")
    const older = (await admin.call('POST', 'link/new', { who: 'u20' })).j.link
    r = await admin.call('POST', 'link/new', { who: 'u20' })
    const newer = r.j.link
    ok(r.status === 200 && older !== newer && (await guest.call('POST', 'link/who', { token: older })).status === 404 && (await guest.call('POST', 'link/who', { token: newer })).status === 200, 'whoever manages the account makes another; a newer link puts out the one before')
    const elsewhere = new Browser(env)
    await elsewhere.login('linked', 'mine1234')
    r = await new Browser(env).call('POST', 'link/use', { token: newer, salt: SALT, hash: hashOf('reset1234') })
    ok(r.status === 200 && (await guest.pull()).status === 401 && (await elsewhere.pull()).status === 401 && (await new Browser(env).login('linked', 'reset1234')).status === 200, 'used by someone locked out: a new password, and every earlier sign-in is ended')
    r = await admin.call('POST', 'link/new', { who: 'u20' })
    await env.DB!.prepare(`UPDATE meta SET v = json_set(v, '$.until', 1) WHERE k = 'link:u20'`).all()
    ok((await new Browser(env).call('POST', 'link/who', { token: r.j.link })).status === 404, 'a link older than a week works no more')
    r = await admin.call('POST', 'link/new', { who: 'u5' })
    ok(r.status === 200 && (await new Browser(env).call('POST', 'link/use', { token: r.j.link, salt: SALT, hash: hashOf('back1234') })).status === 403, 'someone stopped from signing in is not let in by a link')
    // A long link made before 2026-11-26 names its person: it holds until its week is out, for that person only
    const long = randomBytes(24).toString('base64url')
    await env.DB!.prepare(`INSERT INTO meta (k, v) VALUES ('link:u20', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`)
      .bind(JSON.stringify({ t: createHash('sha256').update(long).digest('base64url'), until: Math.floor(Date.now() / 1000) + 3600 })).all()
    r = await new Browser(env).call('POST', 'link/who', { token: `u20.${long}` })
    ok(r.status === 200 && r.j.login === 'linked' && (await new Browser(env).call('POST', 'link/who', { token: `u5.${long}` })).status === 404 && (await new Browser(env).call('POST', 'link/who', { token: long })).status === 404, 'a long link made before links were short still holds, for its own person only')
    // (the password the checks of tasks below sign in with)
    r = await new Browser(env).call('POST', 'link/use', { token: `u20.${long}`, salt: SALT, hash: hashOf('reset1234') })
    ok(r.status === 200 && r.j.me === 'u20' && (await new Browser(env).login('linked', 'reset1234')).status === 200, 'and with it the person sets their password and is in')
    ok((await admin.call('POST', 'invite', { person: person('u21', 'Буруу', 'c1', 'halfway', NO_ACCESS), salt: SALT })).status === 400, 'half a password is no password: refused')
  }

  console.log('Ажил: whose tasks')
  {
    const director = new Browser(env)
    await director.login('linked', 'reset1234')
    const all = [admin, staff, under, hr, outside, director]
    const pulls = async () => { for (const b of all) await b.pull() }
    const job = (id: string, by: string, assignees: string[], project?: string) =>
      ({ id, company: 'c1', ...(project ? { project } : {}), title: `Ажил ${id}`, status: 'todo', prio: 'low', assignees, due: '2026-12-01', estimate: 1, subtasks: [], comments: [], createdAt: '2026-11-16T00:00:00Z', by })
    const has = (b: Browser, c: Table, id: string) => !!b.get(c, id)
    r = await under.put('tasks', job('p1', 'u7', ['u7']))
    const given = [await staff.put('tasks', job('g1', 'u3', ['u7'])), await outside.put('tasks', job('g2', 'u10', ['u7']))]
    ok(r.j.refused.length === 0 && given.every(x => x.j.refused.length === 0), 'a task for oneself, and tasks given to someone else, are taken')
    await pulls()
    ok(has(under, 'tasks', 'p1') && has(admin, 'tasks', 'p1') && [staff, hr, outside, director].every(b => !has(b, 'tasks', 'p1')), 'a task kept for oneself is theirs alone: not even management sees it, only whoever set the system up')
    ok([under, staff, director].every(b => has(b, 'tasks', 'g1')) && [hr, outside].every(b => !has(b, 'tasks', 'g1')), 'a task given to someone: they, whoever gave it, and the ХХК\'s management see it; others do not')
    ok([under, outside, staff, director].every(b => has(b, 'tasks', 'g2')) && !has(hr, 'tasks', 'g2'), 'what someone else gives a person is seen by whoever they work under')
    const pr1 = { id: 'pr1', company: 'c1', name: 'Төсөл', goal: '', status: 'active', hue: 'blue', icon: 'rocket', lead: 'u3', members: ['u3', 'u10'], start: '2026-11-01', due: '2026-12-31', milestones: [], pinned: false }
    r = await staff.put('projects', pr1)
    const pt = await staff.put('tasks', job('pt1', 'u3', ['u3'], 'pr1'))
    ok(r.j.refused.length === 0 && pt.j.refused.length === 0, 'the lead makes a project, and a task in it')
    await pulls()
    ok(has(outside, 'projects', 'pr1') && has(outside, 'tasks', 'pt1') && [under, hr, director].every(b => !has(b, 'projects', 'pr1') && !has(b, 'tasks', 'pt1')), 'a project and all its tasks are seen by the people in it, and by nobody else')
    ok((await under.put('tasks', job('pt2', 'u7', ['u7'], 'pr1'))).j.refused.length === 1, 'nobody adds a task to a project they are not in')
    ok((await under.put('tasks', job('x1', 'u3', ['u7']))).j.refused.length === 1, "nor a task in someone else's name")
    r = await staff.edit<{ members: string[] }>('projects', 'pr1', p => ({ ...p, members: [...p.members, 'u7'] }))
    const back = await under.pull()
    ok(r.j.refused.length === 0 && back.j.full === true && has(under, 'projects', 'pr1') && has(under, 'tasks', 'pt1'), 'added to a project, a person is sent it and all its tasks so far')
    ok((await outside.push([{ c: 'tasks', id: 'g1', ops: [[['title'], 'Өөр']] }])).j.refused.length === 1, 'nobody changes a task they have no part in, though its id is known')
    r = await hr.push([{ c: 'tasks', id: 'p1', gone: true }])
    await under.pull()
    ok(r.j.refused.length === 1 && has(under, 'tasks', 'p1'), 'nor removes it')
    ok((await under.edit<{ status: string }>('tasks', 'g1', t => ({ ...t, status: 'doing' }))).j.refused.length === 0, 'whoever is given a task changes it')
    ok((await under.edit<{ by: string }>('tasks', 'g1', t => ({ ...t, by: 'u7' }))).j.refused.length === 1, 'but never who made it')
    r = await under.edit<{ assignees: string[] }>('tasks', 'g1', t => ({ ...t, assignees: ['u10'] }))
    await outside.pull()
    ok(r.j.refused.length === 0 && !has(under, 'tasks', 'g1') && has(outside, 'tasks', 'g1'), 'and may hand it on: it leaves them and reaches whoever has it now')
    // Everyone who sees a task writes on it
    interface Talk { title: string; due: string; assignees: string[]; comments: { id: string; author: string; text: string; at: string }[] }
    const say = (b: Browser, task: string, id: string, author: string, more: Partial<Talk> = {}) => b.edit<Talk>('tasks', task, t => ({ ...t, ...more, comments: [...t.comments, { id, author, text: id, at: '2027-01-01T00:00:00Z' }] }))
    const said = (b: Browser, task: string) => b.get<Talk>('tasks', task)!.comments.map(k => `${k.author} ${k.text}`).join()
    await pulls()
    const wrote = [await say(outside, 'pt1', 'k1', 'u10'), await say(under, 'pt1', 'k2', 'u7'), await say(director, 'g1', 'k3', 'u20')]
    await pulls()
    ok(wrote.every(x => x.j.refused.length === 0) && said(staff, 'pt1') === 'u10 k1,u7 k2' && said(outside, 'g1') === 'u20 k3', "the people of a project, and management, write on a task that is not theirs to change; two at once both stay")
    ok((await say(outside, 'pt1', 'k4', 'u3')).j.refused.length === 1, 'but only in their own name')
    ok((await say(outside, 'pt1', 'k4', 'u10', { title: 'Өөр' })).j.refused.length === 1 && said(outside, 'pt1') === 'u10 k1,u7 k2', 'and change nothing else with it')
    const reword = (b: Browser) => b.edit<Talk>('tasks', 'pt1', t => ({ ...t, comments: t.comments.map(k => ({ ...k, text: 'өөр' })) }))
    ok((await reword(outside)).j.refused.length === 1 && (await reword(staff)).j.refused.length === 1, "what someone wrote is not rewritten, not even by the project's lead")
    await outside.push([{ c: 'tasks', id: 'pt1', ops: [[['comments'], []]] }])
    await staff.pull()
    ok(said(staff, 'pt1') === 'u10 k1,u7 k2', 'nor taken out')
    ok((await hr.push([{ c: 'tasks', id: 'pt1', ops: [[['comments'], [{ id: 'k5', author: 'u2', text: 'k5', at: '' }]]] }])).j.refused.length === 1, 'nobody writes on a task they do not see')
    // Whoever gave a task keeps the say over it: what it is, by when, whose it is, whether it is at all
    r = await staff.edit<Talk>('tasks', 'g1', t => ({ ...t, title: 'Зассан', due: '2026-12-09', assignees: ['u7'] }))
    await pulls()
    ok(r.j.refused.length === 0 && under.get<Talk>('tasks', 'g1')?.title === 'Зассан' && !has(outside, 'tasks', 'g1'), 'whoever gave a task changes it and gives it to someone else')
    r = await staff.push([{ c: 'tasks', id: 'g1', gone: true }])
    await pulls()
    ok(r.j.refused.length === 0 && !has(under, 'tasks', 'g1'), 'and removes it')
    // A task from before its maker was noted
    const seq = Number((await env.DB!.prepare(`SELECT v FROM meta WHERE k = 'seq'`).all<{ v: number }>()).results[0].v) + 1
    const { by: _, ...old1 } = job('old1', 'u7', ['u7'])
    await env.DB!.batch([
      env.DB!.prepare(`INSERT INTO rows (c, id, co, k, pos, data, seq) VALUES ('tasks', 'old1', 'c1', '', 1, ?, ?)`).bind(JSON.stringify(old1), seq),
      env.DB!.prepare(`UPDATE meta SET v = ? WHERE k = 'seq'`).bind(seq),
    ])
    await pulls()
    ok(has(under, 'tasks', 'old1') && [staff, director, outside].every(b => !has(b, 'tasks', 'old1')), 'a task from before its maker was noted is its own people\'s alone')
  }

  console.log('Company memberships')
  {
    await invite(admin, person('u30', 'Харьяаллын админ', 'c1', 'members-admin', preset('director')))
    await invite(admin, person('u31', 'Олон компанийн ажилтан', 'c1', 'members-staff', preset('hr')))
    const manager = new Browser(env), worker = new Browser(env)
    await manager.login('members-admin', 'pass1234'); await manager.pull()
    await worker.login('members-staff', 'pass1234'); await worker.pull()
    const memberships = (who: Browser, id: string, companies: string[]) => who.push([{ c: 'people', id, ops: [[['companies'], companies]] }])
    const denied = async (who: Browser, id: string, companies: string[]) => (await memberships(who, id, companies)).j.refused.length === 1
    ok(await denied(worker, 'u31', ['c1', 'c2']), 'a member cannot join another ХХК by asking the server directly')
    ok(await denied(manager, 'u31', ['c1', 'c2']), 'an admin of only the first ХХК cannot give membership in the second')
    r = await manager.push([{ c: 'people', id: 'u31', ops: [[['account', 'access', 'c2'], preset('director')]] }])
    ok(r.j.refused.length === 1, 'nor plant rights in a ХХК the person does not belong to')
    ok(await denied(admin, 'u31', []), 'a person keeps at least one ХХК')
    ok(await denied(admin, 'u31', ['c1', 'c1']), 'a membership cannot be duplicated')
    ok(await denied(admin, 'u31', ['c1', 'missing']), 'a membership cannot name a missing ХХК')
    ok(await denied(admin, 'u1', ['c1']), 'the founder cannot lose an existing ХХК')

    await admin.pull()
    r = await admin.edit<Person>('people', 'u31', p => ({ ...p, companies: ['c1', 'c2'], account: { ...p.account!, access: { ...p.account!.access, c2: { ...NO_ACCESS } } } }))
    ok(r.j.refused.length === 0, 'the system admin gives an existing account a second ХХК')
    r = await worker.pull()
    const shared = worker.get<Person>('people', 'u31')!
    ok(r.j.full === true && worker.ids('companies').join() === 'c1,c2' && shared.account!.access.c1.hrEdit && !shared.account!.access.c2.admin, 'the same signed-in account gets the new company, keeping its old rights and starting the new one as staff')
    await admin.put('docs', { id: 'member-doc', company: 'c2', name: 'Хувийн баримт', kind: 'order', to: ['u31'], by: 'u1', added: '' } as never)
    await worker.pull()
    ok(!!worker.get('docs', 'member-doc'), 'the second company can address a document to its new member')
    r = await admin.edit<Person>('people', 'u31', p => ({ ...p, account: { ...p.account!, access: { ...p.account!.access, c2: preset('clerk') } } }))
    await worker.pull()
    ok(r.j.refused.length === 0 && worker.get<Person>('people', 'u31')!.account!.access.c2.docsEdit && worker.get<Person>('people', 'u31')!.account!.access.c1.hrEdit, 'rights in the second company change independently of the first')
    await manager.pull()
    ok(await denied(manager, 'u31', ['c1']), 'an admin of only one of the old companies cannot change the account\'s memberships')

    await admin.pull()
    await admin.edit<Person>('people', 'u30', p => ({ ...p, companies: ['c1', 'c2'], account: { ...p.account!, access: { ...p.account!.access, c2: preset('director') } } }))
    await manager.pull()
    ok(await denied(manager, 'u30', ['c1']), 'even an admin of both companies cannot remove their own membership')
    r = await manager.edit<Person>('people', 'u31', p => {
      const { c2: _, ...access } = p.account!.access
      return { ...p, companies: ['c1'], account: { ...p.account!, access } }
    })
    ok(r.j.refused.length === 0, 'an admin of every old company removes a membership and its rights together')
    r = await worker.pull()
    ok(r.j.full === true && worker.ids('companies').join() === 'c1' && !worker.get('docs', 'member-doc') && !worker.get<Person>('people', 'u31')!.account!.access.c2, 'the next sync removes the departed company and even a document still addressed to the person there')
    await admin.pull()
    ok(!!admin.get('docs', 'member-doc'), 'the old document stays in the company after its member leaves')
    r = await manager.edit<Person>('people', 'u31', p => ({ ...p, companies: ['c1', 'c2'], account: { ...p.account!, access: { ...p.account!.access, c2: { ...NO_ACCESS } } } }))
    ok(r.j.refused.length === 0, 'an admin of both companies adds the same account back')
    await worker.pull()
    ok(worker.ids('companies').join() === 'c1,c2' && !worker.get<Person>('people', 'u31')!.account!.access.c2.docsEdit, 'rejoining starts as staff instead of reviving the old company rights')
    ok((await new Browser(env).login('members-staff', 'pass1234')).status === 200, 'adding or removing companies leaves the account login and password unchanged')

    // Хүний нөөц, as an admin, manages an account only from every ХХК its person works in (docs/decisions.md, 2026-12-24)
    await invite(admin, { ...person('u32', 'Хоёр компанийн ажилтан', 'c1', 'both-staff', NO_ACCESS), companies: ['c1', 'c2'], account: { login: 'both-staff', active: true, access: { c1: NO_ACCESS, c2: NO_ACCESS } } })
    await worker.pull()
    ok(await denied(worker, 'u32', ['c1']) && (await worker.call('POST', 'link/new', { who: 'u32' })).status === 403, 'Хүний нөөц of only one of the ХХК someone works in changes neither their ХХК nor their way in')
    await admin.pull()
    await admin.edit<Person>('people', 'u31', p => ({ ...p, account: { ...p.account!, access: { ...p.account!.access, c2: preset('hr') } } }))
    await worker.pull()
    r = await worker.edit<Person>('people', 'u32', p => ({ ...p, companies: ['c2'], account: { ...p.account!, access: { c2: { ...NO_ACCESS } } } }))
    ok(r.j.refused.length === 0 && (await worker.call('POST', 'link/new', { who: 'u32' })).status === 200, 'of all of them, it does both')
    ok(await denied(worker, 'u30', ['c1']), "but a director's ХХК are not its to change")
  }

  console.log('Access for an employee (docs/decisions.md, 2026-12-23)')
  {
    /** The first of the ХХК is the main one, with the rights chosen; «Ажилтан» in the others */
    const give = (who: Browser, id: string, login: string, companies: string[], employee?: string) => who.call('POST', 'invite', { pos: 9, employee,
      person: { ...person(id, 'Бүртгэлтэй', 'c1', login, NO_ACCESS), companies, account: { login, active: true, access: Object.fromEntries(companies.map((c, i) => [c, i ? NO_ACCESS : preset('clerk')])) } } })
    const record = () => admin.get<Employee>('employees', 'e9')!
    await invite(admin, person('u50', 'Нэгийн админ', 'c1', 'one-admin', preset('director')))
    const one = new Browser(env)
    await one.login('one-admin', 'pass1234'); await one.pull()
    ok((await give(one, 'u51', 'both', ['c1', 'c2'], 'e9')).status === 403, 'an admin of the main ХХК alone does not give someone another')
    ok((await give(admin, 'u51', 'both', ['c1', 'missing'], 'e9')).status === 403 && (await give(admin, 'u51', 'both', ['c1', 'c1'], 'e9')).status === 400 && (await give(admin, 'u51', 'both', [])).status === 400, 'nor does anyone a ХХК that is not there, the same one twice, or none')
    ok((await give(admin, 'u51', 'both', ['c2'], 'e9')).status === 409 && (await give(admin, 'u51', 'both', ['c1'], 'e7')).status === 409 && (await give(admin, 'u51', 'both', ['c1'], 'nobody')).status === 409, 'an employee of a ХХК not chosen, one who signs in already, or one who is not there is refused')
    await admin.pull()
    ok(!admin.get('people', 'u51') && !record().user, 'and none of it left anything behind')
    r = await give(admin, 'u51', 'both', ['c1', 'c2'], 'e9')
    await admin.pull()
    const both = () => admin.get<Person>('people', 'u51')!
    ok(r.status === 200 && !!r.j.link && both().companies.join() === 'c1,c2' && both().account!.access.c1.docsEdit && !both().account!.access.c2.docsEdit && record().user === 'u51', 'an employee gets both at once: the rights chosen in the main one, «Ажилтан» in the other, and their record is linked')
    ok((await give(admin, 'u52', 'again', ['c1'], 'e9')).status === 409, 'a second account for the same record is refused')
    r = await admin.edit<Person>('people', 'u51', p => ({ ...p, companies: ['c2', 'c1'] }))
    ok(r.j.refused.length === 0 && both().companies.join() === 'c2,c1' && both().account!.access.c1.docsEdit, 'another ХХК becomes the main one by being put first; the rights stay')
    r = await one.edit<Person>('people', 'u51', p => ({ ...p, companies: ['c1', 'c2'] }))
    ok(r.j.refused.length === 1, 'an admin of only one of them does not change it')
    await hr.pull()
    r = await hr.edit<Employee>('employees', 'e9', ({ user: _, ...e }) => e)
    await admin.pull()
    ok(r.j.refused.length === 0 && record().user === undefined, 'Хүний нөөц takes a wrong link off a record')
    r = await hr.edit<Employee>('employees', 'e9', e => ({ ...e, user: 'u51' }))
    ok(r.j.refused.length === 0, 'and links it again')
    await admin.pull()
    await admin.edit<Person>('people', 'u51', p => ({ ...p, account: { ...p.account!, active: false, removed: '2026-12-23', login: '' } }))
    r = await give(admin, 'u52', 'both', ['c1'], 'e9')
    await admin.pull()
    ok(r.status === 200 && record().user === 'u52', 'someone removed is given access again: the same record, a new account, their old number')
    await admin.put('employees', employee('e52', 'c2', undefined, 'Хоёрдугаарынх', { manager: 'none' }))
    r = await give(admin, 'u53', 'second-staff', ['c1', 'c2'], 'e52')
    await admin.pull()
    ok(r.status === 200 && admin.get<Person>('people', 'u53')?.companies[0] === 'c1' && admin.get<Employee>('employees', 'e52')?.user === 'u53', 'an employee of any of the ХХК chosen, not only of the main one')
  }

  console.log('An HR record made with the access, the rest of it its person\'s to fill in (docs/decisions.md, 2026-12-28)')
  {
    /** As dialogs/Invite.tsx sends them: the person, and their new record in the main ХХК */
    const hire = (who: Browser, id: string, login: string, companies: string[], more: Partial<Employee> = {}, also: Record<string, unknown> = {}) => who.call('POST', 'invite', { pos: 9, ...also,
      person: { ...person(id, 'Шинэ', companies[0], login, NO_ACCESS), companies, account: { login, active: true, access: Object.fromEntries(companies.map(c => [c, NO_ACCESS])) } },
      hire: employee(`h${id}`, companies[0], id, 'Шинэ', { regNo: '', phone: login, dept: '', position: '', manager: 'none', contract: { kind: 'open', no: '', start: '2026-12-28' }, ...more }) })
    const record = (id: string) => admin.get<Employee>('employees', id)
    ok((await hire(admin, 'u70', '88110070', ['c1', 'c2'], { company: 'c2' })).status === 400 && (await hire(admin, 'u70', '88110070', ['c1'], { user: 'u7' })).status === 400
      && (await hire(admin, 'u70', '88110070', ['c1'], { id: 'e7' })).status === 400 && (await hire(admin, 'u70', '88110070', ['c1'], {}, { employee: 'e1' })).status === 409, 'a record of another ХХК, of someone else, in place of one that is there, or besides one is refused')
    ok((await hire(staff, 'u70', '88110070', ['c1'])).status === 403, 'and whoever may not give access makes none')
    await admin.pull()
    ok(!admin.get('people', 'u70') && !record('hu70') && record('e7')?.user === 'u7', 'and none of it left anything behind')
    await hr.pull()
    r = await hire(hr, 'u70', '88110070', ['c1'])
    await admin.pull(); await hr.pull()
    ok(r.status === 200 && !!r.j.link && record('hu70')?.user === 'u70' && hr.get<Employee>('employees', 'hu70')?.phone === '88110070', 'Хүний нөөц gives access to someone new: their record is there with it, no department or position needed')
    ok((await hire(admin, 'u71', '88110070', ['c1'])).status === 409 && (await admin.pull()).status === 200 && !record('hu71'), 'a number that signs in someone else makes no record either')

    const anew = new Browser(env)
    r = await anew.call('POST', 'link/use', { token: r.j.link, salt: SALT, hash: hashOf('mine1234') })
    await anew.pull()
    const mine = () => anew.get<Employee>('employees', 'hu70')!
    ok(r.status === 200 && mine().card === true && mine().phone === '' && mine().regNo === '', 'signed in, the person has their own record short')
    const own = (who: Browser, data: unknown) => who.call('POST', 'own', { data })
    const said = async (data: unknown) => { const a = await own(anew, data); return `${a.status} ${a.j.field ?? ''}` }
    ok((await own(new Browser(env), { clan: 'Боржигон' })).status === 401, 'nobody fills in anything without signing in')
    ok((await own(hr, { clan: 'Боржигон' })).status === 400, 'nor someone with no record')
    ok(await said({ position: 'o1' }) === '400 ' && await said({ clan: 'Б', status: 'left' }) === '400 ' && await said({ phone: '99887766' }) === '400 ' && await said({ clan: 5 }) === '400 ' && await said(['clan']) === '400 ' && await said({ address: 'а'.repeat(201) }) === '400 ', 'what the HR keeps, what is not text and what is too long are refused')
    ok(await said({ regNo: 'УБ9001' }) === '409 regNo' && await said({ regNo: record('e7')!.regNo }) === '409 regNo', "a registration number that is none, and one that is a colleague's, are refused at that answer")
    ok(await said({ contact: { name: '', relation: 'Ээж', phone: '99112233' } }) === '409 contact' && await said({ contact: { name: 'Туяа', relation: 'Ээж', phone: '12' } }) === '409 contact' && await said({ contact: { name: 'Туяа', phone: '99112233' } }) === '400 ', 'whom to call goes with their name and number')
    ok(await said({ clan: 'Боржигон', regNo: 'УБ9001' }) === '409 regNo' && (await anew.pull()).status === 200 && !mine().clan, 'one wrong answer keeps none of them')
    r = await own(anew, { clan: 'Боржигон', regNo: 'УБ95010112', address: 'Улаанбаатар', education: 'Бакалавр', contact: { name: 'Туяа', relation: 'Ээж', phone: '99112233' } })
    await anew.pull(); await admin.pull(); await under.pull()
    ok(r.status === 200 && record('hu70')?.regNo === 'УБ95010112' && record('hu70')?.contact?.name === 'Туяа' && record('hu70')?.phone === '88110070' && record('hu70')?.moves !== undefined && !record('hu70')?.card, 'what they fill in is on their record, and the rest of it stays')
    ok(mine().card === true && mine().regNo === 'УБ95010112' && mine().address === 'Улаанбаатар' && mine().phone === '', 'they see it again themselves')
    const seen = under.get<Employee>('employees', 'hu70')!
    ok(seen.card === true && seen.regNo === '' && !('address' in seen) && !('contact' in seen) && !('clan' in seen), 'a colleague is sent none of it')
    ok(await said({ regNo: 'УБ95010113' }) === '409 regNo', 'the registration number is written once: from then on it is for the HR to change')
    r = await own(anew, { clan: '', contact: { name: '', relation: '', phone: '' } })
    await anew.pull()
    ok(r.status === 200 && !mine().clan && !mine().contact && mine().address === 'Улаанбаатар', 'an answer taken out is gone from the record')
    ok((await anew.edit<Employee>('employees', 'hu70', e => ({ ...e, address: 'Өөр' }))).j.refused.length === 1, 'and no record is changed by the way everything else goes')

    // Someone with a record in each of two ХХК, and one registered before without a phone number
    await admin.put('employees', employee('e71', 'c1', undefined, 'Утасгүй', { regNo: '', phone: '', manager: 'none' }))
    r = await admin.call('POST', 'invite', { pos: 9, employee: 'e71', person: { ...person('u71', 'Утасгүй', 'c1', '88110071', NO_ACCESS), companies: ['c1', 'c2'], account: { login: '88110071', active: true, access: { c1: NO_ACCESS, c2: NO_ACCESS } } } })
    await admin.pull()
    ok(r.status === 200 && record('e71')?.user === 'u71' && record('e71')?.phone === '88110071', 'the number someone signs in with goes on a record that had none')
    await admin.put('employees', employee('e72', 'c2', 'u71', 'Утасгүй', { regNo: '', manager: 'none' }))
    const twice = new Browser(env)
    await twice.call('POST', 'link/use', { token: r.j.link, salt: SALT, hash: hashOf('mine1234') })
    r = await own(twice, { regNo: 'УБ96010112', address: 'Дархан' })
    await admin.pull()
    ok(r.status === 200 && ['e71', 'e72'].every(id => record(id)?.regNo === 'УБ96010112' && record(id)?.address === 'Дархан') && record('e72')?.phone === '99112233', 'filled in once, it is on the record of each ХХК')
  }

  console.log('A ХХК\'s logo (docs/decisions.md, 2026-12-25)')
  {
    const director = new Browser(env)
    await director.login('one-admin', 'pass1234'); await director.pull()
    await hr.pull(); await staff.pull()
    const logo = (who: Browser, id: string | undefined) => who.edit<{ logo?: string }>('companies', 'c1', c => ({ ...c, logo: id }))
    ok((await logo(staff, 'logo00000001')).j.refused.length === 1 && (await logo(hr, 'logo00000001')).j.refused.length === 1, 'neither staff nor Хүний нөөц puts one in')
    ok((await logo(director, 'logo00000001')).j.refused.length === 0, 'whoever manages the ХХК does')
    await staff.pull()
    ok(staff.get<{ logo?: string }>('companies', 'c1')?.logo === 'logo00000001', 'everyone in the ХХК sees it')
    ok((await logo(director, undefined)).j.refused.length === 0 && (await staff.pull()).status === 200 && !('logo' in staff.get<object>('companies', 'c1')!), 'and takes it off again')
  }

  console.log('The PIN of one browser (docs/decisions.md, 2026-12-25)')
  {
    await invite(admin, person('u60', 'Кодтой', 'c1', 'coded', NO_ACCESS))
    await invite(admin, person('u61', 'Өөр хүн', 'c1', 'coded-too', NO_ACCESS))
    const set = (who: Browser, pin: unknown, old = 'pass1234') => who.call('POST', 'pin/set', { pin, old: hashOf(old) })
    const enter = (who: Browser, pin: unknown) => who.call('POST', 'pin', { pin })
    const known = async (who: Browser) => (await who.call('GET', 'state')).j.known
    const sid = (who: Browser) => createHash('sha256').update(who.cookies.get('erp_sid')!).digest('base64url')
    const until = async (who: Browser) => Number((await env.DB!.prepare('SELECT until FROM sessions WHERE id = ?').bind(sid(who)).all<{ until: number }>()).results[0]?.until ?? 0) - Math.floor(Date.now() / 1000)
    const hold = (who: Browser, seconds: number) => env.DB!.prepare('UPDATE sessions SET until = ? WHERE id = ?').bind(Math.floor(Date.now() / 1000) + seconds, sid(who)).all()
    const about = (n: number, seconds: number) => Math.abs(n - seconds) < 30
    const HOUR = 3600

    const mine = new Browser(env)
    ok((await known(mine)) === null && (await enter(mine, '2580')).j.forgotten && (await set(mine, '2580')).status === 401, 'a browser no PIN was made in asks for none and takes none; signed out, nobody makes one')
    await mine.login('coded', 'pass1234')
    r = await set(mine, '2580', 'wrong')
    ok(r.status === 401 && r.j.field === 'old' && (await known(mine)) === null, 'a PIN needs the present password')
    const weak = []
    for (const pin of ['1234', '7890', '0987', '8765', '7777', '258', '25801', '25a0', ' 258', '', 2580, null]) weak.push(await set(mine, pin))
    ok(weak.every(w => w.status === 400 && w.j.field === 'pin') && (await known(mine)) === null, 'four figures, and not the ones anybody would try first')

    const before = new Browser(env)
    before.cookies = new Map(mine.cookies)
    r = await set(mine, '2580')
    ok(r.status === 200 && r.set.length === 2 && r.set.every(c => /; Path=\/api; Max-Age=\d+; HttpOnly; SameSite=Strict; Secure$/.test(c)) && (await mine.pull()).status === 200, 'made: the browser holds two cookies scripts cannot read, and stays signed in')
    ok((await before.pull()).status === 200 && (await until(before)) <= 60, 'what was on its way still arrives: the sign-in it replaces holds a minute more')
    before.cookies = new Map(mine.cookies)
    ok((await set(mine, '2580')).status === 200 && (await before.pull()).status === 200 && (await until(before)) <= 60, 'no longer than that for being used, when it was with a PIN too')
    const k = await known(mine)
    ok(k.id === 'u60' && k.given === 'Кодтой' && Object.keys(k).sort().join() === 'family,given,hue,id', 'from now on the sign-in page knows whose PIN it asks for: a name and a colour, nothing more')
    const leaked = JSON.stringify((await env.DB!.prepare('SELECT * FROM devices').all()).results)
    ok(leaked.includes('u60') && !leaked.includes('2580') && !leaked.includes(mine.cookies.get('erp_dev')!), 'the database holds neither the figures nor what the browser holds')

    await mine.call('POST', 'logout', {})
    ok((await mine.pull()).status === 401 && (await known(mine))?.id === 'u60', 'signed out, the browser still knows them')
    r = await enter(mine, '2580')
    ok(r.status === 200 && r.j.me === 'u60' && (await mine.pull()).status === 200 && mine.ids('people').includes('u60'), 'and the PIN signs them in')
    const stranger = new Browser(env)
    ok((await enter(stranger, '2580')).j.forgotten, 'the figures open nothing in another browser')
    stranger.cookies.set('erp_dev', randomBytes(32).toString('base64url'))
    ok((await enter(stranger, '2580')).j.forgotten && (await known(stranger)) === null, 'nor in one with a made-up cookie')

    ok(about(await until(mine), 12 * HOUR), 'a sign-in with a PIN holds 12 hours')
    await hold(mine, 5 * HOUR)
    ok((await mine.pull()).status === 200 && about(await until(mine), 12 * HOUR), 'and as long as it is used: the 12 hours begin again')
    await hold(mine, 0)
    ok((await mine.pull()).status === 401 && (await enter(mine, '2580')).status === 200, 'left alone longer, it asks for the PIN again')
    const word = new Browser(env)
    await word.login('coded', 'pass1234')
    await hold(word, 5 * HOUR)
    ok((await word.pull()).status === 200 && about(await until(word), 5 * HOUR), 'a sign-in with a password is not made longer by using it')

    ok((await enter(mine, '2581')).j.left === 4 && (await enter(mine, '')).j.left === 3 && (await enter(mine, '2580')).status === 200 && (await enter(mine, '2581')).j.left === 4, 'wrong ones in a row are counted, and forgotten once the right one comes')
    const tries = await Promise.all(['0001', '0002', '0003', '0004', '0005', '0006'].map(p => enter(mine, p)))
    ok(tries.filter(t => t.j.wrong).length === 3 && tries.filter(t => t.j.forgotten).length === 3, 'sent at one moment they are counted too: the fifth makes the server forget the browser')
    ok((await enter(mine, '2580')).j.forgotten && (await known(mine)) === null, 'after that the right one is no use either')
    ok((await mine.login('coded', 'pass1234')).status === 200 && (await set(mine, '1379')).status === 200 && (await enter(mine, '1379')).status === 200, 'the password signs in, and a new PIN is made')

    // The same browser, whoever made a PIN there last
    const shared = new Browser(env)
    await shared.login('coded-too', 'pass1234'); await set(shared, '4602')
    await shared.login('coded', 'pass1234'); await set(shared, '8021')
    ok((await known(shared)).id === 'u60' && (await enter(shared, '4602')).j.wrong && (await enter(shared, '8021')).j.me === 'u60', 'one browser knows one person: the last who made a PIN in it')

    // A photo shows on the sign-in page, and nothing else does
    await mine.file('PUT', 'face00000001', pdf, { 'content-type': 'image/jpeg' })
    await mine.file('PUT', 'other0000001', pdf, { 'content-type': 'image/jpeg' })
    await mine.pull()
    await mine.edit<Person>('people', 'u60', p => ({ ...p, avatar: 'photo:face00000001' }))
    await mine.call('POST', 'logout', {})
    ok((await known(mine)).avatar === 'photo:face00000001' && (await mine.file('GET', 'face00000001')).status === 200, 'signed out, the browser gets the picture of the person it knows')
    ok((await mine.file('GET', 'other0000001')).status === 401 && (await mine.file('PUT', 'face00000001', pdf)).status === 401 && (await stranger.file('GET', 'face00000001')).status === 401, 'no other file, puts none in, and a browser that knows nobody gets not even that')

    // Someone who may no longer sign in
    await admin.pull()
    const active = (on: boolean) => admin.edit<Person>('people', 'u60', p => ({ ...p, account: { ...p.account!, active: on } }))
    await active(false)
    ok((await known(mine)) === null && (await enter(mine, '1379')).status === 403 && (await enter(mine, '1379')).j.inactive, 'stopped from signing in, their PIN lets nobody in')
    await active(true)
    ok((await enter(mine, '1379')).status === 200, 'allowed again, it does')

    // A new password: whoever had the old one is out, their PINs too
    r = await mine.call('POST', 'password', { who: 'u60', salt: SALT, hash: hashOf('newer1234'), old: hashOf('pass1234') })
    ok(r.status === 200 && (await known(mine))?.id === 'u60' && (await known(shared)) === null && (await enter(shared, '8021')).j.forgotten, "one's own new password keeps the PIN of this browser and drops the others'")
    r = await admin.call('POST', 'password', { who: 'u60', salt: SALT, hash: hashOf('given1234') })
    ok(r.status === 200 && (await enter(mine, '1379')).j.forgotten, 'one set by whoever manages the account drops them all')
    await mine.login('coded', 'given1234'); await set(mine, '1379', 'given1234')
    const token = (await admin.call('POST', 'link/new', { who: 'u60' })).j.link
    ok((await enter(mine, '1379')).status === 200, 'a new sign-in link takes nothing away before it is used')
    const phone = new Browser(env)
    r = await phone.call('POST', 'link/use', { token, salt: SALT, hash: hashOf('again1234') })
    ok(r.status === 200 && (await enter(mine, '1379')).j.forgotten, 'used, it drops them all')
    ok((await set(phone, '1379', 'again1234')).status === 200 && (await phone.call('POST', 'pin/off', {})).status === 200 && (await phone.pull()).status === 200 && !phone.cookies.has('erp_dev') && (await known(phone)) === null, 'taken off by its person: they stay signed in, and the browser knows nobody')

    // The database of the time before PINs gets its table by itself, whatever is asked of it first
    const gone = () => env.DB!.prepare('DROP TABLE devices').all()
    await gone()
    ok((await phone.call('POST', 'password', { who: 'u60', salt: SALT, hash: hashOf('older1234'), old: hashOf('again1234') })).status === 200 && (await new Browser(env).login('coded', 'older1234')).status === 200, 'a database without the table: a new password is set all the same')
    await gone()
    ok((await set(phone, '1379', 'older1234')).status === 200 && (await enter(phone, '1379')).status === 200, 'and a PIN made')
    await gone()
    ok((await known(phone)) === null && (await enter(phone, '1379')).j.forgotten, 'and one asked for')
  }

  console.log('Who is told, and who takes over from someone who leaves (docs/decisions.md, 2027-01-01)')
  {
    // A ХХК of its own: a director, Хүний нөөц, a head with two people under them, and someone who works elsewhere too
    const at = (id: string, given: string, key: string) => ({ ...person(id, given, 'c7', `at-${id}`, key ? preset(key) : NO_ACCESS) })
    await admin.pull()
    r = await admin.push([
      { c: 'companies', id: 'c7', ops: [[[], { id: 'c7', name: 'Гарах ХХК', hue: 'blue', code: 'ГА' }]], pos: 7 },
      { c: 'people', id: 'u1', ops: [[['companies'], [...admin.get<Person>('people', 'u1')!.companies, 'c7']]] },
      { c: 'departments', id: 'd7', ops: [[[], { id: 'd7', company: 'c7', name: 'Санхүү', code: 'САН', head: 'e92' }]], pos: 7 },
      ...([['e90', 'u90', 'Захирал', { manager: 'none' }], ['e91', 'u91', 'Нөөц', { dept: '' }], ['e92', 'u92', 'Дарга', {}], ['e93', 'u93', 'Ажилтан', {}], ['e94', 'u94', 'Залгамж', {}], ['e95', 'u95', 'Хоёр', { dept: '', manager: 'e92' }]] as const)
        .map(([id, user, given, more], i) => ({ c: 'employees' as const, id, ops: [[[], employee(id, 'c7', user, given, { dept: 'd7', ...more })]] as Op[], pos: 70 + i })),
    ])
    ok(r.j.refused.length === 0, 'a new ХХК and its structure')
    for (const p of [at('u90', 'Захирал', 'director'), at('u91', 'Нөөц', 'hr'), at('u92', 'Дарга', 'head'), at('u93', 'Ажилтан', ''), at('u94', 'Залгамж', '')]) await invite(admin, p)
    await invite(admin, { ...at('u95', 'Хоёр', ''), companies: ['c1', 'c7'], account: { login: 'at-u95', active: true, access: { c1: NO_ACCESS, c7: NO_ACCESS } } as Person['account'] })
    const [top, keeper, head, worker, heir, both] = ['u90', 'u91', 'u92', 'u93', 'u94', 'u95'].map(() => new Browser(env))
    const all = [admin, top, keeper, head, worker, heir, both]
    for (const [i, b] of all.slice(1).entries()) await b.login(`at-u9${i}`, 'pass1234')
    await admin.push([{ c: 'roles', id: 'c7', ops: [[[], { finance: 'u92', legal: 'u90', clerk: 'u91', director: 'u90', supply: 'u91' }]] }])
    const pulls = async () => { for (const b of all) await b.pull() }
    await pulls()
    interface Told { to: string; kind: string; text: string; read: boolean; task?: string; about?: { what: string; id?: string } }
    /** What is new under the person's bell since this was last asked of them */
    const heard = new Map<Browser, Set<string>>()
    const news = async (b: Browser) => {
      await b.pull()
      const before = heard.get(b) ?? new Set()
      const now = b.ids('notices')
      heard.set(b, new Set(now))
      return now.filter(id => !before.has(id)).map(id => b.get<Told>('notices', id)!)
    }
    const texts = async (b: Browser) => (await news(b)).map(n => n.text).sort().join(' | ')
    for (const b of all) await news(b)

    const job = (id: string, by: string, assignees: string[], more = {}) => ({ id, company: 'c7', title: `Ажил ${id}`, status: 'todo', prio: 'low', assignees, due: '2027-02-01', estimate: 1, subtasks: [], comments: [], createdAt: '2027-01-01T00:00:00Z', by, ...more })
    await head.put('tasks', job('w1', 'u92', ['u93']))
    const first = await news(worker)
    ok(first.length === 1 && first[0].text === 'Т.Дарга танд «Ажил w1» ажлыг оноолоо. Дуусах өдөр: 2027.02.01.' && first[0].kind === 'task' && first[0].task === 'w1' && first[0].to === 'u93' && !first[0].read, 'whoever is given a task is told, by whom and by when')
    ok(!(await texts(head)) && !(await texts(top)), 'nobody else is, whoever gave it least of all')
    await worker.edit<{ status: string }>('tasks', 'w1', x => ({ ...x, status: 'review' }))
    ok((await texts(head)) === 'Т.Ажилтан «Ажил w1» ажлыг танд хянуулахаар илгээлээ.' && !(await texts(worker)), 'sent for review, it is whoever gave it who hears')
    await head.push([{ c: 'tasks', id: 'w2', ops: [[[], job('w2', 'u92', ['u93'])]], pos: 2 }, { c: 'tasks', id: 'w3', ops: [[[], job('w3', 'u92', ['u93', 'u92'])]], pos: 3 }])
    ok((await texts(worker)) === 'Т.Дарга танд 2 ажил оноолоо.', 'several at once are told together')
    await admin.put('tasks', job('w4', 'u1', ['u93']))
    ok((await texts(worker)) === 'Системийн админ танд «Ажил w4» ажлыг оноолоо. Дуусах өдөр: 2027.02.01.', 'whoever set the system up is not named: nobody else sees them')
    const w4 = admin.get<Record<string, unknown>>('tasks', 'w4')!
    await admin.push([{ c: 'tasks', id: 'w4', gone: true }])
    ok((await texts(worker)) === 'Системийн админ «Ажил w4» ажлыг устгалаа.', 'a task taken away is told too')
    await admin.put('tasks', w4 as { id: string })
    await worker.pull()
    ok(worker.ids('notices').every(id => !worker.get<Told>('notices', id)!.text.includes('устгалаа')), 'and no longer once it is put back')
    await news(worker)
    const notice = worker.ids('notices')[0]
    ok((await head.push([{ c: 'notices', id: notice, ops: [[['read'], true]] }])).j.refused.length === 1 && (await worker.push([{ c: 'notices', id: notice, ops: [[['read'], true]] }])).j.refused.length === 0, 'a notice is read by whom it is for')

    // A leave, as it goes from one to the next
    const ask = (id: string, by: string, manager: string) => ({ id, company: 'c7', by, kind: 'leave', status: 'open', step: 0, manager, from: '2027-02-01', to: '2027-02-05', days: 5, history: [{ what: 'sent', by, at: '2027-01-01T00:00:00Z' }] })
    await worker.put('hrRequests', ask('lv1', 'u93', 'u92'))
    ok((await texts(head)) === 'Т.Ажилтан ээлжийн амралт авах хүсэлт гаргасан. Хянаж батална уу.', 'a leave is told to the manager who decides')
    interface Ask { status: string; step: number; manager: string; order?: string; history: { what: string; by: string; at: string; step?: string }[] }
    const pass = (b: Browser, id: string, who: string, step: string, more: Partial<Ask> = {}) => b.edit<Ask>('hrRequests', id, q => ({ ...q, step: q.step + 1, ...more, history: [...q.history, { what: 'approved', by: who, at: '2027-01-01T01:00:00Z', step }] }))
    r = await pass(head, 'lv1', 'u92', 'manager')
    ok(r.j.refused.length === 0 && (await texts(top)) === 'Т.Ажилтан ээлжийн амралт авах хүсэлт гаргасан. Тушаалд гарын үсэг зурна уу.' && !(await texts(worker)), 'then to the director')
    await pass(top, 'lv1', 'u90', 'director', { order: 'dc9' })
    ok((await texts(worker)) === 'Таны ээлжийн амралт батлагдлаа: 2027.02.01–2027.02.05.' && (await texts(keeper)) === 'Т.Ажилтан ээлжийн амралт авах хүсэлт гаргасан. Timely-д бүртгэнэ үү.', 'signed, whoever asked hears it, and Хүний нөөц what is left to do')

    // What the head leaves behind: two things wait for them, two are theirs to lead, and they work under the director
    await worker.put('hrRequests', ask('lv2', 'u93', 'u92'))
    await worker.put('reports', { id: 'mr7', company: 'c7', person: 'u93', month: '2026-12', done: [], issues: '', plan: [], status: 'sent', manager: 'u92', sent: '2026-12-31T00:00:00Z', updated: '' } as never)
    await head.put('projects', { id: 'pr7', company: 'c7', name: 'Төсөл', goal: '', status: 'active', hue: 'blue', icon: 'rocket', lead: 'u92', members: ['u92', 'u93'], start: '2027-01-01', due: '2027-03-01', milestones: [], pinned: false } as never)
    await head.put('tasks', job('w5', 'u92', ['u92']))
    await head.put('contracts', { id: 'ct7', company: 'c7', title: 'Түрээс', party: 'Нөгөө тал', kind: 'work', owner: 'u92', stage: 'draft', agreed: [], asked: [], clauses: [], versions: [], events: [], created: '', updated: '' } as never)
    await pulls()
    ok(!heir.get('hrRequests', 'lv2') && !heir.get('reports', 'mr7'), 'what waits for the head is not the others\' to see')

    // Stopped from signing in for a while, nothing waits for them
    const active = (on: boolean) => admin.edit<Person>('people', 'u92', p => ({ ...p, account: { ...p.account!, active: on } }))
    await active(false)
    await pulls()
    ok(top.get('hrRequests', 'lv2') && top.get('reports', 'mr7'), 'a manager who cannot sign in is passed over: their own manager gets what waits')
    await active(true)
    await head.login('at-u92', 'pass1234')
    await pulls()

    const go = (b: Browser, body: object) => b.call('POST', 'leave', body)
    ok((await go(worker, { who: 'u92' })).status === 403 && (await go(top, { who: 'u90' })).status === 403 && (await go(keeper, { who: 'u90' })).status === 403 && (await go(top, { who: 'nobody' })).status === 403,
      'nobody lets go of someone they have no say over, nor of themself')
    ok((await go(top, {})).status === 400 && (await go(top, { who: 'u92', to: ['u94'] })).status !== 200 && (await go(top, { who: 'u92', to: { c7: 5 } })).status === 400, 'a request that is not one changes nothing')
    r = await go(keeper, { who: 'u92' })
    ok(r.status === 200 && JSON.stringify(r.j.on) === JSON.stringify({ c7: { tasks: 3, projects: 1, contracts: 1, departments: 1, staff: 1, roles: ['finance'] } }), 'Хүний нөөц is told how much is on the person, and nothing of what it is: a task kept for themself alone is not counted')
    ok((await go(keeper, { who: 'u92', to: {} })).j.error === 'Ажлыг нь хүлээж авах хүнийг сонгоно уу.' && (await go(keeper, { who: 'u92', to: { c7: 'u92' } })).status === 403 && (await go(keeper, { who: 'u92', to: { c7: 'u2' } })).status === 403 && (await head.pull()).status === 200,
      'nobody leaves before someone of the same ХХК takes it over')
    for (const b of all) await news(b)
    r = await go(keeper, { who: 'u92', to: { c7: 'u94' } })
    await pulls()
    const task = (id: string) => admin.get<{ by: string; assignees: string[] }>('tasks', id)!
    ok(r.status === 200 && (await head.pull()).status === 401 && (await head.login('at-u92', 'pass1234')).status === 401 && admin.get<Person>('people', 'u92')?.account?.removed, 'gone: signed out at once, and not let in again')
    ok(task('w1').by === 'u94' && task('w1').assignees.join() === 'u93' && task('w3').assignees.join() === 'u93,u94' && task('w5').by === 'u92' && !heir.get('tasks', 'w5'), 'the tasks they gave and the ones they had are the other\'s; what they kept for themself stays theirs')
    ok(admin.get<{ lead: string; members: string[] }>('projects', 'pr7')?.lead === 'u94' && admin.get<{ members: string[] }>('projects', 'pr7')?.members.join() === 'u93,u94' && admin.get<{ owner: string }>('contracts', 'ct7')?.owner === 'u94', 'the project and the contract too')
    ok(admin.get<{ head: string }>('departments', 'd7')?.head === 'e94' && admin.get<Employee>('employees', 'e95')?.manager === 'e94' && !admin.get<Employee>('employees', 'e94')?.manager, 'they head the department and the people under the one who left, and work under the director')
    ok(admin.get<Record<string, string>>('roles', 'c7')?.finance === 'u90', "who decides in the processes is not Хүний нөөц's to say: that goes to the director")
    ok(heir.get('hrRequests', 'lv2') && heir.get('reports', 'mr7'), 'the leave and the report that waited now wait for them')
    const told = await news(heir)
    ok(told.length === 6 && ['төслийн ахлахаар', 'хэлтсийн даргаар томиллоо: Санхүү', 'ажилтан хариуцууллаа: О.Хоёр', '«Түрээс» гэрээг хариуцууллаа', '«Ажил w3» ажлыг оноолоо', '2 ажлын хяналтыг шилжүүллээ'].every(x => told.some(n => n.text.includes(x))), `they are told of each: ${told.map(n => n.text).join(' | ')}`)
    ok((await texts(top)) === 'Т.Нөөц танд процессын үүрэг оноолоо: Санхүүгийн захирал.', 'and the director of the role')
    r = await pass(heir, 'lv2', 'u94', 'manager', { manager: 'u94' })
    ok(r.j.refused.length === 0 && (await texts(top)).includes('Тушаалд гарын үсэг зурна уу.'), 'they approve the leave, and it goes on')
    r = await heir.push([{ c: 'reports', id: 'mr7', ops: [[['status'], 'scored'], [['scores'], [{ id: 'k1', name: '', weight: 1, points: 4 }]], [['manager'], 'u94']] }])
    ok(r.j.refused.length === 0 && (await texts(worker)).includes('Т.Залгамж таны 12-р сарын тайланг үнэллээ.'), 'and score the report')

    // Someone new, by access alone: Хүний нөөц hears of the record, and has it before them until its place is set
    r = await top.call('POST', 'invite', { person: at('u96', 'Шинэ', ''), hire: employee('e96', 'c7', 'u96', 'Шинэ', { dept: '', position: '', manager: 'none' }) })
    ok(r.status === 200 && (await texts(keeper)) === 'Шинэ ажилтан бүртгэгдлээ: О.Шинэ. Хэлтэс, шууд удирдлагыг нь сонгоно уу.', 'a record made with the access is told to Хүний нөөц, who fills in the rest')
    /** «Анхаарах зүйл» on that record, as Хүний нөөц's browser works it out */
    const alerts = () => {
      const s = { people: keeper.ids('people').map(id => keeper.get('people', id)), employees: keeper.ids('employees').map(id => keeper.get('employees', id)), roles: { c7: keeper.get('roles', 'c7') } } as unknown as State
      return alertsOf(s, s.employees.filter(e => e.id === 'e96'), []).map(a => `${a.employee.given}: ${a.what}`).join(' | ')
    }
    ok(alerts() === 'Шинэ: Хэлтэс, албан тушаал, шууд удирдлага сонгоогүй', `and it stays on their list: ${alerts()}`)
    const fill = async (more: Partial<Employee>) => (await keeper.edit<Employee>('employees', 'e96', e => ({ ...e, ...more })), alerts())
    ok((await fill({ dept: 'd7', position: 'o1' })) === 'Шинэ: Шууд удирдлага сонгоогүй' && (await fill({ noBoss: true })) === '' && (await fill({ noBoss: undefined, manager: undefined })) === '', 'until the department is set, and a manager chosen, or that there is none')
    ok((await fill({ status: 'left' })) === 'Шинэ: Ажлаас гарсан ч нэвтрэх эрхтэй', 'marked as having left, with the way in still open: that is on it')
    await go(keeper, { who: 'u96', company: 'c7', to: {} })
    await keeper.pull()
    ok(alerts() === '', 'and goes once it is closed')

    // Out of one ХХК, working on in the other
    ok((await go(keeper, { who: 'u95', company: 'c7' })).status === 403, 'Хүний нөөц of one ХХК does not let go someone who works in another too')
    r = await go(admin, { who: 'u95', company: 'c7' })
    ok(r.status === 200 && Object.keys(r.j.on).length === 0, 'nothing is on them')
    r = await go(admin, { who: 'u95', company: 'c7', to: {} })
    await admin.pull()
    const left = admin.get<Person>('people', 'u95')!
    ok(r.status === 200 && left.companies.join() === 'c1' && Object.keys(left.account!.access).join() === 'c1' && left.account!.active && (await both.pull()).status === 200 && !both.get('companies', 'c7') && !both.ids('people').includes('u93'), 'they leave it and its people, and go on signing in')
    ok((await go(admin, { who: 'u95', company: 'c7' })).j.error === 'Энэ хэрэглэгч аль хэдийн хасагдсан байна.', 'once only')

    // An entry of the calendar: whoever is asked to it is told, and so is everyone in it when it changes
    const entry = (id: string, more = {}) => ({ id, company: 'c7', title: 'Хурал', kind: 'meeting', start: '2099-01-05T10:00', minutes: 60, where: 'Өрөө 1', attendees: ['u93', 'u94'], by: 'u93', ...more })
    for (const b of [keeper, worker, heir]) await news(b)
    r = await worker.put('events', entry('ev1'))
    const asked = await news(heir)
    ok(r.j.refused.length === 0 && asked.length === 1 && asked[0].text === 'Т.Ажилтан таныг «Хурал» товд урилаа: 2099.01.05, 10:00. Байршил: Өрөө 1.' && asked[0].about?.what === 'event' && asked[0].about.id === 'ev1' && !(await texts(worker)) && !(await texts(keeper)),
      'whoever is asked to an entry is told when and where, nobody else')
    ok((await worker.put('events', entry('ev2', { by: 'u94' }))).j.refused.length === 1 && (await worker.put('events', entry('ev3', { by: undefined, attendees: ['u93'] }))).j.refused.length === 0, "nobody makes one in another's name; a browser still on an older version names nobody")
    interface Entry { start: string; attendees: string[]; by?: string; where?: string }
    await keeper.pull()
    ok((await keeper.edit<Entry>('events', 'ev1', e => ({ ...e, start: '2099-01-06T10:00' }))).j.refused.length === 1 && (await worker.edit<Entry>('events', 'ev1', e => ({ ...e, by: undefined }))).j.refused.length === 1, 'someone not in it does not move it, and its maker stays its maker')
    r = await heir.edit<Entry>('events', 'ev1', e => ({ ...e, start: '2099-01-05T14:00', where: undefined }))
    ok(r.j.refused.length === 0 && (await texts(worker)) === 'Т.Залгамж «Хурал» товыг өөрчиллөө: 2099.01.05, 14:00.' && !(await texts(heir)), 'moved by someone in it, the others are told')
    await worker.edit<Entry>('events', 'ev1', e => ({ ...e, attendees: ['u93', 'u91'] }))
    ok((await texts(heir)) === 'Т.Ажилтан таныг «Хурал» товоос хаслаа: 2099.01.05, 14:00.' && (await texts(keeper)) === 'Т.Ажилтан таныг «Хурал» товд урилаа: 2099.01.05, 14:00.', 'who is taken off and who is added hear it')
    const ev1 = keeper.get<{ id: string }>('events', 'ev1')!
    await keeper.push([{ c: 'events', id: 'ev1', gone: true }])
    ok((await texts(worker)) === 'Т.Нөөц «Хурал» товыг цуцаллаа: 2099.01.05, 14:00.', 'called off, its people are told')
    r = await keeper.put('events', ev1)
    await worker.pull()
    ok(r.j.refused.length === 0 && worker.get<Entry>('events', 'ev1')?.by === 'u93' && worker.ids('notices').every(id => !worker.get<Told>('notices', id)!.text.includes('цуцаллаа')), "and no longer when it is put back, still its maker's")
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main()
