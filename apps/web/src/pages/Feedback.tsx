import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, sendFeedback, type FeedbackKind } from '../api';
import { useAuth } from '../auth';
import { Icon, type IconName } from '../ui/Icon';
import { BackHeader, BottomNav, Page, SiteFooter, StatusCard } from '../ui/Shell';

const KINDS: Array<[FeedbackKind, string, IconName]> = [
  ['idea', 'Idea or suggestion', 'lightbulb'],
  ['problem', 'Something is not working', 'error'],
  ['praise', 'Something you like', 'favorite'],
  ['other', 'Something else', 'chat'],
];

const PROMPTS: Record<FeedbackKind, string> = {
  idea: 'What would make MonKpa more useful for you?',
  problem: 'What happened, and what did you expect? Tell us which page and phone you used.',
  praise: 'What works well for you?',
  other: 'Tell us what is on your mind.',
};

/** Feedback and suggestions from anyone, signed in or not. Staff read them in the admin page. */
export function FeedbackPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const from = params.get('from') ?? '';
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (message.trim().length < 10) {
      setError('Write at least 10 characters so we understand.');
      return;
    }
    setBusy(true);
    try {
      await sendFeedback({ kind, message: message.trim(), page: from.startsWith('/') ? from : undefined, contact: user ? undefined : contact.trim() || undefined, website });
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Your feedback could not be sent. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <BackHeader title="Feedback" fallback="/" />
      <main className="page-enter flex-1 w-full md:max-w-2xl md:mx-auto px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md flex flex-col gap-gutter-md">
        {sent ? (
          <StatusCard
            icon="check_circle"
            title="Thank you for your feedback"
            action={
              <div className="flex flex-wrap justify-center gap-gutter-sm">
                <Link to={from.startsWith('/') ? from : '/'} className="press min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-lg hover:bg-light-primary-container">
                  Go back
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setSent(false);
                    setMessage('');
                  }}
                  className="press min-h-[44px] px-gutter-md rounded border border-light-outline text-light-on-surface font-label text-label-lg hover:border-light-primary"
                >
                  Send more
                </button>
              </div>
            }
          >
            The MonKpa team reads every message. It helps us decide what to fix and build next.
          </StatusCard>
        ) : (
          <form onSubmit={submit} noValidate className="animate-fade-up bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-headline-md text-light-on-surface">Help us improve MonKpa</h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">Tell us what works, what does not, or what you would like to see. You do not need an account.</p>
            </div>

            <fieldset className="flex flex-col gap-gutter-xs">
              <legend className="font-label text-label-md text-light-on-surface-variant mb-gutter-xs">What is it about?</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
                {KINDS.map(([value, label, icon]) => (
                  <label
                    key={value}
                    className={`press min-h-[44px] px-gutter-sm rounded border flex items-center gap-gutter-sm cursor-pointer transition-colors ${
                      kind === value ? 'border-light-primary bg-light-primary/5 text-light-on-surface' : 'border-light-outline-variant text-light-on-surface-variant hover:border-light-primary'
                    }`}
                  >
                    <input type="radio" name="kind" value={value} checked={kind === value} onChange={() => setKind(value)} className="sr-only" />
                    <Icon name={icon} className={`text-[20px] ${kind === value ? 'text-light-primary' : ''}`} />
                    <span className="font-body text-body-md">{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">Your message</span>
              <textarea
                rows={5}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={PROMPTS[kind]}
                className="w-full p-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
              />
              <span className="self-end font-body text-body-sm text-light-on-surface-variant tabular-nums">{message.trim().length}/2000</span>
            </label>

            {!user && (
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Phone or email (optional)</span>
                <input
                  type="text"
                  maxLength={100}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Only if you want us to reply"
                  className="w-full min-h-[44px] px-gutter-md rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                />
              </label>
            )}

            {/* Left empty by people; filled by simple bots. */}
            <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />

            {error && (
              <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm animate-fade-up">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-gutter-sm">
              <p className="font-body text-body-sm text-light-on-surface-variant">Do not share passwords or money details here.</p>
              <button type="submit" disabled={busy} className="press min-h-[44px] px-gutter-xl rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container hover:shadow-card transition disabled:opacity-60">
                {busy ? 'Sending…' : 'Send feedback'}
              </button>
            </div>
          </form>
        )}
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}
