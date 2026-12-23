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
/**
 * A picture made into a profile photo: its middle square (a portrait's from higher up, where the face is), 256 px, as a
 * JPEG on white. Null when the browser cannot read it (an iPhone's HEIC on a computer, a file that is no picture).
 */
export async function photoFrom(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const { naturalWidth: w, naturalHeight: h } = img
    const side = Math.min(w, h)
    const c = document.createElement('canvas')
    c.width = c.height = PHOTO
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, PHOTO, PHOTO)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, (w - side) / 2, (h - side) / 3, side, side, 0, 0, PHOTO, PHOTO)
    return await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', 0.88))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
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
