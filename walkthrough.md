# Security Summary

**Reviewed Files**: 14 (`server.ts`, `firestore.rules`, `firebase-blueprint.json`, `vite.config.ts`, `src/App.tsx`, `src/lib/firebase.ts`, `src/contexts/AuthContext.tsx`, `src/utils/audio.ts`, `src/utils/guardrail.ts`, `src/utils/exportTranscript.ts`, `src/utils/firestoreHistory.ts`, `src/utils/feedback.ts`, `src/utils/analytics.ts`, `src/components/FeedbackSection.tsx`, `src/components/AdminPanel.tsx`)
**Issues Resolved**: 3

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated API Endpoints | `server.ts` | 125–149, 375, 454, 520, 565, 584, 634, 845 | Backend upload, transcription, and file deletion endpoints did not verify user sign-in tokens, allowing anonymous callers to invoke paid Gemini transcription or file operations. | High | Fixed | Added `requireFirebaseAuth` middleware using `firebase-admin/auth` (`verifyIdToken`) to require a valid, email-verified Google sign-in token on all `/api/*` routes, and updated `src/App.tsx` to send `Authorization: Bearer <token>` headers on every API request. |
| Cross-User File & Upload Access | `server.ts` | 69–86, 262–281, 474–477, 532–535, 573–576, 857–860 | Uploaded Gemini file names (`files/...`) and chunked upload IDs were not bound to the uploader's account ID, so another signed-in user guessing an ID could stream, cancel, or delete someone else's session. | High | Fixed | Bound `ownerUid` to every `PendingChunkedUpload` and `UploadedFileRecord` at creation time and enforced strict equality (`ownerUid === req.authUid`) before chunk append, upload finalization, upload cancellation, transcription, or remote file deletion. |
| Upload Queue Exhaustion & Missing Response Headers | `server.ts` | 96–97, 365–391, 664–665 | There was no per-user cap on concurrent chunked upload sessions or upper bound on `totalWindows` / `totalDurationSeconds`, and Express emitted its default `X-Powered-By` header without baseline browser security headers. | Medium | Fixed | Added per-user (`2`) and global (`40`) active upload session caps, bounded `totalWindows <= 150` and `totalDurationSeconds <= 86400`, disabled `X-Powered-By`, and added `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` headers. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `vite.config.ts` | `GEMINI_API_KEY` is read solely on the server via `process.env.GEMINI_API_KEY`, never exposed in `vite.config.ts` client bundles, and Firebase Admin ID token verification initializes solely from `projectId` without embedded private service-account keys. |
| Database Access & RBAC | `firestore.rules` | Enforces default-deny catch-all (`allow read, write: if false`), requires verified Google sign-in for user profiles and per-user `/users/{uid}/transcripts`, prevents privilege escalation on `role`, restricts `feedbackMessages` reads to admins or the verified message owner, and locks `feedbackMessages` updates exclusively to admin reply fields (`status`, `adminReply`, `repliedAt`). |
| Path Confinement & File Validation | `server.ts` | Validates audio formats and extensions via allowlists (`MP3`, `WAV`, `M4A`, `OGG`, `FLAC`), uses `crypto.randomUUID()` for temporary filenames, verifies `tempFilePath.startsWith(TEMP_UPLOAD_DIR + path.sep)` before disk access or unlink, and validates Gemini IDs against `/^files\/[a-zA-Z0-9_-]+$/`. |
| XSS & Safe Rendering | `src/components/TranscriptReader.tsx`, `src/components/FeedbackSection.tsx`, `src/components/AdminPanel.tsx` | All transcript text, error notices, and user feedback messages render through React's default text escaping with zero raw HTML injection (`dangerouslySetInnerHTML` is never used) and external LinkedIn links use `rel="noopener noreferrer"`. |
| Dependency Audit | `package.json` | Ran `bun audit`; one transitive advisory (`@grpc/grpc-js@1.9.16` under `@firebase/firestore-compat`) was flagged in the dependency tree, while the application strictly uses the web Firestore SDK (`firebase/firestore`) and `firebase-admin/auth` token verification (zero gRPC transport code is loaded or used). |

## PoC Verification

