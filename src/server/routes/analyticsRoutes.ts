import express from 'express';
import fs from 'fs';
import path from 'path';
import type { ServerUser, ServerSession } from '../db.ts';
import { analyticsService } from '../analytics.ts';
import { logger } from '../utils/logger.ts';
import { enforceVerifiedAdmin } from '../auth.ts';
import { enforceQuota } from '../quota.ts';

export interface AnalyticsData {
  totalVisits: number;
  uniqueVisitors: string[];
  totalLogins: number;
  loggedInUsers: Record<string, { id: string; name: string; email: string; lastSeen: number; loginCount: number }>;
  recentVisits: Array<{ path: string; visitorId: string; timestamp: number; ip?: string; ua?: string }>;
  recentLogins: Array<{ userId: string; name: string; email: string; timestamp: number }>;
}

export function createAnalyticsStateStore(cacheDir: string) {
  const analyticsFile = path.join(cacheDir, 'developer_analytics.json');

  function loadAnalytics(): AnalyticsData {
    try {
      if (fs.existsSync(analyticsFile)) {
        const parsed = JSON.parse(fs.readFileSync(analyticsFile, 'utf-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return {
            totalVisits: Number(parsed.totalVisits) || 0,
            uniqueVisitors: Array.isArray(parsed.uniqueVisitors) ? parsed.uniqueVisitors : [],
            totalLogins: Number(parsed.totalLogins) || 0,
            loggedInUsers:
              parsed.loggedInUsers && typeof parsed.loggedInUsers === 'object' && !Array.isArray(parsed.loggedInUsers)
                ? parsed.loggedInUsers
                : {},
            recentVisits: Array.isArray(parsed.recentVisits) ? parsed.recentVisits : [],
            recentLogins: Array.isArray(parsed.recentLogins) ? parsed.recentLogins : []
          };
        }
      }
    } catch (err) {
      logger.warn('Analytics', 'Error reading analytics file', { err });
    }
    return {
      totalVisits: 0,
      uniqueVisitors: [],
      totalLogins: 0,
      loggedInUsers: {},
      recentVisits: [],
      recentLogins: []
    };
  }

  const state: AnalyticsData = loadAnalytics();

  let saveTimer: NodeJS.Timeout | null = null;

  function saveAnalytics(): void {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void (async () => {
        try {
          if (!fs.existsSync(cacheDir)) {
            await fs.promises.mkdir(cacheDir, { recursive: true });
          }
          await fs.promises.writeFile(analyticsFile, JSON.stringify(state), 'utf-8');
        } catch (err) {
          logger.warn('Analytics', 'Error writing analytics file', { err });
        }
      })();
    }, 1500);
  }

  return { state, saveAnalytics };
}

export interface AnalyticsRouterDeps {
  analyticsState: AnalyticsData;
  saveAnalytics: () => void;
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  requireAdminAuth: (req: express.Request, res: express.Response) => { user: ServerUser; session: ServerSession } | null;
}

