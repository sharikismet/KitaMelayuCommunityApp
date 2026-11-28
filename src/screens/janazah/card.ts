import type { Janazah } from '@/services/janazah'
import { formatDate } from '@/lib/colombo'
import { burialLine, INNA_LILLAH, prayerLine } from './shared'

const W = 1080
const H = 1350
const GOLD = '#C9AA73'
const PLATINUM = '#E3C99A'

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = w
    } else line = test
  }
  if (line) lines.push(line)
  return lines
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Renders a black-and-gold announcement card (PNG) entirely in the browser. */
export async function renderCard(j: Janazah, photoUrl: string | null): Promise<Blob> {
  await Promise.all([
    document.fonts.load('400 56px Amiri'),
    document.fonts.load('600 30px Cinzel'),
    document.fonts.load('600 64px "Plus Jakarta Sans"'),
    document.fonts.load('400 30px Inter'),
  ]).catch(() => {})

  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#080808'
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, 260, 40, W / 2, 260, 700)
  glow.addColorStop(0, 'rgba(201,170,115,0.12)')
  glow.addColorStop(1, 'rgba(201,170,115,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.strokeStyle = 'rgba(201,170,115,0.55)'
  ctx.lineWidth = 2
  ctx.strokeRect(48, 48, W - 96, H - 96)
  ctx.strokeStyle = 'rgba(201,170,115,0.2)'
  ctx.lineWidth = 1
  ctx.strokeRect(62, 62, W - 124, H - 124)

  ctx.textAlign = 'center'
  let y = 150
  ctx.fillStyle = PLATINUM
  ctx.font = '400 54px Amiri'
  ctx.direction = 'rtl'
  ctx.fillText(INNA_LILLAH, W / 2, y)
  ctx.direction = 'ltr'

  y += 70
  ctx.fillStyle = GOLD
  ctx.font = '600 26px Cinzel'
  ctx.letterSpacing = '8px'
  ctx.fillText('JANAZAH ANNOUNCEMENT', W / 2, y)
  ctx.letterSpacing = '0px'

  y += 40
  if (photoUrl) {
    const img = await loadImage(photoUrl)
    if (img) {
      const r = 110
      y += r + 10
      ctx.save()
      ctx.beginPath()
      ctx.arc(W / 2, y, r, 0, Math.PI * 2)
      ctx.clip()
      const s = Math.max((r * 2) / img.width, (r * 2) / img.height)
      ctx.drawImage(img, W / 2 - (img.width * s) / 2, y - (img.height * s) / 2, img.width * s, img.height * s)
      ctx.restore()
      ctx.strokeStyle = GOLD
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(W / 2, y, r + 6, 0, Math.PI * 2)
      ctx.stroke()
      y += r + 20
    }
  }

  y += 70
  ctx.fillStyle = '#F5F5F5'
  ctx.font = '600 64px "Plus Jakarta Sans"'
  for (const line of wrap(ctx, j.deceased_name, W - 220)) {
    ctx.fillText(line, W / 2, y)
    y += 76
  }
  ctx.fillStyle = '#969696'
  ctx.font = '400 30px Inter'
  const sub = [j.age ? `Aged ${j.age}` : null, j.residential_area, j.district].filter(Boolean).join('  ·  ')
  if (sub) {
    ctx.fillText(sub, W / 2, y)
    y += 48
  }
  ctx.fillText(`Returned to Allah on ${formatDate(j.date_of_death)}`, W / 2, y)

  y += 70
  ctx.strokeStyle = 'rgba(201,170,115,0.4)'
  ctx.beginPath()
  ctx.moveTo(W / 2 - 160, y)
  ctx.lineTo(W / 2 + 160, y)
  ctx.stroke()

  const block = (label: string, value: string, place: string | null) => {
    y += 70
    ctx.fillStyle = GOLD
    ctx.font = '600 22px Cinzel'
    ctx.letterSpacing = '5px'
    ctx.fillText(label, W / 2, y)
    ctx.letterSpacing = '0px'
    ctx.fillStyle = '#F5F5F5'
    ctx.font = '400 34px Inter'
    for (const line of wrap(ctx, value, W - 240)) {
      y += 50
      ctx.fillText(line, W / 2, y)
    }
    if (place) {
      ctx.fillStyle = '#B4B4B4'
      ctx.font = '400 28px Inter'
      for (const line of wrap(ctx, place, W - 240)) {
        y += 42
        ctx.fillText(line, W / 2, y)
      }
    }
  }
  block('JANAZAH PRAYER', prayerLine(j), j.mosque)
  block('BURIAL', burialLine(j), j.cemetery)

  ctx.fillStyle = GOLD
  ctx.font = '600 24px Cinzel'
  ctx.letterSpacing = '7px'
  ctx.fillText('KITA MELAYU', W / 2, H - 130)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = '#969696'
  ctx.font = '400 22px Inter'
  ctx.fillText(`Uniting all Sri Lankan Malays  ·  ${j.verified_role === 'verified_rep' ? 'Verified by community representative' : 'Verified announcement'}`, W / 2, H - 92)

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the card.'))), 'image/png'))
}
