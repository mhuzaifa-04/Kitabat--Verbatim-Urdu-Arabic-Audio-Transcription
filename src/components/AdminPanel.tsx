import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Mail,
  Monitor,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Users,
} from 'lucide-react';
import type {
  FeedbackMessageRecord,
  LoginEventRecord,
  SiteVisitRecord,
  UserProfile,
} from '../types/transcription';
import { fetchAdminDashboardData } from '../utils/analytics';
import { replyToFeedbackMessage } from '../utils/feedback';

interface AdminPanelProps {
  onBackToStudio: () => void;
}

type AdminTab = 'users' | 'logins' | 'visits' | 'feedback';

function formatDateTime(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnly(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function AdminPanel({ onBackToStudio }: AdminPanelProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [visits, setVisits] = useState<SiteVisitRecord[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEventRecord[]>([]);
  const [feedbackMessages, setFeedbackMessages] = useState<FeedbackMessageRecord[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingReplyId, setSavingReplyId] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const loadAnalytics = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchAdminDashboardData();
      setUsers(data.users);
      setVisits(data.visits);
      setLoginEvents(data.loginEvents);
      setFeedbackMessages(data.feedbackMessages);
      const initialDrafts: Record<string, string> = {};
      for (const msg of data.feedbackMessages) {
        initialDrafts[msg.messageId] = msg.adminReply || '';
      }
      setReplyDrafts(initialDrafts);
    } catch (err) {
      let msg = 'Unable to load analytics data.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          msg = parsed.error || err.message;
        } catch {
          msg = err.message;
        }
      }
      setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics(false);
  }, [loadAnalytics]);

  const handleSaveReply = async (item: FeedbackMessageRecord) => {
    const draft = (replyDrafts[item.messageId] ?? '').trim();
    if (!draft) return;
    setSavingReplyId(item.messageId);
    setError(null);
    try {
      await replyToFeedbackMessage(item.messageId, draft, 'resolved');
      setFeedbackMessages((prev) =>
        prev.map((m) =>
          m.messageId === item.messageId
            ? { ...m, adminReply: draft, status: 'resolved', repliedAtMs: Date.now() }
            : m
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reply.');
    } finally {
      setSavingReplyId(null);
    }
  };

  const metrics = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const totalVisits = visits.length;
    const todayVisits = visits.filter((v) => v.visitedAtMs >= todayMs).length;
    const uniqueVisitors = new Set(visits.map((v) => v.visitorId).filter(Boolean)).size;
    const mobileVisits = visits.filter((v) => v.deviceType === 'mobile').length;
    const desktopVisits = totalVisits - mobileVisits;
    const mobilePct = totalVisits > 0 ? Math.round((mobileVisits / totalVisits) * 100) : 0;

    const totalUsers = users.length;
    const activeTodayUsers = users.filter((u) => u.lastLoginAtMs >= todayMs).length;
    const totalLoginsFromUsers = users.reduce((sum, u) => sum + (u.loginCount || 0), 0);
    const totalLoginSessions = Math.max(totalLoginsFromUsers, loginEvents.length);
    const todayLogins = loginEvents.filter((e) => e.loggedInAtMs >= todayMs).length;
    const openFeedbackCount = feedbackMessages.filter((f) => f.status === 'open').length;

    return {
      totalVisits,
      todayVisits,
      uniqueVisitors,
      mobileVisits,
      desktopVisits,
      mobilePct,
      totalUsers,
      activeTodayUsers,
      totalLoginSessions,
      todayLogins,
      openFeedbackCount,
    };
  }, [users, visits, loginEvents, feedbackMessages]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    if (!normalizedQuery) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(normalizedQuery) ||
        u.email.toLowerCase().includes(normalizedQuery) ||
        u.role.toLowerCase().includes(normalizedQuery)
    );
  }, [users, normalizedQuery]);

  const filteredLogins = useMemo(() => {
    if (!normalizedQuery) return loginEvents;
    return loginEvents.filter(
      (e) =>
        e.displayName.toLowerCase().includes(normalizedQuery) ||
        e.email.toLowerCase().includes(normalizedQuery) ||
        e.deviceType.toLowerCase().includes(normalizedQuery)
    );
  }, [loginEvents, normalizedQuery]);

  const filteredVisits = useMemo(() => {
    if (!normalizedQuery) return visits;
    return visits.filter(
      (v) =>
        v.deviceType.toLowerCase().includes(normalizedQuery) ||
        v.visitorId.toLowerCase().includes(normalizedQuery) ||
        (v.isAuthenticated ? 'signed in' : 'guest').includes(normalizedQuery)
    );
  }, [visits, normalizedQuery]);

  const filteredFeedback = useMemo(() => {
    if (!normalizedQuery) return feedbackMessages;
    return feedbackMessages.filter(
      (f) =>
        f.senderName.toLowerCase().includes(normalizedQuery) ||
        f.senderEmail.toLowerCase().includes(normalizedQuery) ||
        f.message.toLowerCase().includes(normalizedQuery) ||
        f.status.toLowerCase().includes(normalizedQuery)
    );
  }, [feedbackMessages, normalizedQuery]);

  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Admin Top Bar Contract */}
      <div className="mb-6 flex flex-col gap-4 border-b border-[#E6E3DC] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">
            Studio / Admin Analytics
          </p>
          <h1
            className="font-display mt-1 text-2xl font-semibold tracking-tight text-[#18181B] sm:text-3xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Visitors, Logins &amp; Feedback
          </h1>
          <p className="mt-1 text-xs text-[#57534E]">
            Live visit telemetry, authenticated user sessions, and user support messages. Private
            user transcripts remain isolated and unreadable from this console.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToStudio}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#E6E3DC] bg-white px-4 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Studio</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAnalytics(true)}
            disabled={loading || refreshing}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm text-red-900"
        >
          {error}
        </div>
      )}

      {/* 4-Card Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-[#57534E]">Total Visits</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] sm:text-3xl">
            {loading ? '—' : metrics.totalVisits}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-[#57534E]">
            {loading ? 'Loading...' : `${metrics.todayVisits} today · ${metrics.uniqueVisitors} unique`}
          </p>
        </div>

        <div className="rounded-xl border border-[#E6E3DC] bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-[#57534E]">Registered Users</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] sm:text-3xl">
            {loading ? '—' : metrics.totalUsers}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-[#57534E]">
            {loading ? 'Loading...' : `${metrics.activeTodayUsers} active today`}
          </p>
        </div>

        <div className="rounded-xl border border-[#E6E3DC] bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-[#57534E]">Total Logins</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] sm:text-3xl">
            {loading ? '—' : metrics.totalLoginSessions}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-[#57534E]">
            {loading ? 'Loading...' : `${metrics.todayLogins} sessions today`}
          </p>
        </div>

        <div className="rounded-xl border border-[#E6E3DC] bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-[#57534E]">Mobile Share &amp; Inbox</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] sm:text-3xl">
            {loading ? '—' : `${metrics.mobilePct}%`}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-[#57534E]">
            {loading
              ? 'Loading...'
              : `${metrics.mobileVisits} mob · ${metrics.openFeedbackCount} open msgs`}
          </p>
        </div>
      </div>

      {/* Filter Tabs + Search Bar */}
      <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Analytics views"
          className="grid grid-cols-2 gap-1 rounded-xl border border-[#E6E3DC] bg-white p-1 sm:inline-flex"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'users'}
            onClick={() => setActiveTab('users')}
            className={`min-h-[44px] rounded-lg px-3 text-xs font-medium transition-colors duration-150 sm:px-4 ${
              activeTab === 'users'
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#18181B]'
            }`}
          >
            Users ({users.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'logins'}
            onClick={() => setActiveTab('logins')}
            className={`min-h-[44px] rounded-lg px-3 text-xs font-medium transition-colors duration-150 sm:px-4 ${
              activeTab === 'logins'
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#18181B]'
            }`}
          >
            Logins ({loginEvents.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'visits'}
            onClick={() => setActiveTab('visits')}
            className={`min-h-[44px] rounded-lg px-3 text-xs font-medium transition-colors duration-150 sm:px-4 ${
              activeTab === 'visits'
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#18181B]'
            }`}
          >
            Visits ({visits.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'feedback'}
            onClick={() => setActiveTab('feedback')}
            className={`min-h-[44px] rounded-lg px-3 text-xs font-medium transition-colors duration-150 sm:px-4 ${
              activeTab === 'feedback'
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#18181B]'
            }`}
          >
            Feedback ({feedbackMessages.length})
          </button>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by email, name, or text..."
            aria-label="Filter analytics records"
            className="min-h-[44px] w-full rounded-xl border border-[#E6E3DC] bg-white pr-4 pl-10 text-sm text-[#18181B] placeholder:text-[#78716C] focus:border-[#0F5C4D] focus:outline-none"
          />
        </div>
      </div>

      {/* Data Content Area */}
      <div className="mt-4 rounded-xl border border-[#E6E3DC] bg-white">
        {loading ? (
          <div className="divide-y divide-[#E6E3DC]">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="space-y-2">
                  <div className="h-4 w-40 animate-pulse rounded bg-[#F2EFE9]" />
                  <div className="h-3 w-56 animate-pulse rounded bg-[#FAF9F6]" />
                </div>
                <div className="h-4 w-16 animate-pulse rounded bg-[#F2EFE9]" />
              </div>
            ))}
          </div>
        ) : activeTab === 'users' ? (
          filteredUsers.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Users className="mx-auto h-6 w-6 text-[#57534E]" />
              <p className="mt-2 text-sm text-[#57534E]">
                No user accounts match the current filter.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] bg-[#FAF9F6] text-xs font-medium text-[#57534E]">
                      <th className="px-5 py-3">User</th>
                      <th className="px-5 py-3">Email</th>
                      <th className="px-5 py-3">Role</th>
                      <th className="px-5 py-3 text-right">Logins</th>
                      <th className="px-5 py-3 text-right">Last Login</th>
                      <th className="px-5 py-3 text-right">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-[#FAF9F6]">
                        <td className="px-5 py-3 font-medium text-[#18181B]">
                          <div className="flex items-center gap-2.5">
                            {u.photoURL ? (
                              <img
                                src={u.photoURL}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-7 w-7 rounded-full object-cover"
                              />
                            ) : (
                              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F2EFE9] text-xs font-semibold text-[#0F5C4D]">
                                {u.displayName.charAt(0).toUpperCase()}
                              </span>
                            )}
                            <span className="truncate max-w-[180px]">{u.displayName}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-[#57534E]">{u.email}</td>
                        <td className="px-5 py-3 text-xs font-medium">
                          <span className={u.role === 'admin' ? 'text-[#0F5C4D]' : 'text-[#57534E]'}>
                            {u.role === 'admin' ? 'Admin' : 'Member'}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#18181B]">
                          {u.loginCount}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#57534E]">
                          {formatDateTime(u.lastLoginAtMs)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#57534E]">
                          {formatDateOnly(u.createdAtMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#E6E3DC] md:hidden">
                {filteredUsers.map((u) => (
                  <div key={u.uid} className="space-y-1.5 px-4 py-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[#18181B]">
                        {u.displayName}
                      </span>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          u.role === 'admin' ? 'text-[#0F5C4D]' : 'text-[#57534E]'
                        }`}
                      >
                        {u.role === 'admin' ? 'Admin' : 'Member'}
                      </span>
                    </div>
                    <p className="truncate font-mono text-xs text-[#57534E]">{u.email}</p>
                    <p className="font-mono text-xs tabular-nums text-[#57534E]">
                      {u.loginCount} logins · Last: {formatDateTime(u.lastLoginAtMs)}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )
        ) : activeTab === 'logins' ? (
          filteredLogins.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#57534E]">
              No login events match the current filter.
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] bg-[#FAF9F6] text-xs font-medium text-[#57534E]">
                      <th className="px-5 py-3">User</th>
                      <th className="px-5 py-3">Email</th>
                      <th className="px-5 py-3">Device</th>
                      <th className="px-5 py-3 text-right">Signed In At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {filteredLogins.map((ev) => (
                      <tr key={ev.eventId} className="hover:bg-[#FAF9F6]">
                        <td className="px-5 py-3 font-medium text-[#18181B]">{ev.displayName}</td>
                        <td className="px-5 py-3 font-mono text-xs text-[#57534E]">{ev.email}</td>
                        <td className="px-5 py-3 text-xs text-[#57534E]">
                          <span className="inline-flex items-center gap-1.5">
                            {ev.deviceType === 'mobile' ? (
                              <Smartphone className="h-3.5 w-3.5 text-[#0F5C4D]" />
                            ) : (
                              <Monitor className="h-3.5 w-3.5 text-[#57534E]" />
                            )}
                            <span className="capitalize">{ev.deviceType}</span>
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#57534E]">
                          {formatDateTime(ev.loggedInAtMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#E6E3DC] md:hidden">
                {filteredLogins.map((ev) => (
                  <div key={ev.eventId} className="space-y-1 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-[#18181B]">
                        {ev.displayName}
                      </span>
                      <span className="text-xs capitalize text-[#57534E] shrink-0">
                        {ev.deviceType}
                      </span>
                    </div>
                    <p className="truncate font-mono text-xs text-[#57534E]">{ev.email}</p>
                    <p className="font-mono text-xs tabular-nums text-[#57534E]">
                      {formatDateTime(ev.loggedInAtMs)}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )
        ) : activeTab === 'visits' ? (
          filteredVisits.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#57534E]">
              No visit logs match the current filter.
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] bg-[#FAF9F6] text-xs font-medium text-[#57534E]">
                      <th className="px-5 py-3">Visitor Session</th>
                      <th className="px-5 py-3">Device</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Visited At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {filteredVisits.map((v) => (
                      <tr key={v.visitId} className="hover:bg-[#FAF9F6]">
                        <td className="px-5 py-3 font-mono text-xs text-[#18181B]">
                          {v.visitorId.slice(0, 12)}…
                        </td>
                        <td className="px-5 py-3 text-xs text-[#57534E]">
                          <span className="inline-flex items-center gap-1.5">
                            {v.deviceType === 'mobile' ? (
                              <Smartphone className="h-3.5 w-3.5 text-[#0F5C4D]" />
                            ) : (
                              <Monitor className="h-3.5 w-3.5 text-[#57534E]" />
                            )}
                            <span className="capitalize">{v.deviceType}</span>
                          </span>
                        </td>
                        <td className="px-5 py-3 text-xs">
                          <span
                            className={
                              v.isAuthenticated ? 'font-medium text-[#0F5C4D]' : 'text-[#57534E]'
                            }
                          >
                            {v.isAuthenticated ? 'Signed in' : 'Guest visitor'}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#57534E]">
                          {formatDateTime(v.visitedAtMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#E6E3DC] md:hidden">
                {filteredVisits.map((v) => (
                  <div key={v.visitId} className="flex items-center justify-between gap-3 px-4 py-3.5">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium text-[#18181B]">
                        {v.visitorId.slice(0, 10)}… ·{' '}
                        <span className="capitalize">{v.deviceType}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-[#57534E]">
                        {v.isAuthenticated ? 'Signed in' : 'Guest visitor'}
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#57534E] shrink-0">
                      {formatDateTime(v.visitedAtMs)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )
        ) : filteredFeedback.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#57534E]">
            No user feedback messages yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E6E3DC]">
            {filteredFeedback.map((item) => {
              const draft = replyDrafts[item.messageId] ?? '';
              const mailReplyHref = `mailto:${item.senderEmail}?subject=${encodeURIComponent(
                `Re: Kitabat Feedback (${item.category})`
              )}&body=${encodeURIComponent(
                draft || `Assalamu Alaikum ${item.senderName},\n\nThank you for reporting this issue on Kitabat.`
              )}`;

              return (
                <div key={item.messageId} className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-[#18181B]">
                        {item.senderName}
                      </span>{' '}
                      <span className="font-mono text-xs text-[#57534E]">
                        ({item.senderEmail})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          item.status === 'resolved' ? 'text-[#0F5C4D]' : 'text-amber-700'
                        }`}
                      >
                        {item.status === 'resolved' && <CheckCircle2 className="h-3.5 w-3.5" />}
                        <span className="capitalize">{item.status}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#57534E]">
                        {formatDateTime(item.createdAtMs)}
                      </span>
                    </div>
                  </div>

                  <p className="text-sm leading-relaxed text-[#18181B]">{item.message}</p>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      maxLength={2000}
                      value={draft}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({
                          ...prev,
                          [item.messageId]: e.target.value,
                        }))
                      }
                      placeholder="Write an in-app reply to mark resolved..."
                      className="min-h-[44px] flex-1 rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 text-sm text-[#18181B] placeholder:text-[#78716C] focus:border-[#0F5C4D] focus:bg-white focus:outline-none"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!draft.trim() || savingReplyId === item.messageId}
                        onClick={() => void handleSaveReply(item)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#0F5C4D] px-4 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] disabled:opacity-45 whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>
                          {savingReplyId === item.messageId ? 'Saving...' : 'Save Reply'}
                        </span>
                      </button>

                      <a
                        href={mailReplyHref}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E6E3DC] bg-white px-4 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] whitespace-nowrap"
                      >
                        <Mail className="h-3.5 w-3.5 text-[#0F5C4D]" />
                        <span>Email Reply</span>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
