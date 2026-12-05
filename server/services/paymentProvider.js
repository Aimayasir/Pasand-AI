import crypto from 'crypto';

/**
 * Payment provider abstraction for Pakistan-compatible B2C billing.
 * Never stores real card numbers or sensitive payment credentials.
 */
export async function processCheckout({ provider = 'mock', planId = 'premium', amountPkr = 999, userEmail = '' }) {
  const cleanProvider = String(provider || 'mock').toLowerCase().trim();

  if (cleanProvider === 'mock') {
    const txRef = `mock_tx_${crypto.randomBytes(6).toString('hex')}`;
    return {
      status: 'active',
      provider: 'mock',
      providerRef: txRef,
      planId,
      amountPkr,
      message: 'Sandbox checkout succeeded! Your Premium plan is now active.',
    };
  }

  if (cleanProvider === 'jazzcash') {
    const hasCreds = Boolean(process.env.JAZZCASH_MERCHANT_ID && process.env.JAZZCASH_PASSWORD);
    const txRef = `jc_pending_${crypto.randomBytes(5).toString('hex')}`;
    return {
      status: 'pending_adapter',
      provider: 'jazzcash',
      providerRef: txRef,
      planId,
      amountPkr,
      configured: hasCreds,
      message: hasCreds
        ? `JazzCash checkout initialized for ${userEmail}.`
        : 'JazzCash adapter is in placeholder mode (set JAZZCASH_MERCHANT_ID & JAZZCASH_PASSWORD in server/.env). Use Sandbox Mock Checkout to test Premium activation.',
    };
  }

  if (cleanProvider === 'easypaisa') {
    const hasCreds = Boolean(process.env.EASYPAISA_STORE_ID && process.env.EASYPAISA_HASH_KEY);
    const txRef = `ep_pending_${crypto.randomBytes(5).toString('hex')}`;
    return {
      status: 'pending_adapter',
      provider: 'easypaisa',
      providerRef: txRef,
      planId,
      amountPkr,
      configured: hasCreds,
      message: hasCreds
        ? `Easypaisa checkout initialized for ${userEmail}.`
        : 'Easypaisa adapter is in placeholder mode (set EASYPAISA_STORE_ID & EASYPAISA_HASH_KEY in server/.env). Use Sandbox Mock Checkout to test Premium activation.',
    };
  }

  const err = new Error('Unsupported payment provider. Use mock, jazzcash, or easypaisa.');
  err.status = 400;
  throw err;
}
