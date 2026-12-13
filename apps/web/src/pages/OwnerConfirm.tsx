import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, answerOwnerConfirm, getOwnerConfirm, type OwnerConfirmView } from '../api';
import { Icon } from '../ui/Icon';
import { Brand, Page, StatusCard } from '../ui/Shell';
import { priceLabel, shortDate } from '../ui/format';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; view: OwnerConfirmView }
  | { kind: 'done'; answer: 'confirmed' | 'declined' }
  | { kind: 'problem'; status: number; message: string };

/**
 * The owner's answer when a field agent listed their place (spec: "lists the room on the owner's
 * behalf › the owner gets an SMS to confirm"). No sign-in: the link came to their phone.
 */
export function OwnerConfirmPage() {
  const { token = '' } = useParams();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState<'confirm' | 'decline' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getOwnerConfirm(token)
      .then((view) => setState(view.answer ? { kind: 'done', answer: view.answer } : { kind: 'ready', view }))
      .catch((e) => setState({ kind: 'problem', status: e instanceof ApiError ? e.status : 0, message: e instanceof ApiError ? e.message : 'The link could not load. Check your connection and try again.' }));
  }, [token]);

  const answer = async (value: 'confirm' | 'decline') => {
    setBusy(value);
    setError('');
    try {
      const result = await answerOwnerConfirm(token, value);
      setState({ kind: 'done', answer: result.answer });
    } catch (e) {
      if (e instanceof ApiError && (e.status === 410 || e.status === 409)) setState({ kind: 'problem', status: e.status, message: e.message });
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
          <StatusCard icon={state.status === 410 ? 'schedule' : 'link_off'} title={state.status === 410 ? 'This link has expired' : state.status === 409 ? 'Already answered' : 'This link is not valid'}>
            {state.message}
          </StatusCard>
        )}

        {state.kind === 'done' && (
          <div data-owner-answer={state.answer}>
            <StatusCard
              icon={state.answer === 'confirmed' ? 'check_circle' : 'info'}
              title={state.answer === 'confirmed' ? 'Thank you. Your listing is confirmed.' : 'Thank you. The listing was withdrawn.'}
              action={
                state.answer === 'confirmed' ? (
                  <Link to="/sign-in?next=/my-listings" className="press min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-lg">
                    Sign in to see it
                  </Link>
                ) : undefined
              }
            >
              {state.answer === 'confirmed'
                ? 'MonKpa checks every listing before it goes live. People who sign in will be able to call you. Every two weeks MonKpa asks you by SMS if the room is still free.'
                : 'It will not be shown to anyone. If someone listed your place without asking you, tell MonKpa through the Feedback page.'}
            </StatusCard>
          </div>
        )}

        {state.kind === 'ready' && (
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col" data-owner-confirm>
            {state.view.listing.photos[0] && <img src={state.view.listing.photos[0]} alt="" className="w-full h-48 object-cover bg-light-surface-container-high" />}
            <div className="p-gutter-md flex flex-col gap-gutter-sm">
              <p className="font-body text-body-md text-light-on-surface">
                <strong>{state.view.agentName}</strong> from MonKpa listed this place for you ({state.view.method.toLowerCase()}, {shortDate(state.view.consentAt)}).
              </p>
              <h1 className="font-headline text-headline-md text-light-on-surface">{state.view.listing.title}</h1>
              <span className="font-headline text-headline-md text-light-primary">{priceLabel(state.view.listing.priceAmountMinor, state.view.listing.currency, state.view.listing.pricePeriod)}</span>
              <span className="flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
                <Icon name="location_on" className="text-[16px]" />
                {state.view.listing.place}
              </span>
              {state.view.listing.description && <p className="font-body text-body-md text-light-on-surface whitespace-pre-line">{state.view.listing.description}</p>}
              <p className="font-body text-body-sm text-light-on-surface-variant">If you confirm, people who sign in can call or WhatsApp you about it. MonKpa never asks you to pay anyone.</p>
              {error && (
                <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
                  {error}
                </p>
              )}
              <button type="button" disabled={Boolean(busy)} onClick={() => void answer('confirm')} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
                {busy === 'confirm' ? 'Sending…' : 'Yes, this is my place. List it.'}
              </button>
              <button type="button" disabled={Boolean(busy)} onClick={() => void answer('decline')} className="press min-h-[44px] rounded border border-light-outline text-light-on-surface font-label text-label-lg disabled:opacity-60">
                {busy === 'decline' ? 'Sending…' : 'No, do not list it'}
              </button>
            </div>
          </article>
        )}
      </main>
    </Page>
  );
}
