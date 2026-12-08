// Prepare a disposable native project without altering the web app lockfile.
// Run from the repository root. No signing, deployment or store upload.
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { loadEnv } from 'vite'
import {parseFirebaseBetaConfig} from './firebase-beta-config.mjs'

const root=process.cwd()
const target=resolve(root,'.tmp-android-beta')
const stage='https://zbzncfkkqyselzaojqih.supabase.co'
const args=process.argv.slice(2)
if(args.length>1 || (args.length===1 && args[0]!=='--staging')) throw new Error('Usage: node scripts/prepare-android-beta.mjs [--staging]')
const connected=args[0]==='--staging'
const firebase=connected?parseFirebaseBetaConfig(process.env.KITA_STAGING_FIREBASE_CONFIG_B64,process.env.KITA_STAGING_FIREBASE_PROJECT_ID):null
const config=JSON.parse(readFileSync(join(root,'config','capacitor.beta.json'),'utf8'))
if(config.appId!=='lk.kitamelayu.app.test'||config.server?.url||config.android?.allowMixedContent!==false) throw new Error('Unsafe native beta config')
const version='8.6.0'
if(Number(process.versions.node.split('.')[0])<22)throw new Error('Node 22 or newer is required')
const vars=loadEnv('android-beta',root,'VITE_')
const key=(vars.VITE_SUPABASE_PUBLIC_KEY||'').trim()
function isPublic(k){
  if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(k))return true
  try{
    const parts=k.split('.')
    return parts.length===3&&JSON.parse(Buffer.from(parts[1],'base64url').toString()).role==='anon'
  }catch{return false}
}
if(connected && (vars.VITE_KITA_ENV!=='staging'||vars.VITE_SUPABASE_URL?.replace(/\/$/,'')!==stage||!isPublic(key))) throw new Error('Staging mode requires the exact staging URL, staging environment and a public key in the existing local environment.')
if(existsSync(join(target,'android')))throw new Error('Native project already exists. Preserve it; this initial generator is intentionally not an update or overwrite tool.')
const env={...process.env,VITE_KITA_ENV:connected?'staging':'offline',VITE_SUPABASE_URL:connected?stage:'',VITE_SUPABASE_PUBLIC_KEY:connected?key:'',VITE_KITA_RELEASE_APPROVAL:'',FIGMA_PUBLIC_URL:'',VITE_OSM_TILE_URL:''}
function runNode(script,args,cwd,environment=process.env){
  const r=spawnSync(process.execPath,[script,...args],{cwd,env:environment,stdio:'inherit'})
  if(r.error||r.status!==0)throw new Error('Command failed: '+args.join(' '))
}
mkdirSync(target,{recursive:true})
const out=join(target,'dist')
rmSync(out,{recursive:true,force:true})
runNode(join(root,'node_modules','vite','bin','vite.js'),['build','--mode','android-beta','--outDir',out,'--emptyOutDir'],root,env)
if(!existsSync(join(out,'index.html')))throw new Error('Missing native web assets')
// Guard against accidentally bundling the original generated live key.
const live=readFileSync(join(root,'utils','supabase','info.tsx'),'utf8').match(/publicAnonKey\s*=\s*"([^"]+)"/)?.[1]
if(!live)throw new Error('Cannot verify generated live key exclusion')
function scan(dir){
  for(const entry of readdir(dir)){
    const p=join(dir,entry.name)
    if(entry.isDirectory())scan(p)
    else if(readFileSync(p).includes(Buffer.from(live)))throw new Error('Generated live key found in beta bundle')
  }
}
import { readdirSync } from 'node:fs'
function readdir(dir){return readdirSync(dir,{withFileTypes:true})}
scan(out)
writeFileSync(join(target,'capacitor.config.json'),JSON.stringify(config,null,2))
writeFileSync(join(target,'package.json'),JSON.stringify({name:'kita-melayu-beta',private:true,version:'0.1.0',dependencies:{'@capacitor/core':version,'@capacitor/android':version,'@capacitor/app':'8.0.0','@capacitor/geolocation':'8.0.0','@capacitor/camera':'8.0.0','@capacitor/local-notifications':'8.0.0',...(firebase?{'@capacitor/push-notifications':'8.1.3'}:{})},devDependencies:{'@capacitor/cli':version}},null,2))
// Use npm executable in its normal platform-specific shell; arguments are fixed,
// no credentials, project URLs or user input are interpolated into the command.
const npm=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['install','--no-audit','--no-fund'],{cwd:target,stdio:'inherit',shell:process.platform==='win32'})
if(npm.error||npm.status!==0)throw new Error('Native dependency installation failed')
const cap=join(target,'node_modules','@capacitor','cli','bin','capacitor')
runNode(cap,['add','android'],target)
if(firebase)writeFileSync(join(target,'android','app','google-services.json'),JSON.stringify(firebase,null,2))
const manifest=join(target,'android','app','src','main','AndroidManifest.xml')
let xml=readFileSync(manifest,'utf8')
if(!xml.includes('</manifest>'))throw new Error('Unexpected Android manifest')
xml=xml.replace('</manifest>', '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n</manifest>')
xml=xml.replace(/android:icon="[^"]+"/,'android:icon="@drawable/km_launcher"').replace(/android:roundIcon="[^"]+"/,'android:roundIcon="@drawable/km_launcher"')
if(!xml.includes('android:icon="@drawable/km_launcher"'))throw new Error('Launcher icon configuration missing')
writeFileSync(manifest,xml)
const draw=join(target,'android','app','src','main','res','drawable')
mkdirSync(draw,{recursive:true})
cpSync(join(root,'config','android','km_launcher.xml'),join(draw,'km_launcher.xml'))
runNode(cap,['sync','android'],target)
cpSync(join(root,'config','capacitor.beta.json'),join(target,'beta-config-reference.json'))
console.log('Firebase native client: '+(firebase?'configured (registration and sender not enabled)':'not configured'))
console.log('Native project prepared at '+join(target,'android'))
console.log('Backend mode: '+(connected?'verified staging':'offline')+'. Open in Android Studio to build a debug APK. No APK has been generated by this script.')
