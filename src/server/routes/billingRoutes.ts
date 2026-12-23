import express from 'express';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import {
  SUBSCRIPTION_PLANS,
  isStripeConfigured,
  createCheckoutSession,
  verifyStripeSignature,
  processStripeWebhookEvent
} from '../billing.ts';
import { bkashService } from '../payments/bkashService.ts';
import { ALL_FEATURES_FREE, FREE_FOR_NOW_MESSAGE } from '../../config/accessPolicy.ts';

export interface BillingRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
}

export function createBillingRouter(deps: BillingRouterDeps): express.Router {
  const router = express.Router();
  const { extractAuthUser } = deps;

  /**
   * Returns available plans and feature matrix
   */
  router.get('/billing/plans', (_req, res) => {
    res.json({
      plans: SUBSCRIPTION_PLANS,
      stripeConfigured: isStripeConfigured(),
      // Phase F: everything is free right now; plans are listed for
      // reference only and nothing is sold.
      allFeaturesFree: ALL_FEATURES_FREE
    });
  });

  /**
   * Creates checkout session on the server
   */
  router.post('/billing/create-checkout-session', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required to initiate subscription checkout.' });
      }

      if (ALL_FEATURES_FREE) {
        return res.status(409).json({ error: FREE_FOR_NOW_MESSAGE, allFeaturesFree: true });
      }

      const { planId, billingInterval = 'monthly' } = req.body || {};
      if (planId !== 'pro' && planId !== 'master') {
        return res.status(400).json({ error: 'Invalid subscription plan ID. Must be "pro" or "master".' });
      }
      if (billingInterval !== 'monthly' && billingInterval !== 'yearly') {
        return res.status(400).json({ error: 'Invalid billing interval. Must be "monthly" or "yearly".' });
      }

      const configuredAppUrl = process.env.APP_URL?.trim();
      const rawHost = req.get('host') || 'localhost:3000';
      const safeHost = /^[a-zA-Z0-9.\-:]+$/.test(rawHost) ? rawHost : 'localhost:3000';
      const protocol = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
      const baseUrl = (configuredAppUrl || `${protocol}://${safeHost}`).replace(/\/$/, '');

      const result = await createCheckoutSession({
        userId: auth.user.id,
        userEmail: auth.user.email,
        planId,
        billingInterval,
        successUrl: `${baseUrl}/?billingStatus=success&plan=${planId}`,
        cancelUrl: `${baseUrl}/?billingStatus=cancelled`
      });

      res.json(result);
    } catch (err: any) {
      console.error('[Billing Checkout] Error:', err?.message || err);
      res.status(500).json({ error: 'Failed to create checkout session.' });
    }
  });

  /**
   * Official Stripe Webhook Handler with HMAC-SHA256 signature verification & idempotency
   */
  router.post('/billing/webhook', (req: any, res) => {
    try {
      const sigHeader = req.headers['stripe-signature'];
      const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

      if (!webhookSecret) {
        return res.status(503).json({ error: 'Stripe webhook secret is not configured.' });
      }
      if (!sigHeader || typeof sigHeader !== 'string') {
        return res.status(400).json({ error: 'Missing stripe-signature header' });
      }
      if (!req.rawBody) {
        return res.status(400).json({ error: 'Missing raw request body for signature verification' });
      }

      const isValid = verifyStripeSignature(req.rawBody, sigHeader, webhookSecret);
      if (!isValid) {
        return res.status(400).json({ error: 'Invalid webhook signature' });
      }

      const event = req.body;
      if (!event || !event.id || !event.type) {
        return res.status(400).json({ error: 'Invalid event payload structure' });
      }

      if (serverDb.isWebhookEventProcessed(event.id)) {
        return res.json({ received: true, processed: true, reason: 'Duplicate event already processed' });
      }

      const result = processStripeWebhookEvent(event);
      res.json({ received: true, processed: result.processed, reason: result.reason });
    } catch {
      res.status(500).json({ error: 'Webhook processing error' });
    }
  });

  /**
   * Returns verified subscription entitlement for current user
   */
  router.get('/billing/subscription-status', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const subscription = serverDb.getSubscription(auth.user.id);
    const plan = SUBSCRIPTION_PLANS[subscription.planId] || SUBSCRIPTION_PLANS.free;

    res.json({
      subscription,
      plan,
      entitlements: {
        // Phase F: while everything is free, every authenticated user
        // holds full (master-level) entitlements.
        isPro: ALL_FEATURES_FREE || subscription.planId === 'pro' || subscription.planId === 'master',
        isMaster: ALL_FEATURES_FREE || subscription.planId === 'master',
        allFeaturesFree: ALL_FEATURES_FREE,
        status: subscription.status,
        limits: ALL_FEATURES_FREE ? SUBSCRIPTION_PLANS.master.limits : plan.limits
      }
    });
  });

  /**
   * Cancels active subscription at period end
   */
  router.post('/billing/cancel-subscription', async (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const sub = serverDb.getSubscription(auth.user.id);
    if (sub.planId === 'free') {
      return res.status(400).json({ error: 'No active paid subscription to cancel.' });
    }

    if (sub.paymentMethod === 'stripe' && sub.stripeSubscriptionId && process.env.STRIPE_SECRET_KEY) {
      try {
        const stripeRes = await fetch(
          `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(sub.stripeSubscriptionId)}`,
          {
            method: 'POST',
            signal: AbortSignal.timeout(10000),
            headers: {
              Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
              'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: new URLSearchParams({ cancel_at_period_end: 'true' })
          }
        );
        if (!stripeRes.ok) {
          console.error('[Billing Cancel] Stripe API returned', stripeRes.status);
          return res.status(502).json({ error: 'Failed to cancel subscription with payment provider.' });
        }
      } catch (err: any) {
        console.error('[Billing Cancel] Stripe request failed:', err?.message || err);
        return res.status(502).json({ error: 'Unable to reach payment provider to cancel subscription.' });
      }
    }

    sub.cancelAtPeriodEnd = true;
    serverDb.saveSubscription(sub);

    res.json({
      success: true,
      message: 'Subscription will remain active until current billing period ends.',
      subscription: sub
    });
  });

  /**
   * Initiates server-controlled 3-day (72-hour) Free Trial for eligible candidate
   */
  router.post('/subscription/start-trial', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required to start a trial.' });
    }

    if (ALL_FEATURES_FREE) {
      return res.status(409).json({ error: FREE_FOR_NOW_MESSAGE, allFeaturesFree: true });
    }

    const result = serverDb.startUserTrial(auth.user.id);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    const plan = SUBSCRIPTION_PLANS[result.subscription!.planId] || SUBSCRIPTION_PLANS.pro;
    res.json({
      success: true,
      subscription: result.subscription,
      plan,
      message: '3-day free trial activated! Enjoy full Sprint Premium access for the next 72 hours.'
    });
  });

  /**
   * Returns trial eligibility and active trial countdown status
   */
  router.get('/subscription/trial-status', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const sub = serverDb.getSubscription(auth.user.id);
    const now = Date.now();
    const isTrialing = sub.status === 'trialing' && !!sub.trialEnd && now < sub.trialEnd;
    const hoursRemaining = isTrialing ? Math.max(0, Math.ceil((sub.trialEnd! - now) / (1000 * 3600))) : 0;
    const eligible = !sub.trialUsed && sub.status !== 'trialing' && sub.planId === 'free';

    res.json({
      eligible,
      isTrialing,
      trialUsed: !!sub.trialUsed,
      trialStart: sub.trialStart || null,
      trialEnd: sub.trialEnd || null,
      hoursRemaining
    });
  });

  const promoRateLimitMap = new Map<string, number[]>();

  /**
   * Validates and redeems a promotional code for free Premium or Master access
   */
  router.post('/subscription/redeem-promo', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required to redeem promotional code.' });
    }

    if (ALL_FEATURES_FREE) {
      return res.status(409).json({ error: FREE_FOR_NOW_MESSAGE, allFeaturesFree: true });
    }

    const now = Date.now();
    const rateKey = `promo_${auth.user.id}_${req.ip || 'anon'}`;
    const recent = (promoRateLimitMap.get(rateKey) || []).filter((t) => now - t < 15 * 60_000);
    if (recent.length >= 8) {
      return res.status(429).json({ error: 'Too many promotional code attempts. Please try again later.' });
    }
    recent.push(now);
    promoRateLimitMap.set(rateKey, recent);

    const { code } = req.body;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'Promotional code is required.' });
    }

    const result = serverDb.redeemPromoCode(auth.user.id, code);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    const plan = SUBSCRIPTION_PLANS[result.subscription!.planId] || SUBSCRIPTION_PLANS.pro;
    res.json({
      success: true,
      subscription: result.subscription,
      plan,
      message: result.message
    });
  });

  /**
   * Retrieves promotional redemption history for the current authenticated candidate
   */
  router.get('/subscription/promo-history', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const history = serverDb.getUserPromoRedemptions(auth.user.id);
    res.json({ redemptions: history });
  });

  // ============================================================================
  // BKASH PAYMENT FOUNDATION & ORDER STATE MACHINE
  // ============================================================================

  router.get('/payment/bkash/status', (_req, res) => {
    res.json(bkashService.getMerchantStatus());
  });

  router.post('/payment/bkash/create-order', async (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required to create a payment order.' });
    }

    if (ALL_FEATURES_FREE) {
      return res.status(409).json({ error: FREE_FOR_NOW_MESSAGE, allFeaturesFree: true });
    }

    const { planId = 'pro', billingInterval = 'monthly', callbackUrl } = req.body || {};
    if (planId !== 'pro' && planId !== 'master') {
      return res.status(400).json({ error: 'Invalid planId. Must be "pro" or "master".' });
    }
    if (billingInterval !== 'monthly' && billingInterval !== 'yearly') {
      return res.status(400).json({ error: 'Invalid billingInterval. Must be "monthly" or "yearly".' });
    }

    const configuredBase = (process.env.APP_URL || '').trim().replace(/\/$/, '');
    let safeCallbackUrl: string | undefined;
    if (callbackUrl !== undefined) {
      if (typeof callbackUrl !== 'string') {
        return res.status(400).json({ error: 'Invalid callbackUrl.' });
      }
      try {
        const parsed = new URL(callbackUrl);
        if (parsed.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:')) {
          return res.status(400).json({ error: 'callbackUrl must use HTTPS.' });
        }
        if (configuredBase && !callbackUrl.startsWith(configuredBase)) {
          return res.status(400).json({ error: 'callbackUrl must match the application origin.' });
        }
        safeCallbackUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: 'Invalid callbackUrl format.' });
      }
    }

    const result = await bkashService.initiatePayment({
      userId: auth.user.id,
      planId,
      billingInterval,
      callbackUrl: safeCallbackUrl
    });

    res.json(result);
  });

  router.post('/payment/bkash/verify', async (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { orderId, paymentId, trxId } = req.body;
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required.' });
    }

    const result = await bkashService.verifyAndExecutePayment({
      orderId,
      userId: auth.user.id,
      paymentId,
      trxId
    });

    if (!result.success) {
      return res.status(400).json({ error: result.error, order: result.order });
    }

    res.json(result);
  });

  router.get('/payment/orders', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const orders = serverDb.getUserPaymentOrders(auth.user.id);
    res.json({ orders });
  });

  router.get('/payment/orders/:orderId', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const order = serverDb.findPaymentOrder(req.params.orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    if (order.userId !== auth.user.id) {
      return res.status(403).json({ error: 'Access denied: You do not own this order.' });
    }

    res.json({ order });
  });

  return router;
}
