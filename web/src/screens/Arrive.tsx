// Signed in with the password or a link (lib/auth.ts, arrive): before the app opens, a PIN for this device, which signs in
// here from then on, and a picture of their own (the owner's wish, docs/decisions.md, 2026-12-25). Either can be passed
// over; both are in Тохиргоо too.
import { useState } from 'react'
import { Camera, Grip, TriangleAlert } from 'lucide-react'
import '../styles/screens/login.css'
import { pinOk } from '../lib/access'
import { enter } from '../lib/auth'
import { actions, scoped, useApp } from '../lib/store'
import { setPinRemote } from '../lib/sync'
import { Wallpaper } from '../shell/Wallpaper'
import { Avatar } from '../ui/bits'
import { photoFrom, photoOf } from '../ui/avatars'
import { PinPad } from '../ui/PinPad'
import { usePicture } from '../ui/usePicture'

export default function Arrive({ proof }: { proof: string }) {
  const { me } = scoped(useApp())
  // Whether the picture is asked for is settled once: putting one in must not close the page
  const [photo] = useState(() => !photoOf(me))
  const [step, setStep] = useState<'pin' | 'photo'>('pin')
  const on = () => (photo && step === 'pin' ? setStep('photo') : enter(me.id))
  return (
    <div className="login">
      <Wallpaper />
      <main className="login__main">
        <div className="login__card login__card--mid glass glass--thick" key={step}>
          {step === 'pin' ? <NewPin proof={proof} onDone={on} /> : <Photo onDone={on} />}
        </div>
      </main>
    </div>
  )
}

function NewPin({ proof, onDone }: { proof: string; onDone: () => void }) {
  // The four figures made first, while they are typed once more; `n` counts the rounds, each on an empty pad
  const [at, setAt] = useState({ n: 0, first: '', error: '' })
  const [busy, setBusy] = useState(false)
  const next = (first: string, error = '') => setAt({ n: at.n + 1, first, error })
  const typed = async (pin: string) => {
    if (!at.first) return pinOk(pin) ? next(pin) : next('', 'Амархан таагдах код байна. Өөр 4 тоо сонгоно уу.')
    if (pin !== at.first) return next('', 'PIN код таарахгүй байна. Дахин оруулна уу.')
    setBusy(true)
    const bad = await setPinRemote(pin, proof)
    if (!bad) return onDone()
    setBusy(false)
    next('', bad.error)
  }
  return (
    <>
      <span className="login__icon" aria-hidden="true"><Grip className="ico" /></span>
      <h1 className="login__title">{at.first ? 'PIN кодоо давтах' : 'PIN код үүсгэх'}</h1>
      <p className="login__sub">Энэ төхөөрөмж дээр нууц үгийн оронд 4 оронтой кодоор нэвтэрнэ.</p>
      <PinPad key={at.n} label={at.first ? 'PIN кодоо давтах' : 'Шинэ PIN код, 4 тоо'} error={at.error} busy={busy} onDone={typed} />
      <button type="button" className="btn btn--plain login__other" onClick={onDone}>Одоо биш</button>
    </>
  )
}

function Photo({ onDone }: { onDone: () => void }) {
  const { me } = scoped(useApp())
  const has = !!photoOf(me)
  const own = usePicture(photoFrom, id => actions.setProfile({ avatar: `photo:${id}` }))
  return (
    <>
      <span className="login__face login__face--big"><Avatar person={me} size="xl" /><span className="login__cam" aria-hidden="true"><Camera className="ico" /></span></span>
      <h1 className="login__title">Профайл зураг</h1>
      {own.error && <p className="login__error" role="alert"><TriangleAlert className="ico" />{own.error}</p>}
      <button type="button" className="btn btn--accent login__go" onClick={has ? onDone : own.pick}>{has ? 'Үргэлжлүүлэх' : own.busy ? 'Уншиж байна…' : 'Зураг оруулах'}</button>
      <button type="button" className="btn btn--plain login__other" onClick={has ? own.pick : onDone}>{has ? 'Өөр зураг' : 'Дараа нь'}</button>
      {own.input}
    </>
  )
}
