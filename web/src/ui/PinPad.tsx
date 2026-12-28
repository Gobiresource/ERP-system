// Four figures of a PIN (screens/Login.tsx, screens/Arrive.tsx), on a pad of their own: no keyboard comes up on a phone.
// A real keyboard types them into the field behind the dots, which screen readers read too. The page empties it by
// giving it another `key`.
import { useEffect, useRef, useState } from 'react'
import { Delete } from 'lucide-react'

export function PinPad({ label, error, busy, onDone }: {
  label: string
  /** Why the last four were not taken */
  error?: string
  busy?: boolean
  /** All four are in */
  onDone: (pin: string) => void
}) {
  const [pin, setPin] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  useEffect(() => {
    if (pin.length < 4) return
    const t = setTimeout(() => onDone(pin), 120) // the last dot is seen to fill
    return () => clearTimeout(t)
  }, [pin])
  const put = (typed: string) => pin.length < 4 && setPin(typed.replace(/\D/g, '').slice(0, 4))
  const key = (k: string) => <button key={k} type="button" tabIndex={-1} className="pin__key" onClick={() => put(pin + k)}>{k}</button>
  return (
    <div className={`pin${busy ? ' is-busy' : ''}`}>
      <div className={`pin__dots${error ? ' pin__dots--wrong' : ''}`}>
        {/* one-time-code: the browser does not offer to keep it as the password */}
        <input ref={field} id="pin" type="password" inputMode="none" autoComplete="one-time-code" value={pin} onChange={e => put(e.target.value)}
          aria-label={label} aria-invalid={error ? true : undefined} aria-describedby={error ? 'pin-error' : undefined} />
        {[0, 1, 2, 3].map(i => <i key={i} className={i < pin.length ? 'is-on' : i === pin.length ? 'is-next' : undefined} aria-hidden="true" />)}
      </div>
      {error && <p className="pin__error" id="pin-error" role="alert">{error}</p>}
      {/* A press leaves the focus in the field, so the keyboard goes on working */}
      <div className="pin__pad" onMouseDown={e => e.preventDefault()}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(key)}
        <span />
        {key('0')}
        <button type="button" tabIndex={-1} className="pin__key pin__key--del" aria-label="Арилгах" onClick={() => put(pin.slice(0, -1))}><Delete className="ico" /></button>
      </div>
    </div>
  )
}
