/**
 * Sign-in configuration from the environment. Production refuses to start with missing or
 * example secrets, or with codes printed to the console instead of sent by SMS.
 */
export type AuthConfig = {
  jwtSecret: string;
  otpSecret: string;
  otpMode: 'console' | 'sms';
  cookieSecure: boolean;
  cookieDomain?: string;
  webOrigins: string[];
  accessTtlSeconds: number;
  refreshTtlDays: number;
  devUserHeader: boolean;
};

const EXAMPLE_VALUES = new Set(['', 'replace-with-a-long-random-secret-before-deployment', 'replace-with-another-long-random-secret']);
const DEV_FALLBACK = 'monkpa-development-only-secret-do-not-use-in-production';

let cached: AuthConfig | null = null;

export function authConfig(): AuthConfig {
  if (cached) return cached;
  const production = process.env.NODE_ENV === 'production';
  const secret = (name: string) => {
    const value = process.env[name] ?? '';
    if (EXAMPLE_VALUES.has(value) || value.length < 32) {
      if (production) throw new Error(`${name} must be set to a random value of at least 32 characters in production.`);
      console.warn(`[auth] ${name} is missing or an example value; using a development-only secret.`);
      return `${DEV_FALLBACK}-${name}`;
    }
    return value;
  };
  const otpMode = process.env.OTP_MODE === 'sms' ? 'sms' : 'console';
  if (production && otpMode === 'console') {
    throw new Error('OTP_MODE=console prints sign-in codes to the log and is not allowed in production.');
  }
  cached = {
    jwtSecret: secret('JWT_SECRET'),
    otpSecret: secret('OTP_SECRET'),
    otpMode,
    cookieSecure: production || process.env.COOKIE_SECURE === 'true',
    cookieDomain: process.env.COOKIE_DOMAIN || undefined,
    webOrigins: (process.env.WEB_ORIGIN || 'http://localhost:5173').split(',').map((o) => o.trim()).filter(Boolean),
    accessTtlSeconds: 15 * 60,
    refreshTtlDays: 30,
    devUserHeader: process.env.NODE_ENV === 'development' && process.env.AUTH_DEV_USER_HEADER === 'true',
  };
  return cached;
}

/** Tests change the environment between cases. */
export function resetAuthConfigForTests() {
  cached = null;
}
