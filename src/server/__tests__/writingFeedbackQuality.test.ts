import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { app } from '../../../server';
import { serverDb } from '../db';
import { setGeminiGenerateOverrideForTesting } from '../ai/geminiModelPolicy';
import {
  normalizeLineByLineCorrections,
  serializeTask1VisualData,
  verifyModelAnswerMatchesTask
} from '../../utils/writingFeedbackIntegrity';
import {
  buildWritingStructuralPrecheck,
  mapDeepWritingResponseToDiagnostic
} from '../../components/cdielts/CDIELTSWritingExamRoom';
import { parseAIMockWritingResponse } from '../../components/AIMockSuite';
import { parseArchitectWritingResponse } from '../../components/writing/Band9EssayArchitect';
import { WritingBandDiffStudio } from '../../components/writing/WritingBandDiffStudio';
import { evaluateCDIELTSWritingSuite } from '../../utils/cdieltsEvaluationEngine';
import { PostTestDiagnosticReport } from '../../components/cdielts/PostTestDiagnosticReport';

const SAMPLE_ELECTRICITY_ESSAY = [
  'The bar chart shows the proportion of electricity generated from renewable sources in Norway, Germany, the United Kingdom and Japan between 2000 and 2024.',
  'Overall, renewable shares increased across every country during the twenty-four-year period shown in the chart. Norway always stays at the top while Japan had a lot of slower growth compared to the European nations.',
  'In 2000, Norway produced 62% of its total electricity from renewable energy, far higher than Japan at 9%, Germany at 6%, and the United Kingdom at just 3%. Although Norway experienced a slight drop to 58% in 2006, its output recovered quickly and reached a peak of 88% in 2024.',
  'Furthermore, Germany rose sharply from 6% to 52% by the final year, and the UK climbed rapidly from 3% to 46% after 2012. In contrast, Japan expanded gradually across the period, moving upward from 9% in 2000 to reach 24% by 2024.'
].join('\n\n');

const SAMPLE_REMOTE_WORK_ESSAY = [
  'Remote work has become very common in modern companies around the world today because technology makes communication fast.',
  'Employees is able to save commuting hours and manage family duties more effectively when they work from home.',
  'However, working remotely can reduce spontaneous collaboration among team members and weaken workplace culture over time.',
  'In conclusion, hybrid arrangements combine flexibility with face-to-face teamwork, so employers should adopt balanced policies.'
].join('\n\n');

const MATCHING_ELECTRICITY_MODEL = [
  'The chart compares the percentage of total electricity generated from renewable sources in Norway, Germany, the United Kingdom, and Japan between 2000 and 2024.',
  'Overall, all four countries expanded their renewable electricity share over the 24-year timeframe, with Norway maintaining a commanding lead throughout and Germany and the UK recording the steepest gains.',
  'In 2000, Norway already generated 62% of its power from renewables, ascending steadily to peak at 88% by 2024. Meanwhile, Germany rose sharply from 6% to 52%, and the United Kingdom climbed from 3% to 46%, while Japan progressed more gradually from 9% to 24%.'
].join('\n\n');

const UNRELATED_GAP_YEAR_ESSAY = [
  'In contemporary society, a burgeoning cohort of secondary school graduates elect to undertake an experiential gap year prior to matriculating at university.',
  'While this hiatus carries potential pitfalls regarding academic inertia and financial strain, I firmly contend that the pragmatic benefits substantially outweigh any drawbacks.',
  'Immersing oneself in vocational internships or foreign volunteer programs exposes young adults to real-world workplace dynamics and builds career clarity before degree selection.'
].join('\n\n');

const MATCHING_REMOTE_WORK_MODEL = [
  'The proliferation of remote working arrangements has reshaped corporate operations across the globe, sparking debate over whether productivity and employee wellbeing improve outside traditional offices.',
  'In my view, flexible remote and hybrid work models offer substantial long-term benefits when structured thoughtfully, although deliberate coordination is required to preserve team cohesion.',
  'Eliminating daily commutes allows employees to reclaim hours for deep analytical tasks and family responsibilities, reducing burnout and broadening recruitment across geographic boundaries. To counter isolation and maintain mentorship, organizations can schedule purposeful in-person collaboration days alongside asynchronous remote workflows.'
].join('\n\n');

