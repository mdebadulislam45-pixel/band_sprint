/**
 * Mobile-voice policy (2026-12-30 OPPO verdict): pure decisions that
 * stop self-inflicted Edge 429s and stop the degraded Translate
 * voice from winning one-line clips.
 *
 * Live evidence behind this module: Edge success 66 / failure 17
 * (all rate_limited) while degraded Translate served 182+ clips,
 * because three parallel Edge streams at 250ms pacing plus uncapped
 * listening prewarm rate-limited the shared egress, and the fast
 * preview/partner path then gave up after primary+1 sibling at
 * 3.5s/stream and landed on degraded (cached 6h). Clean voice now
 * outranks instant robotic voice for one-liners: Edge runs serially
 * with real pacing, prewarm is budget-capped even when Edge serves,
 * and preview/partner/Barnaby/sample synthesis refuses degraded
 * outright (honest error -> labelled device voice + Retry instead).
 */

/** Edge streams in parallel by default. 1: the free endpoint
 *  rate-limits the shared egress IP, so parallelism was buying
 *  429s, not speed. EDGE_TTS_CONCURRENCY still overrides. */
export const EDGE_TTS_DEFAULT_CONCURRENCY = 1;
/** Minimum gap between Edge stream starts, by priority. Prewarm
 *  starts are spaced wider so background work can never burst the
 *  provider ahead of a learner's tap. */
export const EDGE_MIN_START_INTERVAL_MS = {
  ondemand: 500,
  prewarm: 1_000,
} as const;
/** Listening segments synthesized in parallel inside one section.
 *  The Edge scheduler still bounds real streams; this only bounds
 *  how many segment jobs queue/compete at once. */
export const LISTENING_SEGMENT_DEFAULT_CONCURRENCY = 2;
/** Sections generating at once in prewarm (on-demand Play keeps its
 *  reserved overflow slot in the library). */
export const LISTENING_SECTION_DEFAULT_CONCURRENCY = 1;
/** Fast-path (preview/partner/Barnaby/sample) server wait bound.
 *  Was 6.5s, which fired before a cooldown wait + sibling chain
 *  could land a clean clip; the client deadline sits just above. */
export const FAST_VOICE_SERVER_WAIT_MS = 15_000;
/** Per-stream cap on the fast path. Was 3.5s: a healthy Edge stream
 *  for a one-liner can exceed that under load, and the timeout then
 *  cooled the voice down and fed the degraded fallback. */
export const FAST_VOICE_STREAM_TIMEOUT_MS = 8_000;
/** Total budget for waiting out voice cooldowns + jittered retries
 *  inside one fast-path synthesis, inside the server wait bound. */
export const FAST_VOICE_RETRY_BUDGET_MS = 11_000;
/** A degraded preview clip older than this is stale: try Edge first
 *  (short bound) and serve the cached degraded clip only if the
 *  clean attempt fails (stale-while-revalidate). */
export const PREVIEW_DEGRADED_STALE_MS = 15 * 60 * 1000;
/** Listening degraded rescue may only run on a later generation
 *  pass at least this long after the first clean failure, so the
 *  45s per-voice 429 cooldown has actually cleared and Edge gets a
 *  real second chance before a section publishes degraded. */
export const LISTENING_DEGRADED_RESCUE_DELAY_MS = 45_000;

/**
 * Sibling native voices when Microsoft throttles/resets one voice
 * socket. EVERY roster Edge voice has same-gender distinct siblings
 * (en-US-BrianNeural / en-US-EmmaNeural previously had none, so a
 * single 429 dead-ended those personas into degraded/device voice).
 *
 * Audit 6.9 expansion: chains were 2-3 deep, so with Gemini quota-dead
 * (everServed=false) and 2-3 Edge voices cooling down at once, a
 * segment exhausted its whole chain and landed on degraded Translate
 * even though other roster voices were healthy. English chains are
 * now 5-7 deep (nearest accents first), drawn only from voices
 * already used as roster primaries. en-GB-LibbyNeural appears in NO
 * sibling list: it is proven unsupported_voice live and seeded
 * never-re-probed (audioScheduling.ts), so listing it was a dead
 * slot in the Sonia/Emily/Hollie chains. Its own primary chain is
 * the deepest, since those personas always serve via a sibling.
 * A deeper chain is not a licence to probe it all in background
 * work — see edgeCandidateProbeLimit.
 */
