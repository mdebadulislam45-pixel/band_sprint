import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase A3 — auth errors, funnel Skip/state, honest level-check naming', () => {
  it('register endpoint returns field-level errors with machine codes', () => {
    const routes = read('src/server/routes/authRoutes.ts');
    assert.match(routes, /This email already has an account — log in instead\./);
    assert.match(routes, /code: 'EMAIL_EXISTS'/);
    assert.match(routes, /Password must be between 8 and 128 characters long\./);
    assert.match(routes, /code: 'PASSWORD_RULE'/);
    assert.match(routes, /Something went wrong on our side, please try again\./);
    assert.doesNotMatch(routes, /Unable to complete registration/);
  });

  it('auth modal states the exact 8-character rule and offers Log in on duplicate email', () => {
    const modal = read('src/components/auth/ProductionAuthModal.tsx');
    assert.match(modal, /At least 8 characters/);
    assert.match(modal, /errorCode === 'EMAIL_EXISTS'/);
    assert.match(modal, /showLoginInstead/);
    assert.doesNotMatch(modal, /placeholder="At least 6 characters"/);
  });

  it('onboarding funnel has Skip after step 1 and persists in-progress answers', () => {
    const funnel = read('src/components/onboarding/PreAuthOnboardingFunnel.tsx');
    assert.match(funnel, /data-testid="onboarding-skip-btn"/);
    assert.match(funnel, /bandsprint_onboarding_draft_v1/);
    assert.match(funnel, /loadFunnelDraft/);
    assert.match(funnel, /clearFunnelDraft\(\)/);
  });

  it('one-question result is a 60-second level check, never a blueprint', () => {
    const funnel = read('src/components/onboarding/PreAuthOnboardingFunnel.tsx');
    assert.match(funnel, /60-second level check/);
    assert.doesNotMatch(funnel, /Blueprint/);
  });
});
