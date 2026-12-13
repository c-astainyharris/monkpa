import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { ApiError, enableMfa, startMfaSetup, verifyMfa, type MfaStatus } from '../api';
import { Icon } from '../ui/Icon';

/**
 * REQ-ADM-001: staff two-step sign-in. First visit: set up an authenticator app (QR code or
 * typed key), confirm with a code, save ten recovery codes. Later visits (every 8 hours): type
 * the current 6-digit code, or a recovery code if the phone is lost.
 */
export function MfaGate({ status, onDone }: { status: MfaStatus; onDone: () => void }) {
  return (
    <main className="min-h-screen flex items-center justify-center p-gutter-md bg-light-surface">
      <div className="page-enter w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md shadow-card">
        <div className="flex items-center gap-gutter-sm">
          <span className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
            <Icon name="verified_user" className="text-[22px]" />
          </span>
          <div className="flex flex-col">
            <h1 className="font-title text-title-lg text-light-on-surface">{status.enrolled ? 'Enter your admin code' : 'Set up two-step sign-in'}</h1>
            <span className="font-body text-body-sm text-light-on-surface-variant">MonKpa admin is protected by a code from an authenticator app.</span>
          </div>
        </div>
        {status.enrolled ? <CodeStep status={status} onDone={onDone} /> : <SetupSteps onDone={onDone} />}
        <Link to="/" className="self-center font-label text-label-md text-light-primary">
          Back to the site
        </Link>
      </div>
    </main>
  );
}

const inputClass = 'min-h-[48px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-mono text-mono-md tracking-[0.3em] text-center focus:border-light-primary focus:outline-none';

function CodeStep({ status, onDone }: { status: MfaStatus; onDone: () => void }) {
  const [recovery, setRecovery] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(status.lockedUntil ? `Too many wrong codes. Try again after ${new Date(status.lockedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '');
  const [notice, setNotice] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await verifyMfa(recovery ? { recoveryCode: value.trim() } : { code: value.replace(/\D/g, '') });
      if (result.recoveryCodesLeft !== null) {
        setNotice(`Recovery code used. ${result.recoveryCodesLeft} left. Set up the app on your new phone soon.`);
        window.setTimeout(onDone, 1800);
      } else onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The code could not be checked. Try again.');
      setValue('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-gutter-sm" noValidate>
      <label className="flex flex-col gap-gutter-xs">
        <span className="font-label text-label-md text-light-on-surface-variant">
          {recovery ? 'Recovery code (for example K7QP-4M2X)' : 'The 6-digit code in your authenticator app'}
        </span>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(recovery ? e.target.value.toUpperCase().slice(0, 12) : e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode={recovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          aria-label={recovery ? 'Recovery code' : 'Authenticator code'}
          className={inputClass}
        />
      </label>
      <p className="font-body text-body-sm text-light-on-surface-variant">Admin stays open on this device for 8 hours. Changing a setting asks for a fresh code.</p>
      {notice && <p className="p-gutter-sm rounded bg-success-container text-on-success-container font-body text-body-sm">{notice}</p>}
      {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <button type="submit" disabled={busy || (recovery ? value.length < 8 : value.length !== 6)} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
        {busy ? 'Checking…' : 'Open admin'}
      </button>
      <button type="button" onClick={() => { setRecovery(!recovery); setValue(''); setError(''); }} className="self-center font-label text-label-md text-light-primary">
        {recovery ? 'Use the authenticator code instead' : 'Lost your phone? Use a recovery code'}
      </button>
    </form>
  );
}

function SetupSteps({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!setup) return;
    QRCode.toDataURL(setup.otpauthUri, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [setup]);

  const begin = async () => {
    setBusy(true);
    setError('');
    try {
      setSetup(await startMfaSetup());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Setup could not start. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setCodes((await enableMfa(code)).recoveryCodes);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The code could not be checked. Try again.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    const blob = new Blob([`MonKpa admin recovery codes\nEach works once. Keep them somewhere safe, away from your phone.\n\n${codes!.join('\n')}\n`], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'MonKpa recovery codes.txt';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  if (codes) {
    return (
      <div className="flex flex-col gap-gutter-sm">
        <p className="p-gutter-sm rounded bg-success-container text-on-success-container font-body text-body-sm">Two-step sign-in is on.</p>
        <span className="font-title text-title-md text-light-on-surface">Save your recovery codes</span>
        <p className="font-body text-body-sm text-light-on-surface-variant">If you lose your phone, each code opens admin once. They are shown only now. Write them down or download them, and keep them away from your phone.</p>
        <ol aria-label="Recovery codes" className="grid grid-cols-2 gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low font-mono text-mono-md text-light-on-surface">
          {codes.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
        <div className="flex gap-gutter-sm">
          <button type="button" onClick={download} className="press flex-1 min-h-[40px] rounded border border-light-outline-variant font-label text-label-md text-light-primary">
            Download
          </button>
          <button type="button" onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))} className="press flex-1 min-h-[40px] rounded border border-light-outline-variant font-label text-label-md text-light-primary">
            Copy
          </button>
        </div>
        <label className="flex items-center gap-gutter-sm font-body text-body-md text-light-on-surface cursor-pointer">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="w-5 h-5 accent-light-primary" />
          I saved these codes
        </label>
        <button type="button" disabled={!saved} onClick={onDone} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
          Continue to admin
        </button>
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="flex flex-col gap-gutter-sm">
        <ol className="list-decimal pl-gutter-md font-body text-body-sm text-light-on-surface flex flex-col gap-0.5">
          <li>Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy). They are free.</li>
          <li>Scan the QR code it shows next, or type the key.</li>
          <li>Type the 6-digit code the app shows.</li>
        </ol>
        {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void begin()} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
          {busy ? 'Starting…' : 'Start setup'}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={confirm} className="flex flex-col gap-gutter-sm" noValidate>
      <div className="self-center w-[220px] h-[220px] rounded border border-light-outline-variant bg-white flex items-center justify-center">
        {qr ? <img src={qr} alt="QR code for your authenticator app" width={220} height={220} /> : <span className="font-body text-body-sm text-light-on-surface-variant">Loading…</span>}
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="font-label text-label-md text-light-on-surface-variant">Can’t scan? Type this key in the app (time-based):</span>
        <code aria-label="Setup key" className="p-gutter-xs rounded bg-light-surface-container-low font-mono text-mono-md text-light-on-surface break-all select-all">
          {setup.secret.match(/.{1,4}/g)?.join(' ')}
        </code>
        <a href={setup.otpauthUri} className="font-label text-label-md text-light-primary md:hidden">
          On this phone? Open in your authenticator app
        </a>
      </div>
      <label className="flex flex-col gap-gutter-xs">
        <span className="font-label text-label-md text-light-on-surface-variant">The 6-digit code the app shows now</span>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" aria-label="Authenticator code" className={inputClass} />
      </label>
      {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <button type="submit" disabled={busy || code.length !== 6} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
        {busy ? 'Checking…' : 'Turn on two-step sign-in'}
      </button>
    </form>
  );
}
