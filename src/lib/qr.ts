import qrcode from 'qrcode-generator'

/** Tickets encode only an opaque reference — never attendee details. */
export const TICKET_PREFIX = 'KITA-TICKET:'
export const ticketPayload = (code: string) => `${TICKET_PREFIX}${code}`
export const formatTicket = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

/** Extract a ticket code from a scanned payload or typed text. */
export function parseTicket(text: string) {
  const raw = text.trim().toUpperCase().replace(TICKET_PREFIX, '')
  const code = raw.replace(/[^A-Z0-9]/g, '')
  return /^[A-HJ-NP-Z2-9]{16}$/.test(code) ? code : null
}

export function qrMatrix(text: string) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  return { n, dark: (r: number, c: number) => qr.isDark(r, c) }
}

/** Draw a QR code on a canvas context (used for downloadable tickets). */
export function drawQr(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fg = '#080808', bg = '#F5F5F5') {
  const { n, dark } = qrMatrix(text)
  const quiet = 3
  const cell = size / (n + quiet * 2)
  ctx.fillStyle = bg
  ctx.fillRect(x, y, size, size)
  ctx.fillStyle = fg
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (dark(r, c)) ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell))
}
