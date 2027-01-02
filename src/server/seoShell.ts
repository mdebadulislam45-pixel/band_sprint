/**
 * Per-route SEO shell templating (Wave 10-3).
 *
 * The SPA shell previously shipped the homepage title/canonical/OG tags on
 * every route, so deep links all canonicalised to "/". The server now
 * rewrites title, description, canonical, OpenGraph/Twitter tags and the
 * robots directive per route for the public sitemap routes. Any other
 * route (exam rooms, profile, admin) is served with its own canonical and
 * `noindex, follow` so private/app surfaces stay out of the index.
 *
 * Copy is honest: original practice tests, not the official IELTS test,
 * everything free right now, AI features need sign-in + connection.
 */

export interface RouteSeo {
  path: string;
  title: string;
  description: string;
}

const SITE = 'BandSprint';
const NOT_OFFICIAL = 'Original IELTS-style practice, not the official IELTS test.';

import { DEFAULT_SITE_URL, resolveSiteUrl } from '../config/siteUrl.ts';

/**
 * Live canonical origin. APP_URL (passed in by server.ts) overrides
 * it once a custom domain is bought and connected; unset or
 * malformed values fall back to the live onrender host so a bad env
 * var can never poison canonical/OG/sitemap URLs. See
 * docs/DOMAIN-READINESS.md.
 */
export const SEO_BASE_URL = DEFAULT_SITE_URL;

