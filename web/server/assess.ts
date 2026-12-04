// What AI makes of a test's points (Сургалт → Тест; the owner's request, docs/decisions.md, 2026-12-04). The points are
// counted by our own code (src/lib/tests.ts), the same way every time; AI only puts them into words for the person.
// It is sent the test's name and the points, never whose they are, by the routes that keep nothing, as the scan reader
// (scan.ts). What it writes is kept in the result by the server itself, so nobody writes their own reading.
import { one, type Db, type Row } from './db.ts'
import { push } from './data.ts'
import { see, type Ctx } from './rules.ts'
import { ask, whyNot, type ScanEnv } from './scan.ts'
import { levelOf, profileOf, scoresOf, testOf, type Test } from '../src/lib/tests.ts'
import type { TestResult } from '../src/lib/types.ts'

export interface AssessEnv extends ScanEnv {
  /** Comma separated; the first is asked, the next ones only when it fails */
  OPENROUTER_TEXT_MODELS?: string
}

/**
 * Both wrote plain, kind Mongolian on made-up points, by routes that keep nothing: about twelve seconds and a cent a
 * reading. The cheaper ones tried slipped (points mentioned, a calm person told they tire) (docs/decisions.md, 2026-12-04).
 */
export const TEXT_MODELS = ['google/gemini-4-hydrogen', 'anthropic/claude-sonnet-5.5']

const lines = (description: string) => ({ type: 'array', items: { type: 'string' }, description })
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'strong', 'watch', 'tips'],
  properties: {
    summary: { type: 'string', description: 'Two or three sentences on what stands out most' },
    strong: lines('Three strengths at work that follow from the points'),
    watch: lines('Two or three things that may get in the way, each said gently'),
    tips: lines('Two or three small, practical things to try at work'),
  },
}

const PROMPT = `You put the result of a workplace self-assessment into words for the employee who took it. Answer in Mongolian, in Cyrillic, in the JSON shape asked.

The points were counted by our own software and are final. Do not recount them, and do not write any number or percent.
Write to the person as «та», plainly and kindly: short sentences, everyday Mongolian words, no English words, no letters for the traits, no terms of psychology.
This describes tendencies at work. It is not a diagnosis and not a judgement of the person: write «… хандлагатай», «… байж болно», never that they are good or bad at their job, never anything medical.
No trait is good or bad in itself: a low one has its strengths, a high one has its costs. Speak only of what the points show.
- summary: two or three sentences on what stands out most.
- strong: three strengths at work that follow from the points.
- watch: two or three things that may get in the way, each said gently.
- tips: two or three small, practical things to try at work.
Every item is one whole sentence of its own, under 200 characters, without a number or a dash before it.`

/** The points as AI is told them: each trait by its name on the screen, with what it measures in English beside it */
const ENGLISH: Record<string, string> = {
  'big5.O': 'openness to experience', 'big5.C': 'conscientiousness', 'big5.E': 'extraversion', 'big5.A': 'agreeableness', 'big5.N': 'neuroticism: low is calm and steady',
  'disc.D': 'dominance', 'disc.I': 'influence', 'disc.S': 'steadiness', 'disc.C': 'conscientiousness, compliance',
}
export function pointsText(t: Test, answers: TestResult['answers']): string {
  const scores = scoresOf(t, answers)
  const en = (key: string) => ENGLISH[`${t.id}.${key}`]
  if (t.kind === 'scale') {
    return [
      'Test: the Big Five personality traits, fifty statements marked from 1 to 5. Each trait has from 10 points (least) to 50 (most).',
      ...scores.map(s => `- ${s.trait.name} (${en(s.trait.key)}): ${s.points} of 50, ${levelOf(s.pct).toLowerCase()}`),
    ].join('\n')
  }
  return [
    'Test: DISC work styles, sixteen groups of four statements; in each the person picked the one most like them and the one least. Each style has from 0% to 100%.',
    ...scores.map(s => `- ${s.trait.name} (${en(s.trait.key)}): ${s.pct}%`),
    `Leading: ${profileOf(scores).map(x => x.name).join(', then ')}.`,
  ].join('\n')
}

/** Keeps what fits the shape, so that a model's slip cannot put nonsense, or a page of it, into a result */
export function tidyReading(raw: Record<string, unknown>) {
  const line = (v: unknown, most = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').replace(/^[-•\d.)\s]+/, '').trim().slice(0, most) : '')
  const list = (v: unknown) => (Array.isArray(v) ? v.map(x => line(x)).filter(Boolean).slice(0, 4) : [])
  return { summary: line(raw.summary, 800), strong: list(raw.strong), watch: list(raw.watch), tips: list(raw.tips) }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })

/**
 * POST /api/assess { id }: AI's reading of a test result, asked for by whoever may see the result, once: a result that
 * has one is not read again. The reading comes to the browsers with the result, in the next round (data.ts).
 */
export async function handleAssess(env: AssessEnv, db: Db, x: Ctx, id: unknown): Promise<Response> {
  const row = typeof id === 'string' ? await one<Row>(db, `SELECT c, id, co, k, pos, data, seq FROM rows WHERE c = 'testResults' AND id = ?`, id) : undefined
  // One answer for a result that is not there and for one that is not theirs: nobody learns who has taken what
  const data = row && see(x, 'testResults', row)
  if (!data) return json({ error: 'Тестийн үр дүн олдсонгүй.' }, 404)
  const r = JSON.parse(data) as TestResult
  const t = testOf(r.test)
  if (r.ai || !t) return json({ ok: true })
  if (!env.OPENROUTER_API_KEY) return json({ error: 'AI түлхүүр тохируулаагүй байна.' }, 503)
  const models = (env.OPENROUTER_TEXT_MODELS || TEXT_MODELS.join(',')).split(',').map(m => m.trim()).filter(Boolean)
  let ai: TestResult['ai']
  try {
    const a = await ask(env.OPENROUTER_API_KEY, models, PROMPT, [{ type: 'text', text: pointsText(t, r.answers) }], 'test_reading', SCHEMA, 4000)
    const reading = tidyReading(a.raw)
    if (!reading.summary && !reading.strong.length) throw new Error('AI хариу өгсөнгүй.')
    ai = { ...reading, model: a.model, at: new Date().toISOString() }
  } catch (e) {
    return json({ error: whyNot(e) }, 502)
  }
  // By the server itself, past the rules: nobody else writes into a result (rules.ts). A result cleared meanwhile takes nothing.
  const refused = await push(db, null, [{ c: 'testResults', id: r.id, ops: [[['ai'], ai]] }])
  return refused.length ? json({ error: 'AI-ийн тайлбарыг хадгалж чадсангүй. Дахин оролдоно уу.' }, 409) : json({ ok: true })
}
