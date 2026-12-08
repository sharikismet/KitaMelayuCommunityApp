import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseFirebaseBetaConfig} from './firebase-beta-config.mjs'
const project='kita-melayu-staging-test'
const sample={project_info:{project_id:project,project_number:'123456789'},client:[{client_info:{mobilesdk_app_id:'1:123456789:android:fictional',android_client_info:{package_name:'lk.kitamelayu.app.test'}},api_key:[{current_key:'fictional-client-key'}]}]}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64')
test('no Firebase config preserves existing build',()=>assert.equal(parseFirebaseBetaConfig(undefined,undefined),null))
test('exact staging client accepted',()=>assert.deepEqual(parseFirebaseBetaConfig(encode(sample),project),sample))
test('production package rejected',()=>{const s=structuredClone(sample);s.client[0].client_info.android_client_info.package_name='lk.kitamelayu.app';assert.throws(()=>parseFirebaseBetaConfig(encode(s),project))})
test('project mismatch and incomplete settings rejected',()=>{assert.throws(()=>parseFirebaseBetaConfig(encode(sample),'another-project'));assert.throws(()=>parseFirebaseBetaConfig(encode(sample),undefined));assert.throws(()=>parseFirebaseBetaConfig(undefined,project))})
test('service account and multiple clients rejected',()=>{assert.throws(()=>parseFirebaseBetaConfig(encode({...sample,type:'service_account',private_key:'fictional'}),project));assert.throws(()=>parseFirebaseBetaConfig(encode({...sample,client:[...sample.client,...sample.client]}),project))})
test('production package needs separate Firebase project',()=>{const s=structuredClone(sample);s.client[0].client_info.android_client_info.package_name='lk.kitamelayu.app';assert.deepEqual(parseFirebaseBetaConfig(encode(s),project,'lk.kitamelayu.app'),s);s.project_info.project_id='kita-melayu-734ae';assert.throws(()=>parseFirebaseBetaConfig(encode(s),'kita-melayu-734ae','lk.kitamelayu.app'));assert.throws(()=>parseFirebaseBetaConfig(encode(sample),project,'lk.kitamelayu.app'))})
