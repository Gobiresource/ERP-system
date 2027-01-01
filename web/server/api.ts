// The ERP's own server: who is signed in, and the data everyone shares (docs/decisions.md, 2026-11-15). Web-standard
// Request and Response only, so the same code runs on Cloudflare (worker/site.js) and on Node (server/main.ts).
//
// GET  /api/state         a server is here; whether the system has been set up; who is signed in in this browser, and
//                         whose PIN it takes
// POST /api/setup         the first ХХК and whoever sets the system up: once, and on a public address only with the
//                         code, unless its owner had the door opened for a while (codeNeeded)
// POST /api/login/salt    what the browser stretches a login's password with
// POST /api/login         signs in: a cookie JavaScript cannot read, for 14 days
// POST /api/pin           signs in with the PIN of this browser, for 12 hours after the last use; five wrong ones in a row
//                         and the browser is forgotten
// POST /api/pin/set       a PIN for one's own sign-in in this browser, with the present password
// POST /api/pin/off       this browser takes no PIN any more
// POST /api/logout        keeps the PIN: the next sign-in here is with it
// POST /api/invite        a new person with their login, and a password or a sign-in link, by whoever gives access in each
//                         ХХК of theirs, and their HR record: a new one, or one there already
// POST /api/password      one's own new password (with the present one), or someone's by whoever manages their account
// POST /api/own           what someone fills in about themself, on each HR record of theirs
// POST /api/leave         what is on someone who leaves the system or a ХХК, in numbers; then, with who takes it over,
//                         their going, by whoever manages their account
// POST /api/link/new      a sign-in link for someone, by whoever manages their account
// POST /api/link/who      whose a sign-in link is, while it holds
// POST /api/link/use      the link's person sets their password with it, and is signed in
// GET  /api/sync          what changed since; POST also takes the browser's changes in (server/data.ts)
// GET, PUT /api/files/ID  the files people add (server/files.ts)
// /api/attendance, /api/scan   as before, now for whoever is signed in, by their rights
import { all, one, prepare, type Db } from './db.ts'
import { changesOf, ctxFor, pull, push, worldOf, type Change } from './data.ts'
import { handleFiles, type FileStore } from './files.ts'
import { LOGIN, type Ctx } from './rules.ts'
import { handleAttendance, plainCode, same, type Gate, type TimelyEnv } from './timely.ts'
import { handleScan } from './scan.ts'
import { PHONE_FORMAT, PHONE_TAKEN, accessOf, grants, managesAccount, noLogin, pinOk, teamOf } from '../src/lib/access.ts'
import { linkOf } from '../src/lib/attendance.ts'
import { ownPatch, ownRecords, ownWrong, type OwnData } from '../src/lib/hr.ts'
import { loadsOf, passOn } from '../src/lib/leaving.ts'
import { diff } from '../src/lib/patch.ts'
import type { Contract, Employee, Id, Person, Task } from '../src/lib/types.ts'

export interface ApiEnv extends TimelyEnv { DB?: Db; FILES?: FileStore; OPENROUTER_API_KEY?: string }

const COOKIE = 'erp_sid'
const DAYS14 = 14 * 86_400
/** The browser that takes a PIN: known half a year after the last sign-in with it */
const DEVICE = 'erp_dev'
const HALF_YEAR = 180 * 86_400
/** A sign-in with a PIN lasts while it is used: until 12 hours pass without. Its cookie begins with this mark. */
const BY_PIN = 'pin.'
const HOURS12 = 12 * 3600
/** The sign-in a new PIN replaces holds this much longer, for what is on its way */
const MINUTE = 60
/** Wrong PINs in a row before the browser is forgotten, and only the password signs in */
const PINS = 5
/** Wrong passwords in a row before the next try must wait: 30 seconds, then twice as long each time, an hour at most */
const FREE = 5
/** What the browser sends for a password: 32 bytes in base64; a salt: 16 */
const HASH = /^[A-Za-z0-9+/]{43}=$/
const SALT = /^[A-Za-z0-9+/]{22}==$/

