# Mobile beta acceptance checkpoint

Current branch: production-qa. Do not deploy main or connect an isolated build to live Supabase.

## Performance baseline
CI run 47869968669: lazy feature routes; largest emitted JS file 262.02 kB raw and largest gzip 85.09 kB. New guard checks each emitted JS chunk against 350,000 raw and 120,000 gzip bytes. Provisional thresholds do not measure route dependency graphs, initial page transfer, APK size, runtime memory or interaction speed.

## Consolidated device test
Use fictional staging accounts only. Verify 320, 360, 390, 430px widths and desktop, dark/light, keyboard, modal scrolling, loading/error/offline states, navigation and safe areas. Prioritize login/recovery, home/explore, Janazah cards and location, event registration/ticket, Matrimony photo consent and messages, Roots graph and privacy, community feed/group/chat, account deletion and administrator announcement form. Check denied access with unrelated member and guest; inspect private signed URL expiry separately. Record device/browser, viewport, scenario, result and reproducible defects. Measure cold startup network transfer and throttled performance before declaring readiness.

## Android gating
Existing capacitor.config.json is not an APK. Native dependencies, Android project, pinned compatible toolchain, auth redirects, system back, permissions, app icons/splash, staging-only package identity, signing and real-device testing are outstanding. No public release or real identity-document uploads; automatic destructive cleanup remains disabled. Production access/deployment requires explicit approval.