export function createAnalyticsRouter(deps: AnalyticsRouterDeps) {
  const router = express.Router();
  const { analyticsState, saveAnalytics, extractAuthUser } = deps;
  const requireAdminAuth: AnalyticsRouterDeps['requireAdminAuth'] = (req, res) => {
    const auth = deps.requireAdminAuth(req, res);
    if (!auth) return null;
    if (!enforceVerifiedAdmin(auth.user, res)) return null;
    return auth;
  };
  const visitRateMap = new Map<string, number[]>();
  const uniqueVisitorSet = new Set<string>(analyticsState.uniqueVisitors);
  const MAX_UNIQUE_VISITORS = 50000;

  function anonymizeIp(raw: string): string {
    const first = raw.split(',')[0].trim();
    if (!first) return '';
    if (first.includes(':')) return first.split(':').slice(0, 3).join(':') + '::';
    const parts = first.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0` : '';
  }

  function handleGetAnalyticsStats(req: express.Request, res: express.Response) {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;

    const usersList = Object.values(analyticsState.loggedInUsers).map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      lastActive: new Date(u.lastSeen).toISOString(),
      format: 'Academic / GT',
      targetBand: 7.5,
      loginCount: u.loginCount
    }));

    return res.json({
      totalVisits: analyticsState.totalVisits,
      uniqueVisitors: analyticsState.uniqueVisitors.length,
      totalLogins: analyticsState.totalLogins,
      uniqueLoggedInUsers: Object.keys(analyticsState.loggedInUsers).length,
      activeUsersList: usersList,
      recentPageViews: analyticsState.recentVisits.slice(0, 20),
      recentLoginEvents: analyticsState.recentLogins.slice(0, 20),
      lastUpdated: new Date().toISOString()
    });
  }

  function handleGetFactoryMetrics(req: express.Request, res: express.Response) {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;

    const limit = Math.max(1, Math.min(parseInt(String(req.query.limit || '200'), 10) || 200, 500));
    const rawEvents = analyticsService.getFactoryOperationalEvents(limit);

    // DEF-PRIV-01: Strip candidate userId before transmitting over the API boundary.
    const sanitizedEvents = rawEvents.map((event) => {
      const { userId, ...safeEvent } = event;
      return safeEvent;
    });

    return res.json({
      success: true,
      count: sanitizedEvents.length,
      events: sanitizedEvents
    });
  }

  router.post('/visit', (req, res) => {
    if (!enforceQuota(req, res, 'analytics', { scopes: ['global'] })) return;
    try {
      const clientIp = (req.ip || 'unknown').toString();
      const now = Date.now();
      const recent = (visitRateMap.get(clientIp) || []).filter((t) => now - t < 60_000);
      if (recent.length >= 120) {
        return res.status(429).json({ error: 'Rate limit exceeded' });
      }
      recent.push(now);
      visitRateMap.set(clientIp, recent);
      if (visitRateMap.size > 2000) {
        for (const [k, v] of visitRateMap.entries()) {
          if (v.every((t) => now - t > 60_000)) visitRateMap.delete(k);
        }
      }

      const { visitorId, path: pagePath } = req.body || {};
      const safeVid = String(visitorId || 'v_unknown').slice(0, 80);
      const safePath = String(pagePath || '/').split('?')[0].slice(0, 200);

      analyticsState.totalVisits++;
      if (!uniqueVisitorSet.has(safeVid) && uniqueVisitorSet.size < MAX_UNIQUE_VISITORS) {
        uniqueVisitorSet.add(safeVid);
        analyticsState.uniqueVisitors.push(safeVid);
      }

      analyticsState.recentVisits.unshift({
        path: safePath,
        visitorId: safeVid,
        timestamp: now,
        ua: String(req.headers['user-agent'] || '').slice(0, 100),
        ip: anonymizeIp(String(req.ip || req.socket.remoteAddress || ''))
      });
      if (analyticsState.recentVisits.length > 50) {
        analyticsState.recentVisits = analyticsState.recentVisits.slice(0, 50);
      }

      saveAnalytics();
      res.json({ success: true, visits: analyticsState.totalVisits });
    } catch {
      res.status(500).json({ error: 'Failed to record visit' });
    }
  });

  router.post('/login', (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required for telemetry login.' });
      }
      if (!enforceQuota(req, res, 'analytics', { userId: auth.user.id })) return;

      const { userId } = req.body || {};
      const effectiveUserId = auth.user.id;

      if (userId && userId !== effectiveUserId) {
        return res.status(403).json({ error: 'Cannot record telemetry under another user identity.' });
      }

      const effectiveName = auth.user.name || 'Student';
      const effectiveEmail = auth.user.email || '';
      const serverNow = Date.now();

      analyticsState.totalLogins++;
      const prev = analyticsState.loggedInUsers[effectiveUserId] || {
        id: effectiveUserId,
        name: effectiveName,
        email: effectiveEmail,
        lastSeen: 0,
        loginCount: 0
      };

      analyticsState.loggedInUsers[effectiveUserId] = {
        id: effectiveUserId,
        name: effectiveName,
        email: effectiveEmail,
        lastSeen: serverNow,
        loginCount: (prev.loginCount || 0) + 1
      };

      analyticsState.recentLogins.unshift({
        userId: effectiveUserId,
        name: effectiveName,
        email: effectiveEmail,
        timestamp: serverNow
      });
      if (analyticsState.recentLogins.length > 50) {
        analyticsState.recentLogins = analyticsState.recentLogins.slice(0, 50);
      }

      saveAnalytics();
      res.json({ success: true, totalLogins: analyticsState.totalLogins });
    } catch {
      res.status(500).json({ error: 'Failed to record login' });
    }
  });

  router.get('/stats', handleGetAnalyticsStats);

  router.post('/events', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required to submit analytics events.' });
    }

    if (req.body && req.body.userId && req.body.userId !== auth.user.id) {
      return res.status(403).json({ error: 'Client-supplied userId mismatch. Ownership must derive from verified session.' });
    }

    if (!enforceQuota(req, res, 'analytics', { userId: auth.user.id })) return;

    const result = analyticsService.recordCandidateEvent({
      userId: auth.user.id,
      eventInput: req.body
    });

    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }

    return res.status(201).json({
      success: true,
      eventId: result.eventId,
      isDuplicate: !!result.isDuplicate
    });
  });

  router.get('/candidate/events', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const limit = Math.max(1, Math.min(parseInt(String(req.query.limit || '100'), 10) || 100, 200));
    const events = analyticsService.getCandidateEvents(auth.user.id, limit);

    return res.json({
      success: true,
      count: events.length,
      events
    });
  });

  router.get('/admin/factory-metrics', handleGetFactoryMetrics);

  return { router, handleGetAnalyticsStats, handleGetFactoryMetrics };
}
