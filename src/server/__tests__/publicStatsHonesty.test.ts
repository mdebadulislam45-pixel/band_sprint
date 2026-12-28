import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPublicStats,
  getPublicStatsPayload,
  handleGetPublicStats,
  PUBLIC_STATS_CACHE_CONTROL
} from '../publicStats.ts';
import { MOCK_EXAM_SETS } from '../../data/mockExams.ts';
import { ACADEMIC_COLLOCATIONS } from '../../data/collocationsData.ts';
import { IELTS_SPELLING_TRAPS } from '../../data/ieltsSpellingData.ts';
import { IELTS_GRAMMAR_DATA } from '../../data/grammarData.ts';
import { PRACTICE_UNIQUE_QUESTION_COUNTS } from '../../data/practicePapers10to21.ts';
import { ALL_COMBINED_VOCAB } from '../../components/VocabDeck.tsx';
import { buildAllIdioms } from '../../components/pages/IdiomLabPage.tsx';
import {
  fetchLandingCounts,
  parsePublicStatsPayload
} from '../../components/landing/landingStats.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('GET /api/public/stats — exact derived counts, nothing fabricated', () => {
  it('every count equals the real shipped bank it names', () => {
    const counts = buildPublicStats();
    assert.equal(counts.fullMockSets, MOCK_EXAM_SETS.length);
    // Vocab/idioms arrive via the shared counts modules; prove those
    // still equal the deduped lists the components actually assemble.
    assert.equal(counts.vocabularyItems, ALL_COMBINED_VOCAB.length);
    assert.equal(counts.idioms, buildAllIdioms().length);
    assert.equal(counts.academicCollocations, ACADEMIC_COLLOCATIONS.length);
    assert.equal(counts.spellingEntries, IELTS_SPELLING_TRAPS.length);
    assert.equal(counts.grammarRules, IELTS_GRAMMAR_DATA.length);
    assert.deepEqual(counts.practiceUniqueQuestions, {
      listening: PRACTICE_UNIQUE_QUESTION_COUNTS.listening,
      readingAcademic: PRACTICE_UNIQUE_QUESTION_COUNTS.readingAcademic,
      readingGeneral: PRACTICE_UNIQUE_QUESTION_COUNTS.readingGeneral
    });
    for (const value of [
      counts.fullMockSets,
      counts.vocabularyItems,
      counts.idioms,
      counts.academicCollocations,
      counts.spellingEntries,
      counts.grammarRules
    ]) {
      assert.ok(Number.isSafeInteger(value) && value > 0);
    }
  });

  it('payload carries no user/learner/Supabase figure and labels its source', () => {
    const { payload } = getPublicStatsPayload();
    assert.equal(payload.success, true);
    assert.equal(payload.source, 'derived-from-shipped-content');
    assert.deepEqual(Object.keys(payload.counts).sort(), [
      'academicCollocations',
      'fullMockSets',
      'grammarRules',
      'idioms',
      'practiceUniqueQuestions',
      'spellingEntries',
      'vocabularyItems'
    ]);
    // The only mention of user/Supabase counts is the note saying none
    // are included; no such figure exists anywhere in the payload.
    assert.match(payload.notes.join(' '), /No user, learner or Supabase counts are included\./);
    assert.match(payload.notes.join(' '), /do not add the two counts together/);
    assert.match(payload.notes.join(' '), /distinct questions in the shared bank/);
  });

  it('handler is HTTP-cached with ETag and answers 304 on revalidation', () => {
    const makeRes = () => {
      const headers: Record<string, string> = {};
      const res: any = {
        statusCode: 0,
        body: undefined,
        setHeader(name: string, value: string) {
          headers[name] = value;
        },
        status(code: number) {
          res.statusCode = code;
          return res;
        },
        json(body: unknown) {
          res.body = body;
          return res;
        },
        end() {
          return res;
        }
      };
      return { res, headers };
    };

    const first = makeRes();
    handleGetPublicStats({ headers: {} } as any, first.res);
    assert.equal(first.res.statusCode, 200);
    assert.equal(first.headers['Cache-Control'], PUBLIC_STATS_CACHE_CONTROL);
    assert.match(first.headers['Cache-Control'], /^public, max-age=3600/);
    assert.ok(first.headers.ETag);
    assert.deepEqual(first.res.body.counts, buildPublicStats());

    const second = makeRes();
    handleGetPublicStats(
      { headers: { 'if-none-match': first.headers.ETag } } as any,
      second.res
    );
    assert.equal(second.res.statusCode, 304);
    assert.equal(second.res.body, undefined);
  });

  it('server mounts the route and defaults API responses to no-store', () => {
    const server = readSrc('server.ts');
    assert.match(server, /app\.get\('\/api\/public\/stats', handleGetPublicStats\)/);
    // Default no-store for the whole API surface (cacheable handlers
    // override with their own Cache-Control afterwards).
    assert.match(server, /if \(req\.path\.startsWith\('\/api\/'\)\) \{\s*\n\s*res\.setHeader\('Cache-Control', 'no-store'\);/);
    // CORS responses vary by Origin whether the origin is allowed or not.
    assert.match(server, /res\.vary\('Origin'\)/);
  });
});

