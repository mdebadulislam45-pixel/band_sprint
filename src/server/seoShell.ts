/**
 * Per-route SEO shell templating (Wave 10-3).
 *
 * The SPA shell previously shipped the homepage title/canonical/OG tags on
 * every route, so deep links all canonicalised to "/". The server now
 * rewrites title, description, canonical, OpenGraph/Twitter tags and the
 * robots directive per route for the 28 public sitemap routes. Any other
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

export const SEO_BASE_URL = 'https://band-sprint.onrender.com';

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
  { path: '/learn/collocations', title: `Academic Collocations for IELTS — ${SITE}`, description: `High-value academic collocations for IELTS Writing Task 2 and Speaking Part 3.` },
  { path: '/learn/grammar', title: `IELTS Grammar — ${SITE}`, description: `Grammar patterns IELTS examiners reward, explained in English and Bangla.` },
  { path: '/learn/spelling', title: `IELTS Listening Spelling Practice — ${SITE}`, description: `Spelling drills for words commonly tested in IELTS Listening, with Bangla memory hooks.` },
  { path: '/learn/shadowing', title: `IELTS Shadowing & Pronunciation — ${SITE}`, description: `Shadowing drills with recorded-answer pronunciation feedback for signed-in accounts.` },
  { path: '/learn/model-answers', title: `IELTS Model Answers — ${SITE}`, description: `Band 9-style model answers written for BandSprint practice tasks, with criterion notes.` },
  { path: '/learn/band-descriptors', title: `IELTS Band Descriptors — ${SITE}`, description: `What each IELTS band means for Writing and Speaking, in plain language.` },
  { path: '/learn/bangla-guide', title: `Bangla IELTS Guide — ${SITE}`, description: `IELTS preparation guidance explained in Bangla for Bangladeshi candidates.` },
  { path: '/learn/beginner-101', title: `IELTS Beginner 101 — ${SITE}`, description: `Start IELTS preparation from zero: test format, skills, bands and a first study routine.` },
  { path: '/progress', title: `Your IELTS Progress — ${SITE}`, description: `Band trends, streaks and skill readiness from your own practice history.` },
  { path: '/progress/analytics', title: `IELTS Candidate Analytics — ${SITE}`, description: `Skill-by-skill analytics from your recorded practice attempts.` },
  { path: '/progress/history', title: `Practice History — ${SITE}`, description: `Your recorded mock and practice attempts, stored on this device and synced when signed in.` },
  { path: '/progress/calendar', title: `Sprint Calendar — ${SITE}`, description: `Your study calendar, streaks and exam countdown.` },
  { path: '/privacy', title: `Privacy Policy — ${SITE}`, description: 'How BandSprint handles candidate credentials, speech recordings, local progress storage, deletion rights and security.' },
  { path: '/terms', title: `Terms of Service — ${SITE}`, description: 'BandSprint terms for IELTS preparation practice, diagnostic AI band estimates, fair use, trademarks and free access.' },
  { path: '/profile', title: `Profile — ${SITE}`, description: `Your BandSprint account, target band and app settings.` },
];

const SEO_BY_PATH = new Map(ROUTE_SEO.map((r) => [r.path, r]));

export function normalizeSeoPath(pathname: string): string {
  const clean = (pathname || '/').split('?')[0].split('#')[0];
  if (clean.length > 1 && clean.endsWith('/')) return clean.slice(0, -1);
  return clean || '/';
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
  return {
    path,
    title: `${SITE} — AI IELTS Preparation`,
    description: `Computer-delivered IELTS practice with AI feedback and Bangla explanations. ${NOT_OFFICIAL}`,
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
export function renderSeoShell(html: string, pathname: string, baseUrl: string = SEO_BASE_URL): string {
  const seo = seoForPath(pathname);
  const canonical = `${baseUrl.replace(/\/$/, '')}${seo.path === '/' ? '/' : seo.path}`;
  let out = html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(seo.title)}</title>`);
  out = replaceMeta(out, 'name', 'description', seo.description);
  out = replaceMeta(out, 'name', 'robots', seo.indexable ? 'index, follow' : 'noindex, follow');
  out = replaceMeta(out, 'property', 'og:title', seo.title);
  out = replaceMeta(out, 'property', 'og:description', seo.description);
  out = replaceMeta(out, 'property', 'og:url', canonical);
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
export function buildSitemapXml(baseUrl: string = SEO_BASE_URL, lastmod: string): string {
  const base = baseUrl.replace(/\/$/, '');
  const urls = ROUTE_SEO.filter((r) => seoForPath(r.path).indexable)
    .map((r) => {
      const loc = `${base}${r.path === '/' ? '/' : r.path}`;
      const priority = r.path === '/' ? '1.00' : r.path.split('/').length <= 2 ? '0.90' : '0.80';
      return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
