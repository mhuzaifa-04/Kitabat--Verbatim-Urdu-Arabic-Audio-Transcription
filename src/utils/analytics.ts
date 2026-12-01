import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { ADMIN_EMAIL, OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  FeedbackCategory,
  FeedbackMessageRecord,
  LoginEventRecord,
  SiteVisitRecord,
  UserProfile,
  UserRole,
} from '../types/transcription';

const VISITOR_ID_STORAGE_KEY = 'kitabat_visitor_id_v1';
const SESSION_VISIT_RECORDED_KEY = 'kitabat_visit_recorded_v1';

export function getDeviceType(): 'mobile' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const narrow = window.innerWidth < 768;
  const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
  return narrow || mobileUa ? 'mobile' : 'desktop';
}

export function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{1,128}$/.test(existing)) {
      return existing;
    }
    const created = crypto.randomUUID();
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

export async function recordPageVisitOncePerSession(userUid?: string | null): Promise<void> {
  try {
    if (sessionStorage.getItem(SESSION_VISIT_RECORDED_KEY) === '1') {
      return;
    }
    sessionStorage.setItem(SESSION_VISIT_RECORDED_KEY, '1');
  } catch {
    // Continue if sessionStorage is restricted
  }

  const visitId = crypto.randomUUID();
  const visitorId = getOrCreateVisitorId();
  const deviceType = getDeviceType();
  const isAuthenticated = Boolean(userUid);

  try {
    await setDoc(doc(db, 'siteVisits', visitId), {
      visitId,
      visitorId,
      userId: isAuthenticated && userUid ? userUid : '',
      deviceType,
      isAuthenticated,
      visitedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Unable to record page visit:', err);
  }
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) {
    return ts.toMillis();
  }
  if (
    ts &&
    typeof ts === 'object' &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function toMillisOrNull(ts: unknown): number | null {
  if (!ts) return null;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (
    typeof ts === 'object' &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return null;
}

export async function syncUserLoginSession(
  firebaseUser: User,
  isNewSignInSession: boolean
): Promise<{ profile: UserProfile; isAdmin: boolean }> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').trim().slice(0, 254);
  const displayName = (
    firebaseUser.displayName?.trim() ||
    email.split('@')[0] ||
    'Kitabat User'
  ).slice(0, 120);
  const photoURL = (firebaseUser.photoURL || '').slice(0, 500);
  const isBootstrappedAdmin =
    Boolean(firebaseUser.emailVerified) && email.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  let finalRole: UserRole = isBootstrappedAdmin ? 'admin' : 'user';
  let loginCount = 1;
  let createdAtMs = Date.now();
  let lastLoginAtMs = Date.now();

  if (!existingSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid,
        email,
        displayName,
        photoURL,
        role: finalRole,
        loginCount: 1,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }
  } else {
    const data = existingSnap.data() as {
      role?: UserRole;
      loginCount?: number;
      createdAt?: unknown;
      lastLoginAt?: unknown;
    };
    const currentCount = typeof data.loginCount === 'number' && data.loginCount >= 1 ? data.loginCount : 1;
    finalRole = data.role === 'admin' || isBootstrappedAdmin ? 'admin' : 'user';
    createdAtMs = toMillis(data.createdAt);
    lastLoginAtMs = toMillis(data.lastLoginAt);

    if (isNewSignInSession) {
      loginCount = currentCount + 1;
      lastLoginAtMs = Date.now();
      try {
        await updateDoc(userRef, {
          email,
          displayName,
          photoURL,
          loginCount,
          lastLoginAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    } else {
      loginCount = currentCount;
      try {
        await updateDoc(userRef, {
          email,
          displayName,
          photoURL,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    }
  }

  if (isNewSignInSession) {
    const eventId = crypto.randomUUID();
    const eventPath = `loginEvents/${eventId}`;
    try {
      await setDoc(doc(db, 'loginEvents', eventId), {
        eventId,
        userId: uid,
        email,
        displayName,
        deviceType: getDeviceType(),
        loggedInAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, eventPath);
    }
  }

  let hasAdminGrant = false;
  if (!isBootstrappedAdmin && finalRole !== 'admin') {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      hasAdminGrant = adminSnap.exists();
    } catch {
      hasAdminGrant = false;
    }
  }

  const isAdmin = isBootstrappedAdmin || finalRole === 'admin' || hasAdminGrant;

  return {
    profile: {
      uid,
      email,
      displayName,
      photoURL,
      role: isAdmin ? 'admin' : 'user',
      loginCount,
      createdAtMs,
      lastLoginAtMs,
    },
    isAdmin,
  };
}

export interface AdminDashboardData {
  users: UserProfile[];
  visits: SiteVisitRecord[];
  loginEvents: LoginEventRecord[];
  feedbackMessages: FeedbackMessageRecord[];
}

export async function fetchAdminDashboardData(): Promise<AdminDashboardData> {
  const usersPromise = getDocs(
    query(collection(db, 'users'), orderBy('lastLoginAt', 'desc'), limit(250))
  ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'users'));

  const visitsPromise = getDocs(
    query(collection(db, 'siteVisits'), orderBy('visitedAt', 'desc'), limit(500))
  ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'siteVisits'));

  const loginEventsPromise = getDocs(
    query(collection(db, 'loginEvents'), orderBy('loggedInAt', 'desc'), limit(250))
  ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'loginEvents'));

  const feedbackPromise = getDocs(
    query(collection(db, 'feedbackMessages'), orderBy('createdAt', 'desc'), limit(200))
  ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'feedbackMessages'));

  const [usersSnap, visitsSnap, loginsSnap, feedbackSnap] = await Promise.all([
    usersPromise,
    visitsPromise,
    loginEventsPromise,
    feedbackPromise,
  ]);

  const users: UserProfile[] = usersSnap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    return {
      uid: String(d.uid || docSnap.id),
      email: String(d.email || ''),
      displayName: String(d.displayName || 'User'),
      photoURL: String(d.photoURL || ''),
      role: d.role === 'admin' ? 'admin' : 'user',
      loginCount: typeof d.loginCount === 'number' ? d.loginCount : 1,
      createdAtMs: toMillis(d.createdAt),
      lastLoginAtMs: toMillis(d.lastLoginAt),
    };
  });

  const visits: SiteVisitRecord[] = visitsSnap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    return {
      visitId: String(d.visitId || docSnap.id),
      visitorId: String(d.visitorId || ''),
      userId: String(d.userId || ''),
      deviceType: d.deviceType === 'mobile' ? 'mobile' : 'desktop',
      isAuthenticated: Boolean(d.isAuthenticated),
      visitedAtMs: toMillis(d.visitedAt),
    };
  });

  const loginEvents: LoginEventRecord[] = loginsSnap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    return {
      eventId: String(d.eventId || docSnap.id),
      userId: String(d.userId || ''),
      email: String(d.email || ''),
      displayName: String(d.displayName || 'User'),
      deviceType: d.deviceType === 'mobile' ? 'mobile' : 'desktop',
      loggedInAtMs: toMillis(d.loggedInAt),
    };
  });

  const feedbackMessages: FeedbackMessageRecord[] = feedbackSnap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    return {
      messageId: String(d.messageId || docSnap.id),
      userId: String(d.userId || ''),
      senderName: String(d.senderName || ''),
      senderEmail: String(d.senderEmail || ''),
      category: (d.category as FeedbackCategory) || 'error',
      message: String(d.message || ''),
      status: d.status === 'resolved' ? 'resolved' : 'open',
      adminReply: String(d.adminReply || ''),
      createdAtMs: toMillis(d.createdAt),
      repliedAtMs: toMillisOrNull(d.repliedAt),
    };
  });

  return { users, visits, loginEvents, feedbackMessages };
}
