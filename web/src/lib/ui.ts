// Screen state that is not saved: which window is open, the island message, the focus timer.
import { useSyncExternalStore } from 'react'
import type { BoardFile, HrRequestKind, Id, Task, CalEvent } from './types'
import { actions, getState, takeSaved } from './store'
import { go } from './router'
import { seed } from './seed'
import { link, signOutRemote, tell, type In } from './sync'

export type Dialog =
  | { kind: 'task'; id: Id }
  | { kind: 'event'; id: Id }
  | { kind: 'person'; id: Id }
  | { kind: 'newTask'; defaults?: Partial<Task> }
  | { kind: 'editTask'; id: Id }
  | { kind: 'newEvent'; defaults?: Partial<CalEvent> }
  | { kind: 'editEvent'; id: Id }
  | { kind: 'newProject' }
  | { kind: 'projectTeam'; id: Id }
  | { kind: 'milestone'; project: Id; id?: Id }
  | { kind: 'invite'; employee?: Id }
  | { kind: 'dept'; id?: Id; company?: Id }
  | { kind: 'position'; id?: Id; dept?: Id }
  | { kind: 'shortcuts' }
  | { kind: 'ownData' }
  | { kind: 'doc'; id: Id }
  | { kind: 'docAdd'; company?: Id }
  | { kind: 'docEdit'; id: Id }
  | { kind: 'company'; id?: Id }
  | { kind: 'docRequest' }
  | { kind: 'request'; id: Id; office?: boolean }
  | { kind: 'newRequest' }
  | { kind: 'hrRequestForm'; type: HrRequestKind; id?: Id }
  | { kind: 'hrRequest'; id: Id }
  | { kind: 'newChat' }
  | { kind: 'chatGroup'; id: Id }
  | { kind: 'file'; file: BoardFile; pdf?: string }
  | { kind: 'readers'; id: Id }
  | { kind: 'newContract' }
  | { kind: 'contractReason'; id: Id; step: 'return' | 'cancel' }
  | { kind: 'contractRegister'; id: Id }
  | { kind: 'contractAsk'; id: Id }
  | { kind: 'contractPdf'; id: Id }
  | { kind: 'processRoles'; company: Id }
  | { kind: 'reportReturn'; id: Id }
  | { kind: 'reportPdf'; id: Id }
  | { kind: 'kpiRules'; company: Id }
  | { kind: 'scanSplit'; id: Id; ai: boolean }
  | { kind: 'password'; id: Id }
  | { kind: 'signinLink'; id: Id; url: string }
  /** `company`: they left that ХХК (Хүний нөөц), and perhaps not the others */
  | { kind: 'removeUser'; id: Id; company?: Id }
  | { kind: 'lessonForm'; id?: Id }
  | { kind: 'welcome' }
  | null

export interface Note {
  id: number
  kind: 'ok' | 'info' | 'warn'
  text: string
  undo?: () => void
}

export interface Focus {
  status: 'idle' | 'running' | 'paused'
  total: number // seconds
  endsAt: number // ms, while running
  left: number // seconds, while paused
  task?: Id
}

export interface Ui {
  dialog: Dialog
  finder: boolean
  note: Note | null
  islandOpen: boolean
  focus: Focus
  /** Demo only: the person the contract and request pages act as, to try every step of a process (null: me) */
  actAs: Id | null
  /** Who is signed in; null shows the sign-in page */
  session: Id | null
  /** Who has just signed in with a password or a link, while a PIN and a picture are offered (screens/Arrive.tsx) */
  arriving: In | null
  /** The guided tour that is running (lib/tours.ts), the step it is at, and the page to go back to when it ends */
  tour: { id: string; at: number; from: string } | null
  /** The server ended the sign-in (it ran out, the password changed, the account was stopped): the sign-in page says so */
  ended?: boolean
}

// Without a server: signed in for 14 days in this browser, or until Гарах. With one, its cookie does the same (signIn).
const SESSION = 'erp:session'
const KEEP = 14 * 864e5
function readSession(): Id | null {
  try {
    const v = JSON.parse(localStorage.getItem(SESSION) ?? 'null')
    const p = v && getState().people.find(x => x.id === v.user)
    if (!p?.account?.active || !(v.until > Date.now())) return null
    if (getState().me !== p.id) actions.setMe(p.id)
    return p.id
  } catch {
    return null
  }
}

let ui: Ui = { dialog: null, finder: false, note: null, islandOpen: false, focus: { status: 'idle', total: 0, endsAt: 0, left: 0 }, actAs: null, session: readSession(), arriving: null, tour: null }
const subs = new Set<() => void>()
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
const set = (patch: Partial<Ui>) => {
  ui = { ...ui, ...patch }
  subs.forEach(f => f())
}

export const useUi = () => useSyncExternalStore(subscribe, () => ui)
export const getUi = () => ui

export const open = (dialog: Dialog) => set({ dialog })
export const close = () => set({ dialog: null })
/** Closes the window if it is still `kind`: one opened while this one slid away stays open */
export const closeOnly = (kind: NonNullable<Dialog>['kind']) => ui.dialog?.kind === kind && close()
export const setFinder = (finder: boolean) => set({ finder })
export const setIslandOpen = (islandOpen: boolean) => set({ islandOpen })
export const setActAs = (actAs: Id | null) => set({ actAs })

/** Starts a guided tour from where the person is; it comes back here when it ends. A message still showing goes: it would lie over the tour. */
export function startTour(id: string) {
  clearNote()
  set({ tour: { id, at: 0, from: location.hash.slice(1) } })
}
export const setTourStep = (at: number) => ui.tour && set({ tour: { ...ui.tour, at } })
/** Ends the tour: the windows it opened close, and the person is back where they started it */
export function endTour() {
  const t = ui.tour
  if (!t) return
  set({ tour: null, dialog: null, finder: false })
  if (location.hash.slice(1) !== t.from) location.hash = t.from
}

