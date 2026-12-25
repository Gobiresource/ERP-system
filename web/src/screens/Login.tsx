// Нэвтрэх: whoever made a PIN in this browser signs in with it (the owner's wish, docs/decisions.md, 2026-12-25).
// Otherwise everyone signs in with their own phone number and password (the owner's wish, 2026-12-13);
// a login of the time before still signs in, ignoring case and spaces at its ends. Caps Lock and a Mongolian keyboard are
// pointed out, the usual reasons a right password fails. The field keeps the letters' keyboard on a phone, for those
// logins. With the example data (lib/demo.ts) its accounts are offered while they still have the example password.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Eye, EyeOff, Grip, Info, LoaderCircle, LogIn, TriangleAlert } from 'lucide-react'
import '../styles/screens/login.css'
import { useApp } from '../lib/store'
import { DEMO_PASSWORD, NO_ACCESS, isDemo, presetOf } from '../lib/access'
import { enter, login, waitLeft } from '../lib/auth'
import { DEMO } from '../lib/demo'
import { link, pinInRemote, type Known } from '../lib/sync'
import { useUi } from '../lib/ui'
import { short } from '../lib/format'
import { Wallpaper } from '../shell/Wallpaper'
import { Avatar } from '../ui/bits'
import { PinPad } from '../ui/PinPad'

