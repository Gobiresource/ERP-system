// Сургалт → Тест: the tests a person takes about themself, and what their answers come to (the owner's request and the
// owner's own statements, docs/decisions.md, 2026-12-04). «Big Five» is fifty statements, each marked from 1 to 5.
// «DISC» is sixteen groups of four statements: one is picked as most like the person, another as least, so that nobody
// can mark everything that sounds good. The points are counted here, the same way every time; AI only puts them into
// words afterwards (server/assess.ts), and is never told whose they are.
// The server asks these rules too (server/rules.ts), so this file must load on Node as it is: imports with their .ts
// ending, and nothing of the browser.
import type { Id, State, TestResult } from './types.ts'
import { accessOf } from './access.ts'

export interface Trait { key: string; name: string; about: string }
interface Base {
  id: string
  title: string
  /** Its name where there is little room: a column's heading */
  name: string
  /** What it finds out, in a line */
  sub: string
  /** How to answer it, said before it starts */
  how: string
  minutes: number
  traits: Trait[]
}
/** Statements marked from 1 (not like me at all) to 5 (exactly like me); a `reverse` one counts the other way round */
export interface ScaleTest extends Base { kind: 'scale'; items: { text: string; trait: string; reverse: boolean }[] }
/** Groups of statements, one for each trait: the person picks the one most like them and the one least */
export interface ChoiceTest extends Base { kind: 'choice'; groups: Record<string, string>[] }
export type Test = ScaleTest | ChoiceTest

/** What the marks 1 to 5 mean */
export const MARKS = ['Огт тохирохгүй', 'Тохирохгүй', 'Дунд зэрэг', 'Тохирно', 'Бүрэн тохирно']

const q = (trait: string, reverse: boolean, ...texts: string[]) => texts.map(text => ({ text, trait, reverse }))

