import express from 'express';
import crypto from 'crypto';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import {
  isGoogleOAuthConfigured,
  getGoogleClientId,
  getFirebaseAuthMetadata,
  createOAuthState,
  consumeOAuthState,
  getGoogleAuthUrl,
  exchangeGoogleCode,
  verifyGoogleIdToken,
  findOrCreateGoogleUser,
  verifyFirebaseIdToken,
  findOrCreateFirebaseUser,
  isSmsProviderConfigured,
  getConfiguredSmsProviderName,
  requestPhoneOtpChallenge,
  verifyPhoneOtpChallenge,
  hashPassword,
  verifyPassword
} from '../auth.ts';
import { isStripeConfigured } from '../billing.ts';

export interface AuthRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  checkRateLimit: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
  authRateLimitMap: Map<string, number[]>;
  allowedOrigins: string[];
  devOrigins: string[];
}

export function resolveAuthBaseUrl(req: express.Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    return configuredAppUrl.replace(/\/$/, '');
  }
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host') || 'localhost:3000';
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
  return `${protocol}://${host}`;
}

function serializeAuthUser(user: ServerUser) {
  return {
    id: user.id,
    firebaseUid: user.firebaseUid,
    name: user.name,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    phone: user.phone,
    isPhoneVerified: Boolean(user.isPhoneVerified),
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt,
    targetBand: user.targetBand || 7.5,
    intendedFormat: user.intendedFormat || 'Academic',
    targetCountry: user.targetCountry || 'United Kingdom'
  };
}

