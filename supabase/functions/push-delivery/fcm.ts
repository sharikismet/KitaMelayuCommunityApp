import {notificationCopy} from '../_shared/notificationCopy.ts'
export type Outcome='sent'|'retry'|'invalid'|'skip'
type Account={project_id:string;client_email:string;private_key:string}
const bytes=(s:string)=>new TextEncoder().encode(s)
const b64url=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
export function parseAccount(raw:string,project:string):Account{
 const a=JSON.parse(raw)
 if(a?.type!=='service_account'||a.project_id!==project||typeof a.client_email!=='string'||!a.client_email.endsWith('.iam.gserviceaccount.com')||typeof a.private_key!=='string'||!a.private_key.startsWith('-----BEGIN PRIVATE KEY-----'))throw Error('FCM credential mismatch')
 return {project_id:a.project_id,client_email:a.client_email,private_key:a.private_key}
}
export async function accessToken(a:Account):Promise<string>{
 const pem=a.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'')
 const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),x=>x.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign'])
 const now=Math.floor(Date.now()/1000)
 const header=b64url(bytes(JSON.stringify({alg:'RS256',typ:'JWT'})))
 const claim=b64url(bytes(JSON.stringify({iss:a.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600})))
 const unsigned=header+'.'+claim
 const sig=b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,bytes(unsigned))))
 const result=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+sig}),signal:AbortSignal.timeout(8000)})
 if(!result.ok)throw Error('FCM authorization failed')
 const data=await result.json()
 if(typeof data.access_token!=='string'||!data.access_token)throw Error('FCM authorization failed')
 return data.access_token
}
export function messageFor(token:string,kind:unknown){
 return {message:{token,notification:notificationCopy(kind),android:{priority:'HIGH',ttl:'900s',notification:{visibility:'PRIVATE',sound:'default'}}}}
}
export function outcomeFor(status:number,body:unknown):Outcome{
 if(status>=200&&status<300)return 'sent'
 const details=(body as {error?:{details?:{errorCode?:string;'@type'?:string}[]}}|null)?.error?.details
 if(status===404&&Array.isArray(details)&&details.some(d=>d?.['@type']==='type.googleapis.com/google.firebase.fcm.v1.FcmError'&&d.errorCode==='UNREGISTERED'))return 'invalid'
 if(status===429||status>=500||status===401||status===403)return 'retry'
 return 'skip'
}
export async function send(project:string,access:string,token:string,kind:unknown):Promise<Outcome>{
 const res=await fetch('https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/messages:send',{method:'POST',headers:{authorization:'Bearer '+access,'content-type':'application/json'},body:JSON.stringify(messageFor(token,kind)),signal:AbortSignal.timeout(8000)})
 let data:unknown=null
 try{data=await res.json()}catch{}
 return outcomeFor(res.status,data)
}
