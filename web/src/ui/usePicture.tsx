// A button that puts in one picture: a photo of one's own (Тохиргоо, the first sign-in), a ХХК's logo
import { useRef, useState, type ChangeEvent } from 'react'
import type { Id } from '../lib/types'
import { cid } from '../lib/draft'
import { putFile } from '../lib/files'

/**
 * `pick` opens the file window. The picture is made ready by `make` (ui/avatars.ts), kept as a file everyone who sees it
 * may open (lib/files.ts), and its id goes to `keep`; until then it is `busy`. `input` stands beside the button; `error`
 * is said under it.
 */
export function usePicture(make: (file: Blob) => Promise<Blob | null>, keep: (id: Id) => void) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const change = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = '' // the same picture can be chosen again
    if (!f) return
    setError('')
    setBusy(true)
    try {
      const blob = await make(f)
      if (!blob) return setError('Энэ зургийг уншиж чадсангүй. JPG эсвэл PNG зураг сонгоно уу.')
      const id = cid()
      await putFile(id, blob)
      keep(id)
    } catch {
      setError('Зургийг хадгалж чадсангүй. Дахин оролдоно уу.')
    } finally {
      setBusy(false)
    }
  }
  return { pick: () => { if (!busy) input.current?.click() }, busy, error, input: <input ref={input} type="file" accept="image/*" hidden onChange={change} /> }
}