const BIG5: ScaleTest = {
  id: 'big5', kind: 'scale', minutes: 10, name: 'Big Five',
  title: 'Зан төлөвийн таван хэмжүүр (Big Five)',
  sub: 'Шинэ зүйлд хандах хандлага, зохион байгуулалт, харилцаа, сэтгэл санааны тогтвортой байдлыг харуулна.',
  how: 'Өгүүлбэр бүр танд хэр тохирч байгааг 1-ээс 5 хүртэл оноогоор тэмдэглэнэ. Зөв, буруу хариулт байхгүй. Удаан бодолгүй, өдөр тутмын байдлаараа хариулна уу.',
  traits: [
    { key: 'O', name: 'Шинэ зүйлд нээлттэй байдал', about: 'Шинэ санаа, арга барил, мэдлэгийг хэр сонирхож хүлээн авдгийг харуулна.' },
    { key: 'C', name: 'Зохион байгуулалт, хариуцлага', about: 'Ажлаа хэр төлөвлөгөөтэй, нягт нямбай, хугацаанд нь хийдгийг харуулна.' },
    { key: 'E', name: 'Нийтэч байдал', about: 'Хүмүүстэй харилцахад хэр идэвхтэй, олны дунд хэр чөлөөтэй байдгийг харуулна.' },
    { key: 'A', name: 'Эвсэг байдал', about: 'Бусдыг хэр ойлгож, хүндэтгэж, зөвшилцөж ажилладгийг харуулна.' },
    { key: 'N', name: 'Стресст мэдрэг байдал', about: 'Дарамт, саад бэрхшээлд сэтгэл санаа хэр амархан хөдөлдгийг харуулна. Оноо бага байх нь тайван, тогтвортойг илтгэнэ.' },
  ],
  // The owner's statements, word for word, in their own order: ten of each trait, five plain and then five reverse
  items: [
    ...q('O', false,
      'Би олон төрлийн шинэ санаа гаргаж, сэтгэх дуртай.',
      'Би аливаа зүйлийг хурдан ойлгож, шинэ мэдлэг амархан шингээдэг.',
      'Би ажлаа хийхдээ уламжлалт аргаас илүү шинэ шийдэл туршихыг илүүд үздэг.',
      'Надад төсөөлөн бодох чадвар сайтай, бүтээлч хандлага байдаг.',
      'Би олон салбарын мэдээлэл сонирхож, өргөн хүрээнд сэтгэдэг.'),
    ...q('O', true,
      'Би хийсвэр эсвэл онолын санааг ойлгоход төвөгшөөдөг.',
      'Надад шинэ арга барил, өөрчлөлтөөс илүү тогтсон дэг журам таалагддаг.',
      'Би нарийн төвөгтэй, шинийг шаардсан сэдвээр ярилцах сонирхолгүй.',
      'Миний төсөөлөн бодох чадвар тийм ч сайн биш.',
      'Би шинэ зүйл туршихаас илүү баталгаатай, хуучин аргаараа хийхийг зөв гэж үздэг.'),
    ...q('C', false,
      'Би аливаа ажилд үргэлж урьдчилан бэлтгэлтэй байдаг.',
      'Би жижиг деталууд болон нарийн ширийн зүйлсэд анхаарал хандуулдаг.',
      'Би эхлүүлсэн ажлаа хойшлуулалгүй, цаг хугацаанд нь дуусгадаг.',
      'Би ажлаа тодорхой төлөвлөгөө, дарааллын дагуу гүйцэтгэдэг.',
      'Би өөрийн ажил болон хариуцлагадаа өндөр шаардлага тавьдаг.'),
    ...q('C', true,
      'Би эд зүйлс, баримт бичгээ байсан газарт нь буцааж тавихаа мартдаг.',
      'Би ажлаа заримдаа дутуу орхих эсвэл яаран дуусгах гээд байдаг.',
      'Би үүрэг даалгавраа эцсийн хугацаа тултал хойшлуулах хандлагатай.',
      'Миний ажлын орчин, файлууд ихэвчлэн эмх замбараагүй байдаг.',
      'Би анхаарлаа удаан төвлөрүүлж чадахгүй, амархан сатаардаг.'),
    ...q('E', false,
      'Би шинэ хүмүүстэй хурдан танилцаж, яриа өдөөхдөө сайн.',
      'Олон хүний дунд байх, багаар хэлэлцүүлэг хийх нь надад эрч хүч өгдөг.',
      'Би хурал, уулзалтын үеэр үзэл бодлоо нээлттэй, итгэлтэй илэрхийлдэг.',
      'Би бусдын анхаарлын төвд байхдаа биеэ барьдаггүй.',
      'Би хамт олны дунд идэвхтэй, уур амьсгал сэргээдэг хүн.'),
    ...q('E', true,
      'Би олон хүний дунд ихэвчлэн чимээгүй байхыг илүүд үздэг.',
      'Би танихгүй хүмүүстэй түрүүлж яриа эхлүүлэхдээ эвгүйцдэг.',
      'Би бусдын анхаарлыг өөр дээрээ татах дургүй.',
      'Олон хүнтэй удаан харилцсаны дараа би амархан ядардаг.',
      'Би багаар ярилцахаас илүү ганцаараа чимээгүй ажиллахыг илүүд үздэг.'),
    ...q('A', false,
      'Би хамт ажиллагсдынхаа сэтгэл санаа, нөхцөл байдлыг ойлгож ханддаг.',
      'Хүмүүс тусламж хүсэхэд би цаг гаргаж дэмжих дуртай.',
      'Би бусадтай эелдэг, хүндэтгэлтэй харилцдаг.',
      'Санал зөрөлдсөн үед би харилцан буулт хийж, зөвшилцөхийг хичээдэг.',
      'Би хүмүүст итгэх хандлагатай бөгөөд тэдний сайн талыг олж хардаг.'),
    ...q('A', true,
      'Би бусдын асуудалд нэг их санаа зовдоггүй.',
      'Би бусдын алдааг шууд, хатуу шүүмжлэх гээд байдаг.',
      'Би хүмүүстэй санал зөрөлдөхөд өөрийнхөөрөө зүтгэх хандлагатай.',
      'Надад бусдын сэтгэл хөдлөлөөс илүү өөрийн ашиг сонирхол чухал.',
      'Би хүмүүстэй хүйтэн, зай барьж харилцах нь элбэг.'),
    ...q('N', false,
      'Ажлын ачаалал ихсэхэд би амархан стресстэж, сандардаг.',
      'Би жижиг зүйлсэд ч амархан санаа зовж, түгшдэг.',
      'Миний сэтгэл санаа өдрийн турш амархан өөрчлөгддөг.',
      'Шүүмжлэл сонссоны дараа би удаан хугацаанд сэтгэлээр унадаг.',
      'Гэнэтийн саад бэрхшээл гарахад би амархан бухимддаг.'),
    ...q('N', true,
      'Би ихэнх цагт тайван, сэтгэл амар байдаг.',
      'Би гэнэтийн дарамт, шахалттай үед биеэ барьж чаддаг.',
      'Би амархан бухимдаж, уурладаггүй.',
      'Би алдаа гаргасан ч хурдан тайвширч, шийдэл хайдаг.',
      'Миний сэтгэл санаа тогтвортой, тэнцвэртэй байдаг.'),
  ],
}