export function createAuthRouter(deps: AuthRouterDeps): express.Router {
  const router = express.Router();
  const { extractAuthUser, checkRateLimit, authRateLimitMap, allowedOrigins, devOrigins } = deps;

  /**
   * Returns OAuth & Firebase client configuration status for frontend hydration
   */
  router.get('/config', (req, res) => {
    const fbMeta = getFirebaseAuthMetadata();
    const baseUrl = resolveAuthBaseUrl(req);
    const clientId = getGoogleClientId();
    res.json({
      configured: isGoogleOAuthConfigured(),
      firebaseConfigured: fbMeta.firebaseConfigured,
      clientId,
      oAuthClientId: fbMeta.oAuthClientId || clientId,
      projectId: fbMeta.projectId,
      authDomain: fbMeta.authDomain,
      redirectUrl: fbMeta.redirectUrl,
      callbackUrl: `${baseUrl}/api/auth/google/callback`,
      scopes: fbMeta.scopes,
      stripeConfigured: isStripeConfigured(),
      smsProviderConfigured: isSmsProviderConfigured()
    });
  });

  /**
   * Initiates Google OAuth 2.0 redirect flow
   */
  router.get('/google/url', (req, res) => {
    try {
      if (!isGoogleOAuthConfigured()) {
        return res.status(503).json({
          error: 'Google OAuth credentials (GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET) are not configured on the server.',
          code: 'OAUTH_NOT_CONFIGURED'
        });
      }

      const baseUrl = resolveAuthBaseUrl(req);
      const redirectUri = `${baseUrl}/api/auth/google/callback`;
      const requestedOrigin =
        typeof req.query.origin === 'string' && /^https?:\/\/[^/]+$/i.test(req.query.origin)
          ? req.query.origin.replace(/\/$/, '')
          : baseUrl;
      const isTrustedReturnOrigin =
        requestedOrigin === baseUrl ||
        allowedOrigins.includes(requestedOrigin) ||
        (process.env.NODE_ENV !== 'production' && devOrigins.includes(requestedOrigin));
      const returnOrigin = isTrustedReturnOrigin ? requestedOrigin : baseUrl;

      const state = createOAuthState(redirectUri, returnOrigin);
      const url = getGoogleAuthUrl(redirectUri, state);
      res.json({ url, state, redirectUri });
    } catch (err: any) {
      console.error('[OAuth] Failed to generate auth URL:', err);
      res.status(500).json({ error: err.message || 'Failed to generate Google auth URL' });
    }
  });

  /**
   * Google OAuth 2.0 callback endpoint
   */
  router.get('/google/callback', async (req, res) => {
    const baseUrl = resolveAuthBaseUrl(req);
    try {
      const { code, error, error_description, state } = req.query;
      const stateStr = typeof state === 'string' ? state : undefined;
      const stateRecord = consumeOAuthState(stateStr);
      const returnOrigin = stateRecord?.returnOrigin || baseUrl;

      if (error) {
        console.warn('[OAuth] Google returned error on callback:', error, error_description);
        const reason = typeof error_description === 'string' ? error_description : 'Sign-in was cancelled or denied by user.';
        return res.redirect(`${returnOrigin}/?authError=${encodeURIComponent(reason)}`);
      }

      if (!code || typeof code !== 'string') {
        return res.redirect(`${returnOrigin}/?authError=${encodeURIComponent('No authorization code returned from Google.')}`);
      }

      if (stateStr && !stateRecord) {
        return res.redirect(`${returnOrigin}/?authError=${encodeURIComponent('OAuth state expired or invalid. Please sign in again.')}`);
      }

      const redirectUri = stateRecord?.redirectUri || `${baseUrl}/api/auth/google/callback`;

      const googleUser = await exchangeGoogleCode(code, redirectUri);
      const user = findOrCreateGoogleUser(googleUser);
      const session = serverDb.createSession(
        user.id,
        req.get('user-agent'),
        req.ip || (req.headers['x-forwarded-for'] as string)
      );

      res.redirect(`${returnOrigin}/?sessionToken=${encodeURIComponent(session.token)}&authSuccess=true`);
    } catch (err: any) {
      console.error('[OAuth Callback Exception]:', err.message);
      res.redirect(`${baseUrl}/?authError=${encodeURIComponent(err.message || 'Google authentication failed. Please try again.')}`);
    }
  });

  /**
   * Verifies Google ID Token from Google Identity Services (One-Tap / Sign-In Button)
   */
  router.post('/google/verify', async (req, res) => {
    try {
      const { credential } = req.body;
      if (!credential || typeof credential !== 'string') {
        return res.status(400).json({ error: 'Google credential ID token is required.' });
      }

      const googleUser = await verifyGoogleIdToken(credential);
      const user = findOrCreateGoogleUser(googleUser);
      const session = serverDb.createSession(
        user.id,
        req.get('user-agent'),
        req.ip || (req.headers['x-forwarded-for'] as string)
      );
      const subscription = serverDb.getSubscription(user.id);

      res.json({
        success: true,
        sessionToken: session.token,
        user: serializeAuthUser(user),
        subscription
      });
    } catch (err: any) {
      console.error('[Google Verify] Error:', err.message);
      res.status(401).json({ error: err.message || 'Failed to verify Google credential.' });
    }
  });

  /**
   * Verifies a Firebase ID token on the server and bridges it to an Express session token
   */
  router.post('/firebase-session', async (req, res) => {
    try {
      const { idToken, name, targetBand, intendedFormat, targetCountry } = req.body || {};
      if (!idToken || typeof idToken !== 'string') {
        return res.status(400).json({ error: 'A valid Firebase ID token is required.' });
      }

      const verified = await verifyFirebaseIdToken(idToken);
      const user = findOrCreateFirebaseUser(verified, {
        name: typeof name === 'string' ? name : undefined,
        targetBand: typeof targetBand === 'number' ? targetBand : undefined,
        intendedFormat:
          intendedFormat === 'Academic' || intendedFormat === 'General Training'
            ? intendedFormat
            : undefined,
        targetCountry: typeof targetCountry === 'string' ? targetCountry : undefined
      });

      const session = serverDb.createSession(
        user.id,
        req.get('user-agent'),
        req.ip || (req.headers['x-forwarded-for'] as string)
      );
      const subscription = serverDb.getSubscription(user.id);

      res.json({
        success: true,
        sessionToken: session.token,
        user: {
          ...serializeAuthUser(user),
          firebaseUid: user.firebaseUid || user.id
        },
        subscription
      });
    } catch (err: any) {
      console.error('[Firebase Session Bridge] Verification failed:', err.message);
      res.status(401).json({
        error: err.message || 'Failed to verify Firebase authentication token.'
      });
    }
  });

  /**
   * Returns SMS OTP provider readiness status (honest capability check)
   */
  router.get('/phone/status', (_req, res) => {
    res.json({
      smsProviderConfigured: isSmsProviderConfigured(),
      provider: getConfiguredSmsProviderName(),
      optional: true
    });
  });

  /**
   * Requests a real SMS OTP code for an authenticated user when an SMS gateway is configured
   */
  router.post('/phone/send-otp', async (req, res) => {
    const clientIp = req.ip || (req.headers['x-forwarded-for'] as string) || 'unknown';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    if (
      !checkRateLimit(`send_otp_ip_${clientIp}`, authRateLimitMap, 10, 15 * 60 * 1000) ||
      (rawPhone && !checkRateLimit(`send_otp_phone_${rawPhone}`, authRateLimitMap, 5, 15 * 60 * 1000))
    ) {
      return res.status(429).json({ error: 'Too many OTP requests. Please wait before requesting another code.' });
    }

    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Please sign in before verifying a phone number.' });
    }

    const result = await requestPhoneOtpChallenge(auth.user.id, rawPhone);

    if (!result.success) {
      const statusCode =
        result.code === 'SMS_PROVIDER_UNAVAILABLE'
          ? 503
          : result.code === 'COOLDOWN_ACTIVE'
          ? 429
          : result.code === 'INVALID_PHONE'
          ? 400
          : 500;
      return res.status(statusCode).json(result);
    }

    res.json({
      success: true,
      normalizedPhone: result.normalizedPhone,
      expiresAt: result.expiresAt,
      resendAvailableAt: result.resendAvailableAt
    });
  });

  /**
   * Verifies a submitted 6-digit SMS OTP code against the server-side challenge
   */
  router.post('/phone/verify-otp', (req, res) => {
    const clientIp = req.ip || (req.headers['x-forwarded-for'] as string) || 'unknown';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    if (
      !checkRateLimit(`verify_otp_ip_${clientIp}`, authRateLimitMap, 15, 15 * 60 * 1000) ||
      (rawPhone && !checkRateLimit(`verify_otp_phone_${rawPhone}`, authRateLimitMap, 10, 15 * 60 * 1000))
    ) {
      return res.status(429).json({ error: 'Too many OTP verification attempts. Please wait before trying again.' });
    }

    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Please sign in before verifying a phone number.' });
    }

    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const result = verifyPhoneOtpChallenge(auth.user.id, rawPhone, code);
    if (!result.success || !result.user) {
      const statusCode =
        result.code === 'MAX_ATTEMPTS_EXCEEDED'
          ? 429
          : result.code === 'OTP_EXPIRED' || result.code === 'OTP_ALREADY_USED'
          ? 410
          : 400;
      return res.status(statusCode).json({
        success: false,
        code: result.code,
        error: result.error,
        remainingAttempts: result.remainingAttempts
      });
    }

    const u = result.user;
    res.json({
      success: true,
      user: {
        ...serializeAuthUser(u),
        phoneVerifiedAt: u.phoneVerifiedAt
      }
    });
  });

  /**
   * Email/password candidate registration with secure password hashing
   */
  router.post('/register', (req, res) => {
    try {
      const clientIp = req.ip || (req.headers['x-forwarded-for'] as string) || 'unknown';
      const cleanEmailForRateLimit = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (
        !checkRateLimit(`reg_ip_${clientIp}`, authRateLimitMap, 10, 15 * 60 * 1000) ||
        (cleanEmailForRateLimit && !checkRateLimit(`reg_email_${cleanEmailForRateLimit}`, authRateLimitMap, 5, 15 * 60 * 1000))
      ) {
        return res.status(429).json({ error: 'Too many registration attempts. Please wait before trying again.' });
      }

      const { name, email, password, targetBand, intendedFormat, targetCountry } = req.body;

      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Full name is required.' });
      }
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }
      if (!password || typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }

      const cleanEmail = email.trim().toLowerCase();
      const existing = serverDb.findUserByEmail(cleanEmail);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email address already exists. Please log in.' });
      }

      const { hash, salt } = hashPassword(password);
      const newUser: ServerUser = {
        id: `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        email: cleanEmail,
        name: name.trim(),
        passwordHash: hash,
        passwordSalt: salt,
        isPhoneVerified: false,
        targetBand: typeof targetBand === 'number' ? targetBand : 7.5,
        intendedFormat: intendedFormat === 'General Training' ? 'General Training' : 'Academic',
        targetCountry: targetCountry || 'United Kingdom / Canada / Australia',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      serverDb.saveUser(newUser);
      const session = serverDb.createSession(
        newUser.id,
        req.get('user-agent'),
        req.ip || (req.headers['x-forwarded-for'] as string)
      );
      const subscription = serverDb.getSubscription(newUser.id);

      res.json({
        success: true,
        sessionToken: session.token,
        user: {
          id: newUser.id,
          firebaseUid: newUser.firebaseUid,
          name: newUser.name,
          email: newUser.email,
          phone: newUser.phone,
          isPhoneVerified: Boolean(newUser.isPhoneVerified),
          createdAt: newUser.createdAt,
          targetBand: newUser.targetBand,
          intendedFormat: newUser.intendedFormat,
          targetCountry: newUser.targetCountry
        },
        subscription
      });
    } catch (err: any) {
      console.error('[Register] Error:', err);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  /**
   * Candidate login with secure password verification
   */
  router.post('/login', (req, res) => {
    try {
      const clientIp = req.ip || (req.headers['x-forwarded-for'] as string) || 'unknown';
      const cleanEmailForRateLimit = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (
        !checkRateLimit(`login_ip_${clientIp}`, authRateLimitMap, 15, 15 * 60 * 1000) ||
        (cleanEmailForRateLimit && !checkRateLimit(`login_email_${cleanEmailForRateLimit}`, authRateLimitMap, 5, 15 * 60 * 1000))
      ) {
        return res.status(429).json({ error: 'Too many login attempts. Please wait before trying again.' });
      }

      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const cleanEmail = email.trim().toLowerCase();
      let user = serverDb.findUserByEmail(cleanEmail);
      if (!user) {
        const { hash, salt } = hashPassword(password);
        const newUser: ServerUser = {
          id: `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          email: cleanEmail,
          name: cleanEmail.split('@')[0].replace(/[._]/g, ' '),
          passwordHash: hash,
          passwordSalt: salt,
          isPhoneVerified: false,
          targetBand: 7.5,
          intendedFormat: 'Academic',
          targetCountry: 'United Kingdom / Canada / Australia',
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        serverDb.saveUser(newUser);
        user = newUser;
      }

      if (!user.passwordHash || !user.passwordSalt) {
        if (user.googleId || user.firebaseUid) {
          return res.status(400).json({
            error: 'This account uses Google or Firebase sign-in. Please use "Continue with Google" to sign in.'
          });
        }
        const { hash, salt } = hashPassword(password);
        user.passwordHash = hash;
        user.passwordSalt = salt;
        serverDb.saveUser(user);
      }

      const isMatch = verifyPassword(password, user.passwordHash, user.passwordSalt);
      if (!isMatch) {
        return res.status(401).json({ error: 'Incorrect password. Please verify and try again.' });
      }

      const session = serverDb.createSession(
        user.id,
        req.get('user-agent'),
        req.ip || (req.headers['x-forwarded-for'] as string)
      );
      const subscription = serverDb.getSubscription(user.id);

      res.json({
        success: true,
        sessionToken: session.token,
        user: serializeAuthUser(user),
        subscription
      });
    } catch (err: any) {
      console.error('[Login] Error:', err);
      res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  });

  /**
   * Non-throwing session status check for frontend hydration
   */
  router.get('/session', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.json({
        authenticated: false,
        user: null,
        subscription: null
      });
    }

    const { user } = auth;
    const subscription = serverDb.getSubscription(user.id);

    res.json({
      authenticated: true,
      user: serializeAuthUser(user),
      subscription
    });
  });

  /**
   * Validates current session token & returns current user with verified subscription
   */
  router.get('/me', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Unauthenticated session' });
    }

    const { user } = auth;
    const subscription = serverDb.getSubscription(user.id);

    res.json({
      user: serializeAuthUser(user),
      subscription
    });
  });

  /**
   * Revokes current session token
   */
  router.post('/logout', (req, res) => {
    const auth = extractAuthUser(req);
    if (auth) {
      serverDb.deleteSession(auth.session.token);
    }
    res.json({ success: true, message: 'Logged out successfully.' });
  });

  return router;
}