describe('Writing Feedback Quality: Task-Matched Band 9.0 Models & Line-by-Line Corrections', () => {
  describe('1. verifyModelAnswerMatchesTask & serializeTask1VisualData', () => {
    it('accepts Task 1 and Task 2 Band 9.0 models matching the exact task prompt and visual data', () => {
      const visualSummary = serializeTask1VisualData({
        chartTitle: 'Renewable Electricity Share Across 4 Nations (2000–2024)',
        unit: '%',
        categories: ['2000', '2024'],
        series: [
          { name: 'Norway', values: [62, 88] },
          { name: 'Germany', values: [6, 52] },
          { name: 'UK', values: [3, 46] },
          { name: 'Japan', values: [9, 24] }
        ]
      });

      assert.ok(visualSummary.includes('Norway: 2000: 62%; 2024: 88%'));
      assert.ok(visualSummary.includes('Germany: 2000: 6%; 2024: 52%'));

      const okTask1 = verifyModelAnswerMatchesTask({
        modelAnswer: MATCHING_ELECTRICITY_MODEL,
        taskPrompt: 'The chart compares the percentage of electricity generated from renewable sources in Norway, Germany, the UK, and Japan.',
        taskType: 'task1',
        visualDataSummary: visualSummary
      });
      assert.equal(okTask1, MATCHING_ELECTRICITY_MODEL);

      const okTask2 = verifyModelAnswerMatchesTask({
        modelAnswer: MATCHING_REMOTE_WORK_MODEL,
        taskPrompt: 'Many companies now allow employees to work remotely from home. Discuss whether the advantages outweigh the disadvantages.',
        taskType: 'task2'
      });
      assert.equal(okTask2, MATCHING_REMOTE_WORK_MODEL);
    });

    it('rejects off-topic essays and placeholder text so unrelated models are never shown', () => {
      const offTopicTask2 = verifyModelAnswerMatchesTask({
        modelAnswer: UNRELATED_GAP_YEAR_ESSAY,
        taskPrompt: 'Some governments invest heavily in nuclear power plants to reduce carbon emissions. Is this a positive or negative development?',
        taskType: 'task2'
      });
      assert.equal(offTopicTask2, null);

      const offTopicTask1 = verifyModelAnswerMatchesTask({
        modelAnswer: UNRELATED_GAP_YEAR_ESSAY,
        taskPrompt: 'The diagram shows how a geothermal power plant uses underground hot rocks and steam turbines to generate electricity.',
        taskType: 'task1'
      });
      assert.equal(offTopicTask1, null);

      assert.equal(
        verifyModelAnswerMatchesTask({
          modelAnswer: 'Sample band 8 model answer.',
          taskPrompt: 'Discuss remote work benefits.',
          taskType: 'task2'
        }),
        null
      );

      assert.equal(
        verifyModelAnswerMatchesTask({
          modelAnswer: 'No model essay returned for this prompt.',
          taskPrompt: 'Discuss remote work benefits.',
          taskType: 'task2'
        }),
        null
      );
    });
  });

  describe('2. normalizeLineByLineCorrections', () => {
    it('builds crisp studentSentence -> correctedSentence + oneLineReason entries with criterion & category preserved', () => {
      const normalized = normalizeLineByLineCorrections({
        lineByLineCorrections: [
          {
            studentSentence: 'Norway always stays at the top while Japan had a lot of slower growth.',
            correctedSentence: 'Norway consistently maintained the largest share, whereas Japan experienced markedly slower growth.',
            oneLineReason: 'Fixes inconsistent present/past tense and replaces the informal quantifier "a lot of" with formal comparative phrasing.\nExtra line clipped.',
            criterion: 'GRA',
            category: 'grammar'
          }
        ],
        annotations: [
          {
            id: 'ann_1',
            sentence: 'Furthermore, Germany rose from 6% to 52% and the UK climbed from 3% to 46%.',
            category: 'cohesion',
            errorTitle: 'Mechanical Linker (CC)',
            suggestedCorrection: 'Meanwhile, Germany rose from 6% to 52%, and the UK climbed from 3% to 46%.',
            rationaleEn: 'Replaces mechanical "Furthermore" with a contrastive temporal linker suited to comparative Task 1 data.'
          },
          {
            id: 'ann_clean',
            sentence: 'The bar chart shows renewable electricity share in Norway, Germany, the UK and Japan from 2000 to 2024.',
            category: 'clean'
          }
        ],
        essayText: SAMPLE_ELECTRICITY_ESSAY,
        taskType: 'task1'
      });

      assert.equal(normalized.length, 2);
      assert.equal(normalized[0].criterion, 'GRA');
      assert.equal(normalized[0].category, 'grammar');
      assert.ok(!normalized[0].oneLineReason.includes('\n'));
      assert.ok(normalized[0].oneLineReason.includes('inconsistent present/past tense'));
      assert.equal(normalized[1].criterion, 'CC');
      assert.equal(normalized[1].category, 'cohesion');
    });
  });

  describe('3. Backend /api/writing/deep-evaluate and /api/evaluate-writing integration', () => {
    const storePath = path.join(process.cwd(), '.data', 'sprint_store.json');
    let storeBackup: string | null = null;
    let server: Server | null = null;
    let baseUrl = '';
    const testUserId = 'writing_quality_test_user';
    let token = '';
    let origKey: string | undefined;

    before(async () => {
      origKey = process.env.GEMINI_API_KEY;
      if (fs.existsSync(storePath)) {
        storeBackup = fs.readFileSync(storePath, 'utf-8');
      }
      const now = Date.now();
      serverDb.data.users[testUserId] = {
        id: testUserId,
        email: 'writing.quality@example.com',
        name: 'Writing Quality Candidate',
        role: 'user',
        createdAt: now,
        updatedAt: now
      };
      serverDb.saveSubscription({
        userId: testUserId,
        planId: 'master',
        status: 'active',
        cancelAtPeriodEnd: false,
        currentPeriodStart: now - 86_400_000,
        currentPeriodEnd: now + 29 * 86_400_000,
        updatedAt: now
      });
      token = serverDb.createSession(testUserId, 'writing-quality-agent', '127.0.0.1').token;

      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server?.address();
          if (addr && typeof addr === 'object') {
            baseUrl = `http://127.0.0.1:${addr.port}`;
          }
          resolve();
        });
      });
    });

    beforeEach(() => {
      setGeminiGenerateOverrideForTesting(null);
      process.env.GEMINI_API_KEY = 'dummy_writing_quality_test_key';
    });

    after(async () => {
      setGeminiGenerateOverrideForTesting(null);
      if (origKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = origKey;

      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      if (storeBackup !== null) {
        serverDb.data = JSON.parse(storeBackup);
        fs.writeFileSync(storePath, storeBackup, 'utf-8');
      }
    });

    it('forwards Task 1 visual data, returns task-matched Band 9.0 model + line-by-line corrections, and preserves criterion bands', async () => {
      let seenPromptText = '';
      setGeminiGenerateOverrideForTesting(async ({ contents }) => {
        seenPromptText = JSON.stringify(contents);
        return {
          text: JSON.stringify({
            taScore: 6.5,
            taSummary: 'Covers main renewable trends across all four nations.',
            ccScore: 6.0,
            ccSummary: 'Uses mechanical "Furthermore" in the detail paragraph.',
            lrScore: 6.0,
            lrSummary: 'Informal phrase "a lot of" lowers academic register.',
            graScore: 6.0,
            graSummary: 'Mixes present ("stays") and past tense ("rose") within the same historical timeframe.',
            cefrLevel: 'B2 Upper-Intermediate',
            barnabyVerdict: 'Stabilise past-tense reporting verbs across the 2000–2024 period.',
            modelAnswerBand9: MATCHING_ELECTRICITY_MODEL,
            lineByLineCorrections: [
              {
                studentSentence: 'Norway always stays at the top while Japan had a lot of slower growth.',
                correctedSentence: 'Norway consistently maintained the highest share throughout, whereas Japan experienced markedly slower growth.',
                oneLineReason: 'Corrects tense shift ("stays" -> "maintained") and replaces "a lot of" with formal academic adverbial phrasing.',
                criterion: 'GRA',
                category: 'grammar'
              }
            ],
            sentenceUpgrades: [
              {
                originalSentence: 'Norway always stays at the top while Japan had a lot of slower growth.',
                flawTag: 'Tense shift & informal quantifier',
                band85Rewrite: 'Norway consistently maintained the highest share throughout, whereas Japan experienced markedly slower growth.'
              }
            ],
            annotations: [
              {
                sentence: 'Norway always stays at the top while Japan had a lot of slower growth.',
                category: 'grammar',
                errorTitle: 'Tense Shift',
                identifiedIssue: 'Present simple "stays" mixed with past event 2000–2024.',
                suggestedCorrection: 'Norway consistently maintained the highest share throughout, whereas Japan experienced markedly slower growth.',
                rationaleEn: 'Historical chart data from 2000–2024 requires consistent past simple reporting verbs.',
                rationaleBn: '২০০০–২০২৪ সালের চার্টে অতীত কাল (past tense) ব্যবহার করুন।'
              }
            ],
            upgradedParagraphs: []
          })
        };
      });

      const res = await fetch(`${baseUrl}/api/writing/deep-evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          essayText: SAMPLE_ELECTRICITY_ESSAY,
          taskType: 1,
          examFormat: 'Academic',
          promptText: 'The chart compares the percentage of electricity generated from renewable sources in Norway, Germany, the UK, and Japan.',
          targetBand: 8.0,
          task1VisualData: {
            chartTitle: 'Renewable Electricity Share (2000–2024)',
            unit: '%',
            categories: ['2000', '2024'],
            series: [
              { name: 'Norway', values: [62, 88] },
              { name: 'Germany', values: [6, 52] }
            ]
          }
        })
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.ok(seenPromptText.includes('Norway: 2000: 62%; 2024: 88%'));
      assert.equal(data.taScore, 6.5);
      assert.equal(data.ccScore, 6.0);
      assert.equal(data.lrScore, 6.0);
      assert.equal(data.graScore, 6.0);
      assert.equal(data.overallBand, 6.0);
      assert.equal(data.modelAnswerBand9, MATCHING_ELECTRICITY_MODEL);
      assert.equal(data.lineByLineCorrections.length, 1);
      assert.equal(
        data.lineByLineCorrections[0].studentSentence,
        'Norway always stays at the top while Japan had a lot of slower growth.'
      );
      assert.ok(data.annotations.some((a: any) => a.category === 'grammar'));
    });

    it('strips off-topic model answers returned by Gemini so /api/evaluate-writing hides unrelated essays', async () => {
      setGeminiGenerateOverrideForTesting(async () => ({
        text: JSON.stringify({
          overallBand: 6.0,
          proficiencyTitle: 'Competent User',
          trScore: 6.5,
          trComment: 'Addresses remote work advantages and disadvantages.',
          ccScore: 6.0,
          ccComment: 'Clear paragraph structure.',
          lrScore: 6.0,
          lrComment: 'Adequate workplace vocabulary.',
          graScore: 6.0,
          graComment: 'One subject-verb agreement slip on "Employees is".',
          strengths: ['Balanced discussion'],
          weaknesses: ['Agreement error with plural noun "Employees"'],
          lineByLineCorrections: [
            {
              studentSentence: 'Employees is able to save commuting hours and manage family duties more effectively when they work from home.',
              correctedSentence: 'Employees can reclaim daily commuting hours and balance family responsibilities more effectively when working remotely.',
              oneLineReason: 'Fixes plural subject-verb agreement ("Employees is" -> "Employees can") and tightens phrasing.',
              criterion: 'GRA',
              category: 'grammar'
            }
          ],
          sentenceUpgrades: [
            {
              originalSentence: 'Employees is able to save commuting hours and manage family duties more effectively when they work from home.',
              flawTag: 'Subject-verb agreement',
              band85Rewrite: 'Employees can reclaim daily commuting hours and balance family responsibilities more effectively when working remotely.'
            }
          ],
          barnabyVerdict: 'Eliminate basic plural agreement errors such as "Employees is" to reach Band 6.5+ in GRA.',
          betterAnswerBand8: UNRELATED_GAP_YEAR_ESSAY,
          modelAnswerBand9: UNRELATED_GAP_YEAR_ESSAY,
          verdict: 'Clear position; improve subject-verb agreement.'
        })
      }));

      const res = await fetch(`${baseUrl}/api/evaluate-writing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          essayText: SAMPLE_REMOTE_WORK_ESSAY,
          prompt: 'Many companies now allow employees to work remotely from home. Discuss whether the advantages outweigh the disadvantages.',
          testType: 'task2'
        })
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.modelAnswerBand9, null);
      assert.equal(data.betterAnswerBand8, '');
      assert.equal(data.lineByLineCorrections.length, 1);
      assert.equal(data.graScore, 6.0);
    });
  });

  describe('4. Frontend Mappers & SSR Rendering Integrity', () => {
    it('removes unrelated hardcoded paragraphs from structural precheck and keeps annotations + line-by-line corrections', () => {
      const precheck = buildWritingStructuralPrecheck(SAMPLE_REMOTE_WORK_ESSAY, 2, 7.5);
      assert.equal(precheck.upgradedModelParagraphs.length, 0);
      assert.equal(precheck.modelAnswerBand9, null);

      const mappedOffTopic = mapDeepWritingResponseToDiagnostic({
        httpOk: true,
        httpStatus: 200,
        fallbackPrecheck: precheck,
        taskPrompt: 'Many companies allow employees to work remotely from home.',
        essayText: SAMPLE_REMOTE_WORK_ESSAY,
        data: {
          assessmentStatus: 'evaluated',
          overallBand: 6.0,
          taScore: 6.5,
          ccScore: 6.0,
          lrScore: 6.0,
          graScore: 5.5,
          taSummary: 'Clear remote work position.',
          ccSummary: 'Logical progression.',
          lrSummary: 'Adequate lexis.',
          graSummary: 'Agreement slip present.',
          modelAnswerBand9: UNRELATED_GAP_YEAR_ESSAY,
          annotations: [
            {
              id: 'a1',
              sentence: 'Employees is able to save commuting hours and manage family duties more effectively when they work from home.',
              category: 'grammar',
              errorTitle: 'Subject-Verb Agreement',
              suggestedCorrection: 'Employees are able to save commuting hours and balance family duties more effectively when working remotely.',
              rationaleEn: 'Plural noun "Employees" takes plural verb "are".'
            }
          ]
        }
      });

      assert.equal(mappedOffTopic.modelAnswerBand9, null);
      assert.ok((mappedOffTopic.lineByLineCorrections || []).length >= 1);
      assert.equal(mappedOffTopic.criteria?.grammaticalRangeAndAccuracy.score, 5.5);

      const studioHtml = renderToStaticMarkup(
        React.createElement(WritingBandDiffStudio, {
          diagnosticResult: mappedOffTopic,
          examFormat: 'Academic',
          testTitle: 'Remote Work Task 2',
          onApplySingleFix: () => {},
          onApplyAllFixes: () => {},
          onShowToast: () => {}
        })
      );
      assert.ok(!studioHtml.includes('Paragraph Model ('));
      assert.ok(studioHtml.includes('Subject-Verb Agreement'));

      const aiMockParsed = parseAIMockWritingResponse({
        httpOk: true,
        httpStatus: 200,
        testType: 'task2',
        taskPrompt: 'Discuss remote work benefits.',
        essayText: SAMPLE_REMOTE_WORK_ESSAY,
        data: {
          assessmentStatus: 'evaluated',
          overallBand: 6.5,
          trScore: 6.5,
          ccScore: 6.5,
          lrScore: 6.5,
          graScore: 6.0,
          betterAnswerBand8: UNRELATED_GAP_YEAR_ESSAY,
          grammaticalErrors: [
            {
              observed: 'Employees is able to save commuting hours',
              corrected: 'Employees are able to save commuting hours',
              explanation: 'Plural subject "Employees" requires plural verb "are".'
            }
          ]
        }
      });
      assert.equal(aiMockParsed.modelAnswerBand9, null);
      assert.equal(aiMockParsed.betterAnswerBand8, '');
      assert.equal((aiMockParsed.lineByLineCorrections || []).length, 1);

      const archParsed = parseArchitectWritingResponse({
        httpOk: true,
        httpStatus: 200,
        taskPrompt: 'Discuss remote work benefits.',
        taskType: 'task2',
        essayText: SAMPLE_REMOTE_WORK_ESSAY,
        data: {
          assessmentStatus: 'evaluated',
          overallBand: 7.0,
          trScore: 7.0,
          ccScore: 7.0,
          lrScore: 7.0,
          graScore: 7.0,
          modelAnswerBand9: MATCHING_REMOTE_WORK_MODEL
        }
      });
      assert.equal(archParsed.modelAnswerBand9, MATCHING_REMOTE_WORK_MODEL);
    });
  });

  describe('5. Mock-Exam (Complete Examination) Writing Report Integrity', () => {
    const T1_PROMPT =
      'The chart compares the percentage of electricity generated from renewable sources in Norway, Germany, the UK, and Japan between 2000 and 2024.';
    const T2_PROMPT =
      'Many companies now allow employees to work remotely from home. Discuss whether the advantages outweigh the disadvantages.';

    it('removes hardcoded unrelated essays, preserves criterion bands, and extracts line-by-line + vocab upgrades', () => {
      const baseline = evaluateCDIELTSWritingSuite(
        SAMPLE_ELECTRICITY_ESSAY,
        SAMPLE_REMOTE_WORK_ESSAY,
        T1_PROMPT,
        T2_PROMPT
      );

      assert.equal(baseline.task1Audit.exemplarModelAnswer, null);
      assert.equal(baseline.task2Audit.exemplarModelAnswer, null);
      assert.ok(baseline.task1Audit.lineByLineCorrections.length >= 1);
      assert.ok(baseline.task2Audit.lineByLineCorrections.length >= 1);
      assert.ok(baseline.task1Audit.vocabUpgrades.some((v) => v.original.toLowerCase() === 'a lot of'));

      const firstT2Line = baseline.task2Audit.lineByLineCorrections[0];
      assert.ok(firstT2Line.studentSentence.includes('Employees is able'));
      assert.ok(firstT2Line.correctedSentence.includes('Employees are able'));
      assert.ok(!firstT2Line.oneLineReason.includes('\n'));

      // Off-topic model candidates must be rejected -> exemplarModelAnswer remains null, and scores stay identical
      const offTopicSuite = evaluateCDIELTSWritingSuite(
        SAMPLE_ELECTRICITY_ESSAY,
        SAMPLE_REMOTE_WORK_ESSAY,
        T1_PROMPT,
        T2_PROMPT,
        {
          task1ModelCandidate: UNRELATED_GAP_YEAR_ESSAY,
          task2ModelCandidate: UNRELATED_GAP_YEAR_ESSAY
        }
      );
      assert.equal(offTopicSuite.task1Audit.exemplarModelAnswer, null);
      assert.equal(offTopicSuite.task2Audit.exemplarModelAnswer, null);
      assert.equal(offTopicSuite.overallWritingBand, baseline.overallWritingBand);
      assert.equal(offTopicSuite.taScore, baseline.taScore);
      assert.equal(offTopicSuite.ccScore, baseline.ccScore);
      assert.equal(offTopicSuite.lrScore, baseline.lrScore);
      assert.equal(offTopicSuite.graScore, baseline.graScore);

      // Task-matched model candidates (with Task 1 visual data) are verified & accepted without altering scores
      const matchedSuite = evaluateCDIELTSWritingSuite(
        SAMPLE_ELECTRICITY_ESSAY,
        SAMPLE_REMOTE_WORK_ESSAY,
        T1_PROMPT,
        T2_PROMPT,
        {
          task1ModelCandidate: MATCHING_ELECTRICITY_MODEL,
          task2ModelCandidate: MATCHING_REMOTE_WORK_MODEL,
          task1VisualData: {
            chartTitle: 'Renewable Electricity Share Across 4 Nations (2000–2024)',
            unit: '%',
            categories: ['2000', '2024'],
            series: [
              { name: 'Norway', values: [62, 88] },
              { name: 'Germany', values: [6, 52] }
            ]
          }
        }
      );
      assert.equal(matchedSuite.task1Audit.exemplarModelAnswer?.essay, MATCHING_ELECTRICITY_MODEL);
      assert.equal(matchedSuite.task2Audit.exemplarModelAnswer?.essay, MATCHING_REMOTE_WORK_MODEL);
      assert.equal(matchedSuite.overallWritingBand, baseline.overallWritingBand);
    });

    it('SSR renders Line-by-Line Corrections, Vocab Upgrades, Colour Annotations, and hides unavailable/off-topic Band 9.0 models in PostTestDiagnosticReport', () => {
      const hiddenModelHtml = renderToStaticMarkup(
        React.createElement(PostTestDiagnosticReport, {
          candidateName: 'Candidate One',
          testTitle: 'Complete Examination · Mock Set',
          testSetId: 'mock-hidden-model',
          activeSkill: 'writing',
          results: {
            listeningCorrect: 30,
            listeningTotal: 40,
            listeningBand: 7.0,
            readingCorrect: 30,
            readingTotal: 40,
            readingBand: 7.0,
            writingBand: 6.0,
            overallBand: null,
            wordCount: 54,
            task1WordCount: 112,
            task1Essay: SAMPLE_ELECTRICITY_ESSAY,
            task2Essay: SAMPLE_REMOTE_WORK_ESSAY,
            task1Prompt: T1_PROMPT,
            writingPrompt: T2_PROMPT,
            task1ModelCandidate: UNRELATED_GAP_YEAR_ESSAY,
            task2ModelCandidate: UNRELATED_GAP_YEAR_ESSAY,
            examType: 'partial_lrw'
          },
          questions: [],
          userAnswers: {},
          timeElapsedSec: 3600,
          onRetake: () => {},
          onBackToDashboard: () => {},
          onShowToast: () => {}
        })
      );

      assert.ok(!hiddenModelHtml.includes('data-testid="mock-writing-band9-model-section"'));
      assert.ok(!hiddenModelHtml.includes('Sweden, the Netherlands, Germany, and Italy'));
      assert.ok(!hiddenModelHtml.includes('autonomous artificial intelligence systems'));
      assert.ok(hiddenModelHtml.includes('data-testid="mock-writing-line-by-line-corrections"'));
      assert.ok(hiddenModelHtml.includes('Your Sentence'));
      assert.ok(hiddenModelHtml.includes('Corrected Version'));
      assert.ok(hiddenModelHtml.includes('Employees are able to save commuting hours'));
      assert.ok(hiddenModelHtml.includes('Examiner Criterion-by-Criterion Justification'));

      const matchedModelHtml = renderToStaticMarkup(
        React.createElement(PostTestDiagnosticReport, {
          candidateName: 'Candidate One',
          testTitle: 'Complete Examination · Mock Set',
          testSetId: 'mock-matched-model',
          activeSkill: 'writing',
          results: {
            listeningCorrect: 30,
            listeningTotal: 40,
            listeningBand: 7.0,
            readingCorrect: 30,
            readingTotal: 40,
            readingBand: 7.0,
            writingBand: 6.0,
            overallBand: null,
            wordCount: 54,
            task1WordCount: 112,
            task1Essay: SAMPLE_ELECTRICITY_ESSAY,
            task2Essay: SAMPLE_REMOTE_WORK_ESSAY,
            task1Prompt: T1_PROMPT,
            writingPrompt: T2_PROMPT,
            task1ModelCandidate: MATCHING_ELECTRICITY_MODEL,
            task2ModelCandidate: MATCHING_REMOTE_WORK_MODEL,
            examType: 'partial_lrw'
          },
          questions: [],
          userAnswers: {},
          timeElapsedSec: 3600,
          onRetake: () => {},
          onBackToDashboard: () => {},
          onShowToast: () => {}
        })
      );

      assert.ok(matchedModelHtml.includes('data-testid="mock-writing-band9-model-section"'));
      assert.ok(matchedModelHtml.includes('proliferation of remote working arrangements'));
      assert.ok(matchedModelHtml.includes('data-testid="mock-writing-line-by-line-corrections"'));
    });
  });

  describe('6. Multi-Error Line-by-Line Completeness & Zero Retained Errors (Writing Lab + Mock Report)', () => {
    it('fixes ALL grammar, spelling, punctuation/apostrophes, and word-choice errors in multi-error sentences with itemized one-line reasons', () => {
      const multiErrorEssay = [
        'Nowadays some people argues that students health is in big problem because goverment dont invest in it',
        'Although spending increased , but childrens education still needs informations about technology.'
      ].join('\n\n');

      const normalized = normalizeLineByLineCorrections({
        essayText: multiErrorEssay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 2);

      const first = normalized[0];
      assert.ok(!/\bstudents health\b/i.test(first.correctedSentence), `Retained "students health": ${first.correctedSentence}`);
      assert.ok(first.correctedSentence.includes("students' health"), `Missing possessive apostrophe: ${first.correctedSentence}`);
      assert.ok(!/\bsome people argues\b/i.test(first.correctedSentence), `Retained "some people argues": ${first.correctedSentence}`);
      assert.ok(first.correctedSentence.includes('some people argue'), `Missing subject-verb agreement fix: ${first.correctedSentence}`);
      assert.ok(!/\bgoverment\b/i.test(first.correctedSentence));
      assert.ok(!/\bdont\b/i.test(first.correctedSentence));
      assert.ok(!/\bbig problem\b/i.test(first.correctedSentence));
      assert.ok(!/\bnowadays\b/i.test(first.correctedSentence));
      assert.ok(first.correctedSentence.endsWith('.'));
      assert.ok(Array.isArray(first.changes) && first.changes.length >= 5, `Expected itemized changes >= 5, got ${first.changes?.length}`);

      const second = normalized[1];
      assert.ok(!/\s+,/.test(second.correctedSentence), `Retained space before comma: ${second.correctedSentence}`);
      assert.ok(!/,\s*but\b/i.test(second.correctedSentence), `Retained "Although ... , but": ${second.correctedSentence}`);
      assert.ok(!/\bchildrens\b/i.test(second.correctedSentence), `Retained "childrens": ${second.correctedSentence}`);
      assert.ok(second.correctedSentence.includes("children's education"));
      assert.ok(!/\binformations\b/i.test(second.correctedSentence), `Retained "informations": ${second.correctedSentence}`);
      assert.ok(second.correctedSentence.includes('information'));
      assert.ok(Array.isArray(second.changes) && second.changes.length >= 3);
    });

    it('repairs AI partial corrections that accidentally retain original errors without dropping Writing Lab or Mock Report structure', () => {
      const essay = [
        'Some people argues that students health must be protected by schools.',
        'Second, universities should provide better facilities for learners.'
      ].join(' ');

      const aiPartial = normalizeLineByLineCorrections({
        lineByLineCorrections: [
          {
            studentSentence: 'Some people argues that students health must be protected by schools.',
            // Simulate AI fixing only part of the sentence or leaving original errors behind
            correctedSentence: 'Some people argues that students health must be prioritized by institutions.',
            oneLineReason: 'Upgrades "protected by schools" to formal academic register.',
            criterion: 'LR',
            category: 'lexical'
          }
        ],
        essayText: essay,
        taskType: 'task2'
      });

      assert.equal(aiPartial.length, 1);
      assert.ok(aiPartial[0].correctedSentence.includes('Some people argue'));
      assert.ok(aiPartial[0].correctedSentence.includes("students' health"));
      assert.ok(!/\bsome people argues\b/i.test(aiPartial[0].correctedSentence));
      assert.ok(!/\bstudents health\b/i.test(aiPartial[0].correctedSentence));
      assert.ok((aiPartial[0].changes || []).length >= 2);
    });

    it('covers EVERY mark-losing sentence across long essays (>14 error sentences) with zero truncation', () => {
      const longErrorSentences = Array.from({ length: 16 }, (_, i) =>
        `Sentence ${i + 1}: some people argues that students health is affected by goverment policy.`
      );
      const longEssay = longErrorSentences.join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: longEssay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 16);
      assert.ok(
        normalized.every(
          (item) =>
            item.correctedSentence.includes("students' health") &&
            item.correctedSentence.includes('some people argue') &&
            item.correctedSentence.includes('government')
        )
      );
    });

    it('fixes all errors per sentence in Writing Lab precheck and Mock-Exam evaluation + SSR itemized UI while keeping scores untouched', () => {
      const multiErrorSentence =
        'Furthermore, some people argues that students health is declining because goverment dont act.';
      const cleanTail =
        'Moreover, targeted public investment in preventive healthcare and nutritious campus dining programs consistently yields measurable educational and economic benefits for communities across every demographic group over the long term.';
      const examEssay = [multiErrorSentence, cleanTail, multiErrorSentence.replace('Furthermore,', 'Consequently,')].join('\n\n');

      // Writing Lab structural precheck must fix BOTH mechanical cohesion AND grammar/spelling/apostrophe in the same sentence
      const precheck = buildWritingStructuralPrecheck(examEssay, 2, 7.5);
      const firstLine = precheck.lineByLineCorrections?.find((l) =>
        l.studentSentence.includes('some people argues')
      );
      assert.ok(firstLine, 'Writing Lab must extract multi-error sentence');
      assert.ok(firstLine!.correctedSentence.includes('some people argue'));
      assert.ok(firstLine!.correctedSentence.includes("students' health"));
      assert.ok(firstLine!.correctedSentence.includes('government'));
      assert.ok(!/\bdont\b/i.test(firstLine!.correctedSentence));

      // Mock-Exam suite preserves criterion bands and renders itemized fixes in SSR
      const baselineSuite = evaluateCDIELTSWritingSuite(
        examEssay,
        examEssay,
        'Summarise the trends.',
        'Discuss whether the government should prioritise student healthcare.'
      );
      const mockLine = baselineSuite.task2Audit.lineByLineCorrections.find((l) =>
        l.studentSentence.includes('students health')
      );
      assert.ok(mockLine);
      assert.ok(mockLine!.correctedSentence.includes("students' health"));
      assert.ok(mockLine!.correctedSentence.includes('some people argue'));
      assert.ok((mockLine!.changes || []).length >= 3);

      const mockHtml = renderToStaticMarkup(
        React.createElement(PostTestDiagnosticReport, {
          candidateName: 'Candidate Multi',
          testTitle: 'Complete Examination · Multi-Error Check',
          testSetId: 'mock-multi-error',
          activeSkill: 'writing',
          results: {
            listeningCorrect: 30,
            listeningTotal: 40,
            listeningBand: 7.0,
            readingCorrect: 30,
            readingTotal: 40,
            readingBand: 7.0,
            writingBand: baselineSuite.overallWritingBand,
            overallBand: null,
            wordCount: 60,
            task1WordCount: 60,
            task1Essay: examEssay,
            task2Essay: examEssay,
            task1Prompt: 'Summarise the trends.',
            writingPrompt: 'Discuss whether the government should prioritise student healthcare.',
            writingEvaluation: baselineSuite,
            examType: 'partial_lrw'
          },
          questions: [],
          userAnswers: {},
          timeElapsedSec: 3600,
          onRetake: () => {},
          onBackToDashboard: () => {},
          onShowToast: () => {}
        })
      );

      assert.ok(mockHtml.includes('data-testid="mock-writing-line-by-line-corrections"'));
      assert.ok(mockHtml.includes("students&#x27; health") || mockHtml.includes("students' health"));
      assert.ok(mockHtml.includes('Itemized Fixes ('));
      assert.ok(mockHtml.includes('Examiner Criterion-by-Criterion Justification'));
    });
  });

  describe('7. Full-Essay Error Audit Coverage & Heading Count Accuracy', () => {
    it('audits EVERY sentence across possessive apostrophes, gerund SVA, homophones, comma splices, articles, awkward word choice, and skips clean sentences', () => {
      // 7 error sentences + 3 clean sentences (including Developing/Working adjectival participle guards)
      const fullCoverageEssay = [
        'In todays world, students health is damaged when they neglect daily exercise.',
        'Playing team sports teach kids cooperation and strengthens childrens confidence.',
        'Public libraries offer free digital literacy courses for adult learners.',
        'Students often forget to bring there books, they feel embarrassed in class.',
        'Developing countries face rising infrastructure costs during rapid urbanization.',
        'Many students skip breakfast, they lose focus during morning lectures.',
        'Schools play important role in helping learners protect environment around world.',
        'Youngsters must cope up with academic stress to avoid bad impact on patients care.',
        'Working parents need flexible childcare options to sustain steady employment.',
        'i believe an university degree can helps graduates find better careers'
      ].join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: fullCoverageEssay,
        taskType: 'task2'
      });

      assert.equal(
        normalized.length,
        7,
        `Expected 7 error sentences, got ${normalized.length}: ${normalized.map((n) => n.studentSentence).join(' | ')}`
      );

      // Clean sentences must NOT appear
      assert.ok(!normalized.some((n) => n.studentSentence.includes('Public libraries offer')));
      assert.ok(!normalized.some((n) => n.studentSentence.includes('Developing countries face')));
      assert.ok(!normalized.some((n) => n.studentSentence.includes('Working parents need')));

      // 1. Possessive apostrophes + comma check
      const s1 = normalized[0];
      assert.ok(s1.correctedSentence.includes("today's world"));
      assert.ok(s1.correctedSentence.includes("students' health"));
      assert.ok(!/\btodays\b/i.test(s1.correctedSentence));
      assert.ok(!/\bstudents health\b/i.test(s1.correctedSentence));
      assert.ok((s1.changes || []).length >= 2);

      // 2. Gerund subject-verb agreement + children's + register
      const s2 = normalized[1];
      assert.ok(s2.correctedSentence.includes('Playing team sports teaches'));
      assert.ok(s2.correctedSentence.includes('children cooperation'));
      assert.ok(s2.correctedSentence.includes("children's confidence"));
      assert.ok(!/\bsports teach\b/i.test(s2.correctedSentence));
      assert.ok(!/\bchildrens\b/i.test(s2.correctedSentence));
      assert.ok((s2.changes || []).length >= 3);

      // 3. Homophone "there" -> "their" + comma splice
      const s3 = normalized[2];
      assert.ok(s3.correctedSentence.includes('their books'));
      assert.ok(s3.correctedSentence.includes('; they feel embarrassed'));
      assert.ok(!/\bthere books\b/i.test(s3.correctedSentence));
      assert.ok((s3.changes || []).length >= 2);

      // 4. Comma splice
      const s4 = normalized[3];
      assert.ok(s4.correctedSentence.includes('; they lose focus'));

      // 5. Article errors (a/the)
      const s5 = normalized[4];
      assert.ok(s5.correctedSentence.includes('play an important role'));
      assert.ok(s5.correctedSentence.includes('protect the environment'));
      assert.ok(s5.correctedSentence.includes('around the world'));
      assert.ok((s5.changes || []).length >= 3);

      // 6. Awkward word choice + possessive apostrophe
      const s6 = normalized[5];
      assert.ok(s6.correctedSentence.includes('cope with'));
      assert.ok(!/\bcope up with\b/i.test(s6.correctedSentence));
      assert.ok(s6.correctedSentence.includes("patients' care"));
      assert.ok(!/\bbad impact\b/i.test(s6.correctedSentence));
      assert.ok((s6.changes || []).length >= 3);

      // 7. Capitalization, phonetic article "an university" -> "a university", modal verb, terminal period
      const s7 = normalized[6];
      assert.ok(s7.correctedSentence.startsWith('I believe'));
      assert.ok(s7.correctedSentence.includes('a university degree'));
      assert.ok(s7.correctedSentence.includes('can help'));
      assert.ok(s7.correctedSentence.endsWith('.'));
      assert.ok((s7.changes || []).length >= 3);

      // Verify Writing Lab structural precheck + mapper keep all 7 sentences
      const precheck = buildWritingStructuralPrecheck(fullCoverageEssay, 2, 7.5);
      assert.equal(precheck.lineByLineCorrections?.length, 7);
      const mappedLab = mapDeepWritingResponseToDiagnostic({
        httpOk: true,
        httpStatus: 200,
        fallbackPrecheck: precheck,
        taskPrompt: 'Some people think schools should focus only on academic subjects rather than sports.',
        essayText: fullCoverageEssay,
        data: {
          assessmentStatus: 'evaluated',
          overallBand: 5.5,
          taScore: 6.0,
          ccScore: 5.5,
          lrScore: 5.5,
          graScore: 5.0,
          taSummary: 'Addresses topic with supporting ideas.',
          ccSummary: 'Clear progression with two comma splices.',
          lrSummary: 'Occasional homophone and collocation errors.',
          graSummary: 'Frequent agreement, article, and apostrophe slips.'
        }
      });
      assert.equal(mappedLab.lineByLineCorrections?.length, 7);

      // Verify Mock-Exam suite + SSR HTML heading count matches exact number of error sentences
      const mockSuite = evaluateCDIELTSWritingSuite(
        fullCoverageEssay,
        fullCoverageEssay,
        'Summarise the essay.',
        'Some people think schools should focus only on academic subjects rather than sports.'
      );
      assert.equal(mockSuite.task2Audit.lineByLineCorrections.length, 7);

      const mockHtml = renderToStaticMarkup(
        React.createElement(PostTestDiagnosticReport, {
          candidateName: 'Coverage Candidate',
          testTitle: 'Complete Examination · Full Audit',
          testSetId: 'mock-full-audit',
          activeSkill: 'writing',
          results: {
            listeningCorrect: 30,
            listeningTotal: 40,
            listeningBand: 7.0,
            readingCorrect: 30,
            readingTotal: 40,
            readingBand: 7.0,
            writingBand: mockSuite.overallWritingBand,
            overallBand: null,
            wordCount: 115,
            task1WordCount: 115,
            task1Essay: fullCoverageEssay,
            task2Essay: fullCoverageEssay,
            task1Prompt: 'Summarise the essay.',
            writingPrompt: 'Some people think schools should focus only on academic subjects rather than sports.',
            writingEvaluation: mockSuite,
            examType: 'partial_lrw'
          },
          questions: [],
          userAnswers: {},
          timeElapsedSec: 3600,
          onRetake: () => {},
          onBackToDashboard: () => {},
          onShowToast: () => {}
        })
      );

      assert.ok(mockHtml.includes('data-testid="mock-writing-line-by-line-corrections"'));
      const plainMockHtml = mockHtml.replace(/<!--[\s\S]*?-->/g, '');
      assert.ok(plainMockHtml.includes('7 sentences'), `Expected "7 sentences" heading, got: ${plainMockHtml.slice(0, 600)}`);
      assert.equal((plainMockHtml.match(/Line #\d+/g) || []).length, 7);
    });

    it('catches "their are", "then/than", "loose/lose", "affect/effect", and partitive SVA errors', () => {
      const trickyHomophonesAndSva = [
        'Their are several factors that influence public health.',
        'One of the main reasons are that students work much harder then before.',
        'Poor sleep can loose concentration and have a negative affect on grades.'
      ].join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: trickyHomophonesAndSva,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 3);
      assert.ok(normalized[0].correctedSentence.includes('There are'));
      assert.ok(normalized[1].correctedSentence.includes('One of the main reasons is'));
      assert.ok(normalized[1].correctedSentence.includes('harder than before'));
      assert.ok(normalized[2].correctedSentence.includes('can lose'));
      assert.ok(normalized[2].correctedSentence.includes('negative effect'));
    });
  });

  describe('8. Closed Coverage Gaps: Every there/their/they\'re, Finite Verb SVA, and Post-Scan Guarantee', () => {
    it('catches possessive "there" in general noun phrases ("spend most of there time", "in there future careers"), "their" / "they\'re" confusions, and keeps valid "People there argue" / "Is there time?" intact', () => {
      const essay = [
        'Many students spend most of there time watching videos instead of building skills needed in there future careers.',
        'People there argue that their is insufficient public funding when learners forget they\'re books and stay their alone.',
        'Is there time to balance academic study with community service each week?'
      ].join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: essay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 2, 'Clean third sentence ("Is there time...") must not be flagged');

      const s1 = normalized[0];
      assert.ok(s1.correctedSentence.includes('spend most of their time'));
      assert.ok(s1.correctedSentence.includes('in their future careers'));
      assert.ok(!/\bthere time\b/i.test(s1.correctedSentence));
      assert.ok(!/\bthere future\b/i.test(s1.correctedSentence));
      assert.ok((s1.changes || []).length >= 2);

      const s2 = normalized[1];
      assert.ok(s2.correctedSentence.startsWith('People there argue'), `Must not corrupt valid locative "People there argue": ${s2.correctedSentence}`);
      assert.ok(s2.correctedSentence.includes('that there is insufficient'));
      assert.ok(s2.correctedSentence.includes('forget their books'));
      assert.ok(s2.correctedSentence.includes('stay there alone'));
      assert.ok((s2.changes || []).length >= 3);
    });

    it('checks finite-verb SVA broadly including gerund-phrase subjects ("playing team sports teach students"), general plural/singular verbs, and avoids compound-noun false positives', () => {
      const essay = [
        'Playing team sports teach students cooperation and prepares them for teamwork.',
        'Many families struggles with rising childcare expenses while public transport reduce urban congestion.',
        'A student who ignore daily reading fall behind peers who studies consistently.',
        'Homework help is valuable when teachers provide clear feedback.'
      ].join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: essay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 3, 'Clean "Homework help is valuable..." compound noun sentence must not be flagged');
      assert.ok(normalized[0].correctedSentence.includes('Playing team sports teaches students'));
      assert.ok(normalized[1].correctedSentence.includes('Many families struggle'));
      assert.ok(normalized[1].correctedSentence.includes('public transport reduces'));
      assert.ok(normalized[2].correctedSentence.includes('who ignores daily reading falls'));
      assert.ok(normalized[2].correctedSentence.includes('peers who study consistently'));
    });

    it('post-generation re-scan catches omitted error sentences from partial AI output, updates heading count in Writing Lab + Mock SSR, and preserves criterion bands', () => {
      const essay = [
        'Teenagers spend most of there time online rather than preparing for exams.',
        'Playing team sports teach students leadership and self-discipline.',
        'Cities expand rail lines to reduce commuting delays each year.',
        'Young adults often ignore there savings, they rely heavily on short-term credit.'
      ].join(' ');

      // AI only caught 1 fragment and missed both "there time", the gerund SVA, and the comma splice sentence
      const partialAiCorrections = [
        {
          studentSentence: 'Teenagers spend most of there time online rather than preparing for exams.',
          correctedSentence: 'Teenagers spend most of there time online rather than revising for examinations.',
          oneLineReason: 'Upgrades informal "exams" to formal "examinations".',
          criterion: 'LR',
          category: 'lexical'
        }
      ];

      // Writing Lab mapper
      const precheck = buildWritingStructuralPrecheck(essay, 2, 7.5);
      const mappedLab = mapDeepWritingResponseToDiagnostic({
        httpOk: true,
        httpStatus: 200,
        fallbackPrecheck: precheck,
        taskPrompt: 'Some people think young people should spend more time on team sports than digital entertainment.',
        essayText: essay,
        data: {
          assessmentStatus: 'evaluated',
          overallBand: 6.0,
          taScore: 6.5,
          ccScore: 6.0,
          lrScore: 6.0,
          graScore: 5.5,
          taSummary: 'Clear position.',
          ccSummary: 'One comma splice.',
          lrSummary: 'Two homophone slips.',
          graSummary: 'Gerund SVA slip.',
          lineByLineCorrections: partialAiCorrections
        }
      });

      assert.equal(mappedLab.lineByLineCorrections?.length, 3, 'All 3 error sentences must appear after re-scan; clean 3rd sentence skipped');
      assert.ok(mappedLab.lineByLineCorrections![0].correctedSentence.includes('their time'));
      assert.ok(mappedLab.lineByLineCorrections![1].correctedSentence.includes('Playing team sports teaches students'));
      assert.ok(mappedLab.lineByLineCorrections![2].correctedSentence.includes('their savings; they rely'));
      assert.equal(mappedLab.criteria?.grammaticalRangeAndAccuracy.score, 5.5);

      // Mock-Exam SSR HTML check with exact heading count
      const mockSuite = evaluateCDIELTSWritingSuite(
        essay,
        essay,
        'Summarise the trends.',
        'Some people think young people should spend more time on team sports than digital entertainment.',
        { liveTask2Corrections: partialAiCorrections }
      );
      assert.equal(mockSuite.task2Audit.lineByLineCorrections.length, 3);

      const mockHtml = renderToStaticMarkup(
        React.createElement(PostTestDiagnosticReport, {
          candidateName: 'Gap Closure Candidate',
          testTitle: 'Complete Examination · Gap Check',
          testSetId: 'mock-gap-closure',
          activeSkill: 'writing',
          results: {
            listeningCorrect: 30,
            listeningTotal: 40,
            listeningBand: 7.0,
            readingCorrect: 30,
            readingTotal: 40,
            readingBand: 7.0,
            writingBand: mockSuite.overallWritingBand,
            overallBand: null,
            wordCount: 45,
            task1WordCount: 45,
            task1Essay: essay,
            task2Essay: essay,
            task1Prompt: 'Summarise the trends.',
            writingPrompt: 'Some people think young people should spend more time on team sports than digital entertainment.',
            writingEvaluation: mockSuite,
            examType: 'partial_lrw'
          },
          questions: [],
          userAnswers: {},
          timeElapsedSec: 3600,
          onRetake: () => {},
          onBackToDashboard: () => {},
          onShowToast: () => {}
        })
      );

      const plainMockHtml = mockHtml.replace(/<!--[\s\S]*?-->/g, '');
      assert.ok(plainMockHtml.includes('3 sentences'), `Expected "3 sentences" heading, got: ${plainMockHtml.slice(0, 600)}`);
      assert.equal((plainMockHtml.match(/Line #\d+/g) || []).length, 3);
      assert.ok(plainMockHtml.includes('their time'));
      assert.ok(plainMockHtml.includes('Playing team sports teaches students'));
    });
  });

  describe('9. Gerund & Activity Noun Phrase Subject SVA with Named Subject Reasons', () => {
    it('corrects gerund-phrase subjects ("playing team sports teach students") to singular verbs and names the gerund subject in the reason', () => {
      const essay = [
        'playing team sports teach students cooperation and leadership.',
        'Swimming in public pools require constant lifeguard supervision.',
        'Engaging in regular exercise help youngsters maintain sound physical health.'
      ].join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: essay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 3);

      const s1 = normalized[0];
      assert.ok(
        s1.correctedSentence.toLowerCase().includes('playing team sports teaches students'),
        `Expected "playing team sports teaches students", got: ${s1.correctedSentence}`
      );
      assert.ok(
        s1.oneLineReason.toLowerCase().includes('playing team sports') ||
        (s1.changes && s1.changes.some((c) => c.oneLineReason.toLowerCase().includes('playing team sports'))),
        `Reason must explicitly name the gerund subject "playing team sports": ${s1.oneLineReason}`
      );

      const s2 = normalized[1];
      assert.ok(
        s2.correctedSentence.includes('Swimming in public pools requires'),
        `Expected "requires", got: ${s2.correctedSentence}`
      );
      assert.ok(
        s2.oneLineReason.toLowerCase().includes('swimming') ||
        (s2.changes && s2.changes.some((c) => c.oneLineReason.toLowerCase().includes('swimming')))
      );

      const s3 = normalized[2];
      assert.ok(
        s3.correctedSentence.includes('regular exercise helps'),
        `Expected "helps", got: ${s3.correctedSentence}`
      );
    });

    it('corrects activity noun phrase subjects ("physical activity teach", "teamwork build", "online learning require") to singular verbs with named activity subject', () => {
      const essay = [
        'Regular physical activity teach students self-control and resilience.',
        'Teamwork improve overall productivity in modern corporate environments.',
        'Online learning require high levels of self-discipline from remote candidates.'
      ].join(' ');

      const normalized = normalizeLineByLineCorrections({
        essayText: essay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 3);

      assert.ok(normalized[0].correctedSentence.includes('physical activity teaches'));
      assert.ok(
        normalized[0].oneLineReason.toLowerCase().includes('physical activity') ||
        (normalized[0].changes && normalized[0].changes.some((c) => c.oneLineReason.toLowerCase().includes('physical activity')))
      );

      assert.ok(normalized[1].correctedSentence.includes('Teamwork improves'));
      assert.ok(normalized[2].correctedSentence.includes('Online learning requires'));
    });

    it('verifies full-essay sentence-by-sentence re-scan: exact heading count, itemized fixes, and zero retained errors across both Writing Lab and Mock Report', () => {
      const mixedEssay = [
        'playing team sports teach students cooperation and builds students health.',
        'Physical activity reduce chronic disease risks while learners spend most of there time studying.',
        'Modern technology creates vast educational opportunities for students worldwide.',
        'Many youngsters skip breakfast, they lack energy during early morning classes.'
      ].join(' ');

      // 3 error sentences + 1 clean sentence ("Modern technology creates...")
      const normalized = normalizeLineByLineCorrections({
        essayText: mixedEssay,
        taskType: 'task2'
      });

      assert.equal(normalized.length, 3, 'Must find exactly 3 error sentences; clean sentence must be omitted');

      // Sentence 1: gerund SVA + possessive apostrophe
      assert.ok(normalized[0].correctedSentence.toLowerCase().includes('playing team sports teaches students'));
      assert.ok(normalized[0].correctedSentence.includes("students' health"));
      assert.ok(!normalized[0].correctedSentence.includes('students health'));

      // Sentence 2: activity noun phrase SVA + "there" -> "their"
      assert.ok(normalized[1].correctedSentence.includes('Physical activity reduces'));
      assert.ok(normalized[1].correctedSentence.includes('their time'));
      assert.ok(!normalized[1].correctedSentence.includes('there time'));

      // Sentence 3: comma splice
      assert.ok(normalized[2].correctedSentence.includes('; they lack energy'));

      // Mock Exam report evaluation and SSR count check
      const mockSuite = evaluateCDIELTSWritingSuite(
        mixedEssay,
        mixedEssay,
        'Summarise trends.',
        'Discuss sports vs academics.'
      );
      assert.equal(mockSuite.task2Audit.lineByLineCorrections.length, 3);

      const mockHtml = renderToStaticMarkup(
        React.createElement(PostTestDiagnosticReport, {
          candidateName: 'Rescan Candidate',
          testTitle: 'Complete Examination · Rescan Audit',
          testSetId: 'mock-rescan-audit',
          activeSkill: 'writing',
          results: {
            listeningCorrect: 30,
            listeningTotal: 40,
            listeningBand: 7.0,
            readingCorrect: 30,
            readingTotal: 40,
            readingBand: 7.0,
            writingBand: mockSuite.overallWritingBand,
            overallBand: null,
            wordCount: 50,
            task1WordCount: 50,
            task1Essay: mixedEssay,
            task2Essay: mixedEssay,
            task1Prompt: 'Summarise trends.',
            writingPrompt: 'Discuss sports vs academics.',
            writingEvaluation: mockSuite,
            examType: 'partial_lrw'
          },
          questions: [],
          userAnswers: {},
          timeElapsedSec: 3600,
          onRetake: () => {},
          onBackToDashboard: () => {},
          onShowToast: () => {}
        })
      );

      const plainHtml = mockHtml.replace(/<!--[\s\S]*?-->/g, '');
      assert.ok(plainHtml.includes('3 sentences'), `Expected "3 sentences" heading in Mock Report, got: ${plainHtml.slice(0, 500)}`);
      assert.equal((plainHtml.match(/Line #\d+/g) || []).length, 3);
    });
  });
});