const CYRILLIC = /[Ѐ-ӿ]/
/** What the figures' keys type with the Mongolian keyboard on: Cyrillic, and №, ₮ and the marks over the figures */
const MONGOLIAN_KEYS = /[Ѐ-ӿ№₮"%:,?]/
/** One of each kind of rights, to see what each one sees: Захирал, Хүний нөөц, Бичиг хэрэг, Салбарын захирал, Ажилтан */
const EXAMPLES = ['u1', 'u12', 'u16', 'u10', 'u14']

const DOWN = 'Сервертэй холбогдож чадсангүй. Интернэтээ шалгаад дахин оролдоно уу.'
const INACTIVE = 'Таны бүртгэл идэвхгүй байна. Удирдлагадаа хандана уу.'

export default function Login() {
  const [known, setKnown] = useState(link.known)
  const [why, setWhy] = useState<string | null>(null)
  if (known) return <PinIn known={known} onPassword={w => { setWhy(w ?? null); setKnown(null) }} />
  return <Password why={why} onPin={link.known ? () => setKnown(link.known) : undefined} />
}

/** The person whose PIN this browser takes, and the pad for it */
function PinIn({ known, onPassword }: { known: Known; onPassword: (why?: string) => void }) {
  const [at, setAt] = useState({ n: 0, error: '' }) // a new round, on an empty pad
  const [busy, setBusy] = useState(false)
  const typed = async (pin: string) => {
    setBusy(true)
    const r = await pinInRemote(pin)
    if (typeof r === 'object' && 'me' in r) return enter(r.me)
    setBusy(false)
    if (r === 'forgotten') return onPassword('PIN код хүчингүй болсон байна. Нууц үгээрээ нэвтэрнэ үү.')
    if (r === 'inactive') return onPassword(INACTIVE)
    setAt({ n: at.n + 1, error: r === 'down' ? DOWN : `PIN код буруу байна. ${r.left} оролдлого үлдлээ.` })
  }
  return (
    <div className="login">
      <Wallpaper />
      <main className="login__main">
        <div className="login__card login__card--mid glass glass--thick">
          <span className="login__face"><Avatar person={known} size="xl" /></span>
          <h1 className="login__title">{short(known)}</h1>
          <p className="login__sub">PIN кодоо оруулна уу.</p>
          <PinPad key={at.n} label="PIN код, 4 тоо" error={at.error} busy={busy} onDone={typed} />
          <button type="button" className="btn btn--plain login__other" onClick={() => onPassword()}>Нууц үгээр нэвтрэх</button>
        </div>
      </main>
    </div>
  )
}

function Password({ why, onPin }: { why: string | null; onPin?: () => void }) {
  const s = useApp()
  const { ended } = useUi()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(why)
  const [wait, setWait] = useState(waitLeft)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])
  useEffect(() => {
    if (!wait) return
    const t = setInterval(() => setWait(waitLeft()), 1000)
    return () => clearInterval(t)
  }, [wait > 0])

  const go = async (n: string, p: string) => {
    if (busy || waitLeft()) return
    if (!n.trim() || !p) {
      setError(!n.trim() ? (p ? 'Утасны дугаараа бичнэ үү.' : 'Утасны дугаар, нууц үгээ бичнэ үү.') : 'Нууц үгээ бичнэ үү.')
      return
    }
    setBusy(true)
    setError(null)
    const r = await login(n, p)
    if (r === 'ok') return
    setBusy(false)
    setPassword('')
    if (r === 'wait') setWait(waitLeft())
    else setError(r === 'inactive' ? INACTIVE : r === 'down' ? DOWN : 'Утасны дугаар эсвэл нууц үг буруу байна.')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    go(name, password)
  }
  const keys = (e: KeyboardEvent) => setCaps(e.getModifierState?.('CapsLock') ?? false)
  const examples = DEMO ? EXAMPLES.flatMap(id => s.people.filter(p => p.id === id && p.account?.active && isDemo(p.account))) : []

  return (
    <div className="login">
      <Wallpaper />
      <main className="login__main">
        <form className="login__card glass glass--thick" onSubmit={submit} noValidate aria-labelledby="login-t">
          <span className="login__icon" aria-hidden="true"><LogIn className="ico" /></span>
          <h1 className="login__title" id="login-t">Нэвтрэх</h1>
          <p className="login__sub">Утасны дугаар, нууц үгээ бичнэ үү.</p>
          {ended && !error && !wait && <p className="login__ended" role="status"><Info className="ico" />Та системээс гарсан байна. Дахин нэвтэрнэ үү.</p>}
          {(error || wait > 0) && (
            <p className="login__error" role="alert">
              <TriangleAlert className="ico" />
              {wait > 0 ? `Олон удаа буруу оруулсан тул ${wait} секундын дараа дахин оролдоно уу.` : error}
            </p>
          )}
          <div className="field">
            <label className="field__label" htmlFor="login-name">Утасны дугаар</label>
            <input ref={first} id="login-name" value={name} onChange={e => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false}
              aria-describedby={MONGOLIAN_KEYS.test(name) ? 'login-name-hint' : undefined} />
            {MONGOLIAN_KEYS.test(name) && <span className="field__hint login__warn" id="login-name-hint" role="alert">Гарын хэл монгол байна. Англи болгоод дахин бичнэ үү.</span>}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="login-pass">Нууц үг</label>
            <span className="login__pass">
              <input id="login-pass" type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} onKeyDown={keys} onKeyUp={keys}
                autoComplete="current-password" spellCheck={false} aria-describedby={caps || CYRILLIC.test(password) ? 'login-pass-hint' : undefined} />
              <button type="button" className="ibtn ibtn--sm" aria-label={show ? 'Нууц үгийг нуух' : 'Нууц үгийг харуулах'} aria-pressed={show} onClick={() => setShow(!show)}>
                {show ? <EyeOff className="ico" /> : <Eye className="ico" />}
              </button>
            </span>
            {(caps || CYRILLIC.test(password)) && (
              <span className="field__hint login__warn" id="login-pass-hint" role="alert">
                {caps ? 'Caps Lock асаалттай байна.' : 'Нууц үгэнд кирилл үсэг орсон байна. Гарын хэлээ шалгана уу.'}
              </span>
            )}
          </div>
          <button type="submit" className="btn btn--accent login__go" disabled={busy || wait > 0}>
            {busy ? <><LoaderCircle className="ico spin" />Шалгаж байна…</> : 'Нэвтрэх'}
          </button>
          {onPin && <button type="button" className="btn btn--plain login__other" onClick={onPin}><Grip className="ico" />PIN кодоор нэвтрэх</button>}
          <p className="login__note">Нууц үгээ мартсан бол удирдлагадаа хандана уу.</p>
        </form>

        {examples.length > 0 && (
          <section className="login__demo glass" aria-labelledby="login-demo-t">
            <h2 id="login-demo-t">Жишээ эрхүүд</h2>
            <p>Зөвхөн туршилтын хувилбарт харагдана. Бүгдийн нууц үг: <b>{DEMO_PASSWORD}</b></p>
            <ul>
              {examples.map(p => (
                <li key={p.id}>
                  <button type="button" className="login__who" disabled={busy || wait > 0} onClick={() => go(p.account!.login, DEMO_PASSWORD)}>
                    <Avatar person={p} size="md" />
                    <span><b>{short(p)}</b><small>{presetOf(p.account!.access[p.companies[0]] ?? NO_ACCESS)?.name ?? 'Тусгай эрх'}, «{p.account!.login}»</small></span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  )
}
