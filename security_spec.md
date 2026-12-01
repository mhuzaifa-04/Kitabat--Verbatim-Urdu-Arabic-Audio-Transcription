# Kitabat Firestore Security Specification

## 1. Data Invariants
1. **Server-Side API Authentication & Resource Ownership**: Every `/api/upload/*`, `/api/transcribe-window`, and `/api/files` route requires a cryptographically verified Firebase ID token (`Authorization: Bearer <token>`) with `email_verified: true`. Chunked upload sessions (`uploadId`) and Gemini Files resources (`fileName`) are bound to `ownerUid` on the server so users can never transcribe, hijack, or delete another user's audio session.
2. **Strict Per-User Isolation**: Transcripts live under `/users/{userId}/transcripts/{transcriptId}` and require `exists(/databases/$(database)/documents/users/$(userId))`. Only the verified owner (`request.auth.uid == userId`) can read, list, create, update, or delete their transcripts.
3. **PII Isolation**: User emails and display names in `/users/{userId}`, `/loginEvents/{eventId}`, and `/feedbackMessages/{messageId}` are never readable by other non-admin users. Blanket `isSignedIn()` reads on these collections are forbidden.
4. **Zero Privilege Escalation**: Regular users can only create `/users/{userId}` with `role == 'user'` and `loginCount == 1`. Only the verified bootstrapped admin (`mhuzaifa180.work@gmail.com` with `email_verified == true`) or an admin listed in `/admins/{uid}` has admin privileges.
5. **Temporal & Volumetric Integrity**: All server timestamps (`createdAt`, `updatedAt`, `lastLoginAt`, `visitedAt`, `loggedInAt`, `repliedAt`) must equal `request.time`. All IDs match `^[a-zA-Z0-9_\\-]+$` (`<= 128` chars), and every string and array has bounded `.size()`.
6. **Feedback & Analytics Write-Safety**: Visitors may only `create` bounded `/siteVisits/{visitId}` or `/feedbackMessages/{messageId}` (`status == 'open'`, `adminReply == ''`, `repliedAt == null`) entries, while only admins can list all messages or update `status` / `adminReply`.

## 2. The "Dirty Dozen" Payloads (Expected: 401 / 403 / PERMISSION_DENIED)
1. Calling `POST /api/upload/init` or `POST /api/transcribe-window` without `Authorization: Bearer <token>`.
2. User B calling `POST /api/upload/chunk`, `POST /api/transcribe-window`, or `DELETE /api/files` using User A's `uploadId` or `fileName`.
3. Unauthenticated read/write on `/users/u1` or `/users/u1/transcripts/t1`.
4. Authenticated User A reading/listing `/users/userB`, `/users/userB/transcripts`, or `/feedbackMessages` belonging to User B.
5. Self-escalation on create/update: User A sets `role: 'admin'` on `/users/userA`.
6. Email spoofing: Token with `email: 'mhuzaifa180.work@gmail.com'` and `email_verified: false` reading `/siteVisits` or `/feedbackMessages`.
7. Ghost/shadow field injection: Creating `/feedbackMessages/m1` or `/users/userA` with extra `{ isVerified: true }` or `{ adminReply: 'approved' }`.
8. Non-admin updating `/feedbackMessages/m1` to set `status: 'resolved'` or tampering with `message`.
9. Oversized ID poisoning: Creating `/siteVisits/<200-char-id>` or `../bad`.
10. Client-forged timestamp: Creating `/loginEvents/e1` with `loggedInAt` in the past instead of `request.time`.
11. Unbounded payload DoS: Creating transcript with `windows` size > 150 or feedback message > 2000 chars.
12. Unauthenticated or non-admin list query on `/siteVisits` or `/loginEvents`.
