import { afterEach, describe, expect, it, vi } from 'vitest'
import { fitImage, optimizeDisplayImage } from '@/lib/imageOptimization'

afterEach(() => vi.unstubAllGlobals())
const original = () => new File([new Uint8Array(1000)], 'photo.jpg', {type:'image/jpeg'})
function mockEncoder(blob: Blob | null, width=4000, height=3000) {
  const close=vi.fn(), drawImage=vi.fn()
  vi.stubGlobal('createImageBitmap',vi.fn().mockResolvedValue({width,height,close}))
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage} as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(cb=>cb(blob))
  return {close,drawImage}
}
describe('ordinary display image optimization',()=>{
  it('preserves landscape aspect ratio',()=>expect(fitImage(4000,3000,1600)).toEqual({width:1600,height:1200}))
  it('preserves portrait aspect ratio',()=>expect(fitImage(3000,4000,1600)).toEqual({width:1200,height:1600}))
  it('does not upscale a small avatar',()=>expect(fitImage(200,300,512)).toEqual({width:200,height:300}))
  it('rejects invalid dimensions',()=>expect(()=>fitImage(0,100,512)).toThrow())
  it('rejects non-image documents',async()=>{await expect(optimizeDisplayImage(new File(['pdf'],'original.pdf',{type:'application/pdf'}))).rejects.toThrow()})
  it('rejects empty images',async()=>{await expect(optimizeDisplayImage(new File([],'empty.jpg',{type:'image/jpeg'}))).rejects.toThrow()})
  it('uses a smaller correctly labelled WebP and releases decoded resources',async()=>{
    const {close,drawImage}=mockEncoder(new Blob([new Uint8Array(200)],{type:'image/webp'}))
    const result=await optimizeDisplayImage(original())
    expect(result.type).toBe('image/webp'); expect(result.name).toBe('photo.webp');expect(result.size).toBe(200)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(),0,0,1600,1200);expect(close).toHaveBeenCalledOnce()
  })
  it('keeps the original if conversion is larger',async()=>{
    mockEncoder(new Blob([new Uint8Array(2000)],{type:'image/webp'}))
    const f=original();expect(await optimizeDisplayImage(f)).toBe(f)
  })
  it('keeps the original if WebP encoding is unavailable',async()=>{
    mockEncoder(new Blob(['png'],{type:'image/png'}))
    const f=original();expect(await optimizeDisplayImage(f)).toBe(f)
  })
  it('does not reencode if the browser lacks a decoder',async()=>{
    vi.stubGlobal('createImageBitmap',undefined)
    const f=original();expect(await optimizeDisplayImage(f)).toBe(f)
  })
  it('rejects oversized decoded images and closes resources',async()=>{
    const {close}=mockEncoder(null,10000,10000)
    await expect(optimizeDisplayImage(original())).rejects.toThrow('too large');expect(close).toHaveBeenCalledOnce()
  })
  it('rejects corrupted image data',async()=>{
    vi.stubGlobal('createImageBitmap',vi.fn().mockRejectedValue(new Error('decode failed')))
    await expect(optimizeDisplayImage(original())).rejects.toThrow('could not be decoded')
  })
})
