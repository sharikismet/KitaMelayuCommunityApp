// Public Android client configuration only. Never accept a service account key.
export const BETA_PACKAGE='lk.kitamelayu.app.test'
export function parseFirebaseBetaConfig(encoded,expectedProject,packageName=BETA_PACKAGE){
 if(packageName!==BETA_PACKAGE&&packageName!=='lk.kitamelayu.app')throw new Error('Unknown Android package')
 if(packageName==='lk.kitamelayu.app'&&expectedProject==='kita-melayu-734ae')throw new Error('Staging Firebase project not allowed in production')
 if(!encoded&&!expectedProject)return null
 if(!encoded||!expectedProject||! /^[a-z][a-z0-9-]{4,29}$/.test(expectedProject))throw new Error('Both Firebase settings are required')
 if(encoded.length>48000||! /^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new Error('Invalid Firebase client configuration encoding')
 let config
 try{config=JSON.parse(Buffer.from(encoded,'base64').toString('utf8'))}catch{throw new Error('Invalid Firebase client configuration')}
 if(!config||typeof config!=='object'||config.type==='service_account'||config.private_key||config.client_email)throw new Error('Only Android google-services.json is allowed')
 if(config.project_info?.project_id!==expectedProject||! /^\d+$/.test(String(config.project_info?.project_number??'')))throw new Error('Firebase project mismatch')
 const clients=Array.isArray(config.client)?config.client:[]
 const matches=clients.filter(c=>c?.client_info?.android_client_info?.package_name===packageName)
 if(matches.length!==1||!matches[0].client_info.mobilesdk_app_id||!matches[0].api_key?.some(k=>typeof k?.current_key==='string'&&k.current_key.length>0))throw new Error('Missing exact Android app configuration')
 // Refuse extra Android applications, keeping the beta package separate.
 if(clients.length!==1)throw new Error('Use a dedicated Firebase project with only the intended Android app')
 return config
}