const g = (D: string, I: string, S: string, C: string) => ({ D, I, S, C })

const DISC: ChoiceTest = {
  id: 'disc', kind: 'choice', minutes: 8, name: 'DISC',
  title: 'Ажлын хэв маяг (DISC)',
  sub: 'Шийдвэр гаргах, хүмүүстэй харилцах, ажлаа гүйцэтгэх хэв маягийг харуулна.',
  how: 'Бүлэг бүрт дөрвөн өгүүлбэр байна. Тэдгээрээс танд хамгийн их тохирох нэгийг, хамгийн бага тохирох нэгийг сонгоно. Дөрвүүлээ сайн шинж тул зөв, буруу хариулт байхгүй.',
  traits: [
    { key: 'D', name: 'Шийдэмгий', about: 'Үр дүнд чиглэж, шийдвэрийг хурдан гаргаж, сорилтод дуртай.' },
    { key: 'I', name: 'Нөлөөлөгч', about: 'Нийтэч, өөдрөг бөгөөд хүмүүсийг урамшуулж нэгтгэдэг.' },
    { key: 'S', name: 'Тогтвортой', about: 'Тайван, тэвчээртэй, найдвартай бөгөөд эв нэгдлийг эрхэмлэдэг.' },
    { key: 'C', name: 'Нягт нямбай', about: 'Нарийвчлал, дүрэм журам, чанарыг чухалчилдаг.' },
  ],
  // The owner's statements, word for word; on the screen the four of a group stand in an order of their own for each person
  groups: [
    g('Шийдвэрийг хурдан гаргаж, шууд үйлдэлд ордог.', 'Хүмүүстэй амархан ойлголцож, эерэг уур амьсгал бүрдүүлдэг.', 'Тэвчээртэй, тайван бөгөөд бусдыг сайн сонсдог.', 'Аливаа ажлыг дүрэм журам, нарийн төлөвлөгөөний дагуу хийдэг.'),
    g('Өрсөлдөөнтэй, сорилттой орчинд илүү бүтээмжтэй ажилладаг.', 'Санаа бодлоо бусдад сонирхолтой байдлаар илэрхийлж, ятгаж чаддаг.', 'Тогтвортой, урьдчилан таамаглах боломжтой орчинд сайн ажилладаг.', 'Баримт, тоо мэдээлэлд тулгуурлан бодитой дүгнэлт гаргадаг.'),
    g('Зорилгодоо хүрэхийн тулд саад бэрхшээлийг зоригтой давдаг.', 'Шинэ хүмүүстэй танилцах, хамт олны дунд байх дуртай.', 'Хамт олондоо үнэнч, найдвартай туслагч байж чаддаг.', 'Жижиг деталууд болон алдаа мадгийг амархан анзаардаг.'),
    g('Санаа бодлоо тойруулахгүй, шулуун шударга хэлдэг.', 'Өөдрөг үзэлтэй бөгөөд багийн гишүүдэд урам зориг өгдөг.', 'Зөрчилдөөнөөс зайлсхийж, эв нэгдлийг эрхэмлэдэг.', 'Ажлын чанар, стандартыг хурдаас илүү чухалчилдаг.'),
    g('Багийн ажлыг удирдаж, хариуцлага үүрэхдээ итгэлтэй байдаг.', 'Уян хатан, нээлттэй бөгөөд шинэ санааг хурдан дэмждэг.', 'Эхлүүлсэн ажлаа тууштай, дуустал нь хийж гүйцэтгэдэг.', 'Эрсдэлийг урьдчилан тооцоолж, болгоомжтой ханддаг.'),
    g('Цаг хугацаа алдахгүйгээр хамгийн үр дүнтэй замыг сонгодог.', 'Харилцааны ур чадвараараа хүмүүсийг нэгтгэж чаддаг.', 'Бусдын сэтгэл санааг ойлгож, дэмжлэг үзүүлдэг.', 'Асуудлыг логик дараалалтайгаар задлан шинжилдэг.'),
    g('Бие даан шийдвэр гаргаж, өөрийнхөөрөө ажиллахыг илүүд үздэг.', 'Ажлын явцад хөгжилтэй, чөлөөтэй уур амьсгал байх нь чухал.', 'Өөрчлөлтөд яарахгүйгээр алхам алхмаар дасан зохицдог.', 'Тодорхой заавар, шалгуур үзүүлэлттэй байх нь ажлыг хялбарчилдаг.'),
    g('Өндөр зорилт тавьж, түүндээ хүрэхийн төлөө шаргуу зүтгэдэг.', 'Олон нийтийн өмнө ярих, танилцуулга хийхдээ сайн.', 'Хүлээцтэй бөгөөд гэнэтийн дарамттай үед тайван байдаг.', 'Бүх зүйлийг эмх цэгцтэй, системтэй байлгах дуртай.'),
    g('Асуудал гарахад шалтгаан хайхаас илүү шийдлийг шууд гаргадаг.', 'Хүмүүсийн итгэлийг хурдан олж, дотно харилцаа үүсгэдэг.', 'Тогтсон үүрэг хариуцлагаа найдвартай, жигд гүйцэтгэдэг.', 'Шийдвэр гаргахаасаа өмнө хангалттай мэдээлэл цуглуулдаг.'),
    g('Эрсдэлтэй алхам хийхээс айдаггүй, шийдэмгий байдаг.', 'Бүтээлч, шинэлэг санаагаар бусдыг хөгжөөж чаддаг.', 'Багийн гишүүдийн санал бодлыг хүндэтгэж, зохицож ажилладаг.', 'Хувийн сахилга бат сайтай, нарийвчлалд анхаардаг.'),
    g('Ажлын явцыг хянаж, эцсийн үр дүнг хариуцах дуртай.', 'Хамт ажиллагсдынхаа амжилтыг магтаж, урамшуулдаг.', 'Хүмүүстэй удаан хугацааны, итгэлцсэн харилцаа бий болгодог.', 'Шүүмжлэлт сэтгэлгээтэй бөгөөд сул талыг олж хардаг.'),
    g('Хүнд нөхцөл байдалд хурдан сэтгэж, гарц олдог.', 'Нээлттэй, яриасаг бөгөөд ямар ч орчинд амархан уусдаг.', 'Ажлын ачааллыг гомдоллохгүйгээр тайван даван туулдаг.', 'Өөрийн хийсэн ажлыг давхар шалгаж, баталгаажуулдаг.'),
    g('Бусдын нөлөөнд автахгүйгээр өөрийн байр сууриа хамгаалдаг.', 'Хүмүүсийг нэг зорилгын дор уриалан дуудах чадвартай.', 'Даруу төлөв бөгөөд бусдын төлөө санаа тавьдаг.', 'Бодит байдалд тулгуурлан, сэтгэл хөдлөлгүй шийдвэр гаргадаг.'),
    g('Том зургаар харж, гол үр дүнд төвлөрдөг.', 'Шинэ боломж, хамтын ажиллагааг эрэлхийлж явдаг.', 'Хүн бүртэй эелдэг, хүндэтгэлтэй харилцдаг.', 'Нарийн төвөгтэй мэдээллийг цэгцэлж, ойлгомжтой болгодог.'),
    g('Хурдтай хэмнэлтэй ажил надад эрч хүч өгдөг.', 'Бусдын анхаарлыг татаж, санаагаа ойлгуулахдаа сайн.', 'Тогтмол, жигд хэмнэлээр ажиллах нь хамгийн үр дүнтэй.', 'Ажлыг эхлүүлэхээсээ өмнө бүх нөхцөлийг нарийн судалдаг.'),
    g('Амжилтад хүрэхийн тулд өндөр шаардлага тавьдаг.', 'Хамтын ажиллагаа, багаар ярилцах нь шилдэг шийдэл авчирдаг.', 'Найдвартай байдал болон үнэнч хандлагыг нэгдүгээрт тавьдаг.', 'Алдаагүй, өндөр нарийвчлалтай гүйцэтгэлийг эрхэмлэдэг.'),
  ],
}

