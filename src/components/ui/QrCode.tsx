import { useMemo } from 'react'
import { qrMatrix } from '@/lib/qr'

/** Crisp SVG QR code. */
export function QrCode({ value, size = 220, className }: { value: string; size?: number; className?: string }) {
  const { n, d } = useMemo(() => {
    const m = qrMatrix(value)
    let path = ''
    for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) if (m.dark(r, c)) path += `M${c + 3} ${r + 3}h1v1h-1z`
    return { n: m.n + 6, d: path }
  }, [value])
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} className={className} role="img" aria-label="Ticket QR code" shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#F5F5F5" />
      <path d={d} fill="#080808" />
    </svg>
  )
}