const json = (body: unknown, status = 200, more: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...more } })
const said = (error: string, status: number, more: object = {}) => json({ error, ...more }, status)
const text = (v: unknown): v is string => typeof v === 'string'
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const b64u = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
/** What is kept of a secret: enough to know it again, not to read it back */
const kept = async (secret: string) => b64u(await digest(secret))
const now = () => Math.floor(Date.now() / 1000)
/** A secret nobody can guess: 32 bytes of chance */
const random = () => b64u(crypto.getRandomValues(new Uint8Array(32)))

const cookieOf = (req: Request, name: string) => new RegExp(`(?:^|;\\s*)${name}=([\\w.-]{40,})`).exec(req.headers.get('cookie') ?? '')?.[1]
const cookie = (req: Request, name: string, value: string, age: number) =>
  `${name}=${value}; Path=/api; Max-Age=${age}; HttpOnly; SameSite=Strict${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`

/** Who the browser's cookie says it is, while the sign-in lasts */
async function sessionOf(req: Request, db: Db) {
  const token = cookieOf(req, COOKIE)
  if (!token) return null
  const sid = await kept(token)
  const s = await one<{ person: Id; until: number }>(db, `SELECT person, until FROM sessions WHERE id = ?`, sid)
  const left = (s?.until ?? 0) - now()
  if (!s || left <= 0) return null
  // In use: its 12 hours begin again, written down once an hour at most
  if (token.startsWith(BY_PIN) && left > MINUTE && left < HOURS12 - 3600) await all(db, `UPDATE sessions SET until = ? WHERE id = ?`, now() + HOURS12, sid)
  return { me: s.person, sid }
}
/** A new sign-in, with a password or a PIN: the statement that keeps it, and the cookie that carries it */
async function signIn(req: Request, db: Db, person: Id, byPin = false) {
  const token = (byPin ? BY_PIN : '') + random()
  return {
    stmt: db.prepare(`INSERT INTO sessions (id, person, until) VALUES (?, ?, ?)`).bind(await kept(token), person, now() + (byPin ? HOURS12 : DAYS14)),
    cookie: cookie(req, COOKIE, token, DAYS14),
  }
}

type Body = Record<string, unknown>

/** A sign-in link holds a week, and once */
const WEEK = 7 * 86_400
const BAD_LINK = 'Энэ холбоос хүчингүй болсон байна. Удирдлагадаа хандаж шинэ холбоос авна уу.'

/** A link's secret: 12 letters and figures, about 71 bits of chance. Letters and figures only, so that a link stays
 *  whole wherever it is pasted; each as likely as the next (248 is the largest multiple of 62 under 256). */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const SHORT = /^[A-Za-z0-9]{12}$/
function linkSecret() {
  let out = ''
  while (out.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 12) out += LETTERS[b % 62]
  return out
}

/**
 * A new sign-in link for the person (docs/decisions.md, 2026-11-16; short since 2026-11-26): whoever opens it sets the
 * person's password and is signed in as them. The link carries its secret alone; the server keeps what is kept of it in
 * meta under `link:<person>`, so a newer link puts out the one before, and the person is found by it.
 */