export const TESTS: Test[] = [BIG5, DISC]
export const testOf = (id: string) => TESTS.find(t => t.id === id)
/** How many things there are to answer: statements, or groups */
export const lengthOf = (t: Test) => (t.kind === 'scale' ? t.items.length : t.groups.length)

/**
 * The order the statements of a «scale» test are asked in: no two of a trait side by side, plain and reverse ones in
 * turn (in the list above ten of a trait stand in a row, which would give the trait away).
 */
export function askOrder(t: ScaleTest): number[] {
  const rows = new Map<string, number[]>()
  t.items.forEach((it, i) => rows.set(it.trait + it.reverse, [...(rows.get(it.trait + it.reverse) ?? []), i]))
  const out: number[] = []
  for (let n = 0; out.length < t.items.length; n++) {
    for (const reverse of [false, true]) for (const tr of t.traits) {
      const i = rows.get(tr.key + reverse)?.[n]
      if (i !== undefined) out.push(i)
    }
  }
  return out
}

/**
 * A group's traits in an order of the person's own, the same each time they look: were the four statements of every
 * group in one order, their place would give the trait away (the owner's note, 2026-12-04)
 */
export function shuffled(keys: string[], seed: string): string[] {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const rest = [...keys], out: string[] = []
  while (rest.length) {
    const n = rest.length
    out.push(rest.splice(h % n, 1)[0])
    h = Math.floor(h / n)
  }
  return out
}

