import { useEffect, useState, type FormEvent } from 'react';
import { AppealsPanel } from '../ui/Appeal';
import { useFeature } from '../ui/pilot';
import { usePaymentsOn } from './Payments';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { updateProfile } from '../api';
import { useAuth } from '../auth';
import { Icon, type IconName } from '../ui/Icon';
import { BackHeader, BottomNav, Page, SiteFooter } from '../ui/Shell';
import { useToast } from '../ui/state';
import { problemText } from '../ui/usePhoneSignIn';
import { NotificationsSection } from './AccountNotifications';

const field = 'min-h-[44px] px-gutter-md rounded bg-light-surface-container-lowest border border-light-outline focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none';

const initialsOf = (name: string | null) =>
  (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .filter((_, index, all) => index === 0 || index === all.length - 1)
    .join('')
    .toUpperCase() || '?';

/** Profile & settings (lister_profile_settings mockup), for every signed-in user. */
export function AccountPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user, loading, setUser, signOut } = useAuth();
  const chatOn = useFeature('messaging');
  const paymentsOn = usePaymentsOn();
  const bookingOn = useFeature('booking');
  const portalOn = useFeature('agent_portal');
  const promotionsOn = useFeature('promotions');
  const disputesOn = useFeature('disputes');
  const bulkOn = useFeature('bulk_upload');
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.displayName ?? '');
      setWhatsapp(user.whatsappPhone ?? '');
    }
  }, [user]);

  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/account" replace />;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const wa = whatsapp.trim();
      const result = await updateProfile({
        displayName: name.trim(),
        whatsappPhone: wa && wa !== user.phone ? wa : null,
      });
      setUser(result.user);
      toast('Profile settings saved');
    } catch (err) {
      setError(problemText(err));
    } finally {
      setBusy(false);
    }
  };

  const isLister = user.roles.includes('lister');
  const isStaff = user.roles.some((role) => ['super_admin', 'admin', 'moderator'].includes(role));
  const links: Array<{ to: string; icon: IconName; label: string }> = [
    { to: '/my-listings', icon: 'house', label: 'My listings' },
    { to: '/dashboard', icon: 'bar_chart', label: 'Dashboard: views and contact taps' },
    ...(isStaff
      ? [
          {
            to: '/admin',
            icon: 'verified_user' as IconName,
            label: 'Admin review queue',
          },
        ]
      : []),
    ...(chatOn ? [{ to: '/messages', icon: 'forum' as IconName, label: 'Messages' }] : []),
    ...(disputesOn ? [{ to: '/disputes', icon: 'gavel' as IconName, label: 'Disputes' }] : []),
    ...(bulkOn && user?.roles.some((role) => ['bulk_uploader', 'super_admin', 'admin'].includes(role)) ? [{ to: '/bulk', icon: 'upload_file' as IconName, label: 'Bulk upload' }] : []),
    ...(portalOn ? [{ to: '/agent-portal', icon: 'storefront' as IconName, label: 'Agent portal' }] : []),
    ...(promotionsOn ? [{ to: '/promotions', icon: 'campaign' as IconName, label: 'Promotions' }] : []),
    ...(bookingOn ? [{ to: '/bookings', icon: 'calendar_month' as IconName, label: 'Bookings' }] : []),
    ...(paymentsOn ? [{ to: '/account/payments', icon: 'payments' as IconName, label: 'Payments' }] : []),
    { to: '/saved', icon: 'favorite', label: 'Saved rooms' },
    { to: '/contacts', icon: 'history', label: 'Contact history' },
    { to: '/help', icon: 'help', label: 'Help & FAQ' },
    { to: '/safety', icon: 'shield', label: 'Safety Centre' },
    { to: '/feedback?from=/account', icon: 'chat', label: 'Send feedback or a suggestion' },
  ];

  return (
    <Page>
      <BackHeader title="Profile and settings" />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md">
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex items-center gap-gutter-md">
          <span className="w-14 h-14 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center font-headline text-headline-md shrink-0">{initialsOf(user.displayName)}</span>
          <div className="flex flex-col">
            <span className="font-title text-title-lg text-light-on-surface">{user.displayName ?? 'Finish your profile'}</span>
            <span className="font-body text-body-sm text-light-on-surface-variant">{isLister ? 'Lister' : 'Room seeker'} · Phone Confirmed</span>
          </div>
        </section>

        <form onSubmit={save} className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <h2 className="font-title text-title-md text-light-on-surface">Personal details</h2>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">Full name</span>
            <input type="text" required minLength={2} maxLength={60} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={`${field} font-body text-body-md`} />
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">Phone number</span>
            <input type="tel" value={user.phone} readOnly aria-describedby="phone-note" className={`${field} font-mono text-mono-md bg-light-surface-container-low text-light-on-surface-variant`} />
            <span id="phone-note" className="font-body text-body-sm text-light-on-surface-variant">
              This is the number you sign in with.
            </span>
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">WhatsApp number</span>
            <input type="tel" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Same as my phone" className={`${field} font-mono text-mono-md`} />
          </label>
          {error && (
            <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className="min-h-[44px] rounded bg-light-primary text-light-on-primary font-label text-label-lg mt-gutter-xs disabled:opacity-60">
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </form>

        <AppealsPanel />

        {!user.needsProfile && <NotificationsSection />}

        <nav aria-label="Your MonKpa" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col">
          {links.map((link, index) => (
            <Link
              key={link.to}
              to={link.to}
              className={`min-h-[48px] px-gutter-md flex items-center justify-between gap-gutter-sm hover:bg-light-surface-container-low ${index ? 'border-t border-light-outline-variant' : ''}`}
            >
              <span className="flex items-center gap-gutter-sm">
                <Icon name={link.icon} className="text-light-primary text-[20px]" />
                <span className="font-body text-body-md text-light-on-surface">{link.label}</span>
              </span>
              <Icon name="chevron_right" className="text-light-on-surface-variant text-[20px]" />
            </Link>
          ))}
        </nav>

        <button
          type="button"
          onClick={async () => {
            // Leave the account page first, so it does not bounce to sign-in as the user clears.
            navigate('/', { replace: true });
            await signOut();
          }}
          className="w-full min-h-[44px] rounded border border-light-error text-light-error inline-flex items-center justify-center gap-gutter-xs font-label text-label-lg"
        >
          <Icon name="logout" className="text-[18px]" />
          Sign out
        </button>
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}
