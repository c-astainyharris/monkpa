import { useEffect, useState } from 'react';
import { ApiError, requestCode, updateProfile, verifyCode, type CodeSent, type Me } from '../api';
import { useAuth } from '../auth';
import type { SuspendedInfo } from './Appeal';

export type SignInStep = 'phone' | 'code' | 'profile' | 'suspended';

/** Plain-language text for a sign-in problem, with the wait time when there is one. */
export function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'rate_limited' && error.retryAfter) {
      const minutes = Math.ceil(error.retryAfter / 60);
      return error.retryAfter < 90 ? `${error.message} (${error.retryAfter} s)` : `${error.message} (about ${minutes} min)`;
    }
    if (error.code === 'locked' && error.retryAfter) return `Too many wrong codes. Try again in ${Math.ceil(error.retryAfter / 60)} minutes.`;
    return error.fields[0]?.message && error.code === 'validation_failed' ? `${error.message} ${error.fields[0].message}` : error.message;
  }
  return 'Something went wrong. Try again.';
}

/**
 * REQ-AUTH-001 sign-in steps, shared by the sign-in page and the "Sign in to contact owner"
 * sheet: number (+ 18+ confirmation) → 6-digit code → name the first time.
 */
export function usePhoneSignIn(onDone: (user: Me) => void) {
  const { setUser } = useAuth();
  const [step, setStep] = useState<SignInStep>('phone');
  const [phone, setPhone] = useState('');
  const [adult, setAdult] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [sent, setSent] = useState<CodeSent | null>(null);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A suspended account: the reason and, within 14 days, a token to appeal with.
  const [suspended, setSuspended] = useState<SuspendedInfo | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  // Sent as typed: the API turns 0770 123 456, 770123456 or +231 770 123 456 into E.164.
  const send = async (channel: 'sms' | 'whatsapp') => {
    setBusy(true);
    setError('');
    try {
      const result = await requestCode(phone.trim(), adult, channel);
      setSent(result);
      setWait(result.resendAfterSeconds);
      setCode('');
      setStep('code');
    } catch (e) {
      setError(problemText(e));
      if (e instanceof ApiError && e.code === 'rate_limited' && e.retryAfter && e.retryAfter <= 60) setWait(e.retryAfter);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await verifyCode(phone.trim(), code);
      setUser(result.user);
      if (result.user.needsProfile) setStep('profile');
      else onDone(result.user);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'account_suspended') {
        setSuspended({ reason: e.data.reason ?? null, note: e.data.note ?? null, appealUntil: e.data.appealUntil ?? null, appealToken: e.data.appealToken ?? null });
        setStep('suspended');
      } else setError(problemText(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await updateProfile({ displayName: name.trim(), ...(whatsapp.trim() ? { whatsappPhone: whatsapp.trim() } : {}) });
      setUser(result.user);
      onDone(result.user);
    } catch (e) {
      setError(problemText(e));
    } finally {
      setBusy(false);
    }
  };

  const changeNumber = () => {
    setSuspended(null);
    setStep('phone');
    setError('');
    setCode('');
  };

  return {
    step,
    phone,
    setPhone,
    adult,
    setAdult,
    code,
    setCode: (value: string) => setCode(value.replace(/\D/g, '').slice(0, 6)),
    name,
    setName,
    whatsapp,
    setWhatsapp,
    sent,
    suspended,
    wait,
    busy,
    error,
    send,
    verify,
    saveProfile,
    changeNumber,
  };
}
