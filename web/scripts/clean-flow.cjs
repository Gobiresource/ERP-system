// The system as it really starts, with no example data (docs/decisions.md, 2026-11-15). The first page makes the ХХК
// and its one admin, who holds every right; nothing made up is left on any page and the test tools of the example data
// are gone; the system can be built up from nothing (a department, a position, an employee, who is then given the right
// to sign in, others with no employee record, a chat); a user is stopped, removed and brought back from Удирдлага's
// list, their number then free for someone new; a new employee's record is made with their access and they fill in the
// rest of it themselves; Ирц shows by itself (our only ХХК takes Timely's only organisation)
// within each person's right, behind the server's code; a browser that still holds the example data keeps it untouched.
// Timely is answered by the script itself with made-up people: no key, no server, no real attendance.
//
// Usage: build, serve web/dist on 4173 (npx vite preview --port 4173 --strictPort), then
//   node web/scripts/clean-flow.cjs [address]
// Needs Playwright with Chromium (already in the cloud container; elsewhere: npm i playwright).
const { chromium } = require('playwright');
const BASE = process.argv.slice(2).find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/';
// The real clock: a fixed one freezes Date.now(), and a menu closed once then never opens again (its guard against a
// double toggle compares times). The month is the one the page asks for, today's in Ulaanbaatar.
const ub = new Date(Date.now() + 8 * 3600_000).toISOString();
const month = ub.slice(0, 7), today = ub.slice(0, 10);
let fails = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
/** Each test person's phone number, which they sign in with (docs/decisions.md, 2026-12-13) */
const PHONE = { saruul: '88110011', nomin: '88110022', temuujin: '88110033', anar: '88110044', erdene: '88110055', shine: '88110066' };
/** A portrait-shaped picture, as a phone's camera gives one: drawn in the page, as PNG bytes */
const picture = async page => Buffer.from((await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 600; c.height = 900;
  const g = c.getContext('2d'); g.fillStyle = '#2f855a'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 300, 160, 0, 7); g.fill();
  return c.toDataURL('image/png');
})).split(',')[1], 'base64');
const MADE_UP = /Болд|Ариунаа|Нандин|Батзориг|Ганзориг|Сарантуяа|Тэмүүлэн|Говь Ресурс|Говь Логистик|Говь Трейд|Шинэ агуулахын|Жишээ горим|Жишээ өгөгд|Жишээ ирц|Жишээ скан|Жишээ эрх|Жишээ файл|зохиомол|example\.mn/;
// Timely's side, made up for the test: five employees, the first with the register of the employee added below
const people = [['Бат', 'Тест-Нэг', 'УБ90010112', 'Нягтлан бодогч', 'Санхүү', 20, 160], ['Дорж', 'Тест-Хоёр', 'ТТ91020212', 'Жолооч', 'Тээвэр', 12, 96], ['Сүх', 'Тест-Гурав', 'ТТ92030313', 'Нярав', 'Агуулах', 19, 150],
  ['Цэрэн', 'Тест-Дөрөв', 'ТТ93040414', 'Менежер', 'Борлуулалт', 20, 158], ['Ганаа', 'Тест-Тав', '', 'Харуул', 'Аж ахуй', 9, 70]];
const monthBody = { month, from: `${month}-01`, to: today, updated: new Date().toISOString(),
  employees: people.map(([family, given, register, position, division, wd, wh], i) => ({ workerId: 100 + i, family, given, register, position, division,
    leave: { year: 2026, earned: 15, used: 3, left: 12, taken: [] }, supposedDays: 20, supposedHours: 160, workedDays: wd, workedHours: wh })) };
