/** Accident-prevention guard; not a substitute for RLS or network restrictions. */
export const LIVE_ORIGIN = 'https://ogowsnshdffnzccimqsp.supabase.co'
type Input = { environment?: string; url?: string; key?: string; mode?: string; dev?: boolean; releaseApproval?: string }
type Config = { environment: 'offline' | 'local' | 'staging' | 'production'; url: string; key: string; storageKey: string; connected: boolean; problem?: string }
function offline(problem?: string): Config {
  return {environment:'offline',url:'https://kita-offline.invalid',key:'offline-placeholder',storageKey:'km.auth.offline',connected:false,problem}
}
function publicKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true
  try {
    const parts=key.split('.')
    if(parts.length!==3) return false
    return JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon'
  } catch { return false }
}
export function resolveBackend(input: Input): Config {
  const environment=input.environment || 'offline'
  if(environment==='offline' || input.mode==='test') return offline()
  if(environment!=='local' && environment!=='staging' && environment!=='production') return offline('Unknown backend environment.')
  let url: URL
  try { url=new URL(input.url || '') } catch { return offline('Backend URL is missing or invalid.') }
  if(url.username || url.password || url.search || url.hash || url.pathname!=='/') return offline('Backend URL must be an origin.')
  // Native QA package may only connect to the explicitly verified staging project.
  if(input.mode==='android-beta' && (environment!=='staging' || url.origin!=='https://zbzncfkkqyselzaojqih.supabase.co')) return offline('Android beta requires the verified staging project.')
  const key=input.key?.trim() || ''
  if(!publicKey(key)) return offline('A public Supabase key is required.')
  const host=url.hostname
  if(environment==='local') {
    if(!['localhost','127.0.0.1','[::1]'].includes(host) || !['http:','https:'].includes(url.protocol)) return offline('Local backend must use a loopback origin.')
  } else if(environment==='staging') {
    if(url.protocol!=='https:' || url.port || !/^[a-z0-9-]+\.supabase\.co$/.test(host) || url.origin===LIVE_ORIGIN) return offline('Staging must use a separate hosted Supabase project.')
  } else {
    if(input.dev || input.mode!=='release' || input.releaseApproval!=='approved' || url.origin!==LIVE_ORIGIN) return offline('Production requires an explicitly approved release build.')
  }
  return {environment,url:url.origin,key,connected:true,storageKey:'km.auth.'+environment+'.'+url.host}
}
