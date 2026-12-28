// Signing in. Five wrong tries in a row make the next one wait 30 seconds, then twice as long each time, so a password
// cannot be guessed quickly. With a server behind the app (lib/sync.ts) it checks the password and keeps the count for
// each login; without one, this browser does both. In a browser whose person made a PIN (docs/decisions.md, 2026-12-25)
// the server takes that instead (lib/sync.ts, pinInRemote).
import type { Id } from './types'
import { actions, getState } from './store'
import { hashOf, loginKey } from './access'
import { link, signInRemote, type In } from './sync'
import { open, setArriving, signIn } from './ui'

const TRIES = 'erp:tries'
const FREE = 5

function tries(): { n: number; until: number } {
  try {
    return JSON.parse(localStorage.getItem(TRIES) ?? 'null') ?? { n: 0, until: 0 }
  } catch {
    return { n: 0, until: 0 }
  }
}
const keepTries = (t: { n: number; until: number }) => {
  try { localStorage.setItem(TRIES, JSON.stringify(t)) } catch { /* private window: counted until the tab closes */ }
}

/** Seconds to wait before trying again */
export const waitLeft = () => Math.max(0, Math.ceil((tries().until - Date.now()) / 1000))

/** Signs the person in, or says why not: a wrong login or password look the same, so neither gives the other away */
export async function login(name: string, password: string): Promise<'ok' | 'wrong' | 'inactive' | 'wait' | 'down'> {
  if (waitLeft()) return 'wait'
  if (link.on) {
    // The server checks the password and counts the wrong tries for the login, wherever they come from
    const r = await signInRemote(loginKey(name), password)
    if (typeof r === 'string') return r
    if ('wait' in r) {
      keepTries({ n: FREE, until: Date.now() + r.wait * 1000 })
      return 'wait'
    }
    arrive(r)
    return 'ok'
  }
  const p = getState().people.find(x => x.account?.login === loginKey(name))
  // Hash even when there is no such login, so the answer takes as long either way
  const hash = await hashOf(password, p?.account?.salt ?? 'AAAAAAAAAAAAAAAAAAAAAA==')
  if (!p?.account || hash !== p.account.hash) {
    const t = tries()
    const n = t.n + 1
    keepTries({ n, until: n >= FREE ? Date.now() + 30_000 * 2 ** (n - FREE) : 0 })
    return n >= FREE ? 'wait' : 'wrong'
  }
  if (!p.account.active) return 'inactive'
  keepTries({ n: 0, until: 0 })
  enter(p.id)
  return 'ok'
}

/**
 * Signed in with the password or a link, where a server keeps both: a PIN for this device and a picture of their own are
 * offered before the app opens (screens/Arrive.tsx), which then calls enter
 */
export function arrive(who: In) {
  actions.setMe(who.me)
  setArriving(who)
}

/**
 * The person is in. Whoever comes in for the first time is welcomed, and from there shown round (the user's request,
 * docs/decisions.md, 2026-11-14). Also for whoever has just set the system up (screens/Setup.tsx): at once, so the
 * sign-in page is never seen in between.
 */
export function enter(id: Id) {
  const p = getState().people.find(x => x.id === id)
  if (!p) return
  actions.setMe(id)
  const first = actions.signedIn(id)
  signIn(id)
  if (first) open({ kind: 'welcome' })
}