export const SIBLING_VOICE_FALLBACKS: Record<string, string[]> = {
  'en-GB-RyanNeural': ['en-GB-ThomasNeural', 'en-GB-OliverNeural', 'en-IE-ConnorNeural', 'en-AU-WilliamNeural', 'en-NZ-MitchellNeural'],
  'en-GB-ThomasNeural': ['en-GB-RyanNeural', 'en-GB-OliverNeural', 'en-IE-ConnorNeural', 'en-AU-WilliamNeural', 'en-NZ-MitchellNeural'],
  'en-GB-SoniaNeural': ['en-GB-HollieNeural', 'en-IE-EmilyNeural', 'en-AU-NatashaNeural', 'en-NZ-MollyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'],
  'en-GB-LibbyNeural': ['en-GB-SoniaNeural', 'en-GB-HollieNeural', 'en-IE-EmilyNeural', 'en-AU-NatashaNeural', 'en-NZ-MollyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'],
  'en-AU-WilliamNeural': ['en-AU-WilliamMultilingualNeural', 'en-NZ-MitchellNeural', 'en-GB-RyanNeural', 'en-GB-ThomasNeural', 'en-IE-ConnorNeural'],
  'en-AU-WilliamMultilingualNeural': ['en-AU-WilliamNeural', 'en-NZ-MitchellNeural', 'en-GB-RyanNeural', 'en-GB-ThomasNeural', 'en-IE-ConnorNeural'],
  'en-AU-NatashaNeural': ['en-NZ-MollyNeural', 'en-GB-SoniaNeural', 'en-GB-HollieNeural', 'en-IE-EmilyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'],
  'en-US-ChristopherNeural': ['en-US-SteffanNeural', 'en-US-GuyNeural', 'en-US-RogerNeural', 'en-US-BrianNeural', 'en-CA-LiamNeural'],
  'en-US-RogerNeural': ['en-US-SteffanNeural', 'en-US-GuyNeural', 'en-US-ChristopherNeural', 'en-US-BrianNeural', 'en-CA-LiamNeural'],
  'en-US-SteffanNeural': ['en-US-ChristopherNeural', 'en-US-GuyNeural', 'en-US-RogerNeural', 'en-US-BrianNeural', 'en-CA-LiamNeural'],
  'en-US-GuyNeural': ['en-US-RogerNeural', 'en-US-ChristopherNeural', 'en-US-SteffanNeural', 'en-US-BrianNeural', 'en-CA-LiamNeural'],
  'en-US-JennyNeural': ['en-US-AriaNeural', 'en-US-EmmaNeural', 'en-US-MichelleNeural', 'en-CA-ClaraNeural', 'en-GB-SoniaNeural'],
  'en-US-AriaNeural': ['en-US-JennyNeural', 'en-US-EmmaNeural', 'en-US-MichelleNeural', 'en-CA-ClaraNeural', 'en-GB-SoniaNeural'],
  'en-US-BrianNeural': ['en-US-ChristopherNeural', 'en-US-SteffanNeural', 'en-US-GuyNeural', 'en-US-RogerNeural', 'en-CA-LiamNeural'],
  'en-US-EmmaNeural': ['en-US-JennyNeural', 'en-US-AriaNeural', 'en-US-MichelleNeural', 'en-CA-ClaraNeural', 'en-GB-SoniaNeural'],
  'en-US-AndrewMultilingualNeural': ['en-US-SteffanNeural', 'en-US-ChristopherNeural', 'en-US-GuyNeural', 'en-US-BrianNeural'],
  'en-US-AndrewNeural': ['en-US-SteffanNeural', 'en-US-ChristopherNeural', 'en-US-GuyNeural', 'en-US-BrianNeural'],
  'en-CA-LiamNeural': ['en-US-SteffanNeural', 'en-US-ChristopherNeural', 'en-US-GuyNeural', 'en-US-BrianNeural'],
  'en-CA-ClaraNeural': ['en-US-JennyNeural', 'en-US-AriaNeural', 'en-US-EmmaNeural', 'en-GB-SoniaNeural', 'en-GB-HollieNeural', 'en-AU-NatashaNeural'],
  'en-NZ-MitchellNeural': ['en-AU-WilliamNeural', 'en-AU-WilliamMultilingualNeural', 'en-GB-RyanNeural', 'en-GB-ThomasNeural', 'en-IE-ConnorNeural'],
  'en-NZ-MollyNeural': ['en-AU-NatashaNeural', 'en-GB-SoniaNeural', 'en-GB-HollieNeural', 'en-IE-EmilyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'],
  'en-IE-ConnorNeural': ['en-GB-RyanNeural', 'en-GB-ThomasNeural', 'en-GB-OliverNeural', 'en-AU-WilliamNeural', 'en-NZ-MitchellNeural'],
  // Audit 6.4 distinct-voice primaries: if a catalogue voice is ever
  // unsupported live, degrade to the persona's previous shared voice
  // (labelled sibling-voice), never to silence/device voice.
  'en-IE-EmilyNeural': ['en-GB-HollieNeural', 'en-GB-SoniaNeural', 'en-AU-NatashaNeural', 'en-NZ-MollyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'],
  'en-GB-OliverNeural': ['en-GB-RyanNeural', 'en-GB-ThomasNeural', 'en-IE-ConnorNeural', 'en-AU-WilliamNeural', 'en-NZ-MitchellNeural'],
  'en-GB-HollieNeural': ['en-GB-SoniaNeural', 'en-IE-EmilyNeural', 'en-AU-NatashaNeural', 'en-NZ-MollyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'],
  'en-ZA-LukeNeural': ['en-AU-WilliamNeural', 'en-GB-ThomasNeural', 'en-GB-RyanNeural', 'en-IE-ConnorNeural', 'en-NZ-MitchellNeural'],
  'bn-BD-NabanitaNeural': ['bn-IN-TanishaaNeural'],
  'bn-BD-PradeepNeural': ['bn-IN-BashkarNeural'],
};

