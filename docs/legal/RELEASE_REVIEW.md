# Legal and governance release review — 8 December 2026
Drafts in this folder are not final policies and are not yet linked as approved legal terms in the app. Owner and qualified Sri Lankan legal review are required. Do not claim compliance or activate real-member collection based on these drafts alone.

## Current official sources
- Data Protection Authority background: https://www.dpa.gov.lk/Background — status as of 16 November 2026, PDPA No. 9 of 2022 as amended by No. 22 of 2025. Gazette 2498/16 of 22 July 2026 appoints 1 January 2027 for sections 2, 3 and Parts I and III, not the whole Act. Parts II, IV and VII had no appointed date in that update; recheck before release.
- Official legislation and gazettes: https://www.dpa.gov.lk/guidelines
- Google Play User Data: https://support.google.com/googleplay/android-developer/answer/10144311
- Google Play account deletion: https://support.google.com/googleplay/android-developer/answer/13327111 — requires in-app deletion path and a web resource for account deletion requests; verify actual implementation and Data safety declaration before store release.

## Owner decisions and release blockers
1. Legal operator/controller name, address, dedicated monitored support/privacy email, complaint/appeal owner.
2. Processing inventory and lawful grounds, sensitive data and third-party family records, data protection impact assessment, processor/transfer arrangements, age assurance. Confirm applicable obligations with counsel and recheck commencement orders.
3. Retention periods for pending ID review, completed verification evidence, messages, reports, audit records, backups and deleted accounts. Define escalation and stop-upload criteria when cleanup is unhealthy. Confirm storage deletion and independent recovery policies; never promise that prior copies or backups are erased instantly.
4. Confirm actual production region, SMTP, maps/geocoding, hosting, notification providers and all SDKs/analytics; reconcile policies against implemented behavior.
5. Approve final versioned texts, publish before signup and from Help/Settings, record actual consent version and acceptance for relevant flows. Current signup checkbox is not sufficient evidence of acceptance of these new drafts. Do not fabricate consent for existing accounts. Distinguish acknowledgement from optional consent.
6. Public web deletion request resource, account and media deletion tests, Play Data safety and content moderation requirements; no public store publication yet.
7. Confirm support staffing, admin/reviewer governance, report and incident escalation, backup/restore test and owner release approval.

## Engineering state
Staging-only synthetic ID upload is enabled by owner. Manual probe removal and scheduled dry-runs passed, actual queued ID removal by cron is still pending. Multi-bucket cleanup code and static staging package have green isolated CI; hosted worker redeployment and device tests remain separate. Do not change production configuration based on this document.
