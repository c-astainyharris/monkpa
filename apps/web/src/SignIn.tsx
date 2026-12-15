import { useEffect, useId, useRef, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import type { Me } from './api';
import { safeNext, useAuth } from './auth';
import { Icon } from './ui/Icon';
import { usePhoneSignIn } from './ui/usePhoneSignIn';
import { SuspendedNotice } from './ui/Appeal';
import { BrandLockup } from './ui/BrandLogo';

const inputBase =
  'border border-light-outline bg-light-surface-container-lowest text-light-on-surface rounded focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none';

type Flow = ReturnType<typeof usePhoneSignIn>;

/** Initials for the profile preview ("Comfort Kollie" → "CK"). */
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .filter((_, index, all) => index === 0 || index === all.length - 1)
    .join('')
    .toUpperCase() || '?';

/**
 * The three sign-in steps in the mockup's form style. `compact` is the bottom sheet on the
 * room page; the full page adds headings and helper text.
 */
export function SignInSteps({ flow, compact = false }: { flow: Flow; compact?: boolean }) {
  const ids = useId();
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (flow.step === 'code') codeRef.current?.focus();
  }, [flow.step]);

  const height = compact ? 'min-h-[44px]' : 'min-h-[48px]';
  const errorBox = flow.error && (
    <div role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
      {flow.error}
    </div>
  );

  if (flow.step === 'suspended' && flow.suspended) return <SuspendedNotice info={flow.suspended} onBack={flow.changeNumber} />;

  if (flow.step === 'phone') {
    const onSubmit = (e: FormEvent) => {
      e.preventDefault();
      void flow.send('sms');
    };
    return (
      <form onSubmit={onSubmit} className={`flex flex-col ${compact ? 'gap-gutter-sm' : 'gap-gutter-md'}`}>
        <label className="flex flex-col gap-gutter-xs" htmlFor={`${ids}-phone`}>
          <span className="font-label text-label-md text-light-on-surface">{compact ? 'Phone number' : 'Liberian mobile number'}</span>
          <div className="flex items-center gap-gutter-xs">
            <span className={`${height} px-gutter-md rounded bg-light-surface-container-low border border-light-outline flex items-center font-mono text-mono-md text-light-on-surface shrink-0`}>
              +231
            </span>
            <input
              id={`${ids}-phone`}
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              required
              value={flow.phone}
              onChange={(e) => flow.setPhone(e.target.value)}
              placeholder="770 000 000"
              className={`w-full ${height} px-gutter-md font-mono text-mono-md ${inputBase}`}
            />
          </div>
          <span className="font-body text-body-sm text-light-on-surface-variant">Lonestar Cell MTN or Orange Liberia. You can type 0770 123 456.</span>
        </label>
        <label className="inline-flex items-center gap-gutter-sm cursor-pointer">
          <input type="checkbox" checked={flow.adult} onChange={(e) => flow.setAdult(e.target.checked)} required className="rounded border-light-outline text-light-primary focus:ring-light-primary" />
          <span className="font-body text-body-md text-light-on-surface">I am 18 or older</span>
        </label>
        <p className="font-body text-body-sm text-light-on-surface-variant" data-legal-note>
          By continuing you agree to the{' '}
          <Link to="/terms" className="text-light-primary underline">Terms of use</Link> and the{' '}
          <Link to="/privacy" className="text-light-primary underline">Privacy policy</Link>.
        </p>
        {errorBox}
        <button
          type="submit"
          disabled={flow.busy || !flow.adult || flow.phone.trim().length < 7}
          className={`w-full ${height} rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors duration-state-change disabled:opacity-60`}
        >
          {flow.busy ? 'Sending…' : compact ? 'Continue' : 'Continue with SMS code'}
        </button>
      </form>
    );
  }

  if (flow.step === 'code' && flow.sent) {
    const onSubmit = (e: FormEvent) => {
      e.preventDefault();
      void flow.verify();
    };
    return (
      <div className={`flex flex-col ${compact ? 'gap-gutter-sm' : 'gap-gutter-md'}`}>
        {compact && (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Code sent by {flow.sent.channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to <span className="font-mono text-mono-md text-light-on-surface">{flow.sent.to}</span>.
          </p>
        )}
        <form onSubmit={onSubmit} className={`flex flex-col ${compact ? 'gap-gutter-sm' : 'gap-gutter-md'}`}>
          <label className="flex flex-col gap-gutter-xs" htmlFor={`${ids}-code`}>
            <span className="font-label text-label-md text-light-on-surface">{compact ? 'Enter the 6-digit code' : 'Verification code'}</span>
            <input
              id={`${ids}-code`}
              ref={codeRef}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              value={flow.code}
              onChange={(e) => flow.setCode(e.target.value)}
              className={`w-full ${compact ? 'min-h-[44px] text-mono-md' : 'min-h-[52px] text-headline-md'} px-gutter-md font-mono text-center tracking-widest ${inputBase}`}
            />
          </label>
          {errorBox}
          <button
            type="submit"
            disabled={flow.busy || flow.code.length !== 6}
            className={`w-full ${height} rounded ${compact ? 'bg-light-secondary text-light-on-secondary' : 'bg-light-primary text-light-on-primary'} hover:bg-light-primary-container font-label text-label-lg disabled:opacity-60`}
          >
            {flow.busy ? 'Checking…' : compact ? 'Verify & show number' : 'Verify code'}
          </button>
        </form>
        <div className="pt-gutter-sm border-t border-light-outline-variant flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-body text-body-sm text-light-on-surface-variant" aria-live="polite">
              {flow.wait > 0 ? `Resend via WhatsApp in ${flow.wait}s` : 'Did not get it?'}
            </span>
            <button type="button" onClick={flow.changeNumber} className="font-label text-label-md text-light-primary">
              Change number
            </button>
          </div>
          <button
            type="button"
            disabled={flow.busy || flow.wait > 0}
            onClick={() => void flow.send('whatsapp')}
            className="w-full min-h-[40px] rounded border border-light-outline-variant text-light-on-surface font-label text-label-md disabled:text-light-on-surface-variant disabled:opacity-60"
          >
            Send code via WhatsApp
          </button>
          {flow.wait === 0 && (
            <button type="button" disabled={flow.busy} onClick={() => void flow.send('sms')} className="font-label text-label-md text-light-primary min-h-[36px]">
              Send again by SMS
            </button>
          )}
        </div>
      </div>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void flow.saveProfile();
  };
  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex items-center gap-gutter-md">
        <span className="w-16 h-16 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-headline text-headline-md">{initials(flow.name)}</span>
        <span className="font-body text-body-sm text-light-on-surface-variant">Your name shows on your listings and when you contact an owner.</span>
      </div>
      <form onSubmit={onSubmit} className="flex flex-col gap-gutter-md">
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">Full name</span>
          <input
            type="text"
            autoComplete="name"
            required
            minLength={2}
            maxLength={60}
            value={flow.name}
            onChange={(e) => flow.setName(e.target.value)}
            className={`min-h-[44px] px-gutter-md font-body text-body-md ${inputBase}`}
          />
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">WhatsApp number (if different)</span>
          <input
            type="tel"
            inputMode="tel"
            value={flow.whatsapp}
            onChange={(e) => flow.setWhatsapp(e.target.value)}
            placeholder="Same as my phone"
            className={`min-h-[44px] px-gutter-md font-mono text-mono-md ${inputBase}`}
          />
        </label>
        {errorBox}
        <button
          type="submit"
          disabled={flow.busy || flow.name.trim().length < 2}
          className="w-full min-h-[48px] rounded bg-light-secondary text-light-on-secondary hover:bg-light-primary-container font-label text-label-lg disabled:opacity-60"
        >
          {flow.busy ? 'Saving…' : 'Save profile & continue'}
        </button>
      </form>
    </div>
  );
}