const ONE = [{ id: 77, name: 'Өөр нэртэй байгууллага ХХК', register: '1234567', scopes: [] }];
const TWO = [...ONE, { id: 78, name: 'Хоёр дахь байгууллага ХХК', register: null, scopes: [] }];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ulaanbaatar' });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => m.type() === 'error' && !/401|502|503|404|Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  const wait = ms => p.waitForTimeout(ms);
  const st = async () => { await wait(300); return p.evaluate(() => JSON.parse(localStorage.getItem('erp:data'))); };
  const go = async h => { await p.evaluate(x => { location.hash = x }, h); await wait(1000); };
  const main = () => p.evaluate(() => (document.querySelector('#main') ?? document.body).innerText);
  const bar = () => p.locator('.sbar').first().innerText();
  // Timely through our server, mocked: `mode` is what the server would answer
  let mode = 'off', companies = ONE, t0 = ''; const asked = [];
  await ctx.route('**/api/attendance**', async route => {
    const u = new URL(route.request().url());
    asked.push(u.pathname + u.search);
    if (mode === 'off') return route.fulfill({ status: 404, body: 'Сервер хараахан байхгүй.' });
    if (u.pathname === '/api/attendance/unlock') {
      const code = JSON.parse(route.request().postData() || '{}').code;
      if (code !== 'zuv-kod-1234-5678') return route.fulfill({ status: 401, json: { error: 'Код буруу байна. Дахин шалгаад бичнэ үү.' } });
      mode = 'open';
      return route.fulfill({ json: { ok: true } });
    }
    if (mode === 'locked') return route.fulfill({ status: 401, json: { locked: true, error: 'Ирцийг харахын тулд кодоо бичнэ үү.' } });
    if (u.pathname === '/api/attendance') return route.fulfill({ json: { ready: true, companies, errors: [] } });
    if (u.pathname === '/api/attendance/month') return route.fulfill({ json: monthBody });
    if (u.pathname === '/api/attendance/days') return route.fulfill({ json: { days: [{ date: `${month}-01`, in: '08:40', out: '18:10' }], updated: new Date().toISOString() } });
    return route.fulfill({ status: 404, json: {} });
  });
  const signOut = async () => { await p.locator('.side__me').click(); await wait(300); await p.getByRole('menuitem', { name: 'Гарах' }).click(); await wait(700); };
  const signIn = async (name, pass, welcome) => {
    await p.locator('#login-name').fill(name); await p.locator('#login-pass').fill(pass); await p.getByRole('button', { name: 'Нэвтрэх', exact: true }).click();
    if (welcome) { await p.waitForSelector('dialog.welcome[open] .welcome__name', { timeout: 15000 }).catch(() => {}); await wait(1200); }
    else await wait(1500);
  };
  const openGive = async () => { await go('admin'); await p.getByRole('button', { name: 'Нэвтрэх эрх өгөх' }).first().click(); await wait(600); };
  /** Presses «Эрх өгөх»: what the window says is wrong, if it stays open */
  const give = async () => { await p.getByRole('button', { name: 'Эрх өгөх', exact: true }).click(); await wait(900); return p.evaluate(() => document.querySelector('dialog[open] .mform__errors')?.innerText ?? ''); };
  const whos = async () => (await p.locator('#inv-who option').allInnerTexts()).join('|');
  /** Someone who is no employee: they get no record */
  const invite = async (given, family, name, preset) => {
    await openGive(); await p.locator('#inv-who').selectOption('+');
    await p.locator('#inv-given').fill(given); await p.locator('#inv-family').fill(family); await p.locator('#inv-email').fill(`${name}@turshilt.mn`);
    await p.locator('#inv-phone').fill(PHONE[name]); await p.locator('#inv-password').fill('Turshilt2026'); await p.locator('#inv-preset').selectOption(preset);
    await give();
  };

  // ---- The first page
  await p.goto(BASE, { waitUntil: 'networkidle' }); await wait(700);
  ok(await p.title() === 'Системийг эхлүүлэх' && (await p.locator('h1').innerText()) === 'Системийг эхлүүлэх', 'an empty system opens on «Системийг эхлүүлэх»');
  ok(await p.locator('.login__demo').count() === 0 && !MADE_UP.test(await p.locator('body').innerText()), 'no example accounts, nothing made up on it');
  ok(await p.evaluate(() => localStorage.getItem('erp:demo')) === null, 'the example switch is off');
  await p.getByRole('button', { name: 'Эхлүүлэх' }).click(); await wait(300);
  let errs = await p.locator('.mform__errors li').allInnerTexts();
  ok(errs.join('|') === 'ХХК-ийн нэрийг бичнэ үү.|Эцэг/эхийн нэрийг бичнэ үү.|Нэрийг бичнэ үү.|Утасны дугаараа бичнэ үү.|Нууц үгээ бичнэ үү.', `empty: the five things it needs (${errs.length})`);
  ok(await p.evaluate(() => document.activeElement?.classList.contains('mform__errors')), 'focus goes to the list of errors');
  await p.locator('.mform__errors a').first().click(); await wait(100);
  ok(await p.evaluate(() => document.activeElement?.id) === 'su-company', 'an error in the list leads to its field');
  await p.locator('#su-company').fill('Туршилт ХХК'); await p.locator('#su-family').fill('Дорж'); await p.locator('#su-given').fill('Саруул');
  await p.locator('#su-phone').fill('saruul'); await p.locator('#su-password').fill('богино'); await p.locator('#su-again').fill('өөр');
  await p.getByRole('button', { name: 'Эхлүүлэх' }).click(); await wait(300);
  errs = await p.locator('.mform__errors li').allInnerTexts();
  ok(errs.includes('Утасны дугаараа 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.') && errs.includes('Нууц үг 8-аас доошгүй тэмдэгттэй, үсэг, тоо хоёулаа орсон байх ёстой.'), 'a name for a phone number and a weak password are told what to be');
  // As people write their number: the country code, a space and a dash are dropped
  await p.locator('#su-phone').fill('+976 8811-0011'); await p.locator('#su-password').fill('Turshilt2026'); await p.locator('#su-again').fill('Turshilt2027');
  await p.getByRole('button', { name: 'Эхлүүлэх' }).click(); await wait(300);
  errs = await p.locator('.mform__errors li').allInnerTexts();
  ok(errs.join('|') === 'Нууц үг таарахгүй байна.' && !(await st())?.people?.length, 'passwords that differ: said, and nothing is made yet');
  await p.locator('#su-again').fill('Turshilt2026');
  await p.getByRole('button', { name: 'Эхлүүлэх' }).click();
  const welcomed = await p.waitForSelector('dialog.welcome[open] .welcome__name', { timeout: 15000 }).then(() => true, () => false);
  await wait(1300);
  ok(welcomed && (await p.locator('dialog.welcome .welcome__name').innerText()).includes('Саруул') && await p.locator('.welcome__team').count() === 0, 'set up: the welcome page greets the admin by name, with no colleagues yet');
  const letter = () => p.evaluate(() => [...document.querySelectorAll('dialog.welcome .welcome__letter p .sr-only')].map(e => e.textContent).join(' | '));
  ok((await p.locator('dialog.welcome .welcome__hello').innerText()) === 'Эрхэм хүндэт' && (await p.locator('dialog.welcome .welcome__cheer').innerText()) === 'танд баяр хүргэе!' && (await letter()).startsWith('Туршилт ХХК-ийн хамт олны нэг болсонд тань баяр хүргэж,') && (await letter()).endsWith('Манай багт тавтай морилно уу!'), 'with the letter to a new colleague, in the ХХК\'s own name');
  await p.locator('.welcome__skip').click(); await wait(900);
  ok((await p.locator('#page-title').innerText()).includes('Саруул') && p.url().includes('#home') || (await p.locator('#page-title').innerText()).includes('Саруул'), 'then Нүүр, signed in');
  let s = await st();
  const me = s.people[0];
  ok(s.companies.length === 1 && s.companies[0].name === 'Туршилт ХХК' && s.people.length === 1, 'one ХХК and one person');
  const acc = me.account.access[s.company];
  ok(me.account.sysadmin === true && me.account.active && me.account.login === PHONE.saruul && acc.admin && acc.hr === 'all' && acc.hrEdit && acc.attendance === 'all' && acc.docs === 'all' && acc.docsEdit, 'the one account is the system admin with every right');
  ok(Object.keys(s.roles[s.company]).length === 5 && Object.values(s.roles[s.company]).every(x => x === me.id), 'and holds the five process roles until others are named');
  const raw = await p.evaluate(() => JSON.stringify({ ...localStorage }));
  ok(!raw.includes('Turshilt2026') && me.account.hash?.length > 20 && me.account.salt?.length > 8, 'the password is kept only as its hash');
  ok(await p.evaluate(() => localStorage.getItem('erp:v1')) === null, 'nothing is written under the example data key');
  const filled = Object.entries(s).filter(([k, v]) => Array.isArray(v) && v.length && !['companies', 'people', 'docTypes'].includes(k)).map(([k, v]) => `${k}:${v.length}`);
  ok(filled.length === 0, `every list starts empty${filled.length ? ' (not: ' + filled.join(', ') + ')' : ''}`);

  // ---- Every page: nothing made up, nothing odd
  const pages = ['home', 'tasks', 'requests', 'chat', 'calendar', 'projects', 'draft', 'insights', 'insights-reports', 'team', 'hr', 'hr-employees', 'hr-structure', 'hr-attendance', 'docs', 'docs-contracts', 'docs-scans', 'docs-pdf', 'training', 'training-erp', 'admin', 'preferences'];
  const bad = [];
  for (const h of pages) {
    await go(h);
    const t = await main();
    const odd = t.match(/undefined|NaN|Invalid Date|\bnull\b|\[object Object\]/);
    const made = t.match(MADE_UP);
    if (odd || made || await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) bad.push(`${h}: ${odd?.[0] ?? made?.[0] ?? 'sideways'}`);
  }
  ok(bad.length === 0, `22 pages: nothing made up, nothing odd${bad.length ? ' (' + bad.join('; ') + ')' : ''}`);

  // ---- The example data's tools are gone
  await go('home'); await p.locator('.side__me').click(); await wait(300);
  const menu = await p.locator('[role="menu"]').last().innerText();
  ok(menu.includes('Гарах') && !menu.includes('Жишээ'), 'the account menu: no «Жишээ өгөгдлийг сэргээх»');
  await p.keyboard.press('Escape'); await wait(200);
  await go('preferences');
  ok(!(await main()).includes('Жишээ өгөгд') && (await main()).includes('Excel-ээр татах'), 'Тохиргоо → Өгөгдөл: the export stays, the reset is gone');
  ok(!(await main()).includes('PIN'), 'no PIN without a server, which is what checks it');
  // A photo of one's own (docs/decisions.md, 2026-12-13); a file that is no picture is said so
  await p.locator('#set-profile input[type=file]').setInputFiles({ name: 'tekst.png', mimeType: 'image/png', buffer: Buffer.from('zurag bish') }); await wait(600);
  ok((await p.locator('#pf-photo-err').innerText().catch(() => '')).includes('Энэ зургийг уншиж чадсангүй.') && !(await st()).people[0].avatar, 'a file that is no picture: said so, and nothing changes');
  await p.locator('#set-profile input[type=file]').setInputFiles({ name: 'zurag.png', mimeType: 'image/png', buffer: await picture(p) }); await wait(900);
  ok(/^photo:k[a-z0-9]{12}$/.test((await st()).people[0].avatar ?? '') && await p.locator('#pf-photo-err').count() === 0 && await p.locator('.me-card .av--photo img').count() === 1 && await p.locator('.side .av--photo img').count() >= 1,
    'a photo of one\'s own shows on the page and by the name in the menu');
  let acts = 0;
  for (const h of ['docs-contracts', 'requests', 'insights-reports']) { await go(h); acts += await p.locator('.actas').count(); }
  ok(acts === 0, 'no «Туршилт: хэн болж ажиллах» on Гэрээ, Хүсэлт, Сарын тайлан');
  await go('docs-scans');
  ok(!(await main()).includes('Жишээ скан'), 'no example scan button');
  await go('hr-attendance');
  ok((await bar()).includes('Timely холбогдоогүй байна.') && await p.getByRole('button', { name: 'Жишээ ирц харах' }).count() === 0, 'without the server Ирц says so and offers no example month');

  // ---- Built up from nothing
  await go('hr-structure');
  ok((await main()).includes('Хэлтэс алга') && await p.locator('#main .empty, #main [class*="empty"]').count() > 0, 'Бүтэц says there are no departments yet');
  await go('hr-new');
  ok((await main()).includes('Эхлээд бүтцээ бүртгэнэ үү') && await p.locator('.eform').count() === 0, 'Ажилтан нэмэх sends the admin to the structure first');
  await p.getByRole('link', { name: 'Бүтэц, орон тоо руу очих' }).click(); await wait(900);
  ok(p.url().endsWith('#hr-structure'), 'its link leads there');
  await p.getByRole('button', { name: 'Хэлтэс нэмэх' }).first().click(); await wait(500);
  await p.locator('#df-name').fill('Санхүү'); await p.locator('#df-code').fill('САН'); await p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await wait(800);
  await p.getByRole('button', { name: 'Албан тушаал нэмэх' }).first().click(); await wait(500);
  await p.locator('#pf-name').fill('Нягтлан бодогч'); await p.locator('#pf-quota').fill('2'); await p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await wait(800);
  s = await st();
  ok(s.departments.length === 1 && s.positions.length === 1 && await p.locator('.dcard').count() === 1, 'a department and a position are added');
  await go('hr-new');
  ok(await p.locator('.eform').count() === 1 && await p.locator('#ef-dept option').count() === 1 && await p.locator('#ef-position option').count() === 1, 'now the employee form opens, with them to choose');
  await p.locator('#ef-family').fill('Бат'); await p.locator('#ef-given').fill('Тест-Нэг'); await p.locator('#ef-regNo').fill('УБ90010112'); await p.locator('#ef-phone').fill('99112233'); await p.locator('#ef-cNo').fill('ХГ-001');
  await p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await wait(1200);
  s = await st();
  ok(s.employees.length === 1 && s.employees[0].regNo === 'УБ90010112', `an employee is saved${s.employees.length ? '' : ': ' + (await p.locator('.mform__errors li').allInnerTexts()).join(' | ')}`);

  await go('chat');
  ok(await p.locator('.chat__list .empty').getByRole('button', { name: 'Шинэ зурвас' }).count() === 1, 'an empty chat list has a button, in words, to start one');
  await p.locator('.chat__new').click(); await wait(500);
  ok((await p.locator('dialog[open]').last().innerText()).includes('Өөр хэрэглэгч бүртгэгдээгүй байна.'), 'Шинэ зурвас with nobody else says so');
  await p.keyboard.press('Escape'); await wait(400);

  // Нэвтрэх эрх өгөх: to a new employee, or to one registered in Хүний нөөц, chosen here (docs/decisions.md, 2026-12-28)
  await openGive();
  const form = await p.locator('dialog[open]').last().innerText();
  ok(!form.includes('Хэлтэс') && form.includes('Албан тушаал (заавал биш)') && await p.locator('#inv-company').inputValue() === s.company && form.includes('Өөр компани бүртгэгдээгүй байна.'), 'Нэвтрэх эрх өгөх asks for no department, and the position only if known; the main ХХК is there, and that there is no other yet');
  ok(await whos() === 'Шинэ ажилтан|Б.Тест-Нэг, Нягтлан бодогч|Ажилтан биш хүн' && await p.locator('#inv-who').inputValue() === '*' && await p.locator('#inv-given').count() === 1, `it starts with a new employee, and offers the one of Хүний нөөц (${await whos()})`);
  let said = await give();
  ok(['Нэрийг бичнэ үү.', 'Эцэг/эхийн нэрийг бичнэ үү.', 'Утасны дугаарыг бичнэ үү.', 'Түр нууц үгийг бичнэ үү.'].every(x => said.includes(x)), 'nothing filled in: the four things it needs');
  await p.locator('#inv-given').fill(' тест-нэг '); await p.locator('#inv-family').fill('Бат');
  ok((await give()).includes('Ийм нэртэй ажилтан бүртгэлтэй байна. Дээрх «Хэнд» хэсгээс сонгоно уу.'), 'the name of the one registered already: said to choose them, so nobody gets a second record');
  await p.locator('#inv-who').selectOption({ index: 1 });
  ok(await p.locator('#inv-phone').inputValue() === '99112233' && await p.locator('#inv-given, #inv-position').count() === 0, 'chosen, nobody types their name again, and their phone number comes from their record');
  await p.locator('#inv-password').fill('Turshilt2026'); await p.locator('#inv-phone').fill('8811 001');
  ok((await give()).includes('Утасны дугаарыг 8 оронтой тоогоор бичнэ үү, жишээ нь 99112233.'), 'a phone number needs its 8 digits');
  await p.locator('#inv-phone').fill(PHONE.saruul);
  ok((await give()).includes('Энэ утасны дугаар өөр хүнд бүртгэлтэй байна.'), 'a number someone already signs in with is refused');
  await p.locator('#inv-phone').fill('9911 2233'); said = await give();
  s = await st();
  const linked = s.people.find(x => x.account?.login === '99112233');
  ok(said === '' && linked?.given === 'Тест-Нэг' && s.employees.length === 1 && s.employees[0].user === linked.id && (await p.locator('.island__msg').first().innerText()).includes('Б.Тест-Нэг нэвтрэх эрхтэй боллоо.'), 'the employee signs in from now on: one record, linked to the account');
  await openGive();
  ok(await whos() === 'Шинэ ажилтан|Ажилтан биш хүн', 'nobody registered waits for it now');
  await p.keyboard.press('Escape'); await wait(500);
  await invite('Номин', 'Гантулга', 'nomin', 'hr');
  s = await st();
  const nomin = s.people.find(x => x.account?.login === PHONE.nomin);
  ok(nomin?.given === 'Номин' && nomin.email === 'nomin@turshilt.mn' && nomin.account.access[s.company].attendance === 'all' && !nomin.account.sysadmin && s.employees.length === 1, 'someone who is no employee gets access too, with the Хүний нөөц rights, and no record');
  await invite('Тэмүүжин', 'Очир', 'temuujin', 'head');
  await invite('Анар', 'Сүрэн', 'anar', 'staff');
  s = await st();
  ok(s.people.length === 5 && s.people.filter(x => x.account?.sysadmin).length === 1 && s.people.some(x => x.account?.login === PHONE.anar), 'five people, still one system admin');
  await go('team');
  t0 = await main();
  const depts = (await p.locator('.org__dept').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok(t0.includes('5 хүн ажиллаж байна.') && depts.length === 2 && depts[0].startsWith('Санхүү 1 ') && depts[0].includes('Б.Тест-Нэг Нягтлан бодогч') && depts[1].startsWith('Хэлтэсгүй 4 '), 'Баг: each person with their position, under the department of their employee record, those with no record last; a department nobody is in is not there');
  ok(!/Түр эзгүй|Ачаалал|\b0 |хоцорсон/.test(t0) && await p.locator('#main .head__actions button, .org__tabs').count() === 0 && await p.locator('.org > svg path').count() === 1, 'nothing is said of anyone that nobody knows, there is no ХХК to pick when there is one, a line goes from it to the department, and nobody is added from Баг');
  const find = p.locator('.tk-find input');
  await find.fill('НЯГТЛАН'); await wait(300);
  const found = await p.locator('.mcard').allInnerTexts();
  await find.fill('хүн биш'); await wait(300);
  const none = await main();
  await p.locator('.empty').getByRole('button', { name: 'Хайлт арилгах' }).click(); await wait(300);
  ok(found.length === 1 && found[0].includes('Тест-Нэг') && none.includes('Тохирох хүн олдсонгүй') && await p.locator('.mcard').count() === 5 && await find.inputValue() === '', 'found by position, in capitals too; with nobody found it says so, and one press brings all back');
  await p.locator('.mcard', { hasText: 'Тест-Нэг' }).click(); await wait(600);
  const window1 = await p.locator('dialog[open]').last().innerText();
  ok(window1.includes('Зурвас бичих') && window1.includes('Танд харагдах дуусаагүй ажил алга.') && !/Түр эзгүй|ачаалал|төвлөрсөн/i.test(window1), 'a press opens the person, where the same holds');
  await p.keyboard.press('Escape'); await wait(400);
  await p.locator('.mcard', { hasText: 'Саруул' }).click(); await wait(600);
  const drawer = await p.locator('dialog[open]').last().innerText();
  ok(drawer.includes('Саруул') && !drawer.includes('Имэйл'), 'the admin, set up without an e-mail, has no empty Имэйл line');
  await p.keyboard.press('Escape'); await wait(400);

  // ---- Signing out and in
  await signOut();
  ok(await p.title() === 'Нэвтрэх' && await p.locator('#su-company').count() === 0 && await p.locator('.login__demo, .pin').count() === 0, 'signed out: the sign-in page, not the set-up page, with no example accounts and no PIN');
  ok((await p.locator('label[for="login-name"]').innerText()) === 'Утасны дугаар', 'the sign-in page asks for the phone number');
  await p.locator('#login-name').fill('%%№№--""'); await wait(100);
  ok((await p.locator('#login-name-hint').innerText().catch(() => '')).includes('Гарын хэл монгол байна.'), 'figures typed with the Mongolian keyboard on are pointed out');
  await signIn(PHONE.saruul, 'buruu-nuuts-ug1', false);
  ok(await p.locator('#login-name').count() === 1 && (await p.locator('.login__error').innerText()).includes('Утасны дугаар эсвэл нууц үг буруу байна.'), 'a wrong password is refused');
  await signIn('8811 0011', 'Turshilt2026', false);
  ok(await p.locator('dialog.welcome[open]').count() === 0 && (await p.locator('#page-title').innerText()).includes('Саруул'), 'the admin signs in again, the number written with a space; the welcome page does not come twice');
  await p.reload({ waitUntil: 'networkidle' }); await wait(800);
  ok((await p.locator('#page-title').innerText().catch(() => '')).length > 0 && await p.locator('#login-name').count() === 0, 'a reload keeps them signed in');

  // ---- Ирц, behind the server's code, shows by itself
  mode = 'locked';
  await go('hr-attendance');
  ok((await bar()).includes('Ирц кодоор хамгаалагдсан.') && await p.locator('#att-code').count() === 1 && await p.locator('.att-table').count() === 0, 'the public address: locked until the code is given');
  await p.locator('#att-code').fill('buruu-kod'); await p.getByRole('button', { name: 'Нээх' }).click(); await wait(600);
  ok((await p.locator('#att-code-err').innerText().catch(() => '')).includes('Код буруу байна.') && await p.locator('.att-table').count() === 0, 'a wrong code opens nothing');
  await p.locator('#att-code').fill('zuv-kod-1234-5678'); await p.getByRole('button', { name: 'Нээх' }).click(); await wait(1500);
  ok((await bar()).includes('Timely холбогдсон: Өөр нэртэй байгууллага ХХК (1234567).'), `the right code: our only ХХК takes Timely's only organisation, though the names differ («${(await bar()).replace(/\s+/g, ' ').slice(0, 70)}»)`);
  ok(await p.locator('.sbar .att-pick').count() === 0 && (await st()).timely[s.company] === undefined, 'nothing to pick, nothing saved as picked');
  ok(asked.some(a => a.startsWith(`/api/attendance/month?company=77&month=${month}`)), 'the month is asked for that organisation');
  ok(await p.locator('.att-table tbody tr').count() === 5, 'all five of Timely show to the admin');
  const un = await p.locator('.att-un').innerText();
  ok(un.includes('Зөвхөн Timely-д (4)') && un.includes('Зөвхөн ERP-д (0)') && !un.includes('Тест-Нэг'), 'the one in Хүний нөөц is matched by register; the other four are listed as only in Timely');
  await p.locator('.att-table tbody tr', { hasText: 'Тест-Нэг' }).locator('a').click(); await wait(1200);
  ok(p.url().includes(`#hr-attendance-${(await st()).employees[0].id}`) && await p.locator('.acal__day').count() >= 28, 'the matched employee opens by our own record, with the calendar');

  // The rights: Хүний нөөц sees all, a manager only their own people, an employee nothing
  await signOut(); await signIn(PHONE.nomin, 'Turshilt2026', true);
  ok((await p.locator('dialog.welcome .welcome__name').innerText().catch(() => '')).includes('Номин') && await p.locator('.welcome__team').count() === 1, 'a new user is welcomed by name, among colleagues');
  await p.locator('.welcome__skip').click(); await wait(800);
  await go('hr-attendance');
  ok(await p.locator('.att-table tbody tr').count() === 5 && (await bar()).includes('Timely холбогдсон'), 'Хүний нөөц (ирц: бүх ажилтан) sees everyone, linked the same way');

  // It gives every employee access too, but none beyond its own rights (docs/decisions.md, 2026-12-24)
  const manages = () => p.locator('.nav__item', { hasText: 'Удирдлага' }).count();
  const presets = async () => (await p.locator('.adm-presets b').allInnerTexts()).join('|');
  const person = given => s.people.find(x => x.given === given);
  s = await st();
  await openGive();
  ok(await manages() === 1 && (await p.locator('#inv-preset option').allInnerTexts()).join('|') === 'Хүний нөөц|Бичиг хэрэг|Салбарын захирал|Ажилтан', 'Хүний нөөц has Удирдлага and gives access, though not the rights of Захирал');
  await p.keyboard.press('Escape'); await wait(500);
  await go(`admin-${person('Анар').id}`);
  ok(await presets() === 'Хүний нөөц|Бичиг хэрэг|Салбарын захирал|Ажилтан' && await p.locator('.adm-check', { hasText: 'Удирдлага' }).count() === 0, 'nor does the page of an employee offer Удирдлага');
  await p.locator('.adm-preset', { hasText: 'Бичиг хэрэг' }).click(); await wait(500);
  ok((await st()).people.find(x => x.given === 'Анар').account.access[s.company].docsEdit, 'it changes what an employee may do');
  await p.locator('.adm-preset', { has: p.locator('b', { hasText: /^Ажилтан$/ }) }).click(); await wait(500);
  ok(!(await st()).people.find(x => x.given === 'Анар').account.access[s.company].docsEdit, 'and back');
  await go(`admin-${person('Номин').id}`);
  ok(await p.locator('.adm-presets:disabled').count() === 1 && await p.locator('.adm-each:disabled').count() === 1 && (await main()).includes('Өөрийн эрхийг өөрчлөх боломжгүй.'), 'but not its own rights');
  await signOut(); await signIn(PHONE.temuujin, 'Turshilt2026', true); await p.locator('.welcome__skip').click(); await wait(800);
  await go('hr-attendance');
  let t = await main();
  ok(t.includes('Таны хариуцсан ажилтны ирц алга') && await p.locator('.att-table').count() === 0 && !/Тест-(Нэг|Хоёр|Гурав|Дөрөв|Тав)/.test(t), 'a manager with nobody under them sees no one, and is told why');
  await go('hr-attendance-t101');
  ok(!/Тест-Хоёр/.test(await main()), 'nor by an address');
  await signOut(); await signIn(PHONE.anar, 'Turshilt2026', true); await p.locator('.welcome__skip').click(); await wait(800);
  const before = asked.length;
  await go('hr-attendance');
  t = await main();
  ok(await p.locator('.att-table').count() === 0 && !/Тест-(Нэг|Хоёр|Гурав|Дөрөв|Тав)/.test(t) && await p.locator('.nav__item', { hasText: 'Хүний нөөц' }).count() === 0 && await manages() === 0, 'an employee without the right sees no attendance and no Хүний нөөц');
  await go('hr-attendance-t101'); await go('home'); await wait(300);
  ok(asked.length === before, 'and nothing is asked of the server for them');

  // Several organisations, or several ХХК: the admin chooses
  await signOut(); await signIn(PHONE.saruul, 'Turshilt2026', false);
  companies = TWO;
  await go('home'); await go('hr-attendance');
  ok((await bar()).includes('Timely-ээс энэ ХХК олдсонгүй.') && (await bar()).includes('Timely-ийн байгууллагыг сонгоно уу.') && await p.locator('.att-table').count() === 0, 'with two organisations nothing is guessed');
  await p.locator('.sbar .att-pick select').selectOption('78'); await wait(1300);
  ok((await bar()).includes('Timely холбогдсон: Хоёр дахь байгууллага ХХК') && (await st()).timely[s.company] === 78, 'the admin picks one, and it is kept');
  await p.locator('.sbar .att-pick select').selectOption(''); await wait(600);
  companies = ONE;
  await go('docs'); await p.locator('button', { hasText: 'Компани нэмэх' }).first().click(); await wait(600);
  await p.locator('#co-name').fill('Туршилт Хоёр ХХК');
  const logo = buffer => p.locator('dialog[open] input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer });
  await logo(Buffer.from('zurag bish')); await wait(600);
  ok((await p.locator('#co-logo-error').innerText().catch(() => '')).includes('Энэ зургийг уншиж чадсангүй.') && await p.locator('dialog[open] .brand__mark--logo').count() === 0, 'a logo that is no picture: said so in its window');
  // Made slow, as a big one is on a phone: until it is ready the company cannot be saved without it
  await p.evaluate(() => { const was = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (...a) { HTMLCanvasElement.prototype.toBlob = was; setTimeout(() => was.apply(this, a), 900); }; });
  const add = p.getByRole('button', { name: 'Нэмэх', exact: true });
  await logo(await picture(p)); const early = await add.isDisabled(); await wait(1500);
  ok(early && await add.isEnabled() && await p.locator('#co-logo-error').count() === 0 && await p.locator('dialog[open] .brand__mark--logo img').count() === 1, 'one that is shows there in place of the letters, and the window waits for it');
  await add.click(); await wait(900);
  s = await st();
  ok(s.companies.length === 2 && /^k[a-z0-9]{12}$/.test(s.companies[1].logo ?? '') && !s.companies[0].logo, 'a second ХХК is added, with its logo');
  await go('hr-attendance');
  ok(s.company === (await st()).company && (await bar()).includes('Timely-ээс энэ ХХК олдсонгүй.'), 'with two ХХК the one organisation is not given to either by itself');

  // ---- Ажилтан нэмэх: the ХХК is chosen on the form (docs/decisions.md, 2026-12-13)
  const [one, two] = s.companies;
  // Nothing is switched: each page has everything of all their ХХК, a form asks which one (docs/decisions.md, 2026-12-25)
  const head = await p.locator('.brand').first().innerText();
  ok(head.includes(one.name) && head.includes('болон 1 компани') && await p.locator('button.brand').count() === 0, 'the menu names the main ХХК and says how many more there are, with nothing to press');
  await go('hr-new');
  ok((await p.locator('#ef-company option').allInnerTexts()).join('|') === `${one.name}|${two.name}` && await p.locator('#ef-company').inputValue() === one.id, 'with two ХХК the employee form offers both, the main one chosen');
  await p.locator('#ef-company').selectOption(two.id); await wait(200);
  ok(await p.locator('#ef-dept option').count() === 0 && (await p.locator('#ef-company-hint').innerText()).includes('хэлтэс, албан тушаал бүртгэгдээгүй'), 'a ХХК without its structure says so');
  await go('hr-structure');
  await p.getByRole('button', { name: 'Хэлтэс нэмэх' }).first().click(); await wait(500);
  await p.locator('#df-company').selectOption(two.id); await p.locator('#df-name').fill('Уурхай'); await p.locator('#df-code').fill('УУР'); await p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await wait(800);
  const structure = await p.locator('.dco').allInnerTexts();
  ok(structure.length === 2 && structure[0].includes(one.name) && structure[0].includes('Санхүү') && structure[1].includes(two.name) && structure[1].includes('Уурхай') && await p.locator('.dco .brand__mark--logo img').count() === 1, 'Бүтэц shows both ХХК, each with its own departments, the second under its logo');
  await p.locator('.dcard', { hasText: 'Уурхай' }).getByRole('button', { name: 'Албан тушаал нэмэх' }).click(); await wait(500);
  await p.locator('#pf-name').fill('Жолооч'); await p.locator('#pf-quota').fill('3'); await p.getByRole('button', { name: 'Нэмэх', exact: true }).click(); await wait(800);
  await go('hr-new');
  await p.locator('#ef-company').selectOption(two.id); await wait(200);
  ok((await p.locator('#ef-dept option').allInnerTexts()).join('|') === 'Уурхай' && (await p.locator('#ef-position option').allInnerTexts()).some(x => x.includes('Жолооч')) && (await p.locator('#ef-code').inputValue()).startsWith(two.code), 'choosing the other ХХК brings its departments, positions and next code');
  await p.locator('#ef-family').fill('Дорж'); await p.locator('#ef-given').fill('Тест-Зургаа'); await p.locator('#ef-regNo').fill('УБ85020213'); await p.locator('#ef-phone').fill('99223344'); await p.locator('#ef-cNo').fill('ХГ-002');
  await p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await wait(1200);
  s = await st();
  const placed = s.employees.find(e => e.given === 'Тест-Зургаа');
  ok(placed?.company === two.id && s.company === one.id && p.url().endsWith(`#hr-${placed.id}`), `saved in the ХХК chosen, and the new employee's page opens${placed ? '' : ': ' + (await p.locator('.mform__errors li').allInnerTexts()).join(' | ')}`);
  await go('hr-employees');
  t = await main();
  const whose = (await p.locator('.emp-table tbody small').allInnerTexts()).join('|');
  ok(t.includes('Тест-Нэг') && t.includes('Тест-Зургаа') && whose.includes(one.name) && whose.includes(two.name), 'the list has the employees of both ХХК, each saying whose they are');
  await p.locator('.cochip').click(); await p.getByRole('menuitemradio', { name: two.name }).click(); await wait(500);
  t = await main();
  ok(!t.includes('Тест-Нэг') && t.includes('Тест-Зургаа'), 'and can be narrowed to one');

  // ---- Нэвтрэх эрх өгөх: the main ХХК and the others they belong to (docs/decisions.md, 2026-12-23)
  const others = async () => (await p.locator('dialog[open] .adm-company-list label').allInnerTexts()).map(x => x.trim()).join('|');
  await openGive();
  ok((await p.locator('#inv-company option').allInnerTexts()).join('|') === `${one.name}|${two.name}` && await p.locator('#inv-company').inputValue() === one.id && await others() === two.name, 'with two ХХК the form offers both as the main one, the giver\'s own chosen, and the rest to tick');
  ok(await whos() === 'Шинэ ажилтан|Д.Тест-Зургаа, Жолооч|Ажилтан биш хүн', `the employees of every ХХК are in the one list (${await whos()})`);
  await p.locator('#inv-who').selectOption({ index: 1 }); await wait(200);
  ok(await p.locator('#inv-company').inputValue() === two.id && await others() === one.name, 'one chosen, their own ХХК is the main one by itself');
  await p.locator('dialog[open] .adm-company-list input').check();
  await p.locator('#inv-password').fill('Turshilt2026'); await p.locator('#inv-preset').selectOption('clerk');
  await give();
  s = await st();
  const joined = s.people.find(x => x.given === 'Тест-Зургаа');
  ok(joined?.companies.join() === `${two.id},${one.id}` && joined.account.login === '99223344' && joined.account.access[two.id].docs === 'all' && joined.account.access[one.id].docs === 'all' && s.employees.find(e => e.id === placed.id).user === joined.id && s.company === one.id, 'they belong to both, the main one first, with the rights chosen in both');
  const told = await p.locator('.island__msg').first().innerText().catch(() => '');
  ok(told.includes('Д.Тест-Зургаа нэвтрэх эрхтэй боллоо.') && (await p.locator('.adm-table').innerText()).includes('Д.Тест-Зургаа'), `and says so, with the new user in the list of Удирдлага («${told}»)`);
  // On their own page the main one is marked, and can be changed
  await go(`admin-${joined.id}`);
  const main1 = async () => (await p.locator('.adm-companies label', { hasText: 'Үндсэн · ' }).allInnerTexts()).map(x => x.split('\n')[0].trim()).join('|');
  ok(await main1() === two.name && await p.locator('#adm-main-company').inputValue() === two.id, `their page marks the main ХХК (${await main1()})`);
  await p.locator('#adm-main-company').selectOption(one.id); await wait(600);
  const ofJoined = async () => (await st()).people.find(x => x.id === joined.id);
  ok(await main1() === one.name && (await ofJoined()).companies.join() === `${one.id},${two.id}` && (await ofJoined()).account.access[two.id].docs === 'all', 'another main one can be chosen; the rights stay as they were');
  await p.locator('.island__undo').first().click(); await wait(600);
  ok((await ofJoined()).companies.join() === `${two.id},${one.id}`, 'Буцаах puts it back');

  // ---- Someone who signs in already gets their employee record: linked on the form, not added twice
  await go('hr-new');
  const users = (await p.locator('#ef-user option').allInnerTexts()).join('|');
  ok(users === 'Сонгоогүй|С.Анар|Г.Номин|Д.Тест-Зургаа|О.Тэмүүжин', `Ажилтан нэмэх offers the users with no record there, not the admin nor who has one (${users})`);
  await p.locator('#ef-user').selectOption({ label: 'С.Анар' }); await wait(200);
  ok(await p.locator('#ef-given').inputValue() === 'Анар' && await p.locator('#ef-family').inputValue() === 'Сүрэн' && await p.locator('#ef-email').inputValue() === 'anar@turshilt.mn', 'the one chosen brings their name and e-mail');
  await p.locator('#ef-regNo').fill('УБ92030314'); await p.locator('#ef-phone').fill(PHONE.anar); await p.locator('#ef-cNo').fill('ХГ-003');
  await p.getByRole('button', { name: 'Хадгалах', exact: true }).click(); await wait(1200);
  s = await st();
  const anarAt = s.employees.find(e => e.given === 'Анар');
  ok(anarAt?.user === s.people.find(x => x.given === 'Анар').id && s.people.length === 6 && await p.getByRole('button', { name: 'Нэвтрэх эрх өгөх' }).count() === 0, `their record is linked, no second user is made, and its page offers no access to give${anarAt ? '' : ': ' + (await p.locator('.mform__errors li').allInnerTexts()).join(' | ')}`);

  // ---- Идэвхгүй болгох and Устгах from the list (docs/decisions.md, 2026-12-14)
  await go('admin');
  const row = name => p.locator('.adm-table tbody tr', { hasText: name });
  const act = async (name, item) => { await row(name).getByRole('button', { name: /нэмэлт үйлдэл$/ }).click(); await wait(300); await p.getByRole('menuitem', { name: item }).click(); await wait(600); };
  const anar = async () => (await st()).people.find(x => x.given === 'Анар');
  ok(await row('Саруул').getByRole('button', { name: /нэмэлт үйлдэл$/ }).count() === 0 && await row('Анар').getByRole('button', { name: /нэмэлт үйлдэл$/ }).count() === 1, 'every row but the admin\'s own has a menu');
  await act('Анар', 'Идэвхгүй болгох');
  ok((await anar()).account.active === false && (await p.locator('.island__msg').first().innerText()).includes('С.Анар нэвтрэх боломжгүй боллоо.'), 'Идэвхгүй болгох from the row: they cannot sign in, and it says so');
  await act('Анар', 'Идэвхжүүлэх');
  ok((await anar()).account.active === true, 'Идэвхжүүлэх lets them in again');
  await act('Анар', 'Устгах');
  const asks = await p.locator('dialog[open]').last().innerText();
  ok(asks.includes('Хэрэглэгчийг устгах') && asks.includes('нэрээрээ хадгалагдана') && asks.includes('Идэвхгүй болгох'), 'Устгах asks first, saying what goes, what stays, and that Идэвхгүй болгох only stops them for a while');
  await p.locator('dialog[open]').last().getByRole('button', { name: 'Устгах', exact: true }).click(); await wait(600);
  let was = await anar();
  ok(await row('Анар').count() === 0 && was.account.removed && !was.account.active && was.account.login === '' && (await p.locator('.island__msg').first().innerText()).includes('С.Анар устгагдлаа.'), 'removed: out of the list, never signing in, their number let go, and it says so');
  await p.locator('.island__undo').click(); await wait(600);
  was = await anar();
  ok(await row('Анар').count() === 1 && !was.account.removed && was.account.active && was.account.login === PHONE.anar, 'Буцаах brings them back as they were');
  await act('Анар', 'Устгах');
  await p.locator('dialog[open]').last().getByRole('button', { name: 'Устгах', exact: true }).click(); await wait(600);
  await go('team');
  const inTeam = async name => { await find.fill(name); await wait(300); return p.locator('.mcard').count(); };
  ok(await p.locator('.org__tabs button').count() === 2 && await inTeam('Анар') === 0 && await inTeam('Номин') === 1, 'removed again: not in Баг either, in none of its ХХК');
  await go('chat'); await p.locator('.chat__new').click(); await wait(500);
  const offered = await p.locator('dialog[open]').last().innerText();
  ok(!offered.includes('Анар') && offered.includes('Номин'), 'nor offered for a new chat');
  await p.keyboard.press('Escape'); await wait(400);
  // Their employee record stays in Хүний нөөц: from its page they can be let in again
  await go(`hr-${anarAt.id}`); await p.getByRole('button', { name: 'Нэвтрэх эрх өгөх' }).click(); await wait(600);
  ok(await p.locator('#inv-who').inputValue() === anarAt.id && await p.locator('#inv-phone').inputValue() === PHONE.anar, 'the employee page of someone removed gives access again: they are chosen already, with their phone number');
  await p.keyboard.press('Escape'); await wait(500);
  await invite('Сод', 'Бат', 'anar', 'staff');
  s = await st();
  ok(s.people.filter(x => x.account?.login === PHONE.anar).map(x => x.given).join() === 'Сод' && (await p.locator('.adm-table').innerText()).includes('Б.Сод'), 'their number is free for someone new');
  await signOut(); await signIn(PHONE.anar, 'Turshilt2026', true);
  ok((await p.locator('dialog.welcome .welcome__name').innerText().catch(() => '')).includes('Сод'), 'and signs in the new person, not the one removed');
  await p.locator('.welcome__skip').click(); await wait(800);
  await signOut(); await signIn(PHONE.saruul, 'Turshilt2026', false);

  // ---- A new employee: their record is made with the access, and they fill in the rest of it themselves (docs/decisions.md, 2026-12-28)
  await openGive();
  await p.locator('#inv-given').fill('Тест-Шинэ'); await p.locator('#inv-family').fill('Болд'); await p.locator('#inv-phone').fill(PHONE.shine); await p.locator('#inv-password').fill('Turshilt2026');
  said = await give();
  const fresh = async () => (await st()).employees.find(e => e.given === 'Тест-Шинэ');
  s = await st();
  let rec = await fresh();
  const who = s.people.find(x => x.account?.login === PHONE.shine);
  ok(said === '' && !!who && rec?.user === who.id && rec.company === one.id && rec.phone === PHONE.shine && rec.hired === today && rec.regNo === '' && rec.position === '' && rec.manager === 'none' && rec.code && s.employees.filter(e => e.code === rec.code && e.company === rec.company).length === 1, 'a new employee gets access: their record is there with it, begun today, with a code of its own');
  await go('hr-employees');
  ok((await p.locator('.emp-table tbody tr', { hasText: 'Тест-Шинэ' }).innerText().catch(() => '')).includes('Бөглөөгүй') && !/undefined|null/.test(await main()), 'it is in the list of Хүний нөөц, its place still to choose');
  await go(`hr-${rec.id}`);
  ok((await main()).includes('Тест-Шинэ') && !/undefined|null|NaN|Invalid/.test(await main()), 'and opens');
  await signOut(); await signIn(PHONE.shine, 'Turshilt2026', true); await p.locator('.welcome__skip').click(); await wait(900);
  ok((await p.locator('.own-card').innerText().catch(() => '')).includes('Миний мэдээлэл дутуу байна'), 'signed in, Нүүр says what they have still to fill in');
  await p.locator('.own-card').getByRole('button', { name: 'Бөглөх' }).click(); await wait(500);
  const question = () => p.locator('dialog[open] .own__q').innerText();
  const enter = async text => { await p.locator('dialog[open] .own [data-autofocus]').fill(text); await p.keyboard.press('Enter'); await wait(250); };
  await p.getByRole('button', { name: 'Эхлэх' }).click(); await wait(250);
  const first = await question(); await p.getByRole('button', { name: 'Алгасах' }).click(); await wait(250);
  ok(first === 'Ургийн овог' && await question() === 'Регистрийн дугаар', 'one question on a screen; one passed over leads to the next');
  await enter('УБ90'); const refused = await p.locator('#own-regNo-error').innerText().catch(() => '');
  await enter('уб 97010112');
  ok(refused.length > 0 && await question() === 'Имэйл хаяг', 'a registration number that is none is told at once; a right one, however typed, goes on');
  await p.getByRole('button', { name: 'Алгасах' }).click(); await wait(250);
  await enter('Улаанбаатар, Сүхбаатар дүүрэг');
  await p.keyboard.press('4'); await wait(500);
  ok(await question() === 'Мэргэжил', 'an answer chosen, by its number too, leads on by itself');
  await p.getByRole('button', { name: 'Алгасах' }).click(); await wait(250);
  await p.getByRole('button', { name: 'Ээж' }).click(); await wait(500);
  await p.locator('#own-name').fill('Туяа'); await p.locator('#own-phone').fill('9911 2244'); await p.keyboard.press('Enter'); await wait(300);
  rec = await fresh();
  ok(await question() === 'Мэдээллээ шалгана уу' && rec.regNo === '' && !rec.address, 'at the end their answers are listed, and nothing is kept before «Дуусгах»');
  await p.getByRole('button', { name: 'Дуусгах' }).click(); await wait(900);
  rec = await fresh();
  ok(rec.regNo === 'УБ97010112' && rec.address === 'Улаанбаатар, Сүхбаатар дүүрэг' && rec.education === 'Бакалавр' && rec.contact?.name === 'Туяа' && rec.contact.phone === '99112244' && rec.phone === PHONE.shine && await p.locator('.own-card').count() === 0, 'then it is all on their record, and Нүүр asks no more');
  await signOut(); await signIn(PHONE.saruul, 'Turshilt2026', false);

  // ---- A browser that still holds the example data
  const old = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const kept = JSON.stringify({ version: 1, me: 'u1', people: [{ id: 'u1', given: 'Хуучин' }], mark: 'хөндөж болохгүй' });
  await old.addInitScript(k => { if (!localStorage.getItem('erp:v1')) { localStorage.setItem('erp:v1', k); localStorage.setItem('erp:session', JSON.stringify({ user: 'u1', until: Date.now() + 864e5 })); } }, kept);
  const q = await old.newPage(); const qerr = []; q.on('pageerror', e => qerr.push(e.message));
  await q.goto(BASE, { waitUntil: 'networkidle' }); await q.waitForTimeout(800);
  ok(await q.title() === 'Системийг эхлүүлэх' && qerr.length === 0, 'a browser with the example data and its old sign-in opens the set-up page, without an error');
  await q.locator('#su-company').fill('Жинхэнэ нэр'); await q.locator('#su-family').fill('Бат'); await q.locator('#su-given').fill('Эрдэнэ'); await q.locator('#su-phone').fill(PHONE.erdene); await q.locator('#su-password').fill('Turshilt2026'); await q.locator('#su-again').fill('Turshilt2026');
  await q.getByRole('button', { name: 'Эхлүүлэх' }).click(); await q.waitForSelector('dialog.welcome[open]', { timeout: 15000 }).catch(() => {}); await q.waitForTimeout(800);
  ok(await q.evaluate(() => localStorage.getItem('erp:v1')) === kept && JSON.parse(await q.evaluate(() => localStorage.getItem('erp:data'))).people.length === 1, 'the example data stays as it was, beside the new system');
  ok((await q.evaluate(() => document.querySelector('dialog.welcome .welcome__letter p .sr-only')?.textContent ?? '')).startsWith('Жинхэнэ нэр компанийн хамт олны нэг болсонд тань'), 'a company name that does not end in ХХК gets no ending joined to it in the letter');
  await old.close();

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + [...new Set(errors)].slice(0, 5).join(' / ') : ''}`);
  console.log(fails ? `FAILED ${fails}` : 'ALL OK');
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
