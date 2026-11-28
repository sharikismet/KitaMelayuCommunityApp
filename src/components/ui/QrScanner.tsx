import { useEffect, useRef, useState } from 'react'
import { CameraOff } from 'lucide-react'

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (opts: { formats: string[] }) => Detector

/**
 * Camera QR scanner using the browser's native BarcodeDetector (Chrome on
 * Android and most Chromium browsers). Where unsupported, callers show a manual
 * entry fallback. A Capacitor barcode plugin can replace this on Android later.
 */
export function QrScanner({ onCode, paused }: { onCode: (text: string) => void; paused?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'starting' | 'scanning' | 'unsupported' | 'denied'>('starting')
  const last = useRef<{ text: string; at: number }>({ text: '', at: 0 })
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      setState('unsupported')
      return
    }
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | undefined
    let alive = true
    const detector = new Ctor({ formats: ['qr_code'] })
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (s) => {
        if (!alive) return s.getTracks().forEach((t) => t.stop())
        stream = s
        if (video.current) {
          video.current.srcObject = s
          await video.current.play().catch(() => {})
        }
        setState('scanning')
        timer = setInterval(async () => {
          if (!video.current || pausedRef.current || video.current.readyState < 2) return
          try {
            const codes = await detector.detect(video.current)
            const text = codes[0]?.rawValue
            if (text && (text !== last.current.text || Date.now() - last.current.at > 4000)) {
              last.current = { text, at: Date.now() }
              onCode(text)
            }
          } catch {
            /* frame not ready */
          }
        }, 350)
      })
      .catch(() => setState('denied'))
    return () => {
      alive = false
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  if (state === 'unsupported' || state === 'denied')
    return (
      <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-card border border-dashed border-gunmetal px-8 text-center text-silver">
        <CameraOff className="size-6" strokeWidth={1.4} />
        <p className="text-sm">{state === 'denied' ? 'Camera access was not allowed.' : 'Camera scanning is not supported in this browser.'}</p>
        <p className="text-xs">Enter the ticket code below instead.</p>
      </div>
    )
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-card border hairline-gold bg-black">
      <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-[18%] rounded-3xl border-2 border-gold/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
      {state === 'starting' && <p className="absolute inset-x-0 bottom-4 text-center text-xs text-[#C8C8C8]">Starting camera…</p>}
    </div>
  )
}
