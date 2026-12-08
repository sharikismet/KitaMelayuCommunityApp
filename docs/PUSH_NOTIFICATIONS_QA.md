# Android background push — staging-only preparation
## Owner setup
Create a separate Firebase project for Kita Melayu staging, no billing upgrade and no Analytics needed for initial testing. Register Android package lk.kitamelayu.app.test exactly (not production lk.kitamelayu.app). Download the Android client google-services.json. This is public client configuration, not a service-account private key. Do not paste keys into chat. Keep local file outside Git.
In PowerShell, from the directory containing the downloaded file:
```powershell
$config = Get-Content .\google-services.json -Raw | ConvertFrom-Json
$config.project_info.project_id
[Convert]::ToBase64String([System.IO.File]::ReadAllBytes((Resolve-Path .\google-services.json).Path)) | Set-Clipboard
```
In GitHub repository Settings > Secrets and variables > Actions > Variables, create KITA_STAGING_FIREBASE_PROJECT_ID (actual project ID from command), KITA_STAGING_FIREBASE_CONFIG_B64 (paste clipboard). Do not add a service account file. Existing staging Supabase key remains unchanged. No native registration or sending is enabled by these variables alone. A new Android build must be triggered on production-qa after configuration; the existing push trigger on source changes supports this. Without both variables the ordinary build remains unchanged, with only one it fails closed. Dedicated Firebase project expected to contain one Android app.
## Architecture and release gates
Client plugin v8.1.3 is optional in the beta generator, only when the validated client config is supplied. Existing notification permission and connected-app alerts remain. No token collection or automatic remote messages yet. Next implement account-bound opt-in token registration and revocation with server-enforced RLS/RPC, restricted active-account checks, rotation, logout and account deletion handling; never use broadcast topics for sensitive notifications. Use a server-only sender with narrowly scoped FCM HTTP v1 credentials, generic lock-screen text, authorized inbox navigation, bounded retries and invalid token removal. Avoid duplicate realtime/local alerts when remote push active. Never log tokens or include ID names, message content, matrimony or family details in FCM payloads. Test permission denial, foreground/background, ordinary close vs Android force stop, account switching, logout, token expiry and no unintended recipients. Do not claim guaranteed delivery. No production credentials or release until separately approved.
## Sources
https://capacitorjs.com/docs/v8/apis/push-notifications
https://firebase.google.com/docs/cloud-messaging/android/get-started
https://firebase.google.com/docs/cloud-messaging/send/v1-api

## Registration database foundation (0039)
Private token table with no direct API grants (including service role), RPC accepts only matching authenticated user with live Auth session, confirmed email and active account. Eight devices per account; 30-day registration expiry, explicit re-opt-in, token rotation only within same session, no cross-account overwrite. Session deletion and user deletion cascade. A locally failed logout may leave the server session intact; do not enable sending until native token invalidation, explicit revocation and sender-side session/activity checks are implemented. Session existence does not prove every configured Auth timeout remains valid. Test hosted migration separately; no sender or token collection is activated by this migration. Supabase session reference: https://supabase.com/docs/guides/auth/sessions.

Native registration controls now appear in the notification inbox when the push plugin exists. Explicit Register/Unregister actions use 0039 RPCs; only the installation UUID is retained locally, not the token. Registration is a one-shot beta action, not a background delivery guarantee. Sender stays disabled until real account switching, logout, invalidation, token renewal and permission tests complete. Do not export tokens or share screenshots containing credentials.
