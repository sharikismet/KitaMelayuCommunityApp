# Beta storage allowances — approved configuration

Migration 0022 configures the owner-requested values on the QA migration chain. No changes to any hosted database have been made. Apply only on an explicitly approved isolated test target; release requires separate approval.

| Category | Max stored objects | Scope |
|---|---:|---|
| Profile photographs | 5 | Member ID; existing profile displays one avatar |
| Matrimony photographs | 6 | Matrimonial public ID; existing six-photo UI/RPC limit also applies |
| Community media | 50 | Uploading member, across posts, groups and messages |
| Family tree archives | 30 | Tree ID, including cover, photos, documents and audio |
| Service listing media | 20 | Uploading member across service modules, including documents/audio |
| Event media | 20 | Event ID, including cover and gallery |
| Organisation media | 30 | Organisation ID, including logo, cover and gallery |
| Janazah photographs | 10 | Submitting member |

Community, event and organisation objects share a physical bucket but have independent logical quota keys. Existing authorization and per-file MIME/size restrictions remain. Member documents and disabled identity uploads get no new quota. The counts are current objects, including failed or abandoned uploads and queued files until actually removed. No old files are automatically deleted when a quota is reached. Existing over-limit namespaces retain all objects and cannot add new ones until under the limit.

Profile avatar replacement already uploads a fresh unique path, updates the profile and removes the old path afterward. This avoids deleting the existing avatar if uploading fails. When all five slots are occupied, a new upload is denied until a safe removal frees a slot; do not bypass the cap or delete the active avatar first. Further orphan cleanup and quota-friendly UI/usage reporting are pending. At the limit Storage may return a generic RLS error; provide clearer quota status later using a caller-scoped RPC. No automatic worker enablement.

Object count is not a byte limit or a global budget. Trees/events/organisations are per resource, so a member with multiple resources may use more than a single quota. Actual object size, storage and egress usage must be measured on staging; avoid blanket claims about free-tier capacity. Real concurrent Storage operations, API error behavior and actual file deletion need verification. Regression fixtures are fictional metadata, not real object bytes. Operator-only configuration, not member-editable; no admin dashboard quota editor yet.

## Admin Centre storage management (0023)
The administrator-only Storage management route reports aggregate object counts, known metadata size, missing-size counts, namespaces at/above quota, pending cleanup records and retry-limit counts. Values are not provider billing or actual egress; no capacity percentage is inferred. The eight approved quotas remain unchanged by migration. Active administrators may edit them with explicit confirmation, reason, stale-value protection and an audit record; matrimony cannot exceed six photos; identity upload remains disabled. Lowered quotas never delete files. No individual files, paths, member IDs, secrets or signed URLs are returned. Real Storage metadata and concurrency must be verified on staging. Member allowance display and full media cleanup coverage remain pending.