/** Full-page sign-in (REQ-AUTH-001), laid out as the sign_in_otp mockup. */
export function SignIn() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { user } = useAuth();
  const flow = usePhoneSignIn((_me: Me) => navigate(next, { replace: true }));

  if (user && flow.step !== 'profile') return <Navigate to={user.needsProfile ? '/account' : next} replace />;

  return (
    <div className="min-h-screen flex flex-col max-w-[430px] md:max-w-none mx-auto bg-light-surface">
      <header className="px-gutter-md md:px-gutter-lg py-gutter-md flex items-center justify-between border-b border-light-outline-variant bg-light-surface-container-lowest">
        <Link to="/" className="flex items-center" aria-label="MonKpa home" data-brand>
          <BrandLockup />
        </Link>
        <Link to="/" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">
          Back to home
        </Link>
      </header>
      <main className="flex-1 w-full md:max-w-5xl md:mx-auto px-gutter-md md:px-gutter-lg py-gutter-xl flex flex-col md:grid md:grid-cols-2 md:items-center justify-center gap-gutter-lg md:gap-section">
        <aside className="hidden md:flex flex-col gap-gutter-md animate-fade-up">
          <h2 className="font-headline text-headline-lg text-light-on-surface">Find a place and call the owner yourself.</h2>
          <ul className="flex flex-col gap-gutter-sm font-body text-body-md text-light-on-surface-variant">
            <li className="flex items-start gap-gutter-sm">
              <Icon name="check_circle" className="text-light-secondary text-[20px] shrink-0" />
              Searching and contacting owners is free.
            </li>
            <li className="flex items-start gap-gutter-sm">
              <Icon name="check_circle" className="text-light-secondary text-[20px] shrink-0" />
              Your phone number is your account. No password to remember.
            </li>
            <li className="flex items-start gap-gutter-sm">
              <Icon name="check_circle" className="text-light-secondary text-[20px] shrink-0" />
              Owner numbers are shown only to signed-in people, which keeps them safe from spam.
            </li>
          </ul>
        </aside>
        <section className="animate-scale-in bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg md:p-gutter-xl md:shadow-card flex flex-col gap-gutter-md">
          {flow.step === 'phone' && (
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-headline-lg-mobile text-light-on-surface">Sign in with your phone</h1>
              <p className="font-body text-body-md text-light-on-surface-variant">No password needed. We send a 6-digit code by SMS. New here? The same steps create your account.</p>
            </div>
          )}
          {flow.step === 'code' && flow.sent && (
            <div className="flex flex-col gap-gutter-xs">
              <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container w-fit font-label text-label-md">
                <Icon name={flow.sent.channel === 'whatsapp' ? 'chat' : 'sms'} className="text-[14px]" />
                <span>{flow.sent.channel === 'whatsapp' ? 'WhatsApp code sent' : 'SMS sent'}</span>
              </span>
              <h1 className="font-headline text-headline-lg-mobile text-light-on-surface">Enter the 6-digit code</h1>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Sent to <span className="font-mono text-mono-md text-light-on-surface">{flow.sent.to}</span>. It works for 5 minutes.
              </p>
            </div>
          )}
          {flow.step === 'profile' && (
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-headline-lg-mobile text-light-on-surface">Complete your profile</h1>
              <p className="font-body text-body-md text-light-on-surface-variant">Tell people who you are. You can change this at any time.</p>
            </div>
          )}
          <SignInSteps flow={flow} />
          {flow.step === 'phone' && (
            <p className="font-body text-body-sm text-light-on-surface-variant text-center">
              MonKpa will never call or message you to ask for your code.{' '}
              <Link to="/safety" className="text-light-primary underline">
                Safety Centre
              </Link>
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