/** Full candidate chain for a persona voice: primary + ALL siblings
 *  (the fast path used to slice to primary+1). Pure. */
export function edgeVoiceCandidates(edgeVoice: string): string[] {
  return [edgeVoice, ...(SIBLING_VOICE_FALLBACKS[edgeVoice] || [])];
}

/**
 * How many candidate voices one synthesis attempt may actually PROBE
 * (circuit-open voices are skipped free and do not count). A learner
 * waiting on Play/preview gets the full expanded chain — clean voice
 * outranks degraded. Background prewarm probes at most 3: during an
 * egress-wide 429 window, walking a 6-deep chain per segment cools
 * down the whole roster for everyone (the audit 6.9 storm: cooling
 * voices -> degraded Translate), while the segment cache + background
 * retry already guarantee a later attempt after cooldowns clear.
 * Pure.
 */
export const EDGE_PREWARM_MAX_CANDIDATE_PROBES = 3;
export function edgeCandidateProbeLimit(
  priority: 'ondemand' | 'prewarm',
): number {
  return priority === 'prewarm' ? EDGE_PREWARM_MAX_CANDIDATE_PROBES : Infinity;
}

export interface DegradedPolicyInput {
  /** Explicit caller decision; false always refuses degraded. */
  allowDegraded?: boolean;
  fastVoicePath?: boolean;
  previewClip?: boolean;
  isBarnaby?: boolean;
  deliveryProfile?: string;
}

/**
 * One-liners never get the degraded voice: studio preview, partner
 * Hear/reply, Barnaby and voice samples refuse Translate outright
 * (equivalent refusal to forceProvider 'edge-neural', but the
 * Gemini->Edge sibling chain still runs). Long-form/listening
 * synthesis may still use labelled degraded as a delayed rescue.
 * Pure.
 */
export function resolveAllowDegraded(input: DegradedPolicyInput): boolean {
  if (input.allowDegraded === false) return false;
  if (input.allowDegraded === true) return true;
  if (input.fastVoicePath || input.previewClip || input.isBarnaby) return false;
  if (
    input.deliveryProfile === 'partner_conversation' ||
    input.deliveryProfile === 'barnaby_companion' ||
    // Listening lines/segments are clean-first too; only the
    // library's explicit delayed-rescue attempt opts back in.
    input.deliveryProfile === 'listening_dialogue'
  ) {
    return false;
  }
  return true;
}

/** True for the degraded Translate provider/fallback labels. Pure. */
export function isDegradedProvider(
  providerUsed: string | undefined | null,
  fallbackStatus?: string | undefined | null,
): boolean {
  return providerUsed === 'translate-tts-fallback'
    || fallbackStatus === 'degraded-translate-fallback';
}

/** Clean = a real studio/Edge voice, never degraded. Pure. */
export function isCleanVoiceProvider(
  providerUsed: string | undefined | null,
  fallbackStatus?: string | undefined | null,
): boolean {
  return Boolean(providerUsed) && !isDegradedProvider(providerUsed, fallbackStatus);
}

/**
 * Voice-sample prewarm readiness counts ONLY clean clips: a pass
 * that cached 12/12 degraded clips is 0/12 ready and keeps
 * retrying with backoff until samples are clean. Pure.
 */
export function countCleanVoiceSamples(
  artifacts: ReadonlyArray<{ providerUsed?: string; fallbackStatus?: string } | null | undefined>,
): { readyClean: number; degraded: number; missing: number } {
  let readyClean = 0;
  let degraded = 0;
  let missing = 0;
  for (const artifact of artifacts) {
    if (!artifact) missing += 1;
    else if (isDegradedProvider(artifact.providerUsed, artifact.fallbackStatus)) degraded += 1;
    else readyClean += 1;
  }
  return { readyClean, degraded, missing };
}

