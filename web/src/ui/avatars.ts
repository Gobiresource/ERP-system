// Emoji avatars: Microsoft Fluent Emoji in the 3D style (MIT, see src/assets/avatars/LICENSE).
// They look close to Apple's emoji and can be used on every device; Apple's own images may not.
import type { Person } from '../lib/types'

const files = import.meta.glob<string>('../assets/avatars/*.webp', { eager: true, query: '?url', import: 'default' })

export const AVATARS: [key: string, label: string][] = [
  ['grinning-face', 'Инээсэн царай'], ['smiling-face-with-smiling-eyes', 'Баяртай царай'], ['smiling-face-with-sunglasses', 'Нарны шилтэй'],
  ['nerd-face', 'Нүдний шилтэй'], ['star-struck', 'Од нүдтэй'], ['partying-face', 'Баярын малгайтай'], ['cowboy-hat-face', 'Малгайтай'],
  ['winking-face', 'Нүд ирмэсэн'], ['hugging-face', 'Тэврэх'], ['thinking-face', 'Бодлогошронгуй'], ['face-with-monocle', 'Монокльтой'],
  ['smiling-face-with-halo', 'Гэрэлт хүрээтэй'],
  ['horse-face', 'Морь'], ['two-hump-camel', 'Тэмээ'], ['cow-face', 'Үхэр'], ['ewe', 'Хонь'], ['goat', 'Ямаа'], ['wolf', 'Чоно'],
  ['eagle', 'Бүргэд'], ['fox', 'Үнэг'], ['panda', 'Панда'], ['bear', 'Баавгай'], ['tiger-face', 'Бар'], ['lion', 'Арслан'],
  ['owl', 'Шар шувуу'], ['rabbit-face', 'Туулай'], ['cat-face', 'Муур'], ['dog-face', 'Нохой'],
]

export const avatarUrl = (key: string) => files[`../assets/avatars/${key}.webp`]

/** Side of a profile photo as kept: sharp in the largest avatar (96 px) on a screen of twice the pixels */
const PHOTO = 256
type Part = { x: number; y: number; w: number; h: number }

/** A part of a picture, drawn at a size on a new canvas */
function cut(img: HTMLImageElement, p: Part, w: number, h: number, ground?: string) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const g = c.getContext('2d')!
  if (ground) {
    g.fillStyle = ground
    g.fillRect(0, 0, c.width, c.height)
  }
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, p.x, p.y, p.w, p.h, 0, 0, c.width, c.height)
  return c
}

/** A picture file made into another. Null when the browser cannot read it (an iPhone's HEIC on a computer, a file that is no picture). */
async function remade(file: Blob, type: string, draw: (img: HTMLImageElement, w: number, h: number) => HTMLCanvasElement): Promise<Blob | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const c = draw(img, img.naturalWidth, img.naturalHeight)
    return await new Promise<Blob | null>(ok => c.toBlob(ok, type, 0.88))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A picture made into a profile photo: its middle square (a portrait's from higher up, where the face is), 256 px, as a JPEG on white */
export const photoFrom = (file: Blob) => remade(file, 'image/jpeg', (img, w, h) => {
  const side = Math.min(w, h)
  return cut(img, { x: (w - side) / 2, y: (h - side) / 3, w: side, h: side }, PHOTO, PHOTO, '#fff')
})

/** Longest side of a logo as kept: sharp on a printed page too */
const LOGO = 512
/**
 * A picture made into a ХХК's logo: whole, with what is see-through left so, as a PNG. The empty edge many come with is
 * cut off, or in the small marks there would be little of the logo itself.
 */
export const logoFrom = (file: Blob) => remade(file, 'image/png', (img, w, h) => {
  const p = drawn(img, w, h)
  const k = LOGO / Math.max(p.w, p.h)
  // A vector drawing is sharp at any size
  const by = file.type === 'image/svg+xml' ? k : Math.min(1, k)
  return cut(img, p, p.w * by, p.h * by)
})

/** The part of a picture inside its empty (white or see-through) edge, found on a small copy; all of it when it is empty throughout */
function drawn(img: HTMLImageElement, w: number, h: number): Part {
  const k = Math.min(1, 256 / Math.max(w, h))
  const c = cut(img, { x: 0, y: 0, w, h }, w * k, h * k)
  const { width: cw, height: ch } = c
  const px = c.getContext('2d')!.getImageData(0, 0, cw, ch).data
  let left = cw, top = ch, right = -1, bottom = -1
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 8 || (px[i] > 244 && px[i + 1] > 244 && px[i + 2] > 244)) continue
    const x = (i / 4) % cw
    const y = Math.floor(i / 4 / cw)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (right < 0) return { x: 0, y: 0, w, h }
  return { x: left / cw * w, y: top / ch * h, w: (right - left + 1) / cw * w, h: (bottom - top + 1) / ch * h }
}

/** The file of the person's own photo (Тохиргоо → Дүрс, docs/decisions.md, 2026-12-13), or null */
export const photoOf = (p: Pick<Person, 'avatar'>) => (p.avatar?.startsWith('photo:') ? p.avatar.slice(6) : null)

/**
 * The person's emoji image, or null when they chose letters or a photo of their own (the letters show while the photo
 * comes, or if it never does). Without a choice, one is picked from the id.
 */
export function avatarOf(p: Pick<Person, 'id' | 'avatar'>) {
  if (p.avatar === 'letters' || photoOf(p)) return null
  if (p.avatar && avatarUrl(p.avatar)) return avatarUrl(p.avatar)
  let h = 0
  for (const c of p.id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return avatarUrl(AVATARS[h % AVATARS.length][0])
}
