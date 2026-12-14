# RateBook Security Specification & Dirty Dozen TDD

## 1. Data Invariants & Relationship Mapping
- **Master Source of Truth:** `organizations/{orgId}` holds `ownerId`. Active teammates are authorized synchronously via `organizations/{orgId}/memberAccess/{memberUid}` (where document ID equals `request.auth.uid`), backed by email-verified invites in `organizations/{orgId}/members/{memberId}`.
- **Subcollection & Multi-UID Workspace Gate:** Access to `vendors/{vendorId}`, `disputes/{disputeId}`, and `syncedBills/{billId}` requires either direct `ownerId == request.auth.uid` OR matching `orgId` where `exists(organizations/{orgId}/memberAccess/{request.auth.uid})` and role permissions allow the action (`viewer` read-only, `buyer` catalog/dispute draft, `approver` dispute sign-off, `owner` full control).
- **Benchmark Pool Isolation:** `benchmarkContributions/{contribId}` is strictly owner-only for `get`, `list`, `create`, `update`, and `delete`. Cross-buyer peer benchmarks are aggregated exclusively on the backend (`/api/benchmarks/query`) behind a 25-buyer k-anonymity gate.
- **PII & Profile Isolation:** `users/{userId}` and `users/{userId}/memberships/{orgId}` are strictly owner-only (`allow list: if false` on `/users`).
- **Temporal & Immutable Integrity:** All `createdAt` and `updatedAt` timestamps must equal `request.time`; `createdAt`, `ownerId`, `orgId`, and `vendorId` are immutable after creation.
- **Verified Identity & Selective Vaulting:** All write operations require `request.auth != null && request.auth.token.email_verified == true`. Optional client-side AES-256-GCM contract note encryption stores ciphertext (`rbvault:v1:...`) inside `Vendor.notes` (up to 1,200 chars).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Identity Spoofing on Vendor Create:** Authenticated user `alice` submits `vendors/v1` with `ownerId: "bob"` (without active `memberAccess` in Bob's org).
2. **Shadow Field Injection (Vendor Create):** `alice` creates `vendors/v1` with valid fields plus ghost field `isPro: true`.
3. **Unverified Email Write:** Signed-in user with `email_verified: false` attempts to create `vendors/v1` or claim an org invite.
4. **Invite Role Escalation:** Invited user (`role: "viewer"` in `members/inv_1`) attempts to create `memberAccess/{uid}` with `role: "owner"`.
5. **Cross-Tenant Benchmark Scraping:** Signed-in user `bob` (even with `benchmarkOptIn: true`) attempts `list` on `/benchmarkContributions` without `where('ownerId', '==', bob.uid)`.
6. **Unauthorized Dispute Approval:** Org member with `role: "buyer"` or `role: "viewer"` attempts to update `approvalStatus: "approved"` on an org `disputes/{id}` doc.
7. **Client Timestamp Forgery:** `alice` creates `vendors/v1` or `memberAccess/{uid}` with a backdated client `createdAt` instead of `request.time`.
8. **Immutable Field Hijack on Update:** `alice` updates `vendors/v1` trying to change `ownerId`, `orgId`, or `createdAt`.
9. **Value Poisoning on Allowed Update Key:** `alice` updates `vendors/v1` setting `notes` to a 2,000-char string (exceeds `maxLength: 1200`) or boolean `true`.
10. **Orphaned Subcollection Write:** `alice` attempts to write `vendors/nonexistent/snapshots/s1` when parent vendor does not exist.
11. **Revoked Member Access:** Removed member (`memberAccess/{uid}` deleted) attempts to read or update `organizations/{orgId}/auditLogs` or org `vendors`.
12. **Client Billing Tier Escalation:** Org owner attempts to update `organizations/{orgId}` setting `planTier: "team"` or `stripeCustomerId`.
