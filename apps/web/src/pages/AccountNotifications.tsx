import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, disablePush, enablePush, getNotificationSettings, pushState, sendTestNotification, updateNotificationSettings, type NotificationSettings } from '../api';
import { Icon } from '../ui/Icon';
import { useToast } from '../ui/state';

const field = 'min-h-[44px] px-gutter-md rounded bg-light-surface-container-lowest border border-light-outline focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none';

/**
 * REQ-NOT-001: how MonKpa reaches you. Notifications on this device (web push) and email first;
 * texts only for sign-in codes and the last reminder before a listing leaves search.
 */
export function NotificationsSection() {
  const toast = useToast();
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [device, setDevice] = useState<'unsupported' | 'blocked' | 'on' | 'off' | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    getNotificationSettings()
      .then((next) => {
        setSettings(next);
        setEmail(next.email ?? '');
      })
      .catch(() => setError('Your notification choices could not load.'));
    pushState().then(setDevice).catch(() => setDevice('unsupported'));
  };
  useEffect(load, []);

  const run = async (key: string, action: () => Promise<unknown>, done: string) => {
    setBusy(key);
    setError('');
    try {
      await action();
      toast(done);
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy('');
    }
  };

  const saveEmail = (event: FormEvent) => {
    event.preventDefault();
    void run('email', () => updateNotificationSettings({ email: email.trim() || null }), email.trim() ? 'Email saved.' : 'Email removed.');
  };

  if (!settings) {
    return error ? <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p> : <span className="skeleton h-40 rounded-md" aria-hidden="true" />;
  }

  return (
    <section aria-label="Notifications" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-title text-title-md text-light-on-surface">Notifications</h2>
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Reminders to confirm your listing, review results and badge decisions come here. Texts are only for sign-in codes and the last reminder before a listing leaves search.
        </p>
      </div>

      <div className="flex flex-col gap-gutter-xs">
        <span className="font-label text-label-md text-light-on-surface-variant">On this phone or computer</span>
        {device === 'unsupported' && <p className="font-body text-body-sm text-light-on-surface-variant">This browser cannot show notifications. On iPhone, add MonKpa to your Home Screen first.</p>}
        {device === 'blocked' && <p className="font-body text-body-sm text-warning">Notifications are blocked for MonKpa. Allow them in your browser’s site settings, then come back.</p>}
        {!settings.pushAvailable && device !== 'unsupported' && <p className="font-body text-body-sm text-light-on-surface-variant">Device notifications are not switched on for MonKpa yet. Use email for now.</p>}
        {settings.pushAvailable && (device === 'off' || device === 'on') && (
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span className={`inline-flex items-center gap-gutter-xs font-body text-body-md ${device === 'on' ? 'text-on-success-container' : 'text-light-on-surface'}`}>
              <Icon name={device === 'on' ? 'check_circle' : 'notifications'} className="text-[20px]" />
              {device === 'on' ? 'On for this device' : 'Off for this device'}
            </span>
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() => void run('push', device === 'on' ? disablePush : enablePush, device === 'on' ? 'Notifications off on this device.' : 'Notifications on for this device.')}
              className="press min-h-[40px] px-gutter-md rounded border border-light-primary text-light-primary font-label text-label-md disabled:opacity-60"
            >
              {busy === 'push' ? 'One moment…' : device === 'on' ? 'Turn off' : 'Turn on notifications'}
            </button>
          </div>
        )}
        {settings.pushDevices > (device === 'on' ? 1 : 0) && <span className="font-body text-body-sm text-light-on-surface-variant">Also on {settings.pushDevices - (device === 'on' ? 1 : 0)} other device(s).</span>}
      </div>

      <form onSubmit={saveEmail} className="flex flex-col gap-gutter-xs">
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">Email (optional)</span>
          <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={`${field} font-body text-body-md`} />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <label className="inline-flex items-center gap-gutter-sm font-body text-body-sm text-light-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={settings.notifyEmail}
              disabled={busy !== ''}
              onChange={(e) => void run('emailToggle', () => updateNotificationSettings({ notifyEmail: e.target.checked }), e.target.checked ? 'Emails on.' : 'Emails off.')}
              className="w-5 h-5 accent-light-primary"
            />
            Send me emails
          </label>
          <button type="submit" disabled={busy !== '' || email.trim() === (settings.email ?? '')} className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60">
            {busy === 'email' ? 'Saving…' : 'Save email'}
          </button>
        </div>
      </form>

      {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <button
        type="button"
        disabled={busy !== ''}
        onClick={() => void run('test', sendTestNotification, 'Test sent. Check this device or your email.')}
        className="self-start font-label text-label-md text-light-primary disabled:opacity-60"
      >
        {busy === 'test' ? 'Sending…' : 'Send me a test'}
      </button>
    </section>
  );
}
