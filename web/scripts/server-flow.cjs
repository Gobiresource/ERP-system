// The app with its server behind it (docs/decisions.md, 2026-11-15): founded once with the code, people sign in from any
// browser and share one data, each within their rights; nothing of the data stays in a browser; changes reach the
// others; a lost connection and a sign-in ended on the server are both said. The script starts its own server (a
// database in a temporary file, no Timely or OpenRouter keys) and its own preview beside it, and stops them at the end.
//
// Usage: build first (npm run build in web), then
//   node web/scripts/server-flow.cjs
// Or against an address where the app is deployed with an EMPTY database (a test deployment, never the real one: the
// script founds a system there), with that server's set-up code:
//   node web/scripts/server-flow.cjs https://… --code=…
// Needs Playwright with Chromium (already in the cloud container; elsewhere: npm i playwright) and Node 22.5 or newer.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { mkdtempSync, mkdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const WEB = path.resolve(__dirname, '..');
const [API, WEBPORT] = [8791, 4175];
const REMOTE = process.argv.slice(2).find(a => /^https?:/.test(a));
const BASE = REMOTE ? REMOTE.replace(/\/?$/, '/') : `http://localhost:${WEBPORT}/`;
const CODE = process.argv.slice(2).find(a => a.startsWith('--code='))?.slice(7) ?? 'test-code-0123-4567-89ab';
/** A deployed address answers from far away: every wait is longer */
const SLOW = REMOTE ? 3 : 1;
let fails = 0;
/** Each test person's phone number, which they sign in with (docs/decisions.md, 2026-12-13) */
const PHONE = { saruul: '88110011', nomin: '88110022', shine: '88110066' };
/** A portrait-shaped picture, as a phone's camera gives one: drawn in the page, as PNG bytes */
const picture = async page => Buffer.from((await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 600; c.height = 900;
  const g = c.getContext('2d'); g.fillStyle = '#2f855a'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 300, 160, 0, 7); g.fill();
  return c.toDataURL('image/png');
})).split(',')[1], 'base64');
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function up(url) {
  for (let i = 0; i < 60; i++) {
    if (await fetch(url).then(r => r.status < 500, () => false)) return true;
    await sleep(250);
  }
  return false;
}

