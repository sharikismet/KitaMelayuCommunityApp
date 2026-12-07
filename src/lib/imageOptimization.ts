/** Ordinary display images only. Never call on historical or identity evidence. */
export const DISPLAY_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PIXELS = 40_000_000
export function fitImage(width: number, height: number, maxEdge: number) {
  if (![width,height,maxEdge].every(n => Number.isFinite(n) && n > 0)) throw new Error('Invalid image dimensions.')
  const scale = Math.min(1, maxEdge / Math.max(width,height))
  return { width: Math.max(1, Math.round(width*scale)), height: Math.max(1, Math.round(height*scale)) }
}

export async function optimizeDisplayImage(file: File, maxEdge = 1600, quality = 0.82): Promise<File> {
  if (!DISPLAY_IMAGE_TYPES.includes(file.type)) throw new Error('Please choose a JPEG, PNG or WebP image.')
  if (!file.size) throw new Error('The image is empty.')
  // Older browsers can still upload the original within the existing bucket limits.
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new Error('This image could not be decoded. Please choose another image.') }
  let canvas: HTMLCanvasElement | undefined
  try {
    if (bitmap.width * bitmap.height > MAX_PIXELS) throw new Error('This image is too large. Please resize it before uploading.')
    const size = fitImage(bitmap.width,bitmap.height,maxEdge)
    canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')
    if (!ctx || typeof canvas.toBlob !== 'function') return file
    ctx.drawImage(bitmap,0,0,size.width,size.height)
    const blob = await new Promise<Blob | null>(resolve => canvas!.toBlob(resolve,'image/webp',quality))
    // Unsupported encoders can return PNG. Keep the input rather than mislabel it.
    if (!blob || blob.type !== 'image/webp' || blob.size === 0 || blob.size >= file.size) return file
    return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.webp',{type:blob.type,lastModified:file.lastModified})
  } finally {
    bitmap.close()
    if (canvas) { canvas.width=0; canvas.height=0 }
  }
}
