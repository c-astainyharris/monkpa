import { newVapidKeys } from '../src/modules/notify/providers.js';

/**
 * REQ-NOT-001: make the key pair for web push. Run once, put both lines in .env, and keep them:
 * changing the keys means every browser has to turn notifications on again.
 *
 *   npm run push:keys --workspace @monkpa/api
 */
const keys = newVapidKeys();
console.log('Add these to your .env file:\n');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:you@your-domain.com');
