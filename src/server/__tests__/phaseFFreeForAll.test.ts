import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_FEATURES_FREE,
  SITE_ORIGIN,
  FREE_FOR_NOW_MESSAGE
} from '../../config/accessPolicy';
import { checkUserEntitlement } from '../billing';
import {
  OWNERLESS_STUDENT_CONTEXT_KEYS,
  clearOwnerlessStudentContext
} from '../../utils/userStorage';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Phase F — everything free flag', () => {
  it('ALL_FEATURES_FREE is on and SITE_ORIGIN is the live host', () => {
    assert.equal(ALL_FEATURES_FREE, true);
    assert.equal(SITE_ORIGIN, 'https://band-sprint.onrender.com');
    assert.match(FREE_FOR_NOW_MESSAGE, /Everything is free right now/);
  });

  it('free user has access to speaking/writing/mock and boolean features', () => {
    const userId = `phasef_free_${Date.now()}`;
    for (const feature of [
      'speakingEvaluationsPerDay',
      'writingEvaluationsPerDay',
      'mockExamsPerMonth',
      'aiVoiceExaminer',
      'band9ModelAnswers',
      'personalizedExaminerFeedback'
    ]) {
      assert.equal(
        checkUserEntitlement(userId, feature).hasAccess,
        true,
        `${feature} must be free for an authenticated user`
      );
    }
    assert.equal(checkUserEntitlement(userId).hasAccess, true);
  });

  it('empty userId is still denied (auth required)', () => {
    assert.equal(checkUserEntitlement('', 'speakingEvaluationsPerDay').hasAccess, false);
    assert.equal(checkUserEntitlement('   ', 'mockExamsPerMonth').hasAccess, false);
  });

  it('client billing gates behind the flag', () => {
    const svc = read('src/services/billingService.ts');
    assert.match(svc, /ALL_FEATURES_FREE/);
    assert.match(svc, /export function isProOrMaster\(\): boolean \{\s*\n\s*\/\/ Phase F[^\n]*\n\s*if \(ALL_FEATURES_FREE\) return true;/);
    assert.match(svc, /export function isMasterTier\(\): boolean \{\s*\n\s*if \(ALL_FEATURES_FREE\) return true;/);
    // checkout / trial / promo / bkash all short-circuit with the honest message
    assert.ok((svc.match(/FREE_FOR_NOW_MESSAGE/g) || []).length >= 4);
    const guard = read('src/hooks/useAuthGuard.ts');
    assert.match(guard, /ALL_FEATURES_FREE/);
    assert.doesNotMatch(guard, /Subscription option removed/);
  });

  it('server billing routes report allFeaturesFree and refuse payment', () => {
    const routes = read('src/server/routes/billingRoutes.ts');
    assert.match(routes, /allFeaturesFree: ALL_FEATURES_FREE/);
    assert.match(routes, /isPro: ALL_FEATURES_FREE \|\|/);
    assert.match(routes, /isMaster: ALL_FEATURES_FREE \|\|/);
    // checkout, trial, promo, bkash create-order
    assert.ok((routes.match(/status\(409\)\.json\(\{ error: FREE_FOR_NOW_MESSAGE/g) || []).length >= 4);
  });
});

describe('Phase F — free-for-now copy, no price sales in owned surfaces', () => {
  const ownedCopyFiles = [
    'src/components/landing/PreLoginLanding.tsx',
    'src/components/landing/landingData.ts',
    'src/components/commercial/TermsAndPrivacyModal.tsx',
    'src/components/commercial/CommercialShowcaseModal.tsx',
    'src/components/modals/LegalModal.tsx',
    'src/components/onboarding/PreAuthOnboardingFunnel.tsx',
    'src/services/onboardingSurveyStore.ts',
    'src/components/auth/ProductionAuthModal.tsx',
    'src/App.tsx'
  ];

  it('owned surfaces say everything is free and sell nothing at ৳150/৳300', () => {
    for (const rel of ownedCopyFiles) {
      const src = read(rel);
      assert.doesNotMatch(src, /৳150|৳300/, `${rel} still sells a paid tier`);
      assert.doesNotMatch(src, /bandsprint\.app/, `${rel} still uses the unowned domain`);
    }
    for (const rel of ownedCopyFiles.slice(0, 7)) {
      // Terms/privacy copy now lives in legalContent.tsx, rendered
      // by TermsAndPrivacyModal.
      const copyRel = rel.endsWith('TermsAndPrivacyModal.tsx')
        ? 'src/components/commercial/legalContent.tsx'
        : rel;
      assert.match(read(copyRel), /free right now/i, `${copyRel} missing free-for-now copy`);
    }
  });

  it('landing pricing is one free section, disclaimer kept', () => {
    const landing = read('src/components/landing/PreLoginLanding.tsx');
    assert.match(landing, /Everything is free right now/);
    assert.match(landing, /every account gets the same features/);
    assert.match(landing, /Paid plans may come later/);
    assert.match(landing, /not affiliated with Cambridge, British Council, or IDP/);
    assert.doesNotMatch(landing, /Sprint Premium|Sprint Master/);
    assert.doesNotMatch(landing, /evaluations per day/);
  });

  it('legal refund copy: no payments taken currently', () => {
    const legal = read('src/components/modals/LegalModal.tsx');
    assert.match(legal, /[Nn]o payments are taken currently/);
    assert.doesNotMatch(legal, /mailto:/);
  });
});

describe('Phase F — domain is the live onrender host', () => {
  it('canonical, og:url and JSON-LD use band-sprint.onrender.com, no fake email', () => {
    const html = read('index.html');
    assert.match(html, /rel="canonical" href="https:\/\/band-sprint\.onrender\.com\/"/);
    assert.match(html, /property="og:url" content="https:\/\/band-sprint\.onrender\.com\/"/);
    assert.doesNotMatch(html, /bandsprint\.app/);
    assert.doesNotMatch(html, /support@/);
    assert.match(html, /Everything on BandSprint is free right now/);
  });

  it('robots and sitemap point at the live host', () => {
    assert.match(read('public/robots.txt'), /Sitemap: https:\/\/band-sprint\.onrender\.com\/sitemap\.xml/);
    const sitemap = read('public/sitemap.xml');
    assert.doesNotMatch(sitemap, /bandsprint\.app/);
    assert.match(sitemap, /<loc>https:\/\/band-sprint\.onrender\.com\/<\/loc>/);
  });
});

describe('Phase F — cold start / cache headers', () => {
  it('healthz is instant and uncached; hashed assets immutable; shell no-cache', () => {
    const server = read('server.ts');
    assert.match(server, /'\/healthz'/);
    assert.match(server, /res\.setHeader\('Cache-Control', 'no-store'\);\s*\n\s*res\.status\(200\)\.json/);
    // Wave 1: the cache policy moved to src/server/compression.ts, shared
    // by express.static and the compression middleware; immutable now
    // requires a hashed/versioned name (unhashed Barnaby art excluded).
    assert.match(server, /cacheControlForStaticPath/);
    assert.match(server, /createStaticCompressionMiddleware/);
    const compression = read('src/server/compression.ts');
    assert.match(compression, /normalized\.includes\('\/assets\/'\)/);
    assert.match(compression, /public, max-age=31536000, immutable/);
    assert.match(compression, /endsWith\('\/sw\.js'\)/);
  });
});

describe('Phase F — D-1 ownerless student-context containment', () => {
  it('helper clears exactly the ownerless context keys, keeps scoped data', () => {
    const store = new Map<string, string>();
    for (const key of OWNERLESS_STUDENT_CONTEXT_KEYS) store.set(key, 'prev-student');
    store.set('ielts_sprint_mistake_vault_v1_user123', 'scoped-keep');
    store.set('ielts_users_directory_v1', 'directory-keep');
    store.set('ielts_sprint_mistake_vault_v1_guest', 'guest-keep');

    const cleared = clearOwnerlessStudentContext({
      removeItem: (k: string) => void store.delete(k)
    });

    assert.deepEqual([...cleared].sort(), [...OWNERLESS_STUDENT_CONTEXT_KEYS].sort());
    for (const key of OWNERLESS_STUDENT_CONTEXT_KEYS) {
      assert.equal(store.has(key), false, `${key} must be cleared`);
    }
    assert.equal(store.get('ielts_sprint_mistake_vault_v1_user123'), 'scoped-keep');
    assert.equal(store.get('ielts_users_directory_v1'), 'directory-keep');
    assert.equal(store.get('ielts_sprint_mistake_vault_v1_guest'), 'guest-keep');
  });

  it('helper is wired into logout, switch and expiry paths', () => {
    const storage = read('src/utils/userStorage.ts');
    assert.ok((storage.match(/clearOwnerlessStudentContext\(\)/g) || []).length >= 4);
    const auth = read('src/services/authService.ts');
    assert.ok((auth.match(/clearOwnerlessStudentContext\(\)/g) || []).length >= 2);
  });
});

describe('Phase F — Profile declutter + duplicate controls', () => {
  it('profile hub is banner + collapsed achievements + nav, no duplicated panels', () => {
    const profile = read('src/components/pages/ProfilePage.tsx');
    // Reminder/voice panels live in Settings accordions only, not on the hub.
    assert.equal((profile.match(/<DailyReminderSettingsPanel/g) || []).length, 1);
    assert.equal((profile.match(/<AccentAndVoiceStudioPanel/g) || []).length, 1);
    assert.ok(profile.includes('Achievements'));
    assert.ok(profile.includes('Study reminders'));
    assert.ok(profile.includes('Voice, accent'));
    assert.ok(profile.includes('Data &amp; backup'));
  });

  it('subscription subpage is the free-for-now page, no tier sales', () => {
    const profile = read('src/components/pages/ProfilePage.tsx');
    assert.ok(profile.includes('Everything is free right now — all features unlocked'));
    assert.ok(!profile.includes('Sprint Premium'));
    assert.ok(!profile.includes('৳150'));
    assert.ok(!profile.includes('Current period ends'));
  });

  it('one install prompt per surface, no duplicate dark-mode control', () => {
    // Install must really install: the prompt is offered on the
    // sidebar, drawer and settings surfaces — exactly once each.
    for (const f of [
      'src/components/navigation/DesktopSidebar.tsx',
      'src/components/navigation/MobileSidebarDrawer.tsx',
      'src/components/profile/AccentAndVoiceStudioPanel.tsx'
    ]) {
      const src = read(f);
      assert.equal((src.match(/<PWAInstallButton/g) || []).length, 1, `${f} must render exactly one install prompt`);
      assert.ok(!src.includes('Dark Appearance'), `${f} must not duplicate the theme toggle`);
    }
  });

  it('dead pricing modals render nothing while everything is free', () => {
    for (const f of [
      'src/components/billing/SubscriptionPlansModal.tsx',
      'src/components/modals/PremiumPricingModal.tsx',
      'src/components/billing/BillingManagementCard.tsx'
    ]) {
      assert.ok(read(f).includes('ALL_FEATURES_FREE'), `${f} must gate on the flag`);
    }
  });

  it('achievements default to unlocked badges only', () => {
    const panel = read('src/components/profile/BandSprintAchievementsPanel.tsx');
    assert.ok(panel.includes("useState<StatusFilter>('unlocked')"));
  });
});