### Missing Authentication on Transcription & Upload API
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Sign-In & Verification Check on API Routes |
| Impact | High |
| Affected File | `server.ts:125–149` and `server.ts:634` |
| Test Scenario | Unauthenticated `POST /api/transcribe-window` with `{ "fileName": "files/abc123", "startSeconds": 0, "endSeconds": 600, "windowIndex": 0, "totalWindows": 1 }` and no `Authorization` header |

#### How It Was Fixed
Every `/api/*` endpoint now passes through `requireFirebaseAuth` (`server.ts:125–149`), which extracts the `Bearer` token, verifies its cryptographic signature and issuer via `firebase-admin/auth`, and verifies `decoded.email_verified === true` before the route handler executes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `POST /api/transcribe-window` (`server.ts:634`) | Hits `requireFirebaseAuth` middleware before body parsing |
| 2 | Middleware reads `req.headers.authorization` (`server.ts:130–132`) | Finds no `Bearer` token |
| 3 | Guard at `server.ts:133–136` short-circuits and returns HTTP `401` JSON | **Handled Safely — Gemini client is never invoked** |

#### Conclusion
**Fix Verified** - Anonymous requests without a verified Firebase ID token are rejected with HTTP `401` before touching any upload storage or calling the Gemini API.

---

### Cross-User Audio File Hijack & Deletion
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Resource Ownership Check (IDOR) |
| Impact | High |
| Affected File | `server.ts:262–281` and `server.ts:845–860` |
| Test Scenario | Signed-in User B calls `DELETE /api/files` with `{ "fileName": "files/userA-audio-123" }` or `POST /api/transcribe-window` targeting User A's active `fileName` |

#### How It Was Fixed
Uploaded Gemini file records store `ownerUid: req.authUid` (`server.ts:337–343`), and both `resolveVerifiedFileRecord` (`server.ts:277–281`) and `DELETE /api/files` (`server.ts:857–860`) enforce `record.ownerUid === req.authUid`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User B's token is verified by `requireFirebaseAuth` (`server.ts:144`), setting `req.authUid = "user-b"` | Authenticated as User B |
| 2 | `DELETE /api/files` looks up `uploadedFilesRegistry.get("files/userA-audio-123")` (`server.ts:852`) | Finds record with `ownerUid = "user-a"` |
| 3 | Ownership check at `server.ts:857–860` compares `"user-a" !== "user-b"` and returns HTTP `403` | **Handled Safely — User A's file stays intact** |

#### Conclusion
**Fix Verified** - Signed-in users can only stream, finalize, cancel, or delete audio uploads and Gemini file handles belonging to their own verified `uid`.

---

### Feedback Message Tampering & Privilege Escalation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Side Status / Reply Spoofing in Firestore |
| Impact | Medium |
| Affected File | `firestore.rules:292–322` |
| Test Scenario | Attacker sends a Firestore `create` write on `/feedbackMessages/msg-1` with `status: "resolved"`, `adminReply: "Forged"`, or another user's `userId`, or attempts an `update` as a non-admin user |

#### How It Was Fixed
Firestore security rules for `/feedbackMessages/{messageId}` force all newly created documents to start with `status == 'open'`, `adminReply == ''`, `repliedAt == null`, `createdAt == request.time`, and `userId == '' || request.auth.uid`, while restricting all `update` and `delete` operations strictly to verified admins (`isAdmin()`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Spoofed `create` reaches `match /feedbackMessages/{messageId}` (`firestore.rules:299–305`) | Evaluated by `allow create` |
| 2 | Rules check `incoming().status == 'open' && incoming().adminReply == '' && incoming().repliedAt == null` (`firestore.rules:302–304`) | Spoofed fields fail equality check |
| 3 | Non-admin `update` reaches `firestore.rules:307–319` (`isAdmin()`) | Evaluated against admin allowlist / role check |
| 4 | Firestore rejects both spoofed `create` and unauthorized `update` | **Handled Safely — Integrity and admin reply authority preserved** |

#### Conclusion
**Fix Verified** - Visitors and users can submit new feedback safely without being able to forge replies, alter timestamps, read other users' private messages, or impersonate another user ID.