/**
 * With a server (lib/sync.ts): whoever its cookie signed in when the page opened, their data already here, or nobody.
 * Not a new sign-in, so nothing is noted and nobody welcomed.
 */
export function resume(user: Id | null) {
  const p = getState().people.find(x => x.id === user)
  if (p) actions.setMe(p.id)
  set({ session: p ? p.id : null })
}

export const setArriving = (arriving: In) => set({ session: null, arriving })

/** With a server (lib/sync.ts) its cookie keeps the person signed in; without one, this browser does */
export function signIn(user: Id) {
  if (!link.on) try { localStorage.setItem(SESSION, JSON.stringify({ user, until: Date.now() + KEEP })) } catch { /* private window: signed in until the tab closes */ }
  set({ session: user, arriving: null, ended: false })
}
/**
 * Ends a running focus timer (its minutes count for the person), drops the message and its undo, and opens Нүүр for
 * whoever signs in next
 */
export function signOut() {
  focus.end()
  try { localStorage.removeItem(SESSION) } catch { /* nothing kept */ }
  set({ session: null, arriving: null, dialog: null, actAs: null, finder: false, note: null, tour: null })
  // After the session is gone from the screen: the shared data leaves this browser with it
  signOutRemote()
  go('home')
}

// What the server tells the person through lib/sync.ts
// Each reason is a whole message of the server's own (server/rules.ts, server/data.ts): nothing is joined to it here
tell.refused = why => toast(why, { kind: 'warn' })
tell.lost = () => {
  signOut()
  set({ ended: true })
}

// Another tab saved or signed out. This tab takes in the data, and signs out too when the other tab signed out or its
// change left this person out of the data or unable to sign in (demo data put back, made inactive).
addEventListener('storage', e => {
  takeSaved(e)
  if (ui.session && (e.key === SESSION ? !e.newValue : !getState().people.find(p => p.id === ui.session)?.account?.active)) signOut()
})

/** Puts back the demo data. Someone who is not in it (added later) is signed out. */
export function resetDemo() {
  // Someone added later is not in it: it would leave them out, signed out and with no way back, so it is not done
  if (!seed().people.some(p => p.id === ui.session)) return toast('Таны бүртгэл жишээ өгөгдөлд байхгүй тул сэргээх боломжгүй.', { kind: 'warn' })
  toast('Жишээ өгөгдөл сэргээгдлээ.', { undo: actions.reset() })
}

let noteId = 0
let noteTimer = 0
/**
 * Shows a short message in the island. With undo, it stays 10 s (our rule), and as long as a mouse points at its Буцаах
 * or focus is on it. A tap leaves :hover behind on touch screens, so there it does not count. `stay`: another time, in ms.
 */
export function toast(text: string, opts: { kind?: Note['kind']; undo?: () => void; stay?: number } = {}) {
  clearTimeout(noteTimer)
  set({ note: { id: ++noteId, kind: opts.kind ?? 'ok', text, undo: opts.undo } })
  const hide = () => {
    if (document.querySelector(matchMedia('(hover: hover)').matches ? '.island:hover, .island:focus-within' : '.island:focus-within')) noteTimer = window.setTimeout(hide, 1000)
    else set({ note: null })
  }
  noteTimer = window.setTimeout(hide, opts.stay ?? (opts.undo ? 10000 : 3200))
}
export const clearNote = () => {
  clearTimeout(noteTimer)
  set({ note: null })
}

/** Seconds left on the focus timer */
export const focusLeft = (f: Focus) => (f.status === 'running' ? Math.max(0, Math.round((f.endsAt - Date.now()) / 1000)) : f.status === 'paused' ? f.left : 0)

export const focus = {
  start(minutes: number, task?: Id) {
    set({ focus: { status: 'running', total: minutes * 60, endsAt: Date.now() + minutes * 6e4, left: 0, task } })
    toast('Төвлөрөл эхэллээ. Мэдэгдлүүдийг түр хүлээлгэнэ.', { kind: 'info' })
  },
  pause() {
    if (ui.focus.status === 'running') set({ focus: { ...ui.focus, status: 'paused', left: focusLeft(ui.focus) } })
  },
  resume() {
    if (ui.focus.status === 'paused') set({ focus: { ...ui.focus, status: 'running', endsAt: Date.now() + ui.focus.left * 1000 } })
  },
  addFive() {
    const f = ui.focus
    if (f.status === 'running') set({ focus: { ...f, total: f.total + 300, endsAt: f.endsAt + 3e5 } })
    if (f.status === 'paused') set({ focus: { ...f, total: f.total + 300, left: f.left + 300 } })
  },
  /** Stops the timer and records the minutes actually spent */
  end() {
    const f = ui.focus
    if (f.status === 'idle') return
    const spent = Math.round((f.total - focusLeft(f)) / 60)
    if (spent > 0) actions.logFocus(spent)
    set({ focus: { status: 'idle', total: 0, endsAt: 0, left: 0 }, islandOpen: false })
    return spent
  },
}

/** The island checks this every second while the timer runs */
export function tickFocus() {
  const f = ui.focus
  if (f.status === 'running' && f.endsAt <= Date.now()) {
    const minutes = Math.round(f.total / 60)
    focus.end()
    if (getState().settings.notify.focusEnd) toast(`Төвлөрөл дууслаа. ${minutes} минут ажиллалаа.`, { kind: 'info' })
  }
}