describe('landing count pills — live stats with labelled static fallback', () => {
  it('parses a well-formed payload and rejects partial/inflated shapes whole', () => {
    const { payload } = getPublicStatsPayload();
    assert.deepEqual(parsePublicStatsPayload(payload), {
      fullMockSets: payload.counts.fullMockSets,
      vocabularyItems: payload.counts.vocabularyItems,
      idioms: payload.counts.idioms,
      academicCollocations: payload.counts.academicCollocations,
      spellingEntries: payload.counts.spellingEntries,
      grammarRules: payload.counts.grammarRules
    });
    assert.equal(parsePublicStatsPayload(null), null);
    assert.equal(parsePublicStatsPayload({ counts: { fullMockSets: 5 } }), null);
    assert.equal(
      parsePublicStatsPayload({
        counts: { ...payload.counts, vocabularyItems: 2768.5 }
      }),
      null
    );
    assert.equal(
      parsePublicStatsPayload({
        counts: { ...payload.counts, idioms: '486' }
      }),
      null
    );
    assert.equal(
      parsePublicStatsPayload({
        counts: { ...payload.counts, spellingEntries: 0 }
      }),
      null
    );
  });

  it('fetch failure or non-200 keeps the fallback (null), never throws', async () => {
    assert.equal(
      await fetchLandingCounts(async () => {
        throw new Error('offline');
      }),
      null
    );
    assert.equal(
      await fetchLandingCounts(
        async () =>
          ({
            ok: false,
            status: 503,
            json: async () => ({})
          }) as Response
      ),
      null
    );
  });

  it('landing wires pills/hero/grammar to live counts with static fallback + label', () => {
    const landing = readSrc('src/components/landing/PreLoginLanding.tsx');
    assert.match(landing, /useLandingCounts\(\)/);
    assert.match(landing, /liveCounts\?\.vocabularyItems \?\? VOCAB_ITEM_COUNT/);
    assert.match(landing, /liveCounts\?\.idioms \?\? IDIOM_LAB_COUNT/);
    assert.match(landing, /liveCounts\?\.academicCollocations \?\? ACADEMIC_COLLOCATION_COUNT/);
    assert.match(landing, /liveCounts\?\.spellingEntries \?\? SPELLING_TRAP_COUNT/);
    assert.match(landing, /liveCounts\?\.grammarRules \?\? GRAMMAR_RULE_COUNT/);
    assert.match(landing, /liveCounts\?\.fullMockSets \?\? FULL_MOCK_SET_COUNT/);
    assert.match(landing, /data-testid="landing-counts-source"/);
    assert.match(landing, /Exact counts from the shipped content library/);
    // No invented support channel rides along with this change.
    assert.doesNotMatch(landing, /support@|mailto:/);
  });
});

describe('cookie audit fix — OAuth state cookie follows the session rule', () => {
  it('state cookie is Secure in production/HTTPS, not hard-coded, and cleared with matching attributes', () => {
    const auth = readSrc('src/server/routes/authRoutes.ts');
    assert.doesNotMatch(auth, /OAUTH_STATE_COOKIE, oauthStateCookieValue\(state\), \{\s*\n\s*httpOnly: true, secure: true/);
    assert.match(auth, /secure: isSecureRequest\(req\), sameSite: 'lax', path: '\/api\/auth', maxAge: 10 \* 60_000/);
    assert.match(
      auth,
      /clearCookie\(OAUTH_STATE_COOKIE, \{\s*\n\s*httpOnly: true, secure: isSecureRequest\(req\), sameSite: 'lax', path: '\/api\/auth'/
    );
    // Session cookie itself stays HttpOnly + Lax + Secure-on-HTTPS/prod.
    assert.match(auth, /res\.cookie\('bandsprint_session', token, \{\s*\n\s*httpOnly: true,\s*\n\s*secure: isSecureRequest\(req\),\s*\n\s*sameSite: 'lax'/);
  });
});
