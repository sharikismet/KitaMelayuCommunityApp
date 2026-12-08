// Package a static website only; no external host writes or live connection.
import {readFileSync,readdirSync,existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
const stage='https://zbzncfkkqyselzaojqih.supabase.co'
const root=process.cwd(),key=(process.env.VITE_SUPABASE_PUBLIC_KEY??'').trim()
const publicKey=k=>{
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(k))return true
 try{const a=k.split('.');return a.length===3&&JSON.parse(Buffer.from(a[1],'base64url').toString()).role==='anon'}catch{return false}
}
if(process.env.VITE_KITA_ENV!=='staging'||process.env.VITE_SUPABASE_URL!==stage||!publicKey(key)||process.env.VITE_KITA_RELEASE_APPROVAL)throw new Error('Explicit staging public configuration required')
const source=readFileSync(join(root,'utils','supabase','info.tsx'),'utf8')
const liveKey=source.match(/publicAnonKey\s*=\s*"([^"]+)"/)?.[1]
if(!liveKey||liveKey===key)throw new Error('Cannot verify live key exclusion')
const env={...process.env,VITE_KITA_ENV:'staging',VITE_SUPABASE_URL:stage,VITE_SUPABASE_PUBLIC_KEY:key,VITE_KITA_RELEASE_APPROVAL:'',FIGMA_PUBLIC_URL:''}
const r=spawnSync(process.execPath,[join(root,'node_modules','vite','bin','vite.js'),'build','--mode','staging-web','--outDir','dist','--emptyOutDir'],{env,stdio:'inherit'})
if(r.error||r.status!==0)throw new Error('Web packaging failed')
const dir=join(root,'dist')
let containsStage=false,containsKey=false
function scan(path){
 for(const entry of readdirSync(path,{withFileTypes:true})){
  const p=join(path,entry.name)
  if(entry.isDirectory()){scan(p);continue}
  const b=readFileSync(p)
  if(b.includes(Buffer.from(liveKey)))throw new Error('Live public key found in staging build')
  if(/sb_secret_[A-Za-z0-9_-]+/.test(b.toString('utf8')))throw new Error('Secret key pattern found in staging build')
  if(b.includes(Buffer.from(stage)))containsStage=true
  if(b.includes(Buffer.from(key)))containsKey=true
 }
}
scan(dir)
if(!containsStage||!containsKey)throw new Error('Staging backend configuration not found')
const index=join(dir,'index.html'),robots=join(dir,'robots.txt')
if(!existsSync(index)||!existsSync(robots)||!readFileSync(robots,'utf8').includes('Disallow: /')||!readFileSync(index,'utf8').includes('noindex'))throw new Error('Staging crawl prevention missing')
writeFileSync(join(dir,'release-info.json'),JSON.stringify({environment:'staging',commit:process.env.GITHUB_SHA??'local',backend:stage},null,2))
console.log('Staging web package verified. Static files only; not deployed.')