/** Whether the answers are a whole set for the test: every statement marked 1 to 5; in every group one most, another least */
export function answered(t: Test, a: unknown): a is TestResult['answers'] {
  if (!Array.isArray(a) || a.length !== lengthOf(t)) return false
  if (t.kind === 'scale') return a.every(v => Number.isInteger(v) && v >= 1 && v <= 5)
  const keys = t.traits.map(x => x.key)
  return a.every(v => typeof v === 'string' && v.length === 2 && v[0] !== v[1] && keys.includes(v[0]) && keys.includes(v[1]))
}

export interface Score {
  trait: Trait
  /** As the test counts it: a «scale» trait's marks added up; a «choice» trait's times picked most less its times picked least */
  points: number
  /** The same from 0 (the least it can be) to 100 (the most) */
  pct: number
}

/** What the answers come to for each trait, in the traits' own order */
export function scoresOf(t: Test, answers: TestResult['answers']): Score[] {
  return t.traits.map(trait => {
    if (t.kind === 'scale') {
      const mine = t.items.flatMap((it, i) => (it.trait === trait.key ? [it.reverse ? 6 - (answers[i] as number) : (answers[i] as number)] : []))
      const points = mine.reduce((a, b) => a + b, 0)
      return { trait, points, pct: Math.round(((points - mine.length) / (mine.length * 4)) * 100) }
    }
    const points = (answers as string[]).reduce((n, a) => n + (a[0] === trait.key ? 1 : 0) - (a[1] === trait.key ? 1 : 0), 0)
    return { trait, points, pct: Math.round(((points + t.groups.length) / (t.groups.length * 2)) * 100) }
  })
}

/** A «scale» trait's points in a word: a third of the way each */
export const levelOf = (pct: number) => (pct < 34 ? 'Бага' : pct < 67 ? 'Дунд' : 'Өндөр')

/**
 * A «choice» test's styles that lead: the highest one, and the next when it is 55% or more (the owner's rule), as "D"
 * or "D/I". Equal ones stand in the traits' own order.
 */
export function profileOf(scores: Score[]): Trait[] {
  const [first, second] = [...scores].sort((a, b) => b.pct - a.pct)
  return second && second.pct >= 55 ? [first.trait, second.trait] : [first.trait]
}

/** One result for each person and test, found by who and which */
export const resultId = (who: Id, test: string) => `${who}.${test}`
const FIELDS = ['id', 'by', 'test', 'at', 'answers']
/** A result as its person may hand it in: of a test there is, whole, under its own id, and with nothing AI is to write */
export function handedIn(r: TestResult, id: Id): boolean {
  const t = testOf(r.test)
  return !!t && id === resultId(r.by, r.test) && typeof r.at === 'string' && answered(t, r.answers) && Object.keys(r).every(k => FIELDS.includes(k))
}

/** Whether the person sees what the ХХК's people got in the tests: whoever runs it, or sees all of its Хүний нөөц */
export function seesResults(s: Pick<State, 'people'>, who: Id, company: Id) {
  const a = accessOf(s, who, company)
  return a.admin || a.hr === 'all'
}
/**
 * Whether `who` sees the results of `other` (everyone sees their own): a result goes with its person, so it shows in
 * every ХХК they work in to whoever sees results there. Whoever set the system up shows to nobody else
 * (docs/decisions.md, 2026-11-16).
 */
export function readsResultsOf(s: Pick<State, 'people'>, who: Id, other: Id): boolean {
  const p = s.people.find(x => x.id === other)
  const sys = !!s.people.find(x => x.id === who)?.account?.sysadmin
  return !!p && (sys || !p.account?.sysadmin) && p.companies.some(c => seesResults(s, who, c))
}