export const ROUTE_SEO: RouteSeo[] = [
  { path: '/', title: `${SITE} — AI IELTS Preparation`, description: `Computer-delivered IELTS practice mocks for Listening, Reading, Writing and Speaking, with AI feedback and Bangla explanations. ${NOT_OFFICIAL}` },
  { path: '/practice', title: `IELTS Practice Hub — ${SITE}`, description: `Timed CD Exam Mock Tests and untimed Practice for all four IELTS skills, kept strictly separate. ${NOT_OFFICIAL}` },
  { path: '/practice/listening', title: `IELTS Listening Practice — ${SITE}`, description: `Single-play Listening sections with section checks, plus untimed practice with transcripts after you answer. ${NOT_OFFICIAL}` },
  { path: '/practice/reading', title: `IELTS Reading Practice — ${SITE}`, description: `Academic and General Training Reading passages with timed mock conditions and post-submit answer explanations. ${NOT_OFFICIAL}` },
  { path: '/practice/writing', title: `IELTS Writing Practice & AI Feedback — ${SITE}`, description: `Task 1 and Task 2 writing practice with criterion-by-criterion AI feedback for signed-in accounts. ${NOT_OFFICIAL}` },
  { path: '/practice/speaking', title: `IELTS Speaking Practice — ${SITE}`, description: `Speaking Parts 1–3 practice with recorded-answer AI feedback; retakes only in labelled untimed practice. ${NOT_OFFICIAL}` },
  { path: '/practice/mock-tests', title: `Full IELTS Mock Tests — ${SITE}`, description: `Complete four-skill computer-delivered mock tests under timed exam conditions. ${NOT_OFFICIAL}` },
  { path: '/practice/question-bank', title: `IELTS Question Bank — ${SITE}`, description: `Original IELTS-style questions by skill and question type, with explanations in Practice mode. ${NOT_OFFICIAL}` },
  { path: '/practice/ai-tools', title: `AI IELTS Coach Tools — ${SITE}`, description: `AI study coach, sentence upgrades and rubric checks for signed-in accounts. Everything is free right now.` },
  { path: '/learn', title: `Learn IELTS — ${SITE}`, description: `Vocabulary, grammar, idioms, spelling and Bangla explanations for IELTS preparation.` },
  { path: '/learn/diagnostic', title: `10-Minute IELTS Diagnostic — ${SITE}`, description: `A short diagnostic estimate of your current IELTS band by skill. An estimate, not an official score.` },
  { path: '/learn/study-plan', title: `IELTS Study Plan — ${SITE}`, description: `A day-by-day IELTS study plan built from your diagnostic result and exam date.` },
  { path: '/learn/vocabulary', title: `IELTS Vocabulary — ${SITE}`, description: `IELTS vocabulary decks with Bangla meanings, examples and spaced review.` },
  { path: '/learn/phrases', title: `IELTS Phrase Packs — ${SITE}`, description: `Useful academic phrases for IELTS Writing and Speaking, with Bangla explanations.` },
  { path: '/learn/idioms', title: `IELTS Idioms — ${SITE}`, description: `Idioms that actually fit IELTS Speaking and Writing, with example sentences.` },
  { path: '/learn/synonyms', title: `IELTS Synonyms & Paraphrase — ${SITE}`, description: `620 original synonym groups with nuance, Bangla meanings and false-synonym traps; 10 in Daily Sprint every day.` },
  { path: '/learn/sentence-structures', title: `IELTS Sentence Structures — ${SITE}`, description: `440 original sentence patterns with Bangla explanations, examples, punctuation drills and typing practice; 10 in Daily Sprint every day.` },
  { path: '/learn/collocations', title: `Academic Collocations for IELTS — ${SITE}`, description: `High-value academic collocations for IELTS Writing Task 2 and Speaking Part 3.` },
  { path: '/learn/grammar', title: `IELTS Grammar — ${SITE}`, description: `Grammar patterns IELTS examiners reward, explained in English and Bangla.` },
  { path: '/learn/spelling', title: `IELTS Listening Spelling Practice — ${SITE}`, description: `Spelling drills for words commonly tested in IELTS Listening, with Bangla memory hooks.` },
  { path: '/learn/shadowing', title: `IELTS Shadowing & Pronunciation — ${SITE}`, description: `Shadowing drills with recorded-answer pronunciation feedback for signed-in accounts.` },
  { path: '/learn/model-answers', title: `IELTS Model Answers — ${SITE}`, description: `Band 9-style model answers written for BandSprint practice tasks, with criterion notes.` },
  { path: '/learn/band-descriptors', title: `IELTS Band Descriptors — ${SITE}`, description: `What each IELTS band means for Writing and Speaking, in plain language.` },
  { path: '/learn/bangla-guide', title: `Bangla IELTS Guide — ${SITE}`, description: `IELTS preparation guidance explained in Bangla for Bangladeshi candidates.` },
  { path: '/learn/beginner-101', title: `IELTS Beginner 101 — ${SITE}`, description: `Start IELTS preparation from zero: test format, skills, bands and a first study routine.` },
  { path: '/learn/coaches', title: `IELTS Speaking Coaches — ${SITE}`, description: `Meet the BandSprint speaking coaches and practice partners for IELTS Speaking Parts 1–3.` },
  { path: '/progress', title: `Your IELTS Progress — ${SITE}`, description: `Band trends, streaks and skill readiness from your own practice history.` },
  { path: '/progress/analytics', title: `IELTS Candidate Analytics — ${SITE}`, description: `Skill-by-skill analytics from your recorded practice attempts.` },
  { path: '/progress/history', title: `Practice History — ${SITE}`, description: `Your recorded mock and practice attempts, stored on this device and synced when signed in.` },
  { path: '/progress/calendar', title: `Sprint Calendar — ${SITE}`, description: `Your study calendar, streaks and exam countdown.` },
  { path: '/privacy', title: `Privacy Policy — ${SITE}`, description: 'How BandSprint handles candidate credentials, speech recordings, local progress storage, deletion rights and security.' },
  { path: '/terms', title: `Terms of Service — ${SITE}`, description: 'BandSprint terms for IELTS preparation practice, diagnostic AI band estimates, fair use, trademarks and free access.' },
  { path: '/support', title: `Help & Support — ${SITE}`, description: 'BandSprint help and support: account, audio and practice help, plus privacy and terms.' },
  { path: '/profile', title: `Profile — ${SITE}`, description: `Your BandSprint account, target band and app settings.` },
];

const SEO_BY_PATH = new Map(ROUTE_SEO.map((r) => [r.path, r]));

/**
 * Every real SPA route (mirrors ROUTE_MAP in src/router/useAppRouter.ts
 * plus the auth URLs App handles outside the map). The SPA fallback
 * serves the shell for all of these with 200; an unknown extensionless
 * path still gets the shell (so the in-app 404 page renders) but with a
 * real 404 status instead of a soft-404 200. Keep in sync with the
 * router — a parity test compares the two lists.
 */
