import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, answerConfirmLink, getConfirmLink, type ConfirmAnswer, type ConfirmLink } from '../api';
import { Icon } from '../ui/Icon';
import { Brand, Page, StatusCard } from '../ui/Shell';
import { confirmedLabel } from '../ui/format';
import { typeCopy } from '../ui/listingTypes';

type State = { kind: 'loading' } | { kind: 'ready'; link: ConfirmLink } | { kind: 'done'; answer: ConfirmAnswer; id: string } | { kind: 'problem'; status: number; message: string };

/**
 * The owner's one-tap answer from the SMS link (REQ-AVL-001): still free, taken, or edit.
 * No sign-in is needed; the link works once and for 72 hours.
 */
export function ConfirmPage() {
  const { token = '' } = useParams();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState<ConfirmAnswer | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getConfirmLink(token)
      .then((link) => setState({ kind: 'ready', link }))
      .catch((e) => setState({ kind: 'problem', status: e instanceof ApiError ? e.status : 0, message: e instanceof ApiError ? e.message : 'The link could not load. Check your connection and try again.' }));
  }, [token]);

  const answer = async (value: ConfirmAnswer, id: string) => {
    setBusy(value);
    setError('');
    try {
      await answerConfirmLink(token, value);
      setState({ kind: 'done', answer: value, id });
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) setState({ kind: 'problem', status: 410, message: e.message });
      else setError(e instanceof ApiError ? e.message : 'Your answer could not be sent. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page bottom={0}>
      <header className="px-gutter-md md:px-gutter-lg py-gutter-md border-b border-light-outline-variant bg-light-surface-container-lowest">
        <Brand />
      </header>
      <main className="flex-1 w-full max-w-lg mx-auto px-gutter-md py-gutter-xl flex flex-col gap-gutter-md">
        {state.kind === 'loading' && (
          <div className="flex flex-col gap-gutter-sm" aria-label="Loading">
            <span className="skeleton h-6 w-2/3 rounded" />
            <span className="skeleton h-40 rounded-md" />
          </div>
        )}

        {state.kind === 'problem' && (
          <StatusCard
            icon={state.status === 410 ? 'schedule' : 'link_off'}
            title={state.status === 410 ? 'This link can no longer be used' : 'This link is not valid'}
            action={
              <Link to="/my-listings" className="press min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-lg hover:bg-light-primary-container">
                Open My listings
              </Link>
            }
          >
            {state.message}
          </StatusCard>
        )}

        {state.kind === 'ready' && <Question link={state.link} busy={busy} onAnswer={(value) => void answer(value, state.link.listing.id)} />}

        {state.kind === 'done' && (
          <StatusCard
            icon={state.answer === 'available' ? 'check_circle' : 'task_alt'}
            title={state.answer === 'available' ? 'Thank you. Your listing stays up.' : 'Thank you. Your listing is closed.'}
            action={
              state.answer === 'available' ? (
                <Link to={`/listing/${state.id}`} className="font-label text-label-lg text-light-primary hover:underline">
                  View the listing
                </Link>
              ) : (
                <Link to="/create-listing" className="font-label text-label-lg text-light-primary hover:underline">
                  Post another listing
                </Link>
              )
            }
          >
            {state.answer === 'available'
              ? 'It moves back up in search. We will ask you again before it gets old.'
              : 'People will no longer see it in search. It stays in your history under My listings.'}
          </StatusCard>
        )}

        {error && (
          <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm animate-fade-up">
            {error}
          </p>
        )}
      </main>
    </Page>
  );
}

function Question({ link, busy, onAnswer }: { link: ConfirmLink; busy: ConfirmAnswer | null; onAnswer: (value: ConfirmAnswer) => void }) {
  const { listing } = link;
  const copy = typeCopy(listing.category.key);
  const stay = ['hotel', 'guest_house'].includes(listing.category.key);
  const food = ['restaurant', 'cook_shop'].includes(listing.category.key);
  const question = food ? 'Is this place still open?' : stay ? 'Are you still taking guests?' : `Is this ${copy.noun} still free?`;
  const yes = food || stay ? 'Yes, still open' : 'Yes, it is still free';
  const taken: [ConfirmAnswer, string] = food || stay ? ['withdrawn', 'No, take it down'] : listing.dealType === 'sale' ? ['sold', 'No, it is sold'] : ['rented', 'No, it is rented'];
  const button = 'press w-full min-h-[48px] px-gutter-md rounded font-label text-label-lg inline-flex items-center justify-center gap-gutter-xs transition-colors disabled:opacity-60';

  return (
    <section className="animate-fade-up bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
      <div className="flex flex-col gap-gutter-xs">
        <h1 className="font-headline text-headline-md text-light-on-surface">{question}</h1>
        <p className="font-body text-body-sm text-light-on-surface-variant">People keep calling about listings that are taken. Your answer keeps MonKpa accurate.</p>
      </div>
      <div className="p-gutter-md rounded bg-light-surface-container-low flex items-start gap-gutter-sm">
        <Icon name={copy.icon} className="text-light-primary text-[22px] shrink-0 mt-0.5" />
        <div className="flex flex-col min-w-0">
          <span className="font-title text-title-md text-light-on-surface">{listing.title}</span>
          <span className="font-body text-body-sm text-light-on-surface-variant">{listing.place}</span>
          <span className="font-body text-body-sm text-light-on-surface-variant">{confirmedLabel(listing.lastConfirmedAt, 'Last confirmed')}</span>
        </div>
      </div>
      <div className="flex flex-col gap-gutter-sm">
        <button type="button" disabled={Boolean(busy)} onClick={() => onAnswer('available')} className={`${button} bg-light-primary text-light-on-primary hover:bg-light-primary-container`}>
          <Icon name="check_circle" className="text-[20px]" />
          {busy === 'available' ? 'Sending…' : yes}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => onAnswer(taken[0])} className={`${button} border border-light-outline text-light-on-surface hover:border-light-primary hover:bg-light-primary/5`}>
          {busy === taken[0] ? 'Sending…' : taken[1]}
        </button>
        <Link to={`/my-listings/${listing.id}/edit`} className="press text-center min-h-[44px] inline-flex items-center justify-center font-label text-label-lg text-light-primary hover:underline">
          Change the price or details
        </Link>
      </div>
      <p className="font-body text-body-sm text-light-on-surface-variant">This link works once and expires {new Date(link.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.</p>
    </section>
  );
}
