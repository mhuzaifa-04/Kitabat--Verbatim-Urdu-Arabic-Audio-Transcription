import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, MessageSquare, Send } from 'lucide-react';
import { ADMIN_EMAIL } from '../lib/firebase';
import type { FeedbackCategory, FeedbackMessageRecord } from '../types/transcription';
import { listUserFeedbackMessages, submitFeedbackMessage } from '../utils/feedback';

interface FeedbackSectionProps {
  userId?: string | null;
  defaultName?: string | null;
  defaultEmail?: string | null;
}

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  error: 'Error / Bug Report',
  quality: 'Transcription Script Issue',
  feature: 'Feature Request',
  other: 'General Message',
};

export function FeedbackSection({
  userId,
  defaultName,
  defaultEmail,
}: FeedbackSectionProps) {
  const [senderName, setSenderName] = useState(defaultName || '');
  const [senderEmail, setSenderEmail] = useState(defaultEmail || '');
  const [category, setCategory] = useState<FeedbackCategory>('error');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const [myMessages, setMyMessages] = useState<FeedbackMessageRecord[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);

  useEffect(() => {
    if (defaultName && !senderName) {
      setSenderName(defaultName);
    }
  }, [defaultName, senderName]);

  useEffect(() => {
    if (defaultEmail && !senderEmail) {
      setSenderEmail(defaultEmail);
    }
  }, [defaultEmail, senderEmail]);

  const loadMyMessages = useCallback(async () => {
    if (!userId) {
      setMyMessages([]);
      return;
    }
    setLoadingMine(true);
    try {
      const items = await listUserFeedbackMessages(userId);
      setMyMessages(items);
    } catch {
      // Handled silently if user hasn't verified yet
    } finally {
      setLoadingMine(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadMyMessages();
  }, [loadMyMessages]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(false);
    setSubmitting(true);

    try {
      const created = await submitFeedbackMessage({
        userId: userId ?? null,
        senderName,
        senderEmail,
        category,
        message,
      });
      setMessage('');
      setSubmitSuccess(true);
      if (userId) {
        setMyMessages((prev) => [created, ...prev]);
      }
    } catch (err) {
      let msg = 'Unable to send your message right now.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          msg = parsed.error || err.message;
        } catch {
          msg = err.message;
        }
      }
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const mailtoHref = `mailto:${ADMIN_EMAIL}?subject=${encodeURIComponent(
    `[Kitabat Feedback] ${CATEGORY_LABELS[category]}`
  )}&body=${encodeURIComponent(message ? `${message}\n\nFrom: ${senderName || 'User'}` : '')}`;

  return (
    <section
      id="feedback"
      className="mx-auto mt-14 max-w-6xl border-t border-[#E6E3DC] px-4 pt-12 sm:px-6"
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">
            Support &amp; Feedback
          </p>
          <h2
            className="font-display mt-2 text-2xl font-semibold tracking-tight text-[#18181B]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Report an error or send a message
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#18181B]">
            If any kind of problem occurs, you can send your feedback here and it will be resolved
            as soon as possible.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
            Share details about any upload issue, audio format error, or script formatting concern.
            Signed-in users can also view replies directly below, or email{' '}
            <a
              href={mailtoHref}
              className="font-mono text-[#0F5C4D] underline underline-offset-4 hover:text-[#0B463A]"
            >
              {ADMIN_EMAIL}
            </a>{' '}
            for a direct email reply.
          </p>

          <div className="mt-6">
            <a
              href={mailtoHref}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E6E3DC] bg-white px-4 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]"
            >
              <Mail className="h-4 w-4 text-[#0F5C4D]" />
              <span>Send Direct Email</span>
            </a>
          </div>
        </div>

        <div className="lg:col-span-7">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-2xl border border-[#E6E3DC] bg-white p-5 sm:p-7"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="feedback-name"
                  className="mb-1.5 block text-xs font-medium text-[#18181B]"
                >
                  Your Name
                </label>
                <input
                  id="feedback-name"
                  type="text"
                  required
                  maxLength={100}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Enter your name"
                  className="min-h-[44px] w-full rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 text-sm text-[#18181B] placeholder:text-[#78716C] focus:border-[#0F5C4D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="feedback-email"
                  className="mb-1.5 block text-xs font-medium text-[#18181B]"
                >
                  Reply Email
                </label>
                <input
                  id="feedback-email"
                  type="email"
                  required
                  maxLength={254}
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 text-sm text-[#18181B] placeholder:text-[#78716C] focus:border-[#0F5C4D] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4">
              <label
                htmlFor="feedback-category"
                className="mb-1.5 block text-xs font-medium text-[#18181B]"
              >
                Topic
              </label>
              <select
                id="feedback-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
                className="min-h-[44px] w-full rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 text-sm text-[#18181B] focus:border-[#0F5C4D] focus:bg-white focus:outline-none"
              >
                <option value="error">Error / Bug Report</option>
                <option value="quality">Transcription Script Issue</option>
                <option value="feature">Feature Request</option>
                <option value="other">General Message</option>
              </select>
            </div>

            <div className="mt-4">
              <label
                htmlFor="feedback-message"
                className="mb-1.5 block text-xs font-medium text-[#18181B]"
              >
                Message or Error Details
              </label>
              <textarea
                id="feedback-message"
                required
                minLength={5}
                maxLength={2000}
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what happened or share your feedback..."
                className="w-full rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 py-3 text-sm text-[#18181B] placeholder:text-[#78716C] focus:border-[#0F5C4D] focus:bg-white focus:outline-none"
              />
            </div>

            {submitError && (
              <p role="alert" className="mt-3 text-xs text-red-700">
                {submitError}
              </p>
            )}

            {submitSuccess && (
              <div className="mt-3 flex items-center gap-2 text-xs font-medium text-[#0F5C4D]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Message sent! Mohammad Huzaifa will review and resolve it as soon as possible.
                </span>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-xs tabular-nums text-[#57534E]">
                {message.length}/2000 characters
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F5C4D] px-5 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:w-auto"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{submitting ? 'Sending...' : 'Send Feedback'}</span>
              </button>
            </div>
          </form>

          {userId && (loadingMine || myMessages.length > 0) && (
            <div className="mt-5 rounded-2xl border border-[#E6E3DC] bg-white p-5">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#18181B]">
                <MessageSquare className="h-4 w-4 text-[#0F5C4D]" />
                <span>Your Sent Messages &amp; Replies</span>
              </div>
              {loadingMine ? (
                <p className="text-xs text-[#57534E]">Loading your messages...</p>
              ) : (
                <div className="divide-y divide-[#E6E3DC]">
                  {myMessages.map((item) => (
                    <div key={item.messageId} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#18181B]">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        <span
                          className={`font-mono text-xs ${
                            item.status === 'resolved' ? 'text-[#0F5C4D]' : 'text-[#57534E]'
                          }`}
                        >
                          {item.status === 'resolved' ? 'Resolved' : 'Open'} ·{' '}
                          {new Date(item.createdAtMs).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-[#57534E]">{item.message}</p>
                      {item.adminReply && (
                        <div className="mt-2.5 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 py-2.5">
                          <p className="text-xs font-semibold text-[#0F5C4D]">
                            Reply from Mohammad Huzaifa
                          </p>
                          <p className="mt-1 text-sm text-[#18181B]">{item.adminReply}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