export const KNOWN_SPA_PATHS: string[] = [
  '/',
  '/home',
  '/practice',
  '/practice/listening',
  '/practice/listening/exam',
  '/practice/listening/practice',
  '/practice/reading',
  '/practice/reading/exam',
  '/practice/reading/practice',
  '/practice/writing',
  '/practice/writing/exam',
  '/practice/writing/practice',
  '/practice/speaking',
  '/practice/speaking/exam',
  '/practice/speaking/practice',
  '/practice/mock-tests',
  '/practice/question-bank',
  '/practice/sprint',
  '/practice/speed-reading',
  '/practice/ai-tools',
  '/learn',
  '/learn/daily-sprint',
  '/learn/vocabulary',
  '/learn/phrases',
  '/learn/idioms',
  '/learn/synonyms',
  '/learn/sentence-structures',
  '/learn/collocations',
  '/learn/grammar',
  '/learn/spelling',
  '/learn/shadowing',
  '/learn/model-answers',
  '/learn/band-descriptors',
  '/learn/diagnostic',
  '/learn/study-plan',
  '/learn/coaches',
  '/learn/coaches/partners',
  '/learn/coaches/partners/call',
  '/learn/bangla-guide',
  '/learn/beginner-101',
  '/learn/slide-guide',
  '/learn/task1-visualizer',
  '/learn/argument-matrix',
  '/progress',
  '/progress/analytics',
  '/progress/history',
  '/progress/saved',
  '/progress/mistakes',
  '/progress/calendar',
  '/progress/badges',
  '/progress/community',
  '/progress/admin-analytics',
  '/profile',
  '/profile/details',
  '/profile/settings',
  '/profile/subscription',
  '/privacy',
  '/terms',
  '/support',
  '/login',
  '/signin',
  '/signup',
  '/register'
];

const KNOWN_SPA_PATH_SET = new Set(KNOWN_SPA_PATHS);

/** Short aliases the router resolves; canonicalised before lookup. */
const SPA_PATH_ALIASES: Record<string, string> = {
  // Dead sitemap/shared URL (audit 6.4): canonical is mock-tests.
  '/practice/mock-exam': '/practice/mock-tests',
  '/practice/mock-exams': '/practice/mock-tests',
  '/help': '/support',
  '/profile/help': '/support',
  '/vocabulary': '/learn/vocabulary',
  '/vocab': '/learn/vocabulary',
  '/learn/vocab': '/learn/vocabulary',
  '/learn/voice-studio': '/learn/shadowing',
  '/learn/vault': '/progress/mistakes',
  '/learn/speed-reading': '/practice/speed-reading',
  '/daily-sprint': '/learn/daily-sprint'
};

export function normalizeSeoPath(pathname: string): string {
  let clean = (pathname || '/').split('?')[0].split('#')[0].trim();
  try {
    clean = decodeURIComponent(clean);
  } catch { /* malformed % escape: keep raw, it will 404 honestly */ }
  clean = clean.toLowerCase().replace(/\/{2,}/g, '/');
  if (!clean.startsWith('/')) clean = `/${clean}`;
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
  return SPA_PATH_ALIASES[clean] || clean || '/';
}

/**
 * Canonical redirect target for a legacy alias path, or null when the
 * path is already canonical/unknown. Servers 301 alias -> canonical
 * so the dead /practice/mock-exam URL lands on /practice/mock-tests
 * (query preserved by the caller) instead of a 404 or a duplicate
 * 200 shell at the wrong URL.
 */
export function canonicalRedirectForPath(pathname: string): string | null {
  let clean = (pathname || '/').split('?')[0].split('#')[0].trim().toLowerCase();
  clean = clean.replace(/\/{2,}/g, '/');
  if (!clean.startsWith('/')) clean = `/${clean}`;
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
  return SPA_PATH_ALIASES[clean] || null;
}

export function isKnownSpaPath(pathname: string): boolean {
  return KNOWN_SPA_PATH_SET.has(normalizeSeoPath(pathname));
}