async function newLink(db: Db, who: Id) {
  const secret = linkSecret()
  await all(db, `INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, `link:${who}`, JSON.stringify({ t: await kept(secret), until: now() + WEEK }))
  return secret
}

/** The person a sign-in link is for, while it holds; else null. A link made before 2026-11-26 is `<person>.<secret>`. */
async function linkHolder(db: Db, token: unknown): Promise<Id | null> {
  if (!text(token)) return null
  const dot = token.lastIndexOf('.')
  if (dot < 1 && !SHORT.test(token)) return null
  const t = await kept(dot < 1 ? token : token.slice(dot + 1))
  const rows = dot < 1
    ? await all<{ k: string; v: string }>(db, `SELECT k, v FROM meta WHERE k LIKE 'link:%'`)
    : await all<{ k: string; v: string }>(db, `SELECT k, v FROM meta WHERE k = ?`, `link:${token.slice(0, dot)}`)
  for (const row of rows) {
    const v = JSON.parse(row.v) as { t: string; until: number }
    if (v.until > now() && same(t, v.t)) return row.k.slice('link:'.length)
  }
  return null
}

/** The link's person sets their password and is in; whoever was signed in as them before is out, and their PINs with them */
async function useLink(req: Request, db: Db, b: Body) {
  if (!text(b.salt) || !SALT.test(b.salt) || !text(b.hash) || !HASH.test(b.hash)) return said('Хүсэлт буруу байна.', 400)
  const who = await linkHolder(db, b.token)
  if (!who) return said(BAD_LINK, 404)
  if (!ctxFor(await worldOf(db), who)) return said('Таны бүртгэл идэвхгүй байна. Удирдлагадаа хандана уу.', 403)
  const session = await signIn(req, db, who)
  await db.batch([
    db.prepare(`UPDATE accounts SET salt = ?, hash = ?, tries = 0, until = 0 WHERE person = ?`).bind(b.salt, await kept(b.hash), who),
    db.prepare(`DELETE FROM meta WHERE k = ?`).bind(`link:${who}`),
    db.prepare(`DELETE FROM sessions WHERE person = ?`).bind(who),
    db.prepare(`DELETE FROM devices WHERE person = ?`).bind(who),
    session.stmt,
  ])
  return json({ me: who }, 200, { 'Set-Cookie': session.cookie })
}

/**
 * Whether setting the system up asks for the code. Whoever sets it up holds every right in it, so on a public address
 * it does. The owner asked for their director to make the account without a code (docs/decisions.md, 2026-11-15): the
 * database's meta row `open` holds the time until which none is asked, written there by hand for a few days; after
 * that, or once the system is set up, the door is as it was.
 */
async function codeNeeded(env: ApiEnv, db: Db) {
  if (env.ATTENDANCE_CODE === undefined) return false
  return !(Number((await one<{ v: number }>(db, `SELECT v FROM meta WHERE k = 'open'`))?.v) > now())
}

async function setup(req: Request, env: ApiEnv, db: Db, b: Body) {
  // With the code its owner put in the server's settings (the one that opened Ирц before people could sign in).
  // Without one set there, the door is shut.
  if (await codeNeeded(env, db)) {
    const code = plainCode(env.ATTENDANCE_CODE)
    if (code.length < 16) return said('Ирцийн код тохируулаагүй байна.', 503)
    if (!same(plainCode(b.code), code)) return said('Код буруу байна. Дахин шалгаад бичнэ үү.', 401, { field: 'code' })
  }
  const changes = changesOf(b.changes)
  const person = changes?.filter(ch => ch.c === 'people') ?? []
  const record = person[0]?.ops?.[0]?.[1] as Person | undefined
  if (!changes || !text(b.login) || !LOGIN.test(b.login) || !text(b.salt) || !SALT.test(b.salt) || !text(b.hash) || !HASH.test(b.hash) || person.length !== 1 || !record?.account) return said('Хүсэлт буруу байна.', 400)
  if (await one(db, `SELECT 1 FROM accounts LIMIT 1`)) return said('Системийг аль хэдийн эхлүүлсэн байна. Нэвтэрнэ үү.', 409)
  // The one person of the founding is the one who signs in, with every right
  const me = person[0].id
  record.account = { ...record.account, login: b.login, active: true, sysadmin: true }
  const session = await signIn(req, db, me)
  const refused = await push(db, null, changes, [
    // Only one founding: a second at the same moment fails here, and none of its records are kept
    db.prepare(`INSERT INTO meta (k, v) VALUES ('founder', ?)`).bind(me),
    db.prepare(`INSERT INTO accounts (person, login, salt, hash) VALUES (?, ?, ?, ?)`).bind(me, b.login, b.salt, await kept(b.hash)),
    session.stmt,
  ])
  if (refused.some(r => r[2])) return said('Системийг эхлүүлж чадсангүй. Дахин оролдоно уу.', 409)
  return json({ me }, 200, { 'Set-Cookie': session.cookie })
}

async function salt(db: Db, b: Body) {
  if (!text(b.login)) return said('Хүсэлт буруу байна.', 400)
  const a = await one<{ salt: string }>(db, `SELECT salt FROM accounts WHERE login = ?`, b.login)
  if (a) return json({ salt: a.salt })
  // A login nobody has gets a salt too, the same each time, so asking does not tell which logins there are
  const pepper = (await one<{ v: string }>(db, `SELECT v FROM meta WHERE k = 'pepper'`))?.v ?? ''
  return json({ salt: b64((await digest(`${pepper}:${b.login}`)).slice(0, 16)) })
}

async function login(req: Request, db: Db, b: Body) {
  if (!text(b.login) || !text(b.hash)) return said('Хүсэлт буруу байна.', 400)
  const a = await one<{ person: Id; hash: string; tries: number; until: number }>(db, `SELECT person, hash, tries, until FROM accounts WHERE login = ?`, b.login)
  if (a && a.until > now()) return json({ wait: a.until - now() }, 429)
  if (!a || !same(await kept(b.hash), a.hash)) {
    // Counted for the login, wherever the tries come from. A wrong login and a wrong password answer alike.
    const tries = (a?.tries ?? 0) + 1
    const wait = tries >= FREE ? Math.min(3600, 30 * 2 ** (tries - FREE)) : 0
    if (a) await all(db, `UPDATE accounts SET tries = ?, until = ? WHERE person = ?`, tries, wait ? now() + wait : 0, a.person)
    return json({ wrong: true, wait }, 401)
  }
  if (!ctxFor(await worldOf(db), a.person)) return json({ inactive: true }, 403)
  const session = await signIn(req, db, a.person)
  await db.batch([session.stmt, db.prepare(`UPDATE accounts SET tries = 0, until = 0 WHERE person = ?`).bind(a.person), db.prepare(`DELETE FROM sessions WHERE until < ?`).bind(now())])
  return json({ me: a.person }, 200, { 'Set-Cookie': session.cookie })
}

// The PIN of one browser (the owner's wish, docs/decisions.md, 2026-12-25): whoever has signed in there once makes four
// figures, and signs in with them from then on. The browser holds a secret of its own in a cookie JavaScript cannot
// read; without it the figures are of no use, so they open nothing on any other device.

const keptPin = (token: string, pin: string) => kept(`${token}:${pin}`)
/** This browser's row, by the secret it holds */
const deviceId = async (req: Request) => {
  const token = cookieOf(req, DEVICE)
  return token ? kept(token) : ''
}
/** Whose PIN this browser takes, while they may sign in: as much of them as the sign-in page shows */
async function known(req: Request, db: Db) {
  const id = await deviceId(req)
  const d = id && (await one<{ person: Id }>(db, `SELECT person FROM devices WHERE id = ? AND until > ?`, id, now()))
  const p = d && ctxFor(await worldOf(db), d.person)?.rec<Person>('people', d.person)
  return p ? { id: p.id, given: p.given, family: p.family, avatar: p.avatar, hue: p.hue } : null
}

async function pinIn(req: Request, db: Db, b: Body) {
  const token = cookieOf(req, DEVICE) ?? ''
  const id = await deviceId(req)
  // Counted before it is looked at: tries sent at one moment are no more than the others
  const [d] = await all<{ person: Id; pin: string; tries: number }>(db, `UPDATE devices SET tries = tries + 1 WHERE id = ? AND tries < ? AND until > ? RETURNING person, pin, tries`, id, PINS, now())
  if (!d) return json({ forgotten: true }, 401)
  if (!text(b.pin) || !same(await keptPin(token, b.pin), d.pin)) {
    if (d.tries < PINS) return json({ wrong: true, left: PINS - d.tries }, 401)
    await all(db, `DELETE FROM devices WHERE id = ?`, id)
    return json({ forgotten: true }, 401)
  }
  if (!ctxFor(await worldOf(db), d.person)) return json({ inactive: true }, 403)
  const session = await signIn(req, db, d.person, true)
  await db.batch([session.stmt, db.prepare(`UPDATE devices SET tries = 0, until = ? WHERE id = ?`).bind(now() + HALF_YEAR, id), db.prepare(`DELETE FROM sessions WHERE until < ?`).bind(now())])
  const out = json({ me: d.person }, 200, { 'Set-Cookie': session.cookie })
  out.headers.append('Set-Cookie', cookie(req, DEVICE, token, HALF_YEAR))
  return out
}

async function setPin(req: Request, db: Db, me: Id, sid: string, b: Body) {
  if (!text(b.pin) || !pinOk(b.pin)) return said('Амархан таагдах код байна. Өөр 4 тоо сонгоно уу.', 400, { field: 'pin' })
  const a = await one<{ hash: string }>(db, `SELECT hash FROM accounts WHERE person = ?`, me)
  if (!a || !text(b.old) || !same(await kept(b.old), a.hash)) return said('Одоогийн нууц үг буруу байна.', 401, { field: 'old' })
  const token = random()
  // From now on this sign-in too lasts as one with a PIN
  const session = await signIn(req, db, me, true)
  await db.batch([
    db.prepare(`DELETE FROM devices WHERE id = ? OR until < ?`).bind(await deviceId(req), now()),
    db.prepare(`INSERT INTO devices (id, person, pin, until) VALUES (?, ?, ?, ?)`).bind(await kept(token), me, await keptPin(token, b.pin), now() + HALF_YEAR),
    db.prepare(`UPDATE sessions SET until = ? WHERE id = ?`).bind(now() + MINUTE, sid),
    session.stmt,
  ])
  const out = json({ ok: true }, 200, { 'Set-Cookie': session.cookie })
  out.headers.append('Set-Cookie', cookie(req, DEVICE, token, HALF_YEAR))
  return out
}

/**
 * A new person as dialogs/Invite.tsx makes them, their main ХХК first: the record, and the password they sign in with, or
 * none: then the answer carries the sign-in link they set their own with. In the same step an `employee` of one of these
 * ХХК gets the person's id on their HR record, or `hire`, the person's new record in the main ХХК, is made.
 */
async function invite(db: Db, x: Ctx, b: Body) {
  const p = b.person as Person | undefined
  const a = p?.account
  const byLink = b.salt === undefined && b.hash === undefined
  if (!p || !text(p.id) || !Array.isArray(p.companies) || !p.companies.length || new Set(p.companies).size !== p.companies.length || !a || (!byLink && (!text(b.salt) || !SALT.test(b.salt) || !text(b.hash) || !HASH.test(b.hash)))) return said('Хүсэлт буруу байна.', 400)
  // A ХХК that is not there too: whoever set the system up has every right in it
  if (!p.companies.every(c => x.rec('companies', c) && grants(accessOf(x.s, x.me, c), a.access?.[c]))) return said('Танд хэрэглэгч нэмэх эрх алга.', 403)
  if (!text(a.login) || !LOGIN.test(a.login)) return said(PHONE_FORMAT, 400)
  if (x.rec('people', p.id) || (await one(db, `SELECT 1 FROM accounts WHERE login = ?`, a.login))) return said(PHONE_TAKEN, 409)
  const e = text(b.employee) ? x.rec<Employee>('employees', b.employee) : undefined
  if (b.employee !== undefined && (!e || !p.companies.includes(e.company) || !noLogin(x.s, e))) return said('Энэ ажилтан нэвтрэх эрхтэй болсон байна.', 409)
  const h = b.hire as Employee | undefined
  if (h !== undefined && (e || !text(h?.id) || x.rec('employees', h.id) || h.company !== p.companies[0] || h.user !== p.id)) return said('Хүсэлт буруу байна.', 400)
  // Rights in these ХХК only, and never the system's own
  const record: Person = { ...p, account: { login: a.login, active: true, access: Object.fromEntries(p.companies.map(c => [c, a.access?.[c]])) } as Person['account'] }
  const changes: Change[] = [{ c: 'people', id: p.id, ops: [[[], record]], pos: typeof b.pos === 'number' ? b.pos : undefined }]
  if (e) changes.push({ c: 'employees', id: e.id, ops: e.phone ? [[['user'], p.id]] : [[['user'], p.id], [['phone'], a.login]] })
  if (h) changes.push({ c: 'employees', id: h.id, ops: [[[], h]], pos: x.s.employees.length + 1 })
  // By link: a password nobody knows, until the person sets their own
  const [salt, hash] = byLink ? [b64(crypto.getRandomValues(new Uint8Array(16))), random()] : [b.salt as string, await kept(b.hash as string)]
  const refused = await push(db, null, changes, [db.prepare(`INSERT INTO accounts (person, login, salt, hash) VALUES (?, ?, ?, ?)`).bind(p.id, a.login, salt, hash)], x.me)
  if (refused.some(r => r[2])) return said('Хэрэглэгчийг нэмж чадсангүй. Дахин оролдоно уу.', 409)
  return json(byLink ? { link: await newLink(db, p.id) } : { ok: true })
}

/** What someone fills in about themself (screens/OwnData.tsx): not by sync, whose rules leave an HR record to the HR */
async function own(db: Db, x: Ctx, b: Body) {
  const wrong = ownWrong(x.s, x.me, b.data)
  if (wrong) return said(wrong.error, wrong.field ? 409 : 400, { field: wrong.field })
  const patch = ownPatch(b.data as OwnData)
  const changes = ownRecords(x.s, x.me).map((e): Change => ({ c: 'employees', id: e.id, ops: diff(e, { ...e, ...patch }) })).filter(ch => ch.ops?.length)
  return (await push(db, null, changes)).some(r => r[2]) ? said('Мэдээллийг хадгалж чадсангүй. Дахин оролдоно уу.', 409) : json({ ok: true })
}

/**
 * Someone leaves, one ХХК of theirs or the system (src/lib/leaving.ts). Without `to` the answer is what is on them, in
 * numbers only, as much of it is not the asker's to see; with it, all of that goes to those named and their sign-in
 * there is closed, in one step.
 */
async function leave(db: Db, x: Ctx, b: Body) {
  const { who, company, to } = b
  if (!text(who) || !(company === undefined || text(company)) || !(to === undefined || (!!to && typeof to === 'object' && Object.values(to).every(text)))) return said('Хүсэлт буруу байна.', 400)
  const rows = await all<{ c: string; data: string }>(db, `SELECT c, data FROM rows WHERE c IN ('tasks', 'contracts') AND data IS NOT NULL`)
  const list = <T>(c: string) => rows.filter(r => r.c === c).map(r => JSON.parse(r.data) as T)
  const s = { ...x.s, tasks: list<Task>('tasks'), contracts: list<Contract>('contracts') }
  if (!to) {
    const r = loadsOf(s, x.me, who, company)
    return 'error' in r ? said(r.error, 403) : json(r)
  }
  const r = passOn(s, x.me, who, company, to as Record<Id, Id>)
  if ('error' in r) return said(r.error, 403)
  const changes = r.passed.map(({ c, id, old, next }): Change => ({ c, id, ops: diff(old, next) })).filter(ch => ch.ops?.length)
  return (await push(db, null, changes, [], x.me)).some(f => f[2]) ? said('Хадгалж чадсангүй. Дахин оролдоно уу.', 409) : json({ ok: true })
}

async function password(req: Request, db: Db, x: Ctx, sid: string, b: Body) {
  if (!text(b.who) || !text(b.salt) || !SALT.test(b.salt) || !text(b.hash) || !HASH.test(b.hash)) return said('Хүсэлт буруу байна.', 400)
  const a = await one<{ hash: string }>(db, `SELECT hash FROM accounts WHERE person = ?`, b.who)
  if (!a) return said('Хэрэглэгч олдсонгүй.', 404)
  if (b.who === x.me) {
    if (!text(b.old) || !same(await kept(b.old), a.hash)) return said('Одоогийн нууц үг буруу байна.', 401, { field: 'old' })
  } else if (!managesAccount(x.s, x.me, b.who)) return said('Танд нууц үг солих эрх алга.', 403)
  await db.batch([
    db.prepare(`UPDATE accounts SET salt = ?, hash = ?, tries = 0, until = 0 WHERE person = ?`).bind(b.salt, await kept(b.hash), b.who),
    // Signed out everywhere else, and no PIN of theirs opens another browser: whoever had the old password is out
    db.prepare(`DELETE FROM sessions WHERE person = ? AND id != ?`).bind(b.who, sid),
    db.prepare(`DELETE FROM devices WHERE person = ? AND id != ?`).bind(b.who, b.who === x.me ? await deviceId(req) : ''),
  ])
  return json({ ok: true })
}

/**
 * Ирц as the signed-in person may see it. A Timely company is the attendance of the ХХК it is linked to
 * (lib/attendance.ts linkOf): there the person sees everyone, the people under them, or only themself, by their Ирц
 * right. Rows carry our employee's id, matched here by registration number; the number itself goes on only to those
 * Хүний нөөц's rights reach.
 */
const gateOf = (x: Ctx): Gate => (company, companies) => {
  const key = (r: string) => r.replace(/\s/g, '').toUpperCase()
  const mine = x.s.companies.filter(c => (x.sys || x.mine.has(c.id)) && linkOf(x.s, c.id, companies)?.id === company.id)
  if (!mine.length) return null
  const everyone = mine.some(c => accessOf(x.s, x.me, c.id).attendance === 'all')
  const open = new Map<string, { e: Employee; whole: boolean }>()
  for (const c of mine) {
    const a = accessOf(x.s, x.me, c.id)
    const team = teamOf(x.s, x.me, c.id)
    for (const e of x.s.employees) {
      if (e.company !== c.id || !e.regNo) continue
      const seen = a.attendance === 'all' || (a.attendance === 'team' ? team.has(e.id) : e.user === x.me)
      if (seen) open.set(key(e.regNo), { e, whole: a.hr === 'all' || (a.hr === 'team' && team.has(e.id)) })
    }
  }
  return t => {
    const m = t.register ? open.get(key(t.register)) : undefined
    // Someone only Timely knows shows to whoever sees everyone's attendance, to be matched
    return m ? { ...t, emp: m.e.id, register: m.whole ? t.register : '' } : everyone ? t : null
  }
}

/** Answers /api/…, or null when the path is not the server's */
export async function handleApi(req: Request, env: ApiEnv): Promise<Response | null> {
  const url = new URL(req.url)
  const path = url.pathname.replace(/^\/api\/?/, '')
  if (!url.pathname.startsWith('/api/')) return null
  const db = env.DB
  // Without a database (an older deployment): Ирц behind its code and the scan reader, as before
  if (!db) return path.startsWith('attendance') ? handleAttendance(req, env) : path === 'scan' ? handleScan(req, env) : said('Сервер хараахан байхгүй.', 404)
  // Only our own pages change anything. Another site's page cannot send JSON, or put a file, here without asking first
  // (and is told no), its requests carry no cookie (SameSite), and the browser itself says where a request comes from.
  const from = req.headers.get('sec-fetch-site')
  const plain = path.startsWith('files/') || /^application\/json/.test(req.headers.get('content-type') ?? '')
  if (req.method !== 'GET' && ((from && from !== 'same-origin' && from !== 'none') || !plain)) return said('Хүсэлт буруу байна.', 403)
  // The scan reader reads its own body (pages as pictures); everything else is small
  const b: Body = req.method === 'POST' && path !== 'scan' ? ((await req.json().catch(() => null)) ?? {}) : {}
  try {
    return await route(req, env, db, url, path, b)
  } catch (e) {
    // A database without its tables yet, or without one a newer version added: made, and the request answered again
    if (!/no such table/i.test(String((e as Error)?.message ?? e))) throw e
    await prepare(db)
    return route(req, env, db, url, path, b)
  }
}

async function route(req: Request, env: ApiEnv, db: Db, url: URL, path: string, b: Body): Promise<Response> {
  const post = req.method === 'POST'
  const session = await sessionOf(req, db)
  if (path === 'state' && !post) {
    const started = !!(await one(db, `SELECT 1 FROM accounts LIMIT 1`))
    const x = session && ctxFor(await worldOf(db), session.me)
    return json({ server: true, started, me: x ? x.me : null, known: await known(req, db), code: !started && (await codeNeeded(env, db)) })
  }
  if (post && path === 'setup') return setup(req, env, db, b)
  if (post && path === 'login/salt') return salt(db, b)
  if (post && path === 'login') return login(req, db, b)
  if (post && path === 'pin') return pinIn(req, db, b)
  if (post && path === 'link/who') {
    const who = await linkHolder(db, b.token)
    const p = who ? (await worldOf(db)).recs.get('people')?.get(who) as Person | undefined : undefined
    return p?.account ? json({ given: p.given, family: p.family, login: p.account.login }) : said(BAD_LINK, 404)
  }
  if (post && path === 'link/use') return useLink(req, db, b)
  if (post && path === 'logout') {
    if (session) await all(db, `DELETE FROM sessions WHERE id = ?`, session.sid)
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, COOKIE, '', 0) })
  }
  // The sign-in page shows whose PIN it asks for: that person's picture, and no other file
  if (!session && !post && path.startsWith('files/') && env.FILES) {
    const p = await known(req, db)
    if (req.method === 'GET' && p?.avatar === `photo:${path.slice(6)}`) return handleFiles(req, env.FILES, p.id, path.slice(6))
  }
  // From here on: only for someone signed in who may still sign in
  const x = session && ctxFor(await worldOf(db), session.me)
  if (!session || !x) return said('Нэвтэрнэ үү.', 401, { signedOut: true })
  if (post && path === 'invite') return invite(db, x, b)
  if (post && path === 'password') return password(req, db, x, session.sid, b)
  if (post && path === 'own') return own(db, x, b)
  if (post && path === 'leave') return leave(db, x, b)
  if (post && path === 'pin/set') return setPin(req, db, x.me, session.sid, b)
  if (post && path === 'pin/off') {
    await all(db, `DELETE FROM devices WHERE id = ?`, await deviceId(req))
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, DEVICE, '', 0) })
  }
  if (post && path === 'link/new') {
    if (!text(b.who) || !x.rec<Person>('people', b.who)?.account) return said('Хэрэглэгч олдсонгүй.', 404)
    if (!managesAccount(x.s, x.me, b.who)) return said('Танд энэ хэрэглэгчид нэвтрэх холбоос үүсгэх эрх алга.', 403)
    return json({ link: await newLink(db, b.who) })
  }
  if (path === 'sync') {
    const since = Number(post ? b.since : url.searchParams.get('since')) || 0
    const scope = String((post ? b.scope : url.searchParams.get('scope')) ?? '')
    if (!post) return json(await pull(db, await worldOf(db), x, since, scope))
    const changes = changesOf(b.changes)
    if (!changes) return said('Хүсэлт буруу байна.', 400)
    const refused = await push(db, x.me, changes)
    // By the organisation as the changes left it
    const w = await worldOf(db)
    const after = ctxFor(w, x.me)
    return after ? json(await pull(db, w, after, since, scope, refused)) : said('Нэвтэрнэ үү.', 401, { signedOut: true })
  }
  if (path.startsWith('files/')) return env.FILES ? handleFiles(req, env.FILES, x.me, path.slice(6)) : said('Файл хадгалах газар тохируулаагүй байна.', 404)
  if (path.startsWith('attendance')) return handleAttendance(req, env, gateOf(x))
  if (path === 'scan') return handleScan(req, env)
  return said('Хүсэлт буруу байна.', 404)
}