(async () => {
  let stop = () => {};
  /** The server's database, when this script can reach it: its own, or ERP_DB given with an address of this computer */
  let dbFile = REMOTE ? process.env.ERP_DB : null;
  if (!REMOTE) {
    const dir = mkdtempSync(path.join(tmpdir(), 'erp-server-flow-'));
    dbFile = path.join(dir, 'erp.sqlite');
    const env = { ...process.env, PORT: String(API), ERP_DB: dbFile, ATTENDANCE_CODE: CODE, ERP_API: `http://localhost:${API}` };
    delete env.TIMELY_API_KEYS; delete env.OPENROUTER_API_KEY;
    const server = spawn('node', ['server/main.ts'], { cwd: WEB, env, stdio: 'ignore' });
    const preview = spawn(process.execPath, [path.join(WEB, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(WEBPORT), '--strictPort'], { cwd: WEB, env, stdio: 'ignore', detached: process.platform !== 'win32' });
    stop = () => { server.kill(); try { if (process.platform === 'win32') preview.kill(); else process.kill(-preview.pid); } catch {} rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); };
    process.on('exit', stop);
    if (!(await up(`http://localhost:${API}/api/state`)) || !(await up(BASE))) { console.log('FAIL the server or the preview did not start'); process.exit(1); }
  }

  const browser = await chromium.launch();
  const errors = [];
  /** A browser of its own: its own cookies and storage */
  const open = async (name, more = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ulaanbaatar', ...more });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    p.on('console', m => m.type() === 'error' && !/401|403|409|429|502|503|404|Failed to load resource|net::ERR/.test(m.text()) && errors.push(`${name}: ${m.text().slice(0, 200)}`));
    const wait = ms => p.waitForTimeout(ms * SLOW);
    const x = {
      ctx, p, wait,
      go: async h => { await p.evaluate(v => { location.hash = v }, h); await wait(900); },
      main: () => p.evaluate(() => (document.querySelector('#main') ?? document.body).innerText),
      /** What the server sends this browser's person, afresh: table → records */
      rows: () => p.evaluate(async () => {
        const r = await fetch('/api/sync?since=0&scope=');
        if (!r.ok) return { status: r.status };
        const out = {};
        for (const [c, id, , v] of (await r.json()).rows) (out[c] ??= {})[id] = v;
        return out;
      }),
      /** Asks the server now, instead of waiting for the next round */
      sync: async () => { await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))); await wait(900); },
      /** With the password; let in, past what is offered on the way, as someone in a hurry would */
      signIn: async (login, pass) => {
        const answer = p.waitForResponse(r => r.url().endsWith('/api/login'), { timeout: 20000 });
        await p.locator('#login-name').fill(login); await p.locator('#login-pass').fill(pass); await p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click();
        if ((await answer).ok()) await x.pass();
        await wait(900);
      },
      /** Past the pages between a password or a link and the app: a PIN for this browser, a picture of their own, what their employee record lacks */
      pass: async () => {
        await p.locator('h1', { hasText: 'PIN код үүсгэх' }).waitFor({ timeout: 20000 }); await p.getByRole('button', { name: 'Одоо биш' }).click(); await wait(400);
        const later = p.getByRole('button', { name: 'Дараа нь' });
        for (let i = 0; i < 2 && await later.count(); i++) { await later.click(); await wait(400); }
      },
      /** The four figures, on the pad of the page */
      pin: async figures => { for (const n of figures) await p.locator('.pin__key', { hasText: n }).click(); await wait(1200); },
      skip: async () => { await p.locator('.welcome__skip').click(); await wait(900); },
      signOut: async () => { await p.locator('.side__me').click(); await wait(300); await p.getByRole('menuitem', { name: 'Гарах' }).click(); await wait(900); },
      stored: () => p.evaluate(() => JSON.stringify({ ...localStorage })),
    };
    return x;
  };
  const invite = async (a, given, family, name, preset) => {
    await a.go('admin'); await a.p.getByRole('button', { name: 'Нэвтрэх эрх өгөх' }).first().click(); await a.wait(600);
    await a.p.locator('#inv-who').selectOption('+'); // no employee: they get no record
    await a.p.locator('#inv-given').fill(given); await a.p.locator('#inv-family').fill(family); await a.p.locator('#inv-email').fill(`${name}@turshilt.mn`);
    await a.p.locator('#inv-phone').fill(PHONE[name]); await a.p.locator('#inv-preset').selectOption(preset);
    ok(await a.p.locator('#inv-password').count() === 0, 'with a server, adding someone asks for no password');
    await a.p.getByRole('button', { name: 'Эрх өгөх', exact: true }).click();
    // The person's sign-in link, to send them: copied in one press
    await a.p.waitForSelector('#sl-url', { timeout: 20000 });
    const url = await a.p.locator('#sl-url').inputValue();
    const hint = await a.p.locator('#sl-url-hint').innerText().catch(() => '');
    await a.p.getByRole('button', { name: 'Хуулах', exact: true }).click(); await a.wait(800);
    const copied = await a.p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    ok(url.startsWith(BASE) && /^#j-[A-Za-z0-9]{12}$/.test(url.slice(BASE.length)) && hint.includes(`${PHONE[name]} дугаараар нэвтэрнэ`) && copied === url && await a.p.locator('#sl-url').count() === 0, 'added, the admin is given a short link to send (#j- and 12 letters and figures), which says the phone number to sign in with, and copies it');
    return url;
  };

  // ---- Founding
  const a = await open('admin', { permissions: ['clipboard-read', 'clipboard-write'] });
  await a.p.goto(BASE, { waitUntil: 'networkidle' }); await a.wait(600);
  ok(await a.p.title() === 'Системийг эхлүүлэх' && await a.p.locator('#su-code').count() === 1, 'a server nobody has set up opens on «Системийг эхлүүлэх», with a field for the code');
  ok((await a.p.locator('.login__note').innerText()).startsWith('Өгөгдөл сервер дээр хадгалагдана.'), 'and says the data is kept on the server');
  await a.p.locator('#su-company').fill('Туршилт ХХК'); await a.p.locator('#su-family').fill('Дорж'); await a.p.locator('#su-given').fill('Саруул');
  await a.p.locator('#su-phone').fill(PHONE.saruul); await a.p.locator('#su-password').fill('Turshilt2026'); await a.p.locator('#su-again').fill('Turshilt2026');
  await a.p.getByRole('button', { name: 'Эхлүүлэх' }).click(); await a.wait(400);
  ok((await a.p.locator('.mform__errors li').allInnerTexts()).join('|') === 'Ирцийн кодоо бичнэ үү.', 'without the code: asked for it');
  await a.p.locator('#su-code').fill('buruu-kod'); await a.p.getByRole('button', { name: 'Эхлүүлэх' }).click(); await a.wait(2500);
  ok((await a.p.locator('.mform__errors li').allInnerTexts()).join('|') === 'Код буруу байна. Дахин шалгаад бичнэ үү.' && await a.p.title() === 'Системийг эхлүүлэх', 'a wrong code: said at the code, and nothing is founded');
  await a.p.locator('#su-code').fill(CODE.toUpperCase().replace(/-/g, ' ')); await a.p.getByRole('button', { name: 'Эхлүүлэх' }).click();
  const welcomed = await a.p.waitForSelector('dialog.welcome[open] .welcome__name', { timeout: 20000 }).then(() => true, () => false);
  await a.wait(1300);
  ok(welcomed && (await a.p.locator('dialog.welcome .welcome__name').innerText()).includes('Саруул'), 'the right code, however typed: founded, and the founder is welcomed by name');
  await a.skip();
  ok((await a.p.locator('#page-title').innerText()).includes('Саруул'), 'then Нүүр, signed in');
  let kept = await a.stored();
  ok(!kept.includes('erp:data') && !kept.includes('Turshilt2026') && !kept.includes('Саруул') && !kept.includes(PHONE.saruul) && kept.includes('erp:prefs'), 'this browser keeps none of the data, only its own look');
  const cookies = await a.ctx.cookies();
  ok(cookies.length === 1 && cookies[0].name === 'erp_sid' && cookies[0].httpOnly && cookies[0].sameSite === 'Strict', 'signed in by one cookie that scripts cannot read');
  let rows = await a.rows();
  const me = Object.values(rows.people)[0];
  ok(Object.keys(rows.companies).length === 1 && me.account.sysadmin === true && me.account.login === PHONE.saruul && !('hash' in me.account) && Object.keys(rows.docTypes).length >= 12, 'the server holds the ХХК, its personal-file list and the founder as the system admin, without a password hash');
  await a.p.reload({ waitUntil: 'networkidle' }); await a.wait(900);
  ok((await a.p.locator('#page-title').innerText()).includes('Саруул') && await a.p.locator('dialog.welcome[open]').count() === 0, 'opened again: still signed in, the data is back, and no second welcome');

  // ---- A second person, from another browser
  const nominLink = await invite(a, 'Номин', 'Бат', 'nomin', 'staff');
  const nominId = Object.values((await a.rows()).people).find(p => p.account?.login === PHONE.nomin).id;
  ok((await a.p.locator('.adm-table tbody tr', { hasText: PHONE.saruul }).innerText()).includes('Бусдад харагдахгүй') && !(await a.p.locator('.adm-table tbody tr', { hasText: PHONE.nomin }).innerText()).includes('Бусдад харагдахгүй'), 'in Удирдлага the system admin\'s own row says the others do not see it; nobody else\'s does');
  ok((await a.main()).includes('Номин'), 'the admin adds a person, who shows in Удирдлага');
  const b = await open('staff');
  await b.p.goto(BASE, { waitUntil: 'networkidle' }); await b.wait(600);
  ok(await b.p.title() === 'Нэвтрэх' && await b.p.locator('#su-company').count() === 0, 'another browser opens on «Нэвтрэх»: the system is set up for everyone');
  await b.signIn(PHONE.nomin, 'Buruu2026');
  ok((await b.p.locator('.login__error').innerText()).includes('Утасны дугаар эсвэл нууц үг буруу байна.'), 'a wrong password is refused');
  // In with the link: the person makes their own password
  await b.p.goto(nominLink, { waitUntil: 'networkidle' }); await b.wait(900);
  ok(await b.p.title() === 'Нууц үг үүсгэх' && (await b.p.locator('.join__login').innerText()) === PHONE.nomin && (await b.p.locator('.login__sub').innerText()).includes('Б.Номин'), 'the link opens «Нууц үг үүсгэх», with the person\'s name and phone number');
  await b.p.locator('#jn-password').fill('Turshilt'); await b.p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click(); await b.wait(400);
  ok((await b.p.locator('.mform__errors li').allInnerTexts()).join('|') === 'Нууц үг 8-аас доошгүй тэмдэгттэй, үсэг, тоо хоёулаа орсон байх ёстой.', 'a weak password: said so');
  await b.p.locator('#jn-password').fill('Turshilt2026'); await b.p.locator('#jn-again').fill('Turshilt2026'); await b.p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click();
  // On the way in: a PIN for this browser, and a picture of their own (docs/decisions.md, 2026-12-25)
  const title = () => b.p.locator('h1').innerText().catch(() => '');
  await b.p.locator('.pin').waitFor({ timeout: 20000 }).catch(() => {});
  ok(await title() === 'PIN код үүсгэх', 'their own password made, they are offered a PIN for this browser');
  await b.pin('1234');
  ok((await b.p.locator('#pin-error').innerText().catch(() => '')).startsWith('Амархан таагдах код байна.') && await title() === 'PIN код үүсгэх', 'one anybody would guess is refused');
  await b.pin('7305'); const twice = await title(); await b.pin('7306');
  ok(twice === 'PIN кодоо давтах' && (await b.p.locator('#pin-error').innerText().catch(() => '')).startsWith('PIN код таарахгүй байна.') && await title() === 'PIN код үүсгэх', 'typed twice, not the same: it starts over');
  await b.pin('7305'); await b.pin('7305');
  ok(await title() === 'Профайл зураг', 'the same twice: kept, and they are offered a picture of their own');
  await b.p.locator('.login input[type=file]').setInputFiles({ name: 'zurag.png', mimeType: 'image/png', buffer: await picture(b.p) });
  const pictured = await b.p.locator('.login__face .av--photo img').waitFor({ timeout: 10000 }).then(() => true, () => false);
  await b.p.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  ok(pictured, 'which shows as soon as it is chosen');
  await b.p.waitForSelector('dialog.welcome[open] .welcome__name', { timeout: 20000 }).catch(() => {}); await b.wait(1200);
  ok((await b.p.locator('dialog.welcome .welcome__name').innerText().catch(() => '')).includes('Номин') && !/^#j(oin)?-/.test(await b.p.evaluate(() => location.hash)), 'then the new person is in and welcomed, and the link has left the address');
  await b.skip();
  ok((await b.p.locator('.sbar, .side').first().innerText()).includes('Туршилт'), 'into the same ХХК');
  const theirs = await b.rows();
  await b.go('team');
  ok(Object.keys(theirs.people).length === 1 && !Object.values(theirs.people).some(p => p.account?.sysadmin) && !(await b.main()).includes('Саруул'), 'the system admin is not among the people they are sent, nor in their Баг');
  // Another photo (Тохиргоо → Профайл, docs/decisions.md, 2026-12-13): made small in their browser, kept on the server,
  // and seen by whoever sees them
  const firstPhoto = (await b.rows()).people[nominId]?.avatar;
  await b.go('preferences');
  await b.p.locator('#set-profile input[type=file]').setInputFiles({ name: 'zurag.png', mimeType: 'image/png', buffer: await picture(b.p) }); await b.wait(1500);
  const photo = (await b.rows()).people[nominId]?.avatar ?? '';
  ok(/^photo:k[a-z0-9]{12}$/.test(photo) && /^photo:k/.test(firstPhoto) && photo !== firstPhoto && await b.p.locator('.me-card .av--photo img').count() === 1, 'a person changes their photo in Тохиргоо: it shows, and their record names its file');
  await a.go('home'); await a.sync(); await a.go('admin'); await a.wait(1500);
  const side = await a.p.locator('.adm-table tbody tr', { hasText: PHONE.nomin }).locator('.av--photo img').evaluate(img => img.complete ? img.naturalWidth : 0).catch(() => 0);
  ok(side === 256, `the admin\'s browser shows it from the server, a 256 px square (${side})`);
  const again = await open('again');
  await again.p.goto(nominLink, { waitUntil: 'networkidle' }); await again.wait(900);
  ok((await again.p.locator('h1').innerText()) === 'Холбоос хүчингүй байна', 'the link opened a second time says it no longer works');
  await again.p.getByRole('button', { name: 'Нэвтрэх хуудас руу' }).click(); await again.wait(600);
  ok(await again.p.title() === 'Нэвтрэх', 'and leads to the sign-in page');
  await again.ctx.close();
  // A new link from the person's page, for someone locked out
  await a.go(`admin-${nominId}`);
  await a.p.getByRole('button', { name: 'Нэвтрэх холбоос' }).click();
  await a.p.waitForSelector('#sl-url', { timeout: 20000 });
  ok((await a.p.locator('#sl-url').inputValue()) !== nominLink && await a.p.getByRole('button', { name: 'Нууц үг шинэчлэх' }).count() === 0, 'the person\'s page gives a new link, instead of a password to set for them');
  await a.p.getByRole('button', { name: 'Болих' }).first().click(); await a.wait(600);
  // A long link as they were made before 2026-11-26 (#join-<person>.<secret>): it still opens the page for its person
  if (dbFile) {
    const { DatabaseSync } = require('node:sqlite');
    const { createHash, randomBytes } = require('node:crypto');
    const long = randomBytes(24).toString('base64url');
    const db = new DatabaseSync(dbFile);
    db.prepare(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`)
      .run(`link:${nominId}`, JSON.stringify({ t: createHash('sha256').update(long).digest('base64url'), until: Math.floor(Date.now() / 1000) + 3600 }));
    db.close();
    const old = await open('old-link');
    await old.p.goto(`${BASE}#join-${nominId}.${long}`, { waitUntil: 'networkidle' }); await old.wait(900);
    ok(await old.p.title() === 'Нууц үг үүсгэх' && (await old.p.locator('.join__login').innerText().catch(() => '')) === PHONE.nomin, 'a long link made before links were short still opens «Нууц үг үүсгэх» for its person');
    await old.ctx.close();
  }


  // ---- Work reaches the others
  /** A new task; given also to `to` (a name in the picker), in the ХХК `of` when there are several */
  const addTask = async (x, title, to, of) => {
    await x.p.locator('.tbtn[aria-label="Үүсгэх"]').click(); await x.wait(300);
    await x.p.getByRole('menuitem', { name: 'Шинэ ажил' }).click(); await x.wait(500);
    await x.p.locator('#nt-title').fill(title);
    if (to) await x.p.locator('dialog[open] .people-pick label', { hasText: to }).click();
    if (of) await x.p.locator('#nt-company').selectOption(of);
    await x.p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await x.wait(1200);
  };
  // Ажил is one's own (docs/decisions.md, 2026-11-16): a task kept for oneself reaches nobody; one given to someone reaches them
  await addTask(a, 'Өөрийн тэмдэглэл');
  await addTask(a, 'Гэрээний төсөл бэлтгэх', 'Номин');
  await b.sync(); await b.go('tasks');
  ok((await b.main()).includes('Гэрээний төсөл бэлтгэх') && !(await b.main()).includes('Өөрийн тэмдэглэл'), 'a task the admin gives the other person shows in their Ажил; one the admin keeps for themself does not');
  await b.p.locator('.tk-whose').click(); await b.wait(300);
  await b.p.getByRole('menuitemradio', { name: 'Надад оноосон' }).or(b.p.getByRole('menuitem', { name: 'Надад оноосон' })).first().click(); await b.wait(500);
  ok((await b.main()).includes('Гэрээний төсөл бэлтгэх'), 'and is under «Надад оноосон»');
  await b.p.getByRole('button', { name: 'Шүүлтүүр арилгах' }).click(); await b.wait(300);
  // What the hidden system admin writes reaches the person, from «Системийн админ», and nothing breaks for want of their record
  const put = changes => a.p.evaluate(async c => (await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, scope: '', changes: c }) })).json(), changes);
  const at = new Date().toISOString();
  const said = [
    await put([{ c: 'chats', id: 'chx', ops: [[[], { id: 'chx', kind: 'direct', members: [me.id, nominId], by: me.id, created: at, read: { [me.id]: at } }]], pos: 1 }]),
    await put([{ c: 'messages', id: 'msx', ops: [[[], { id: 'msx', chat: 'chx', by: me.id, at, text: 'Системээс мэндчилгээ', refs: [], files: [] }]], pos: 1 }]),
  ];
  // Its tick for the writer, and the number in the other's menu: also where the menu has only icons (docs/decisions.md, 2027-01-01)
  await a.sync(); await a.go('chat-chx');
  const tick = () => a.p.locator('.cmsg.is-mine .cticks').getAttribute('aria-label');
  const unreadOn = async width => { await b.p.setViewportSize({ width, height: 900 }); await b.wait(200); return (await b.p.locator('a[href="#chat"] .nav__count:visible').allTextContents()).join(); };
  const sent = await tick();
  await b.sync();
  ok(sent === 'Илгээсэн' && [await unreadOn(390), await unreadOn(1000), await unreadOn(1440)].every(n => n === '1 шинэ зурвас'), 'a message not read yet: one tick for who wrote it, a number in the other\'s menu on a phone, a tablet and a computer');
  await b.go('chat-chx');
  const chatText = await b.main();
  ok(said.every(r => r.refused.length === 0) && chatText.includes('Системээс мэндчилгээ') && chatText.includes('Системийн админ'), 'a message from the hidden system admin reaches the person, from «Системийн админ»');
  await b.sync(); await a.sync();
  ok(await tick() === 'Уншсан' && await unreadOn(390) === '' && await unreadOn(1440) === '', 'opened, it has two ticks, and the number is gone');
  // A group made before groups had an icon, then one picked for it (docs/decisions.md, 2027-01-01)
  await put([{ c: 'chats', id: 'chg', ops: [[[], { id: 'chg', kind: 'group', name: 'Хамт олон', hue: 'green', members: [me.id, nominId], by: me.id, created: at, read: {} }]], pos: 2 }]);
  const mark = x => x.p.locator('.citem', { hasText: 'Хамт олон' }).locator('.cmark svg').getAttribute('class');
  await b.sync(); await b.go('chat-chg');
  const plain = await mark(b);
  await b.p.getByRole('button', { name: 'Бүлэг засах' }).click(); await b.wait(500);
  await b.p.locator('.cmarks label[title="Тээвэр"]').click(); await b.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await b.wait(900);
  await b.sync(); await a.sync(); await a.go('chat');
  ok(plain.includes('lucide-users') && (await mark(a)).includes('lucide-truck'), 'a group without an icon shows people; the icon a member picks for it reaches the others');
  await addTask(b, 'Тайлан нэгтгэх');
  await a.sync(); await a.go('tasks');
  ok(!(await a.main()).includes('Тайлан нэгтгэх') && (await a.main()).includes('Гэрээний төсөл бэлтгэх'), 'the other\'s own task stays out of the admin\'s Ажил, though the system admin may see every task');
  const tab = await a.ctx.newPage();
  await tab.goto(BASE + '#tasks', { waitUntil: 'networkidle' }); await tab.waitForTimeout(900 * SLOW);
  ok((await tab.locator('#main').innerText()).includes('Өөрийн тэмдэглэл'), 'a second tab of the same person opens signed in, with the same data');
  await tab.close();

  // ---- Rights hold on the server, not only on the screen
  const co = Object.keys(rows.companies)[0];
  const emp = (id, user, given, regNo) => ({ id, company: co, user, code: `Т-${id}`, family: 'Овог', given, regNo, phone: '99112233', dept: 'd1', position: 'o1', hired: '2025-01-01',
    contract: { kind: 'open', no: '1', start: '2025-01-01' }, status: 'active', moves: [], files: [], hue: 'blue' });
  const staffId = Object.keys((await a.rows()).people).find(id => id !== me.id);
  const pushed = await a.p.evaluate(async changes => (await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, scope: '', changes }) })).json(), [
    { c: 'departments', id: 'd1', ops: [[[], { id: 'd1', company: co, name: 'Борлуулалт', code: 'БОР' }]], pos: 1 },
    { c: 'positions', id: 'o1', ops: [[[], { id: 'o1', company: co, dept: 'd1', name: 'Менежер', quota: 2 }]], pos: 1 },
    { c: 'employees', id: 'e1', ops: [[[], emp('e1', me.id, 'Саруул', 'УБ90010112')]], pos: 1 },
    { c: 'employees', id: 'e2', ops: [[[], emp('e2', staffId, 'Номин', 'УБ95050512')]], pos: 2 },
  ]);
  ok(pushed.refused.length === 0, 'the admin fills in a department, a position and two employees');
  await a.sync(); await a.go('hr-employees');
  ok((await a.main()).includes('Номин') && (await a.main()).includes('УБ95050512') || (await a.main()).includes('Номин'), 'who show in the admin\'s Хүний нөөц');
  rows = await b.rows();
  ok(Object.values(rows.employees).length === 2 && Object.values(rows.employees).every(e => e.card === true && e.phone === '') && rows.employees.e1.regNo === '' && rows.employees.e2.regNo === 'УБ95050512', 'the staff member\'s browser is sent nobody\'s registration number but their own, and no phone: only who is where in the structure');
  // Department and position have one place, Хүний нөөц (docs/decisions.md, 2026-12-23)
  await b.sync(); await b.go('team');
  const card = (await b.p.locator('.org__dept', { hasText: 'Номин' }).innerText()).replace(/\s+/g, ' ');
  ok(card.startsWith('Борлуулалт 1 ') && card.includes('Менежер') && (await b.main()).includes('1 хүн ажиллаж байна.'), 'that is enough for their Баг to show the department and position of the employee record');
  ok(await b.p.locator('.nav__item', { hasText: 'Хүний нөөц' }).count() === 0 && await a.p.locator('.nav__item', { hasText: 'Хүний нөөц' }).count() === 1, 'and has no Хүний нөөц in its menu, as before');
  const tried = await b.p.evaluate(async id => (await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, scope: '', changes: [{ c: 'people', id, ops: [[['account', 'sysadmin'], true]] }] }) })).json(), staffId);
  ok(tried.refused.length === 1 && !(await b.rows()).people[staffId].account.sysadmin, 'asking the server directly for more rights is refused');

  // ---- A second ХХК
  await a.go('docs'); await a.p.locator('button.folder-add').click(); await a.wait(600);
  await a.p.locator('#co-name').fill('Хоёрдугаар ХХК'); await a.p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await a.wait(2500);
  rows = await a.rows();
  const co2 = Object.keys(rows.companies).find(id => id !== co);
  ok(!!co2 && rows.people[me.id].companies.includes(co2) && rows.roles[co2]?.director === me.id && Object.values(rows.docTypes).filter(t => t.company === co2).length >= 12, 'whoever set the system up adds a second ХХК in Бичиг хэрэг: the server holds it, its personal-file list and its roles, and they work in it');
  await b.go('docs');
  rows = await b.rows();
  ok(Object.keys(rows.companies).join() === co && Object.values(rows).every(t => Object.values(t).every(v => v !== null)) && await b.p.locator('button.folder-add').count() === 0, 'someone of the first ХХК is not told of it, not even by a record\'s number, and cannot add one');

  // ---- One account in several companies, with separate rights; all data here is made up in the temporary database.
  await a.go(`admin-${me.id}`);
  ok(await a.p.locator('.adm-companies input:enabled').count() === 0, 'the founder cannot uncheck their own company memberships');
  await a.go(`admin-${nominId}`);
  const coBox = a.p.locator('.adm-companies label', { hasText: 'Хоёрдугаар ХХК' }).getByRole('checkbox');
  const firstBox = a.p.locator('.adm-companies label', { hasText: 'Туршилт ХХК' }).getByRole('checkbox');
  ok(await firstBox.isDisabled() && await coBox.isEnabled() && !await coBox.isChecked(), 'the existing company is selected and cannot be the last one removed; another can be selected');
  await coBox.focus(); await a.p.keyboard.press('Space'); await a.wait(1500);
  rows = await a.rows();
  const originalRights = rows.people[nominId].account.access[co];
  ok(rows.people[nominId].companies.includes(co2) && rows.people[nominId].account.access[co2].docs === 'none' && !rows.people[nominId].account.access[co2].admin, 'a keyboard selection adds the second company, starting as staff');
  const pickRight = async name => { await a.p.locator('.adm-presets .adm-preset', { hasText: name }).click(); await a.wait(1500); };
  ok(await a.p.locator('#adm-rights-company').inputValue() === '' && (await a.p.locator('#adm-rights-company option').first().innerText()) === 'Бүх компани (2)' && await a.p.locator('.adm-presets .is-on', { hasText: 'Ажилтан' }).count() === 1, 'the rights shown are those of all their companies together');
  await pickRight('Хүний нөөц');
  rows = await a.rows();
  ok([co, co2].every(c => rows.people[nominId].account.access[c].hrEdit && rows.people[nominId].account.access[c].hr === 'all'), 'one press gives a right in every one of them');
  await a.p.getByRole('button', { name: 'Буцаах', exact: true }).click(); await a.wait(1500);
  rows = await a.rows();
  ok([co, co2].every(c => !rows.people[nominId].account.access[c].hrEdit && rows.people[nominId].account.access[c].hr === 'none'), 'and Буцаах takes it back in every one');
  await a.p.locator('#adm-rights-company').selectOption(co2);
  await pickRight('Бичиг хэрэг');
  rows = await a.rows();
  ok(rows.people[nominId].account.access[co2].docsEdit && JSON.stringify(rows.people[nominId].account.access[co]) === JSON.stringify(originalRights), 'rights in the new company are saved without changing rights in the first');
  await a.p.locator('#adm-rights-company').selectOption('');
  ok((await a.p.locator('.adm-custom').innerText()) === 'Одоо компани бүрт өөр эрхтэй.' && await a.p.locator('.adm-each').count() === 0, 'all of them together: said to differ, with nothing half true to change');
  if (process.env.ERP_SCREENSHOTS) {
    const out = path.resolve(process.env.ERP_SCREENSHOTS); mkdirSync(out, { recursive: true });
    for (const [width, mode] of [[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark'], [320, 'dark']]) {
      if ((await a.p.evaluate(() => document.documentElement.dataset.mode)) !== mode) {
        await a.p.setViewportSize({ width: 1440, height: 900 }); await a.p.locator('.tbtn--theme').click(); await a.wait(300);
      }
      await a.p.setViewportSize({ width, height: 1000 });
      await a.wait(300);
      await a.p.evaluate(() => window.scrollTo(0, 0));
      ok(await a.p.locator('.adm-companies').evaluate(el => el.scrollWidth <= el.clientWidth + 1), `the companies fit at ${width}px in ${mode} mode`);
      await a.p.screenshot({ path: path.join(out, `companies-${width}-${mode}.png`), fullPage: true });
    }
    await a.p.setViewportSize({ width: 1440, height: 900 }); await a.p.locator('.tbtn--theme').click();
  }
  // Everything of all their ХХК in one place, with nothing to switch (the owner's wish, docs/decisions.md, 2026-12-25)
  await addTask(a, 'Уурхайн тайлан авах', 'Номин', co2);
  await b.sync(); await b.go('tasks');
  const menuHead = await b.p.locator('.brand').innerText();
  ok(menuHead.includes('Туршилт ХХК') && menuHead.includes('болон 1 компани') && await b.p.locator('button.brand').count() === 0, 'the same signed-in person works in both at once: the menu names their main company and says how many more, with nothing to press');
  const work = await b.main();
  ok(work.includes('Гэрээний төсөл бэлтгэх') && work.includes('Уурхайн тайлан авах') && await b.p.locator('.cotag', { hasText: 'Хоёрдугаар' }).count() > 0, 'their Ажил has the tasks of both, each saying whose it is');
  await b.go('docs');
  ok((await b.main()).includes('Туршилт ХХК') && (await b.main()).includes('Хоёрдугаар ХХК'), 'and their Бичиг хэрэг the folders of both');
  // A ХХК's logo: put in by its admin, in place of its letters everywhere, for everyone in it
  await a.go('admin'); await a.p.locator('.adm-cos li', { hasText: 'Туршилт ХХК' }).getByRole('button').click(); await a.wait(600);
  await a.p.locator('dialog[open] input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await picture(a.p) });
  await a.p.locator('dialog[open] .brand__mark--logo img').waitFor({ timeout: 10000 }).catch(() => {});
  await a.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await a.wait(2500); await b.sync(); await b.wait(1500);
  const logo = await b.p.locator('.brand .brand__mark--logo img').evaluate(img => (img.complete ? img.naturalWidth / img.naturalHeight : 0)).catch(() => 0);
  ok(/^k[a-z0-9]{12}$/.test((await a.rows()).companies[co].logo ?? '') && logo > .6 && logo < .7, `a ХХК's logo put in by its admin shows whole at the head of the others' menu (${logo.toFixed(2)})`);
  await a.go(`admin-${nominId}`);
  await a.p.reload({ waitUntil: 'networkidle' }); await a.wait(900);
  ok(await coBox.isChecked(), 'the company membership survives a reload');
  // A task waits for them there: whoever takes it over is asked for first (docs/decisions.md, 2027-01-01)
  await coBox.click(); await a.p.locator('dialog[open] .adm-on').waitFor({ timeout: 10000 });
  const onThem = await a.p.locator('dialog[open] .adm-on').innerText();
  await a.p.getByRole('button', { name: 'Эрхийг хаах', exact: true }).click(); await a.wait(1500); await b.sync();
  rows = await b.rows();
  ok(Object.keys(rows.companies).join() === co && !rows.people[nominId].account.access[co2] && !(await b.p.locator('.brand').innerText()).includes('болон') && !Object.values(rows.tasks).some(t => t.title === 'Уурхайн тайлан авах'), 'removing the second company drops its rights and its work from its signed-in user, who stays in the other');
  ok(/Дуусаагүй ажил\s+1\b/.test(onThem) && Object.values((await a.rows()).tasks).find(t => t.title === 'Уурхайн тайлан авах').assignees.join() === me.id, 'the task they had there is whoever took it over');
  // Nothing on them there: out at once, with Буцаах
  await coBox.click(); await a.wait(1500); await a.p.locator('#adm-rights-company').selectOption(co2); await pickRight('Бичиг хэрэг');
  await coBox.click(); await a.p.getByRole('button', { name: 'Буцаах', exact: true }).waitFor({ timeout: 10000 }); await a.wait(1500);
  const dropped = !(await a.rows()).people[nominId].companies.includes(co2);
  await a.p.getByRole('button', { name: 'Буцаах', exact: true }).click(); await a.wait(1500);
  rows = await a.rows();
  ok(dropped && rows.people[nominId].companies.includes(co2) && rows.people[nominId].account.access[co2].docsEdit, 'Undo restores the membership and its previous rights');
  await coBox.click(); await a.wait(1500); await b.sync();

  // ---- Нэвтрэх эрх өгөх to an employee of the second ХХК, who works in the first too (docs/decisions.md, 2026-12-23)
  const second = await put([
    { c: 'departments', id: 'd2', ops: [[[], { id: 'd2', company: co2, name: 'Уурхай', code: 'УУР' }]], pos: 1 },
    { c: 'positions', id: 'o2', ops: [[[], { id: 'o2', company: co2, dept: 'd2', name: 'Жолооч', quota: 2 }]], pos: 1 },
    { c: 'employees', id: 'e3', ops: [[[], { ...emp('e3', undefined, 'Ганаа', 'УБ91030313'), company: co2, dept: 'd2', position: 'o2', phone: '88110077' }]], pos: 3 },
  ]);
  await a.sync(); await a.go('admin'); await a.p.getByRole('button', { name: 'Нэвтрэх эрх өгөх' }).first().click(); await a.wait(600);
  ok(second.refused.length === 0 && (await a.p.locator('#inv-company option').allInnerTexts()).length === 2 && await a.p.locator('#inv-company').inputValue() === co, 'with two ХХК the form offers both as the main one, the giver\'s own chosen');
  ok((await a.p.locator('#inv-who optgroup').evaluateAll(g => g.map(x => x.label))).join() === 'Хоёрдугаар ХХК', 'the employees of every ХХК without access are in one list, under the ХХК');
  await a.p.locator('#inv-who').selectOption('e3');
  ok(await a.p.locator('#inv-company').inputValue() === co2, 'one chosen, their own ХХК is the main one');
  await a.p.locator('dialog[open] .adm-company-list label', { hasText: 'Туршилт ХХК' }).click();
  ok(await a.p.locator('#inv-phone').inputValue() === '88110077' && await a.p.locator('#inv-given').count() === 0, 'the employee chosen, only their phone number is left, already there');
  await a.p.getByRole('button', { name: 'Эрх өгөх', exact: true }).click();
  await a.p.waitForSelector('#sl-url', { timeout: 20000 });
  const ganaaLink = await a.p.locator('#sl-url').inputValue();
  rows = await a.rows();
  const ganaa = Object.values(rows.people).find(x => x?.given === 'Ганаа');
  ok(ganaa?.companies.join() === `${co2},${co}` && Object.keys(ganaa.account.access).sort().join() === [co, co2].sort().join() && rows.employees.e3.user === ganaa.id && await a.p.locator('.adm-table tbody tr', { hasText: 'Ганаа' }).count() === 1, 'the server gives them both, the main one first, and links the employee record; they are in the list, with their link open');
  await a.p.keyboard.press('Escape'); await a.wait(500);
  const both = await open('both');
  await both.p.goto(ganaaLink, { waitUntil: 'networkidle' }); await both.wait(900);
  await both.p.locator('#jn-password').fill('Turshilt2026'); await both.p.locator('#jn-again').fill('Turshilt2026'); await both.p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click(); await both.pass();
  await both.p.waitForSelector('dialog.welcome[open] .welcome__name', { timeout: 20000 }).catch(() => {}); await both.wait(1200); await both.skip();
  ok((await both.p.locator('.brand__name').innerText()).includes('Хоёрдугаар') && Object.keys((await both.rows()).companies).length === 2, 'signed in the first time, they are in both, the main one at the head of the menu');
  // Номин's leave, signed: their colleagues are sent only when they are away
  const day = n => new Date(Date.now() + 8 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
  const leave = { id: 'hqv', company: co, by: nominId, kind: 'leave', status: 'open', step: 0, manager: me.id, from: day(-1), to: day(3), days: 3, note: 'Хувийн шалтгаан', history: [{ what: 'sent', by: nominId, at }] };
  await b.p.evaluate(async x => { await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, scope: '', changes: [{ c: 'hrRequests', id: x.id, ops: [[[], x]], pos: 0 }] }) }); }, leave);
  await put([{ c: 'hrRequests', id: 'hqv', ops: [[['order'], 'dcv'], [['step'], 2]] }]);
  await both.sync(); await both.go('team');
  const tabs = both.p.locator('.org__tabs button');
  const names = (await tabs.allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok(names.length === 2 && names[0].endsWith(`${rows.companies[co2].name} 1 хүн`) && names[1].endsWith(`${rows.companies[co].name} 2 хүн`) && await tabs.nth(0).getAttribute('aria-pressed') === 'true' && (await both.main()).includes('2 компанид 2 хүн ажиллаж байна.'), 'and Баг has both ХХК to pick from, with how many work there, and opens with their main one');
  await tabs.nth(1).click(); await both.wait(900);
  const inside = (await both.p.locator('.org__dept').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok(inside.length === 2 && inside[0].startsWith('Борлуулалт 1 ') && inside[0].includes('Номин') && inside[0].includes(`${day(3).slice(5).replace('-', '.')} хүртэл амралттай`) && inside[1].startsWith('Уурхай 1 ') && inside[1].includes('Ганаа'), 'the other one pressed, it has its people under their departments, and says until when a colleague is on leave');
  // Side by side on a computer, one under the other on a phone: each department has a line that ends on its edge
  const joined = () => both.p.evaluate(() => {
    const org = document.querySelector('.org'), o = org.getBoundingClientRect();
    const ends = [...org.querySelectorAll(':scope > svg path')].map(x => x.getPointAtLength(x.getTotalLength())).map(e => [e.x + o.left, e.y + o.top]);
    const near = (a, b) => Math.abs(a - b) < 2;
    return [...org.querySelectorAll('.org__depts .org__dept')].map(d => d.getBoundingClientRect())
      .map(r => (ends.some(([x, y]) => near(y, r.top) && near(x, (r.left + r.right) / 2)) ? 'top' : ends.some(([x, y]) => near(x, r.left) && y > r.top && y < r.top + 50) ? 'side' : 'none')).join();
  });
  const wideOnes = await joined(), was = both.p.viewportSize();
  await both.p.setViewportSize({ width: 390, height: 844 }); await both.wait(900);
  ok(wideOnes === 'top,top' && await joined() === 'side,side', 'a line leads to every department, on a computer and on a phone');
  await both.p.setViewportSize(was);
  await both.ctx.close();

  // ---- A project's milestones (Үе шат): added, changed and taken away on its page, by anyone on the project
  await a.go('projects');
  await a.p.getByRole('button', { name: 'Шинэ төсөл' }).first().click(); await a.wait(600);
  await a.p.locator('#np-name').fill('Туршилтын төсөл');
  await a.p.locator('dialog[open] .people-pick label', { hasText: 'Номин' }).click();
  await a.p.locator('dialog[open]').getByRole('button', { name: 'Үүсгэх', exact: true }).click(); await a.wait(1500);
  const route = (await a.p.evaluate(() => location.hash)).slice(1);
  ok(route.startsWith('project-') && (await a.p.locator('.pd-ms').innerText()).includes('Төслийн гол алхмуудыг огноотой нь нэмнэ үү.'), 'a new project has no milestones yet, and says how to add them');
  await a.p.getByRole('button', { name: 'Үе шат нэмэх' }).click(); await a.wait(500);
  await a.p.locator('#ms-name').fill(''); await a.p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await a.wait(300);
  ok((await a.p.locator('.mform__errors li').allInnerTexts()).join('|') === 'Үе шатны нэрийг бичнэ үү.', 'a milestone without a name: asked for it');
  await a.p.locator('#ms-name').fill('Зураг төсөл батлуулах'); await a.p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await a.wait(1200);
  ok((await a.p.locator('.pd-ms').innerText()).includes('Зураг төсөл батлуулах'), 'added, it shows on the project page');
  await b.sync(); await b.go(route);
  ok((await b.main()).includes('Зураг төсөл батлуулах'), 'and to the others on the project');
  await b.p.locator('.ms__body', { hasText: 'Зураг төсөл батлуулах' }).click(); await b.wait(500);
  await b.p.locator('#ms-date').fill('2026-12-24'); await b.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await b.wait(1500);
  const pid = route.slice('project-'.length);
  ok((await a.rows()).projects?.[pid]?.milestones?.[0]?.date === '2026-12-24', 'someone else on the project changes its day, and the server keeps it');
  await a.sync(); await a.go(route);
  await a.p.locator('.ms__body', { hasText: 'Зураг төсөл батлуулах' }).click(); await a.wait(500);
  await a.p.getByRole('button', { name: 'Үе шатыг устгах' }).click(); await a.wait(600);
  ok(!(await a.p.locator('.pd-ms').innerText()).includes('Зураг төсөл батлуулах'), 'taken away, it is gone');
  await a.p.locator('.island__undo').click(); await a.wait(1500);
  ok((await a.p.locator('.pd-ms').innerText()).includes('Зураг төсөл батлуулах') && (await a.rows()).projects?.[pid]?.milestones?.length === 1, 'and back with Буцаах');

  // ---- A file added by one opens for the other
  const paper = Buffer.from('%PDF-1.4\n' + 'Дотоод журмын туршилтын файл. '.repeat(400));
  await a.go(`docs-folder-${co}`);
  await a.p.getByRole('button', { name: 'Бичиг баримт нэмэх' }).first().click(); await a.wait(600);
  await a.p.locator('#da-file').setInputFiles({ name: 'Дотоод журам.pdf', mimeType: 'application/pdf', buffer: paper });
  await a.wait(1200);
  await a.p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await a.wait(1500);
  ok((await a.main()).includes('Дотоод журам'), 'the office adds a document with its file');
  let queue = '';
  for (let i = 0; i < 20 && queue !== '[]'; i++) { await a.wait(500); queue = await a.p.evaluate(() => localStorage.getItem('erp:uploads') ?? '[]'); }
  ok(queue === '[]', 'the file goes up to the server by itself');
  await b.sync(); await b.go(`docs-folder-${co}`);
  ok((await b.main()).includes('Дотоод журам'), 'the document shows in the other person\'s folder');
  const doc = Object.values((await b.rows()).docs).find(d => d.name === 'Дотоод журам');
  const got = await b.p.evaluate(async id => { const r = await fetch(`/api/files/${id}`); return { status: r.status, size: (await r.arrayBuffer()).byteLength, type: r.headers.get('content-type') }; }, doc.file.id);
  ok(got.status === 200 && got.size === paper.length && got.type === 'application/pdf', 'and its file comes to their browser from the server, whole');
  // Looked for without making the store: opening one that is not there would make an empty one. It may be there for
  // another file already (the person's own photo).
  const viaApp = await b.p.evaluate(async id => {
    if (!(await indexedDB.databases()).some(d => d.name === 'erp-cache')) return false;
    const db = await new Promise((ok, no) => { const r = indexedDB.open('erp-cache'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const has = await new Promise(ok => { const r = db.transaction('files').objectStore('files').getKey(id); r.onsuccess = () => ok(r.result !== undefined); r.onerror = () => ok(false); });
    db.close();
    return has;
  }, doc.file.id);
  ok(viaApp === false, 'before they open it, no copy of it is in their browser');
  // Several files chosen at once (a lesson's pictures) all go up, each in its turn
  const png = n => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(3000 + n, n)]);
  await a.go('training'); await a.p.getByRole('button', { name: 'Материал нэмэх' }).first().click(); await a.wait(600);
  await a.p.locator('#lf-title').fill('Агуулахын аюулгүй ажиллагаа');
  await a.p.locator('#lf-files').setInputFiles([1, 2, 3].map(n => ({ name: `Зураг ${n}.png`, mimeType: 'image/png', buffer: png(n) })));
  await a.wait(1500);
  await a.p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await a.wait(1200);
  queue = '';
  for (let i = 0; i < 30 && queue !== '[]'; i++) { await a.wait(500); queue = await a.p.evaluate(() => localStorage.getItem('erp:uploads') ?? '[]'); }
  await b.sync();
  const lesson = Object.values((await b.rows()).lessons ?? {}).find(l => l.title === 'Агуулахын аюулгүй ажиллагаа');
  const sizes = lesson ? await b.p.evaluate(async ids => Promise.all(ids.map(async id => { const r = await fetch(`/api/files/${id}`); return r.ok ? (await r.arrayBuffer()).byteLength : r.status; })), lesson.files.map(f => f.id)) : [];
  ok(queue === '[]' && sizes.join() === [1, 2, 3].map(n => png(n).length).join(), 'three files chosen at once all reach the server, and the other person gets each whole');
  // Opened in the app, the picture shows: it came through the app's own file store
  await b.go('training'); await b.wait(600);
  await b.p.getByText('Агуулахын аюулгүй ажиллагаа').first().click(); await b.wait(2500);
  const cached = await b.p.evaluate(ids => new Promise(done => { const r = indexedDB.open('erp-cache'); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains('files')) return done(-1); const st = d.transaction('files').objectStore('files'); let n = 0, left = ids.length; ids.forEach(id => { const g = st.get(id); g.onsuccess = () => { if (g.result) n++; if (!--left) { d.close(); done(n); } }; g.onerror = () => { if (!--left) { d.close(); done(n); } }; }); }; r.onerror = () => done(-2); }), lesson ? lesson.files.map(f => f.id) : []);
  ok(cached >= 1, `opening the lesson brings its pictures into this browser's own store (${cached} of 3)`);
  const anon = await open('nobody');
  await anon.p.goto(BASE, { waitUntil: 'networkidle' }); await anon.wait(400);
  ok(await anon.p.evaluate(async id => (await fetch(`/api/files/${id}`)).status, doc.file.id) === 401, 'nobody who is not signed in gets the file, even with its id');
  await anon.ctx.close();

  // ---- What was found by using the system as its employees, managers and Хүний нөөц do (docs/decisions.md, 2027-01-01)
  const month = at.slice(0, 7), before = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 2, 1)).toISOString().slice(0, 7);
  const job = (id, title, more) => ({ c: 'tasks', id, ops: [[[], { id, company: co, title, status: 'todo', prio: 'medium', assignees: [me.id], due: '2027-02-01', estimate: 2, subtasks: [], comments: [], createdAt: at, by: me.id, ...more }]], pos: 0 });
  await put([job('pt', 'Зургийн даалгавар', { project: pid }), job('gt', 'Тооцоо нэгтгэх', { assignees: [nominId] })]);
  await a.sync(); await b.sync();
  // Written on by whoever sees it
  await b.go(route); await b.p.getByText('Зургийн даалгавар').first().click(); await b.wait(700);
  ok(await b.p.locator('#tp-new-comment').count() === 1 && await b.p.locator('.tp__foot').count() === 0, 'a colleague\'s task in their project opens to read and write on, with nothing to change or remove');
  await b.p.locator('#tp-new-comment').fill('Материал ирсэн.'); await b.p.locator('#tp-new-comment').press('Enter'); await b.wait(1500);
  ok((await a.rows()).tasks.pt.comments[0]?.author === nominId && (await b.p.locator('.tp-comment').innerText()).includes('Материал ирсэн.') && await b.p.locator('.island', { hasText: 'эрх алга' }).count() === 0, 'what they write on it stays, and reaches the others');
  await b.p.keyboard.press('Escape'); await b.wait(500);
  // Changed, given on and removed by whoever gave it; done by whoever it is given to
  const card1 = (x, title) => x.p.locator('.tk-card', { hasText: title }).locator('.tk-card__open');
  await b.go('tasks'); await card1(b, 'Тооцоо нэгтгэх').click(); await b.wait(700);
  ok((await b.p.locator('.tp__foot button').allInnerTexts()).map(x => x.trim()).join() === 'Дуусгах,Устгах', 'whoever a task is given to finishes it; its name and day are not theirs to change');
  await b.p.keyboard.press('Escape'); await b.wait(500);
  await a.go('tasks'); await card1(a, 'Тооцоо нэгтгэх').click(); await a.wait(700);
  ok((await a.p.locator('.tp__foot button').allInnerTexts()).map(x => x.trim()).join() === 'Засах,Устгах' && (await a.p.locator('.tp__state').innerText()).includes('Төлвийг зөвхөн хариуцагч өөрчилнө.'), 'whoever gave it may change and remove it, and leaves its state to them');
  await a.p.getByRole('button', { name: 'Засах', exact: true }).click(); await a.wait(600);
  const asked = await a.p.locator('dialog[open] [id^="nt-"]').evaluateAll(l => l.map(x => x.id).join());
  await a.p.locator('#nt-title').fill(''); await a.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await a.wait(300);
  ok(asked === 'nt-title,nt-prio,nt-due,nt-estimate' && (await a.p.locator('.mform__errors li').allInnerTexts()).join('|') === 'Ажлын нэрийг бичнэ үү.', '«Ажил засах» has its name, importance, day and hours, and keeps no task without a name');
  await a.p.locator('#nt-title').fill('Тооцоо нэгтгэж илгээх'); await a.p.locator('#nt-due').fill('2027-02-10'); await a.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await a.wait(1500);
  let given = (await b.rows()).tasks.gt;
  ok(given.title === 'Тооцоо нэгтгэж илгээх' && given.due === '2027-02-10' && given.status === 'todo' && (await a.p.locator('.tp__title').innerText()) === 'Тооцоо нэгтгэж илгээх', 'saved, it is back at the task, and the one doing it has it as changed');
  await a.p.getByRole('button', { name: 'Сонгох', exact: true }).click(); await a.wait(300);
  await a.p.locator('dialog[open] .people-pick label', { hasText: 'Саруул' }).click(); await a.p.locator('dialog[open] .people-pick label', { hasText: 'Номин' }).click(); await a.wait(1500);
  ok((await a.rows()).tasks.gt.assignees.join() === me.id && !(await b.rows()).tasks.gt, 'given to someone else, it leaves whoever had it');
  await a.p.locator('.tp__del').click(); await a.p.locator('.tp__confirm').getByRole('button', { name: 'Устгах' }).click(); await a.wait(1200);
  const removed = !(await a.rows()).tasks.gt;
  await a.p.locator('.island__undo').click(); await a.wait(1500);
  ok(removed && (await a.rows()).tasks.gt?.title === 'Тооцоо нэгтгэж илгээх', 'removed, and back with Буцаах');
  // A report scored: its plan becomes the writer's tasks, which the server once took none of
  const report = (id, m, more) => ({ c: 'reports', id, ops: [[[], { id, company: co, person: nominId, month: m, done: [{ id: 'l1', text: 'Тооллого хийсэн' }], issues: '', manager: me.id, sent: at, updated: at, ...more }]], pos: 1 });
  const KPI = [['k1', 30], ['k2', 25], ['k3', 20], ['k4', 15], ['k5', 10]].map(([id, weight]) => ({ id, name: id, hint: '', weight, points: 4 }));
  const reported = await b.p.evaluate(async changes => (await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, scope: '', changes }) })).json(), [
    report('mr1', month, { status: 'sent', plan: [{ id: 'p1', text: 'Үнийн санал авах' }, { id: 'p2', text: 'Гэрээ сунгах' }] }),
    report('mr2', before, { status: 'scored', scores: KPI, band: { min: 75, name: 'Сайн', bonus: 80 }, scored: at, plan: [{ id: 'p3', text: 'Агуулах цэгцлэх', task: 'never-kept' }] }),
  ]);
  await a.sync(); await a.go(`insights-report-${nominId}-${month}-${co}`);
  for (const c of await a.p.locator('.rcrit').all()) await c.locator('.rscale__opt').nth(3).click();
  const ticked = await a.p.locator('.rscore__tasks input').isChecked();
  await a.p.getByRole('button', { name: 'Үнэлэх', exact: true }).click(); await a.wait(1500);
  const plans = async () => Object.values((await b.rows()).tasks).filter(t => ['Үнийн санал авах', 'Гэрээ сунгах', 'Агуулах цэгцлэх'].includes(t.title));
  let planned = await plans();
  ok(reported.refused.length === 0 && ticked && planned.length === 2 && planned.every(t => t.by === me.id && t.assignees.join() === nominId) && await a.p.locator('.rsrc', { hasText: 'Ажил болгосон' }).count() === 2, 'a scored report\'s plan becomes the writer\'s tasks, given by whoever scored it');
  await b.sync(); await b.go('tasks');
  ok((await b.main()).includes('Үнийн санал авах') && (await b.main()).includes('Гэрээ сунгах'), 'which are in their Ажил');
  await a.go(`insights-report-${nominId}-${before}-${co}`);
  await a.p.locator('.rscore').getByRole('button', { name: 'Засах' }).click(); await a.wait(300);
  const offered = await a.p.locator('.rscore__tasks').innerText(), off = !(await a.p.locator('.rscore__tasks input').isChecked());
  await a.p.locator('.rscore__tasks input').check(); await a.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await a.wait(1500);
  planned = await plans();
  ok(offered.includes('1 мөр ажил болж') && off && planned.length === 3 && (await a.rows()).reports.mr2.plan[0].task === planned.find(t => t.title === 'Агуулах цэгцлэх')?.id, 'a plan whose tasks were lost is made into them by changing the score, when asked');
  // The personal file keeps the files themselves
  const scan = await picture(a.p);
  await a.go('hr-e2'); await a.p.locator('.emp-tabs').getByText('Хувийн хэрэг').click(); await a.wait(300);
  const row = a.p.locator('.efile').first();
  const [chooser] = await Promise.all([a.p.waitForEvent('filechooser'), row.getByRole('button', { name: 'Хавсаргах' }).click()]);
  await chooser.setFiles({ name: 'unemleh.png', mimeType: 'image/png', buffer: scan });
  queue = '';
  for (let i = 0; i < 20 && queue !== '[]'; i++) { await a.wait(500); queue = await a.p.evaluate(() => localStorage.getItem('erp:uploads') ?? '[]'); }
  const item = (await a.rows()).employees.e2.files[0];
  const back = await a.p.evaluate(async id => { const r = await fetch(`/api/files/${id}`); return r.ok ? (await r.arrayBuffer()).byteLength : r.status; }, item?.id);
  ok(item?.file === 'unemleh.png' && back === scan.length && (await b.rows()).employees.e2.files.length === 0, 'a file put in a personal file is kept on the server, and its colleagues\' browsers are told of none');
  await row.getByRole('button', { name: 'Харах' }).click(); await a.wait(1200);
  ok(await a.p.locator('dialog.viewer[open] img').evaluate(img => (img.complete ? img.naturalWidth : 0)).catch(() => 0) === 600, '«Харах» opens it');
  await a.p.keyboard.press('Escape'); await a.wait(500);
  const types = Object.values((await a.rows()).docTypes).filter(t => t.company === co && t.required && t.id !== item.type);
  const counted = await a.p.locator('.emp-tabs').innerText();
  await put([{ c: 'employees', id: 'e2', ops: [[['files'], [item, { type: types[0].id, file: 'diplom.pdf', added: '2026-12-01' }]]] }]);
  await a.sync();
  const lost = a.p.locator('.efile', { hasText: types[0].name });
  ok((await lost.innerText()).includes('«diplom.pdf» файл хадгалагдаагүй байна. Дахин хавсаргана уу.') && await lost.getByRole('button', { name: 'Хавсаргах' }).count() === 1 && await a.p.locator('.emp-tabs').innerText() === counted, 'one attached when only names were kept is asked for again, and does not count as in place');
  // A colleague's focus hours are not known, and not made up
  await a.go('team'); await a.p.locator('.mcard', { hasText: 'Номин' }).click(); await a.wait(600);
  ok(!(await a.p.locator('dialog[open]').innerText()).includes('төвлөрсөн'), 'a colleague\'s window gives no focus hours');
  await a.p.keyboard.press('Escape'); await a.wait(500);
  // The process's people: nobody is proposed for a role whose holder is out of the admin's sight
  await put([{ c: 'people', id: nominId, ops: [[['account', 'access', co, 'admin'], true]] }]);
  await b.sync(); await b.go('docs-contracts'); await b.p.getByRole('button', { name: 'Үүрэг тохируулах' }).click(); await b.wait(600);
  const roles = b.p.locator('dialog[open] select[id^="pr-"]:not(#pr-company)');
  const empty = await roles.evaluateAll(l => l.every(x => x.value === ''));
  await b.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await b.wait(400);
  ok(empty && await b.p.locator('.mform__errors li').count() === 5 && (await a.rows()).roles[co].director === me.id, 'a role nobody the admin can see holds starts empty, and is not saved so');
  for (const r of await roles.all()) await r.selectOption(nominId);
  await b.p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await b.wait(1500);
  ok(Object.values((await a.rows()).roles[co]).every(x => x === nominId), 'all five chosen: saved');
  await put([{ c: 'roles', id: co, ops: [[[], { finance: me.id, legal: me.id, clerk: me.id, director: me.id, supply: me.id }]] }, { c: 'people', id: nominId, ops: [[['account', 'access', co, 'admin'], false]] }]);
  await a.sync(); await b.sync();

  // ---- Whoever something waits for is told, and finds it (docs/decisions.md, 2027-01-01): an entry of the calendar, a leave
  const bell = x => x.p.locator('.toolbar button[aria-label^="Мэдэгдэл"]');
  await bell(b).click(); await b.p.getByRole('button', { name: 'Бүгдийг уншсанд тооцох' }).click(); await b.p.keyboard.press('Escape'); await b.wait(1500);
  const quiet = await bell(b).getAttribute('aria-label');
  await a.go('calendar'); await a.p.locator('.head__actions .btn--accent').click(); await a.wait(500);
  const form = x => x.p.locator('dialog[open]');
  await form(a).locator('#ne-title').fill('Долоо хоногийн хурал'); await form(a).locator('#ne-date').fill('2099-01-05'); await form(a).locator('#ne-where').fill('Өрөө 1');
  await form(a).locator('#ne-attendees label', { hasText: 'Номин' }).click();
  await form(a).getByRole('button', { name: 'Нэмэх', exact: true }).click(); await a.wait(1500); await b.sync();
  const rang = await bell(b).getAttribute('aria-label');
  await bell(b).click();
  const note = b.p.locator('.pop__row').first(), invited = await note.locator('b').innerText();
  await note.click(); await b.wait(800);
  ok(quiet === 'Мэдэгдэл' && rang === 'Мэдэгдэл, 1 уншаагүй' && invited === 'Системийн админ таныг «Долоо хоногийн хурал» товд урилаа: 2099.01.05, 10:00. Байршил: Өрөө 1.' && await form(b).locator('.tp__title').innerText() === 'Долоо хоногийн хурал' && await bell(b).getAttribute('aria-label') === 'Мэдэгдэл', 'whoever is asked to an entry is told under their bell, and it opens there');
  await form(b).getByRole('button', { name: 'Засах' }).click(); await b.wait(500);
  await form(b).locator('#ne-time').fill('15:00'); await form(b).getByRole('button', { name: 'Хадгалах' }).click(); await b.wait(1500);
  const moved = (await form(b).locator('.meta').innerText()).replaceAll('\u2060', '');
  await b.p.keyboard.press('Escape'); await a.sync();
  await bell(a).click(); await a.wait(300);
  ok(moved.includes('15:00–15:30') && (await a.p.locator('.pop__row b').first().innerText()) === 'Б.Номин «Долоо хоногийн хурал» товыг өөрчиллөө: 2099.01.05, 15:00. Байршил: Өрөө 1.', 'they move it, and whoever made it hears');
  await a.p.keyboard.press('Escape');
  const menuCount = async () => parseInt((await a.p.locator('a[href="#requests"] .nav__count:visible').allInnerTexts())[0] ?? '0', 10), had = await menuCount();
  const sentLeave = await b.p.evaluate(async changes => (await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, scope: '', changes }) })).json(), [
    { c: 'hrRequests', id: 'lv1', ops: [[[], { id: 'lv1', company: co, by: nominId, kind: 'leave', status: 'open', step: 0, manager: me.id, from: '2099-02-02', to: '2099-02-06', days: 5, history: [{ what: 'sent', by: nominId, at }] }]], pos: 1 },
  ]);
  await a.sync(); await a.go('home');
  const waits = a.p.locator('.todo__row', { hasText: '2099.02.02' });
  ok(sentLeave.refused.length === 0 && (await waits.innerText()).includes('Номин') && await menuCount() === had + 1, 'a leave that waits for someone is on their Нүүр, and counted in their menu');
  await waits.click(); await a.wait(700);
  ok((await form(a).innerText()).includes('2099.02.02'), 'and opens from there');
  await a.p.keyboard.press('Escape'); await a.wait(400);

  // ---- The look is the device's own, and stays
  await a.p.locator('.tbtn--theme').click(); await a.wait(400);
  await a.p.reload({ waitUntil: 'networkidle' }); await a.wait(900);
  ok(await a.p.evaluate(() => document.documentElement.dataset.mode) === 'dark', 'the dark look chosen in this browser is still chosen after opening it again');
  ok(await b.p.evaluate(() => document.documentElement.dataset.mode) === 'light', 'and is not the other person\'s');
  await a.p.locator('.tbtn--theme').click(); await a.wait(400);

  // ---- The connection drops
  await a.ctx.route('**/api/sync**', r => r.abort());
  await addTask(a, 'Холболтгүй үед нэмсэн', 'Номин');
  await a.wait(1500);
  ok(await a.p.locator('.offline__pill').count() === 1 && (await a.p.locator('.offline__pill').innerText()).includes('Холболт тасарсан'), 'without a connection the change stays on the screen, and the person is told it waits');
  await a.go('tasks');
  ok((await a.main()).includes('Холболтгүй үед нэмсэн'), 'and can work on');
  await a.ctx.unroute('**/api/sync**');
  await a.sync(); await a.wait(600);
  ok(await a.p.locator('.offline__pill').count() === 0, 'connected again: the notice goes');
  await b.sync(); await b.go('tasks');
  ok((await b.main()).includes('Холболтгүй үед нэмсэн'), 'and the change has reached the other person');

  // ---- Password, signing out
  await b.go('preferences'); await b.wait(300);
  await b.p.locator('#pw-now').fill('Buruu2026'); await b.p.locator('#pw-next').fill('Shine2027x'); await b.p.locator('#pw-again').fill('Shine2027x');
  await b.p.getByRole('button', { name: 'Нууц үг солих' }).click(); await b.wait(2500);
  ok((await b.p.locator('#pw-now-error').innerText().catch(() => '')) === 'Одоогийн нууц үг буруу байна.', 'a new password with the present one wrong: said so');
  await b.p.locator('#pw-now').fill('Turshilt2026'); await b.p.getByRole('button', { name: 'Нууц үг солих' }).click();
  // The message shows for three seconds: looked for as soon as it comes
  const changed = await b.p.locator('.island', { hasText: 'Нууц үг солигдлоо' }).waitFor({ timeout: 20000 }).then(() => true, () => false);
  ok(changed && await b.p.locator('#pw-now-error').count() === 0, 'with the right one: changed');
  await b.signOut();
  const face = await b.p.locator('.login__face .av--photo img').evaluate(img => (img.complete ? img.naturalWidth : 0)).catch(() => 0);
  ok(await b.p.title() === 'Нэвтрэх' && await title() === 'Б.Номин' && await b.p.locator('.pin').count() === 1 && face === 256, `signed out in the browser of their PIN: the sign-in page asks for it, under their name and photo (${face})`);
  kept = await b.stored();
  ok(!kept.includes('Номин') && !kept.includes('Гэрээний төсөл') && (await b.rows()).status === 401, 'nothing of the data is left in the browser, and the server sends it none');
  await b.wait(500);
  const left = await b.p.evaluate(async () => {
    if (!(await indexedDB.databases()).some(d => d.name === 'erp-cache')) return [];
    const db = await new Promise((ok, no) => { const r = indexedDB.open('erp-cache'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const ids = db.objectStoreNames.contains('files') ? await new Promise(ok => { const r = db.transaction('files').objectStore('files').getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => ok(['?']); }) : [];
    db.close();
    return ids;
  });
  ok(left.every(id => `photo:${id.split('?')[0]}` === photo), 'nor a copy of any file but the photo on this page');
  ok(await b.p.evaluate(async ids => (await Promise.all(ids.map(async id => (await fetch(`/api/files/${id}`)).status))).join(), [photo.slice(6), doc.file.id]) === '200,401', 'which is the one file the server gives them now');
  await b.pin('1357');
  ok((await b.p.locator('#pin-error').innerText().catch(() => '')) === 'PIN код буруу байна. 4 оролдлого үлдлээ.', 'a wrong PIN: said, with the tries that are left');
  await b.pin('7305');
  ok(await b.p.locator('#page-title').count() === 1 && await b.p.locator('dialog.welcome[open]').count() === 0, 'the right one signs in at once');
  await b.signOut(); await b.p.getByRole('button', { name: 'Нууц үгээр нэвтрэх' }).click(); await b.wait(300);
  await b.signIn(PHONE.nomin, 'Turshilt2026');
  ok((await b.p.locator('.login__error').innerText()).includes('буруу байна'), 'the old password no longer signs in');
  await b.signIn(PHONE.nomin, 'Shine2027x');
  ok((await b.p.locator('#page-title').count()) === 1 && await b.p.locator('dialog.welcome[open]').count() === 0, 'the new one does, and a person welcomed once is not welcomed again');

  // ---- The admin stops someone signing in
  await a.go(`admin-${staffId}`); await a.wait(300);
  await a.p.getByRole('button', { name: 'Идэвхгүй болгох' }).click(); await a.wait(1500);
  await b.sync();
  const stopped = await b.p.locator('.pin').waitFor({ timeout: 45000 }).then(() => true, () => false);
  ok(stopped && await b.p.title() === 'Нэвтрэх' && await title() === 'Б.Номин', 'made inactive, the person is signed out at their next round, to the page that asks for their PIN');
  await b.pin('7305');
  ok((await b.p.locator('.login__error').innerText().catch(() => '')).includes('Таны бүртгэл идэвхгүй байна.'), 'which does not let them in, and says why');
  await b.signIn(PHONE.nomin, 'Shine2027x');
  ok((await b.p.locator('.login__error').innerText()).includes('Таны бүртгэл идэвхгүй байна.'), 'nor does their password');
  await a.p.getByRole('button', { name: 'Идэвхжүүлэх' }).click(); await a.wait(1500);
  await b.p.reload({ waitUntil: 'networkidle' }); await b.wait(600); await b.pin('7305');
  ok(await b.p.locator('#page-title').count() === 1, 'let in again, their PIN signs them in');
  // Five wrong ones, and it is forgotten: only the password signs in from then on
  await b.signOut();
  for (const wrong of ['1357', '2468', '1470', '2580', '3691']) await b.pin(wrong);
  ok((await b.p.locator('.login__error').innerText().catch(() => '')) === 'PIN код хүчингүй болсон байна. Нууц үгээрээ нэвтэрнэ үү.' && await b.p.getByRole('button', { name: 'PIN кодоор нэвтрэх' }).count() === 0, 'five wrong ones: it is no longer taken, and the password is asked for');
  await b.signIn(PHONE.nomin, 'Shine2027x');
  // Тохиргоо → PIN код: made there too, with the password, and taken off
  await b.go('preferences');
  await b.p.getByRole('button', { name: 'PIN код үүсгэх' }).click(); await b.wait(300);
  await b.p.locator('#pin-now').fill('Shine2027x'); await b.p.locator('#pin-next').fill('4826'); await b.p.locator('#pin-again').fill('4826');
  await b.p.locator('.set-pass').getByRole('button', { name: 'Хадгалах' }).click(); await b.wait(1500);
  const made = await b.p.getByRole('button', { name: 'PIN код солих' }).count() === 1;
  await b.signOut(); await b.pin('4826');
  ok(made && await b.p.locator('#page-title').count() === 1, 'a new one is made in Тохиргоо with the password, and signs in');
  await b.go('preferences'); await b.p.getByRole('button', { name: 'PIN код хасах' }).click(); await b.wait(1200); await b.signOut();
  ok(await b.p.locator('#login-name').count() === 1 && await b.p.getByRole('button', { name: 'PIN кодоор нэвтрэх' }).count() === 0, 'taken off there: this browser asks for the password again');
  await b.signIn(PHONE.nomin, 'Shine2027x');

  // ---- A sign-in that ended on the server
  await a.ctx.clearCookies();
  // At its next round with the server, which may be half a minute away when a round was already on its way
  await a.sync();
  const out = await a.p.locator('.login__ended').waitFor({ timeout: 45000 }).then(() => true, () => false);
  ok(out && await a.p.title() === 'Нэвтрэх' && (await a.p.locator('.login__ended').innerText()).includes('Та системээс гарсан байна.'), 'a browser whose sign-in ended goes to the sign-in page, which says so');

  // ---- A link opened where someone else is signed in: that person is signed out first, and nothing of theirs is sent as the newcomer's
  const e = await open('shared');
  await e.p.goto(BASE, { waitUntil: 'networkidle' }); await e.wait(600);
  await e.signIn(PHONE.saruul, 'Turshilt2026');
  await e.go(`admin-${nominId}`);
  await e.p.getByRole('button', { name: 'Нэвтрэх холбоос' }).click();
  await e.p.waitForSelector('#sl-url', { timeout: 20000 });
  const reset = await e.p.locator('#sl-url').inputValue();
  await e.p.getByRole('button', { name: 'Болих' }).first().click(); await e.wait(600);
  await e.p.goto(reset, { waitUntil: 'networkidle' }); await e.wait(900);
  await e.p.locator('#jn-password').fill('Shine2027y'); await e.p.locator('#jn-again').fill('Shine2027y');
  await e.p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click(); await e.pass(); await e.wait(1500);
  const shared = await e.rows();
  ok(Object.keys(shared.companies ?? {}).length === 1 && !(await e.p.locator('.brand').innerText()).includes('болон') && await e.p.locator('.island', { hasText: 'эрх алга' }).count() === 0 && (await e.p.locator('.side__me').innerText()).includes('Номин'), 'opened in the admin\'s browser, the link signs the admin out and the person in, with only their own data and nothing sent in their name');
  await e.ctx.close();

  // ---- The server out of reach when the page opens
  const d = await open('down');
  // The page marked as the Worker marks it (worker/site.js): a server stands behind it. A deployed page is marked already.
  if (!REMOTE) await d.ctx.route(BASE, async route => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace('<html', '<html data-server') }); });
  await d.ctx.route('**/api/state', r => r.abort());
  await d.p.goto(BASE, { waitUntil: 'networkidle' }); await d.wait(600);
  ok((await d.p.locator('h1').innerText()) === 'Сервертэй холбогдож чадсангүй' && await d.p.getByRole('button', { name: 'Дахин оролдох' }).count() === 1, 'where a server should answer and does not, the page says so and offers to try again');
  ok(!(await d.stored()).includes('erp:data') && await d.p.locator('#su-company').count() === 0, 'and never starts a system of its own in the browser');
  await d.ctx.unroute('**/api/state');
  await d.p.getByRole('button', { name: 'Дахин оролдох' }).click(); await d.wait(1500);
  ok(await d.p.title() === 'Нэвтрэх', 'trying again with the server back: the sign-in page');

  // ---- The admin removes someone (Удирдлага → Устгах, docs/decisions.md, 2026-12-14): with nothing on them Буцаах brings
  // them straight back; with something, whoever takes it over is asked for first (2027-01-01). Removed, they are signed
  // out and gone from the list, their name stays on what they did, and their number is free
  const f = await open('remover', { permissions: ['clipboard-read', 'clipboard-write'] });
  await f.p.goto(BASE, { waitUntil: 'networkidle' }); await f.wait(600);
  await f.signIn(PHONE.saruul, 'Turshilt2026');
  const g = await open('removed');
  await g.p.goto(BASE, { waitUntil: 'networkidle' }); await g.wait(600);
  await g.signIn(PHONE.nomin, 'Shine2027y');
  await f.go('admin');
  const userRow = phone => f.p.locator('.adm-table tbody tr', { hasText: phone });
  /** Returns what the window says is on them */
  const remove = async phone => {
    await userRow(phone).getByRole('button', { name: /нэмэлт үйлдэл$/ }).click(); await f.wait(300);
    await f.p.getByRole('menuitem', { name: 'Устгах' }).click(); await f.p.locator('dialog[open] .btn--danger:enabled').waitFor({ timeout: 10000 });
    const on = (await f.p.locator('dialog[open] .adm-on').allInnerTexts()).join();
    await f.p.locator('dialog[open] .btn--danger').click(); await f.p.locator('.island', { hasText: 'устгагдлаа' }).waitFor({ timeout: 10000 });
    return on;
  };
  const idle = await remove('88110077');
  await f.p.locator('.island__undo').click(); await f.wait(1500);
  const spare = await open('back');
  await spare.p.goto(BASE, { waitUntil: 'networkidle' }); await spare.wait(600); await spare.signIn('88110077', 'Turshilt2026');
  ok(idle === '' && await userRow('88110077').count() === 1 && await spare.p.locator('#page-title').count() === 1, 'removed by mistake, Буцаах brings them straight back: in the list, signing in with their number');
  await spare.ctx.close();
  const jobs = Object.values((await f.rows()).tasks).filter(t => t.status !== 'done' && t.assignees.includes(nominId) && t.by !== nominId).map(t => t.id);
  const loaded = await remove(PHONE.nomin); await f.wait(1500);
  rows = await f.rows();
  ok(loaded.includes('Дуусаагүй ажил') && jobs.length > 0 && jobs.every(id => !rows.tasks[id].assignees.includes(nominId) && rows.tasks[id].assignees.length === 1), `what was on them is handed over as they go (${jobs.length} tasks)`);
  ok(await userRow(PHONE.nomin).count() === 0, 'removed: no longer in the list of users');
  await g.sync();
  const gone = await g.p.locator('.login__ended').waitFor({ timeout: 45000 }).then(() => true, () => false);
  await g.signIn(PHONE.nomin, 'Shine2027y');
  ok(gone && (await g.p.locator('.login__error').innerText()).includes('буруу байна'), 'the person is signed out at their next round, and their number no longer signs them in');
  await f.go('chat-chx');
  ok((await f.main()).includes('Номин') && !(await f.main()).includes('Системийн админ'), 'their name stays on the chat they were in');
  await invite(f, 'Туяа', 'Бат', 'nomin', 'staff');
  ok((await f.main()).includes('Туяа'), 'their number is free for someone new');

  // ---- A new employee: their record is made with the access, and they fill in the rest of it themselves on the way in (docs/decisions.md, 2026-12-28)
  await f.p.getByRole('button', { name: 'Нэвтрэх эрх өгөх' }).first().click(); await f.wait(600);
  await f.p.locator('#inv-given').fill('Тэмүүлэн'); await f.p.locator('#inv-family').fill('Болд'); await f.p.locator('#inv-phone').fill(PHONE.shine); await f.p.locator('#inv-position').selectOption('o1');
  await f.p.getByRole('button', { name: 'Эрх өгөх', exact: true }).click(); await f.p.waitForSelector('#sl-url', { timeout: 20000 });
  const newLink = await f.p.locator('#sl-url').inputValue();
  await f.p.keyboard.press('Escape'); await f.wait(500);
  rows = await f.rows();
  const newcomer = Object.values(rows.people).find(x => x?.account?.login === PHONE.shine);
  const record = async () => Object.values((await f.rows()).employees).find(e => e?.user === newcomer.id);
  let rec = await record();
  ok(rec?.given === 'Тэмүүлэн' && rec.company === co && rec.phone === PHONE.shine && rec.dept === 'd1' && rec.position === 'o1' && rec.regNo === '' && rec.manager === 'none', 'a new employee is given access: the server holds their record with it, in the place chosen');
  const h = await open('newcomer');
  await h.p.goto(newLink, { waitUntil: 'networkidle' }); await h.wait(900);
  await h.p.locator('#jn-password').fill('Turshilt2026'); await h.p.locator('#jn-again').fill('Turshilt2026'); await h.p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click();
  await h.p.locator('h1', { hasText: 'PIN код үүсгэх' }).waitFor({ timeout: 20000 }); await h.p.getByRole('button', { name: 'Одоо биш' }).click(); await h.wait(400);
  await h.p.getByRole('button', { name: 'Дараа нь' }).click(); await h.wait(400);
  const asks = () => h.p.locator('.own__q').innerText().catch(() => '');
  const enter = async text => { await h.p.locator('.own [data-autofocus]').fill(text); await h.p.keyboard.press('Enter'); await h.wait(300); };
  ok(await asks() === 'Миний мэдээлэл' && (await h.p.locator('.own__sub').innerText()) === '8 асуулт', 'after the PIN and the picture they are asked for the rest of their record');
  await h.p.getByRole('button', { name: 'Эхлэх' }).click(); await h.wait(300);
  await enter('Боржигон'); await enter('УБ95050512'); await enter('temuulen@turshilt.mn'); await enter('Улаанбаатар, Сүхбаатар дүүрэг');
  await h.p.getByRole('button', { name: 'Бакалавр' }).click(); await h.wait(600);
  await enter('Уурхайн инженер');
  await h.p.getByRole('button', { name: 'Ээж' }).click(); await h.wait(600);
  await h.p.locator('#own-name').fill('Туяа'); await h.p.locator('#own-phone').fill('99112244'); await h.p.keyboard.press('Enter'); await h.wait(400);
  ok(await asks() === 'Мэдээллээ шалгана уу' && !(await record()).clan, 'one after another to the list of their answers, and the server has none of them yet');
  await h.p.getByRole('button', { name: 'Дуусгах' }).click(); await h.wait(1200);
  ok(await asks() === 'Регистрийн дугаар' && (await h.p.locator('#own-regNo-error').innerText().catch(() => '')).startsWith('Энэ регистрийн дугаар өөр ажилтанд бүртгэлтэй байна.') && !(await record()).clan, 'a colleague\'s registration number: back at that question, told why, and nothing kept');
  await enter('уб 95010112');
  await h.p.getByRole('button', { name: 'Дуусгах' }).click();
  ok(await h.p.waitForSelector('dialog.welcome[open] .welcome__name', { timeout: 20000 }).then(() => true, () => false), 'put right, they are in and welcomed');
  await h.wait(1200); await h.skip();
  rows = await f.rows(); rec = await record();
  ok(rec.clan === 'Боржигон' && rec.regNo === 'УБ95010112' && rec.address === 'Улаанбаатар, Сүхбаатар дүүрэг' && rec.education === 'Бакалавр' && rec.profession === 'Уурхайн инженер' && rec.contact?.relation === 'Ээж' && rec.contact.name === 'Туяа' && rec.position === 'o1' && rows.people[newcomer.id].email === 'temuulen@turshilt.mn', 'all of it is on their record, the e-mail on their profile, and their place stays');
  ok(await h.p.locator('.own-card').count() === 0, 'and Нүүр asks for nothing more');
  await f.sync(); await f.go(`hr-${rec.id}`);
  ok((await f.main()).includes('УБ95010112') && (await f.main()).includes('Боржигон'), 'Хүний нөөц reads it on their page');

  await browser.close();
  console.log(errors.length ? `PAGE ERRORS: ${[...new Set(errors)].slice(0, 6).join(' / ')}` : 'no page errors');
  if (errors.length) fails++;
  console.log(fails ? `FAILED ${fails}` : 'ALL OK');
  stop();
  process.exit(fails ? 1 : 0);
})();
