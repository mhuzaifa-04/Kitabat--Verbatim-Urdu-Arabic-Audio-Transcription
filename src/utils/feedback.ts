import {
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  FeedbackCategory,
  FeedbackMessageRecord,
  FeedbackStatus,
} from '../types/transcription';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export async function submitFeedbackMessage(params: {
  userId?: string | null;
  senderName: string;
  senderEmail: string;
  category: FeedbackCategory;
  message: string;
}): Promise<FeedbackMessageRecord> {
  const senderName = params.senderName.trim().slice(0, 100);
  const senderEmail = params.senderEmail.trim().slice(0, 254);
  const message = params.message.trim().slice(0, 2000);
  const userId = params.userId ? params.userId.trim().slice(0, 128) : '';

  if (senderName.length < 1) {
    throw new Error('Please enter your name.');
  }
  if (!EMAIL_PATTERN.test(senderEmail)) {
    throw new Error('Please enter a valid reply email address.');
  }
  if (message.length < 5) {
    throw new Error('Please describe the issue or feedback (at least 5 characters).');
  }

  const messageId = crypto.randomUUID();
  const docPath = `feedbackMessages/${messageId}`;

  try {
    await setDoc(doc(db, 'feedbackMessages', messageId), {
      messageId,
      userId,
      senderName,
      senderEmail,
      category: params.category,
      message,
      status: 'open',
      adminReply: '',
      createdAt: serverTimestamp(),
      repliedAt: null,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }

  return {
    messageId,
    userId,
    senderName,
    senderEmail,
    category: params.category,
    message,
    status: 'open',
    adminReply: '',
    createdAtMs: Date.now(),
    repliedAtMs: null,
  };
}

export async function listUserFeedbackMessages(
  userId: string
): Promise<FeedbackMessageRecord[]> {
  if (!userId) return [];
  const colPath = 'feedbackMessages';
  try {
    const q = query(collection(db, colPath), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        return {
          messageId: String(d.messageId || docSnap.id),
          userId: String(d.userId || ''),
          senderName: String(d.senderName || ''),
          senderEmail: String(d.senderEmail || ''),
          category: (d.category as FeedbackCategory) || 'error',
          message: String(d.message || ''),
          status: d.status === 'resolved' ? 'resolved' : ('open' as FeedbackStatus),
          adminReply: String(d.adminReply || ''),
          createdAtMs: toMillisOrNull(d.createdAt) ?? Date.now(),
          repliedAtMs: toMillisOrNull(d.repliedAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function replyToFeedbackMessage(
  messageId: string,
  adminReply: string,
  status: FeedbackStatus
): Promise<void> {
  const safeReply = adminReply.trim().slice(0, 2000);
  const docPath = `feedbackMessages/${messageId}`;
  try {
    await updateDoc(doc(db, 'feedbackMessages', messageId), {
      adminReply: safeReply,
      status,
      repliedAt: safeReply ? serverTimestamp() : null,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}
