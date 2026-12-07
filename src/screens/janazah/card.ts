import type { Janazah } from '@/services/janazah'
import { formatDate } from '@/lib/colombo'
import { burialLine, INNA_LILLAH, INNA_LILLAH_TRANSLITERATION, prayerLine } from './shared'

const W = 1080
const MIN_H = 1350

/** Human-readable venue details; coordinates are only a fallback if no text was provided. */
export function cardVenue(name:string|null,address:string|null,lat?:number|null,lng?:number|null):string[]{
  const a=[name?.trim(),address?.trim()].filter((v):v is string=>!!v)
  if(a.length)return [...new Set(a)]
  return lat!=null&&lng!=null?[`${lat.toFixed(6)}, ${lng.toFixed(6)}`]:[]
}
const GOLD = '#C9AA73'
const PLATINUM = '#E3C99A'

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    let w=word
    if(ctx.measureText(w).width>maxWidth){
      if(line){lines.push(line);line=''}
      while(w&&ctx.measureText(w).width>maxWidth){let n=1;while(n<w.length&&ctx.measureText(w.slice(0,n+1)).width<=maxWidth)n++;lines.push(w.slice(0,n));w=w.slice(n)}
    }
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
  const ctx = c.getContext('2d')!
  const prayerPlace=cardVenue(j.mosque,j.mosque_location,j.mosque_latitude,j.mosque_longitude)
  const burialPlace=cardVenue(j.cemetery,j.cemetery_location,j.cemetery_latitude,j.cemetery_longitude)
  const sub = [j.age ? `Aged ${j.age}` : null, j.residential_area, j.district].filter(Boolean).join('  ·  ')
  const count=(font:string,text:string,width:number)=>{ctx.font=font;return wrap(ctx,text,width).length}
  // Use the same fonts and line widths as rendering, with space reserved for the footer.
  let contentHeight=150+45+55+40+(photoUrl?250:0)+70+76*count('600 64px "Plus Jakarta Sans"',j.deceased_name,W-220)+48*count('400 30px Inter',sub,W-240)+70
  for(const [value,places] of [[prayerLine(j),prayerPlace],[burialLine(j),burialPlace]] as const){contentHeight+=70+50*count('400 34px Inter',value,W-240)+places.reduce((n,p)=>n+42*count('400 28px Inter',p,W-240),0)}
  const H=Math.max(MIN_H,contentHeight+230)
  c.height=H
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

  y += 45
  ctx.fillStyle = PLATINUM
  ctx.font = '400 30px Inter'
  ctx.fillText(INNA_LILLAH_TRANSLITERATION, W / 2, y)
  y += 55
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
  for(const line of wrap(ctx,sub,W-240)){ctx.fillText(line,W/2,y);y+=48}
  ctx.fillText(`Returned to Allah on ${formatDate(j.date_of_death)}`, W / 2, y)

  y += 70
  ctx.strokeStyle = 'rgba(201,170,115,0.4)'
  ctx.beginPath()
  ctx.moveTo(W / 2 - 160, y)
  ctx.lineTo(W / 2 + 160, y)
  ctx.stroke()

  const block = (label: string, value: string, places: string[]) => {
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
    for(const place of places) {
      ctx.fillStyle = '#B4B4B4'
      ctx.font = '400 28px Inter'
      for (const line of wrap(ctx, place, W - 240)) {
        y += 42
        ctx.fillText(line, W / 2, y)
      }
    }
  }
  block('JANAZAH PRAYER', prayerLine(j), prayerPlace)
  block('BURIAL', burialLine(j), burialPlace)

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
