export interface AudioFileSession {
  localFile: File;
  objectUrl: string;
  fileName: string; // Gemini Files API resource name e.g. files/abc123
  fileUri: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
}

export type WindowStatus = 'pending' | 'processing' | 'completed' | 'error';

export interface TranscriptWindow {
  index: number;
  startSeconds: number;
  endSeconds: number;
  status: WindowStatus;
  rawText: string;
  paragraphs: string[];
  hadDevanagari: boolean;
  strippedDevanagariCount: number;
  errorMessage?: string;
}

export type AppPhase =
  | 'idle'
  | 'uploading'
  | 'transcribing'
  | 'completed'
  | 'cancelled'
  | 'error';

export type ProcessingMode = 'sequential' | 'balanced' | 'fast';

export interface HistoryWindowSnapshot {
  index: number;
  startSeconds: number;
  endSeconds: number;
  paragraphs: string[];
  hadDevanagari: boolean;
  strippedDevanagariCount: number;
}

export interface TranscriptHistoryEntry {
  id: string;
  userId?: string;
  fileName: string;
  durationSeconds: number;
  sizeBytes: number;
  createdAt: number;
  expiresAt: number;
  windows: HistoryWindowSnapshot[];
}

export type UserRole = 'user' | 'admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  loginCount: number;
  createdAtMs: number;
  lastLoginAtMs: number;
}

export interface SiteVisitRecord {
  visitId: string;
  visitorId: string;
  userId: string;
  deviceType: 'mobile' | 'desktop';
  isAuthenticated: boolean;
  visitedAtMs: number;
}

export interface LoginEventRecord {
  eventId: string;
  userId: string;
  email: string;
  displayName: string;
  deviceType: 'mobile' | 'desktop';
  loggedInAtMs: number;
}

export type FeedbackCategory = 'error' | 'quality' | 'feature' | 'other';
export type FeedbackStatus = 'open' | 'resolved';

export interface FeedbackMessageRecord {
  messageId: string;
  userId: string;
  senderName: string;
  senderEmail: string;
  category: FeedbackCategory;
  message: string;
  status: FeedbackStatus;
  adminReply: string;
  createdAtMs: number;
  repliedAtMs: number | null;
}
