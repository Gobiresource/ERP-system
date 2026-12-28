// Everything a person has in the ХХК they work in, in one place: nobody opens one ХХК after another to see their work
// (the owner's wish, docs/decisions.md, 2026-12-25). A list may be narrowed to one of them, on its own page only.
// The server reads this too, so it must load on Node as it is.
import type { Id, State } from './types.ts'

/** The ХХК a view shows: every one the person works in, their main one first, or those it was narrowed to (within) */
export const here = (s: State): Id[] => s.only ?? s.people.find(p => p.id === s.me)?.companies ?? []
/** Those ХХК themselves, in the same order */
export const companiesOf = (s: State, ids = here(s)) => ids.flatMap(id => s.companies.find(c => c.id === id) ?? [])

const narrowed = new WeakMap<State, Map<string, State>>()
/** The state as the person would see it working in this ХХК alone, or in these; '' is every ХХК of theirs. The same object each time, as the views made of a state are kept by it. */
export function within(s: State, company: Id | Id[]): State {
  if (!company) return s
  const only = [company].flat()
  const kept = narrowed.get(s) ?? new Map<string, State>()
  narrowed.set(s, kept)
  const v = kept.get(only.join()) ?? { ...s, company: only.includes(s.company) ? s.company : only[0] ?? s.company, only }
  kept.set(only.join(), v)
  return v
}

/** The ХХК's name for a line of text, only for someone who works in more than one: others need not be told whose a thing is */
export const coName = (s: State, id?: Id): string | undefined => (here(s).length > 1 ? s.companies.find(c => c.id === id)?.name : undefined)
/** The ХХК a person works in, those of the viewer's own, for a line under the name; likewise */
export function coNames(s: State, p: { companies: Id[] }): string | undefined {
  const mine = here(s)
  const shared = s.companies.filter(c => mine.includes(c.id) && p.companies.includes(c.id))
  return mine.length < 2 ? undefined : shared.length === mine.length && mine.length > 2 ? 'Бүх компани' : shared.map(c => c.name).join(', ')
}

/**
 * Where something for these people can go: `fits` are the viewer's ХХК in which every one of them works, `company` the one
 * asked for if it is among them, else the first. A record is seen only by people of its own ХХК.
 */
export function placeFor(s: State, people: Id[], wanted: Id) {
  const fits = here(s).filter(c => people.every(id => s.people.find(p => p.id === id)?.companies.includes(c)))
  return { fits, company: fits.includes(wanted) ? wanted : fits[0] ?? wanted }
}

/** `State.company` is the person's main ХХК, the first they belong to */
export function atHome(s: State): State {
  const main = s.people.find(p => p.id === s.me)?.companies[0] ?? s.company
  return main === s.company ? s : { ...s, company: main }
}
