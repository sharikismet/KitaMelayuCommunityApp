const TYPES=['image/jpeg','image/png','image/webp']
const MAX=8*1024*1024
async function decode(file:File):Promise<HTMLImageElement>{
 if(!TYPES.includes(file.type)||file.size<=0||file.size>MAX)throw new Error('Choose a JPEG, PNG or WebP image up to 8 MB for each side.')
 const url=URL.createObjectURL(file)
 try{
  const image=new Image()
  image.src=url
  await image.decode()
  if(image.naturalWidth<300||image.naturalHeight<200)throw new Error('Choose a clearer, higher-resolution photo of the complete ID.')
  return image
 }finally{URL.revokeObjectURL(url)}
}
/** Keep one private object per verification, preserving the existing cleanup lifecycle.
 * This validates file selection, not the authenticity or content of the ID.
 */
export async function combineIdSides(front:File,back:File):Promise<File>{
 if(front.size===back.size){
  const [a,b]=await Promise.all([front.arrayBuffer(),back.arrayBuffer()])
  if(new Uint8Array(a).every((x,i)=>x===new Uint8Array(b)[i]))throw new Error('Select different front and back images.')
 }
 const images=await Promise.all([decode(front),decode(back)])
 const sizes=images.map(i=>{const scale=Math.min(1,1800/i.naturalWidth,1500/i.naturalHeight);return {w:Math.round(i.naturalWidth*scale),h:Math.round(i.naturalHeight*scale)}})
 const canvas=document.createElement('canvas')
 canvas.width=Math.max(...sizes.map(s=>s.w))+40
 canvas.height=sizes.reduce((n,s)=>n+s.h+65,20)
 const ctx=canvas.getContext('2d')
 if(!ctx)throw new Error('Could not prepare the ID document.')
 try{
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.fillStyle='#111';ctx.font='bold 24px sans-serif'
  let y=20
  images.forEach((img,i)=>{ctx.fillText(i===0?'Front of ID':'Back of ID',20,y+26);ctx.drawImage(img,20,y+40,sizes[i].w,sizes[i].h);y+=sizes[i].h+65})
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not prepare the ID document.')),'image/jpeg',0.94))
  if(blob.size>MAX)throw new Error('Combined image is too large. Choose smaller clear images.')
  return new File([blob],'identity-review.jpg',{type:'image/jpeg'})
 }finally{canvas.width=0;canvas.height=0}
}