/**
 * Wait before the next Edge attempt. Cooling-down voices are WAITED
 * OUT (respecting cooldownUntil + jitter) instead of instant-skipped
 * into degraded, but the wait never exceeds the remaining retry
 * budget. Returns 0 when no wait is needed/possible. Pure: jitter
 * is injected so tests are deterministic.
 */
export function planEdgeRetryWaitMs(input: {
  /** Earliest epoch ms any candidate voice leaves cooldown, or 0. */
  earliestCooldownUntilMs: number;
  nowMs: number;
  /** Retry budget left inside this synthesis. */
  remainingBudgetMs: number;
  attempt: number;
  jitterMs?: number;
}): number {
  const remaining = Math.max(0, input.remainingBudgetMs);
  if (remaining <= 0) return 0;
  const cooldownWait = Math.max(0, input.earliestCooldownUntilMs - input.nowMs);
  // Even with no cooldown, space retries out (400ms doubling) so a
  // failing chain does not burst the provider; jitter de-synchronises
  // concurrent learners hitting the same limit window.
  const backoff = Math.min(3_200, 400 * 2 ** Math.max(0, input.attempt));
  const jitter = Math.max(0, Math.min(500, input.jitterMs ?? 0));
  const wanted = Math.max(cooldownWait, backoff) + (cooldownWait > 0 ? jitter : 0);
  return Math.min(wanted, remaining);
}

/**
 * Effective listening-prewarm budget. Edge serving no longer
 * bypasses the cap to Infinity: Edge is the scarce, rate-limited
 * resource now, so prewarm segments are capped (and charged) the
 * same whichever provider serves. An explicit owner "unlimited"
 * budget still passes through. Pure.
 */
export function effectivePrewarmBudget(budget: number, _edgeServing: boolean): number {
  return budget;
}

/**
 * Listening degraded rescue gate: never in the same generation pass
 * that just hit the 429s, and never before the cooldown-scale delay
 * since the first clean failure. The section stays pending
 * meanwhile; finished clean segments stay cached for resume. Pure.
 */
export function shouldRunDegradedRescue(input: {
  /** Generation passes already attempted for this section. */
  priorPasses: number;
  /** Epoch ms of the first clean failure, or null if none yet. */
  firstFailureAtMs: number | null;
  nowMs: number;
  delayMs?: number;
}): boolean {
  if (input.priorPasses < 1) return false;
  if (input.firstFailureAtMs === null) return false;
  return input.nowMs - input.firstFailureAtMs >= (input.delayMs ?? LISTENING_DEGRADED_RESCUE_DELAY_MS);
}

/**
 * Dialogue provider plan: NEVER downgrade clean turns to Translate
 * to unify (the old code re-synthesized every turn degraded when
 * one turn was). Degraded turns are retried on Edge; whatever
 * remains is served mixed and honestly labelled, clean turns
 * untouched. Pure.
 */
export function planDialogueProviders(providers: readonly string[]): {
  /** Indexes of degraded turns to retry on Edge/substitute. */
  retryDegradedIndexes: number[];
  /** Unification target for clean turns: always null (no downgrade). */
  downgradeTarget: null;
  /** Distinct providers, for honest mixed labelling. */
  distinctProviders: string[];
  mixed: boolean;
  hasDegraded: boolean;
} {
  const distinctProviders = [...new Set(providers)];
  return {
    retryDegradedIndexes: providers
      .map((p, i) => (p === 'translate-tts-fallback' ? i : -1))
      .filter((i) => i >= 0),
    downgradeTarget: null,
    distinctProviders,
    mixed: distinctProviders.length > 1,
    hasDegraded: distinctProviders.includes('translate-tts-fallback'),
  };
}

/**
 * Stale-degraded preview decision: a degraded clip older than the
 * stale bound revalidates against Edge first when the Edge circuit
 * is closed; the cached degraded clip is only the fallback if the
 * clean attempt fails. Fresh degraded (or circuit open) serves
 * from cache without a provider call. Pure.
 */
export function shouldRevalidateDegradedPreview(input: {
  providerUsed: string;
  storedAtMs: number;
  nowMs: number;
  edgeCircuitOpen: boolean;
  allowDegraded: boolean;
}): boolean {
  if (!isDegradedProvider(input.providerUsed)) return false;
  // One-liners refuse degraded entirely: always try clean first.
  if (!input.allowDegraded) return true;
  if (input.edgeCircuitOpen) return false;
  return input.nowMs - input.storedAtMs >= PREVIEW_DEGRADED_STALE_MS;
}