/**
 * HTTP status for the SPA shell fallback: 200 for a known route, a real
 * 404 for an unknown extensionless path (shell body still served so the
 * in-app NotFound page renders). Asset-like paths never reach here in
 * production (they 404 as JSON first).
 */
export function spaShellStatusForPath(pathname: string): 200 | 404 {
  if (isKnownSpaPath(pathname)) return 200;
  const lastSegment = normalizeSeoPath(pathname).split('/').pop() || '';
  return /\.[a-z0-9]{2,12}$/i.test(lastSegment) ? 200 : 404;
}

export function seoForPath(pathname: string): RouteSeo & { indexable: boolean } {
  const path = normalizeSeoPath(pathname);
  const known = SEO_BY_PATH.get(path);
  if (known) {
    // Profile/progress are personal surfaces even though they were in the
    // legacy sitemap: keep their titles, drop them from the index.
    const indexable = !path.startsWith('/profile') && !path.startsWith('/progress');
    return { ...known, indexable };
  }
  // Unknown route: say so in the shell head too (the fallback serves
  // this with a real 404 status), never homepage metadata in disguise.
  // Known app routes without SEO copy keep the generic title, noindex.
  const knownRoute = KNOWN_SPA_PATH_SET.has(path);
  return {
    path,
    title: knownRoute ? `${SITE} — AI IELTS Preparation` : `Page not found (404) — ${SITE}`,
    description: knownRoute
      ? `Computer-delivered IELTS practice with AI feedback and Bangla explanations. ${NOT_OFFICIAL}`
      : 'This BandSprint page does not exist. Head home to keep practising.',
    indexable: false,
  };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function replaceMeta(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const pattern = new RegExp(
    `(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`,
    'i'
  );
  if (pattern.test(html)) {
    return html.replace(pattern, `$1${escapeHtmlAttr(content)}$2`);
  }
  // Meta tags in index.html may span lines with content on the next line.
  const multiline = new RegExp(
    `(<meta\\s+${attr}="${key}"\\s+content=")[\\s\\S]*?(")`,
    'i'
  );
  return html.replace(multiline, `$1${escapeHtmlAttr(content)}$2`);
}

/** Rewrite the SPA shell's head metadata for one route. Pure + testable. */
export function renderSeoShell(html: string, pathname: string, baseUrl?: string): string {
  const seo = seoForPath(pathname);
  const base = resolveSiteUrl(baseUrl);
  const canonical = `${base}${seo.path === '/' ? '/' : seo.path}`;
  let out = html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(seo.title)}</title>`);
  out = replaceMeta(out, 'name', 'description', seo.description);
  out = replaceMeta(out, 'name', 'robots', seo.indexable ? 'index, follow' : 'noindex, follow');
  out = replaceMeta(out, 'property', 'og:title', seo.title);
  out = replaceMeta(out, 'property', 'og:description', seo.description);
  out = replaceMeta(out, 'property', 'og:url', canonical);
  // Social images must move with the canonical host on a domain
  // switch, not keep pointing at the old origin.
  out = replaceMeta(out, 'property', 'og:image', `${base}/og-image.png`);
  out = replaceMeta(out, 'name', 'twitter:image', `${base}/og-image.png`);
  out = replaceMeta(out, 'property', 'og:image:alt', seo.title);
  out = replaceMeta(out, 'name', 'twitter:title', seo.title);
  out = replaceMeta(out, 'name', 'twitter:description', seo.description);
  out = out.replace(
    /(<link\s+rel="canonical"\s+href=")[^"]*(")/i,
    `$1${escapeHtmlAttr(canonical)}$2`
  );
  return out;
}

/** Sitemap for the indexable routes only, generated at serve time. */
export function buildSitemapXml(baseUrl: string | undefined, lastmod: string): string {
  const base = resolveSiteUrl(baseUrl);
  const urls = ROUTE_SEO.filter((r) => seoForPath(r.path).indexable)
    .map((r) => {
      const loc = `${base}${r.path === '/' ? '/' : r.path}`;
      const priority = r.path === '/' ? '1.00' : r.path.split('/').length <= 2 ? '0.90' : '0.80';
      return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
