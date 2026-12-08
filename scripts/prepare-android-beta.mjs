// Prepare a disposable native project without altering the web app lockfile.
// Run from the repository root. No signing, deployment or store upload.
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { loadEnv } from 'vite'
import {parseFirebaseBetaConfig} from './firebase-beta-config.mjs'

const root=process.cwd()
const args=process.argv.slice(2)
const production=args[0]==='--production'
const target=resolve(root,production?'.tmp-android-release':'.tmp-android-beta')
const stage='https://zbzncfkkqyselzaojqih.supabase.co'
const liveOrigin='https://ogowsnshdffnzccimqsp.supabase.co'
if(args.length>1 || (args.length===1 && !['--staging','--production'].includes(args[0]))) throw new Error('Usage: node scripts/prepare-android-beta.mjs [--staging|--production]')
const connected=args[0]==='--staging'
const firebase=production?parseFirebaseBetaConfig(process.env.KITA_PRODUCTION_FIREBASE_CONFIG_B64,process.env.KITA_PRODUCTION_FIREBASE_PROJECT_ID,'lk.kitamelayu.app'):connected?parseFirebaseBetaConfig(process.env.KITA_STAGING_FIREBASE_CONFIG_B64,process.env.KITA_STAGING_FIREBASE_PROJECT_ID):null
if(production&&!firebase)throw new Error('Production Firebase client configuration required')
const config=JSON.parse(readFileSync(join(root,'config','capacitor.beta.json'),'utf8'))
if(config.appId!=='lk.kitamelayu.app.test'||config.server?.url||config.android?.allowMixedContent!==false) throw new Error('Unsafe native base config')
if(production){config.appId='lk.kitamelayu.app';config.appName='Kita Melayu'}
const version='8.6.0'
if(Number(process.versions.node.split('.')[0])<22)throw new Error('Node 22 or newer is required')
const vars=loadEnv(production?'release':'android-beta',root,'VITE_')
const key=(vars.VITE_SUPABASE_PUBLIC_KEY||'').trim()
function isPublic(k){
  if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(k))return true
  try{
    const parts=k.split('.')
    return parts.length===3&&JSON.parse(Buffer.from(parts[1],'base64url').toString()).role==='anon'
  }catch{return false}
}
if(connected && (vars.VITE_KITA_ENV!=='staging'||vars.VITE_SUPABASE_URL?.replace(/\/$/,'')!==stage||!isPublic(key))) throw new Error('Staging mode requires the exact staging URL, staging environment and a public key in the existing local environment.')
if(production&&(vars.VITE_KITA_ENV!=='production'||vars.VITE_SUPABASE_URL!==liveOrigin||!isPublic(key)||vars.VITE_KITA_RELEASE_APPROVAL!=='approved'))throw new Error('Explicit approved production public configuration required')
if(existsSync(join(target,'android')))throw new Error('Native project already exists. Preserve it; this initial generator is intentionally not an update or overwrite tool.')
const env={...process.env,VITE_KITA_ENV:production?'production':connected?'staging':'offline',VITE_SUPABASE_URL:production?liveOrigin:connected?stage:'',VITE_SUPABASE_PUBLIC_KEY:production||connected?key:'',VITE_KITA_RELEASE_APPROVAL:production?'approved':'',FIGMA_PUBLIC_URL:'',VITE_OSM_TILE_URL:''}
function runNode(script,args,cwd,environment=process.env){
  const r=spawnSync(process.execPath,[script,...args],{cwd,env:environment,stdio:'inherit'})
  if(r.error||r.status!==0)throw new Error('Command failed: '+args.join(' '))
}
mkdirSync(target,{recursive:true})
const out=join(target,'dist')
rmSync(out,{recursive:true,force:true})
runNode(join(root,'node_modules','vite','bin','vite.js'),['build','--mode',production?'release':'android-beta','--outDir',out,'--emptyOutDir'],root,env)
if(!existsSync(join(out,'index.html')))throw new Error('Missing native web assets')
// Guard against accidentally bundling the original generated live key.
const live=readFileSync(join(root,'utils','supabase','info.tsx'),'utf8').match(/publicAnonKey\s*=\s*"([^"]+)"/)?.[1]
if(!live)throw new Error('Cannot verify generated live key exclusion')
let foundOrigin=false,foundKey=false
function scan(dir){
  for(const entry of readdir(dir)){
    const p=join(dir,entry.name)
    if(entry.isDirectory())scan(p)
    else{
      const b=readFileSync(p)
      if(!production&&b.includes(Buffer.from(live)))throw new Error('Generated live key found in beta bundle')
      if(/sb_secret_[A-Za-z0-9_-]+|-----BEGIN PRIVATE KEY-----/.test(b.toString('utf8')))throw new Error('Secret pattern in native bundle')
      if(production&&b.includes(Buffer.from(stage))) { /* backend guard itself references staging; not proof of connection */ }
      if(b.includes(Buffer.from(liveOrigin)))foundOrigin=true
      if(key&&b.includes(Buffer.from(key)))foundKey=true
    }
  }
}
import { readdirSync } from 'node:fs'
function readdir(dir){return readdirSync(dir,{withFileTypes:true})}
scan(out)
if(production&&(!foundOrigin||!foundKey))throw new Error('Production public configuration not found in assets')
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
xml=xml.replace('</manifest>', '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />\n</manifest>')
xml=xml.replace(/android:icon="[^"]+"/,'android:icon="@drawable/km_launcher"').replace(/android:roundIcon="[^"]+"/,'android:roundIcon="@drawable/km_launcher"')
if(!xml.includes('android:icon="@drawable/km_launcher"'))throw new Error('Launcher icon configuration missing')
writeFileSync(manifest,xml)
const draw=join(target,'android','app','src','main','res','drawable')
mkdirSync(draw,{recursive:true})
cpSync(join(root,'config','android','km_launcher.xml'),join(draw,'km_launcher.xml'))
runNode(cap,['sync','android'],target)
// Match the native system bars to the app's dark canvas. Keep Android system
// controls visible and leave Capacitor's inset/keyboard management intact.
const javaDir=join(target,'android','app','src','main','java',...config.appId.split('.'))
const activity=join(javaDir,'MainActivity.java')
if(!existsSync(activity))throw new Error('Generated MainActivity not found')
writeFileSync(activity,`package ${config.appId};
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle savedInstanceState) {
    registerPlugin(KitaGalleryPlugin.class);
    super.onCreate(savedInstanceState);
    applyKitaBars();
  }
  @Override public void onResume() {
    super.onResume();
    applyKitaBars();
  }
  private void applyKitaBars() {
    Window window=getWindow();
    int dark=Color.rgb(8,8,8);
    window.setBackgroundDrawable(new ColorDrawable(dark));
    window.getDecorView().setBackgroundColor(dark);
    if(getBridge()!=null && getBridge().getWebView()!=null) {
      getBridge().getWebView().setBackgroundColor(dark);
      if(getBridge().getWebView().getParent() instanceof android.view.View) {
        ((android.view.View)getBridge().getWebView().getParent()).setBackgroundColor(dark);
      }
    }
    if(Build.VERSION.SDK_INT>=29) {
      window.setNavigationBarContrastEnforced(false);
      window.setStatusBarContrastEnforced(false);
    }
    window.setStatusBarColor(dark);
    window.setNavigationBarColor(dark);
    WindowInsetsControllerCompat controller=WindowCompat.getInsetsController(window,window.getDecorView());
    controller.setAppearanceLightStatusBars(false);
    controller.setAppearanceLightNavigationBars(false);
  }
}
`)
// Save only user-requested PNG cards to shared media, not app-private storage.
writeFileSync(join(javaDir,'KitaGalleryPlugin.java'),`package ${config.appId};
import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;

@CapacitorPlugin(name = "KitaGallery", permissions = {
  @Permission(alias = "legacyStorage", strings = {Manifest.permission.WRITE_EXTERNAL_STORAGE})
})
public class KitaGalleryPlugin extends Plugin {
  @PluginMethod
  public void savePng(PluginCall call) {
    if (Build.VERSION.SDK_INT < 29 && getPermissionState("legacyStorage") != PermissionState.GRANTED) {
      requestPermissionForAlias("legacyStorage", call, "storageResult");
      return;
    }
    save(call);
  }

  @PermissionCallback
  private void storageResult(PluginCall call) {
    if (getPermissionState("legacyStorage") != PermissionState.GRANTED) {
      call.reject("Storage permission denied. Allow it to save the card.");
      return;
    }
    save(call);
  }

  private void save(PluginCall call) {
    String data = call.getString("base64");
    String name = call.getString("filename");
    if (data == null || data.length() > 28000000 || name == null || !name.matches("janazah-[a-z0-9-]{1,100}[.]png")) {
      call.reject("Invalid announcement image.");
      return;
    }
    ContentResolver resolver = getContext().getContentResolver();
    Uri uri = null;
    File legacyFile = null;
    try {
      byte[] bytes = Base64.decode(data, Base64.DEFAULT);
      if (bytes.length < 8 || bytes.length > 20000000 || bytes[0] != (byte)137 || bytes[1] != 80 || bytes[2] != 78 || bytes[3] != 71 ||
          bytes[4] != 13 || bytes[5] != 10 || bytes[6] != 26 || bytes[7] != 10) throw new IOException("Invalid PNG");
      String filename = name.substring(0, name.length()-4) + "-" + System.currentTimeMillis() + ".png";
      ContentValues values = new ContentValues();
      values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
      values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
      if (Build.VERSION.SDK_INT >= 29) {
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Kita Melayu");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
      } else {
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Kita Melayu");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create gallery folder");
        legacyFile = new File(dir, filename);
        values.put(MediaStore.Images.Media.DATA, legacyFile.getAbsolutePath());
      }
      uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
      if (uri == null) throw new IOException("Cannot create gallery image");
      try (OutputStream out = resolver.openOutputStream(uri, "w")) {
        if (out == null) throw new IOException("Cannot open gallery image");
        out.write(bytes);
      }
      if (Build.VERSION.SDK_INT >= 29) {
        ContentValues ready = new ContentValues();
        ready.put(MediaStore.Images.Media.IS_PENDING, 0);
        if (resolver.update(uri, ready, null, null) != 1) throw new IOException("Cannot publish gallery image");
      }
      JSObject result = new JSObject();
      result.put("uri", uri.toString());
      call.resolve(result);
    } catch (Exception error) {
      if (uri != null) { try { resolver.delete(uri, null, null); } catch (Exception ignored) {} }
      if (legacyFile != null) { try { legacyFile.delete(); } catch (Exception ignored) {} }
      call.reject("Could not save the card to Gallery. Please try again.");
    }
  }
}
`)
cpSync(join(root,'config','capacitor.beta.json'),join(target,'beta-config-reference.json'))
console.log('Firebase native client: '+(firebase?'configured (registration and sender not enabled)':'not configured'))
console.log('Native project prepared at '+join(target,'android'))
console.log('Backend mode: '+(production?'production release candidate':connected?'verified staging':'offline')+'. Open in Android Studio to build a debug APK. No APK has been generated by this script.')
