import type { jsPDF as JsPDFInstance } from 'jspdf';
import { validateOptionalHalfBand } from './historyAggregation';

export interface PdfSkillRow {
  label: string;
  band: number | null | undefined;
  allowZero?: boolean;
  note?: string;
}

export interface PdfCriterionRow {
  code: string;
  title: string;
  band?: number | null;
  comment?: string;
}

export interface PdfAttemptRow {
  date: string;
  title: string;
  detail: string;
  score: string;
}

export interface ScorecardPdfInput {
  fileName?: string;
  reportTitle: string;
  subtitle?: string;
  referenceId?: string;
  generatedDate?: string;
  candidateName: string;
  candidateEmailOrId?: string;
  examMode: string;
  targetBand?: number;
  examDateLabel?: string;
  daysLeft?: number | null;
  overallBand: number | null;
  cefrLabel?: string;
  summaryText?: string;
  skills: PdfSkillRow[];
  criteriaTitle?: string;
  criteria?: PdfCriterionRow[];
  strengths?: string[];
  weaknesses?: string[];
  studyHealth?: {
    vaultSummary?: string;
    spellingSummary?: string;
    primaryTrap?: string;
  };
  recentAttempts?: PdfAttemptRow[];
  priorities?: string[];
}

export interface AnalyticsReportPdfInput {
  fileName?: string;
  candidateName: string;
  candidateEmail?: string;
  selectedFormat: string;
  dateRangeLabel: string;
  generatedDate?: string;
  latestBand: number | null;
  latestModule?: string | null;
  latestDate?: string | null;
  trendDelta?: number | null;
  completedFullMocks: number;
  bestOverallBand: number | null;
  averageOverallBand: number | null;
  evaluatedCount: number;
  excludedCount: number;
  totalRecorded: number;
  completionRatePct: number | null;
  completedCount: number;
  exitedCount: number;
  moduleBreakdown: Array<{
    name: string;
    latestBand: number | null;
    bestBand: number | null;
    evaluatedCount: number;
    attemptedCount: number;
  }>;
  writingCriteria?: Record<'ta' | 'cc' | 'lr' | 'gra', number | null>;
  speakingCriteria?: Record<'fc' | 'lr' | 'gra' | 'pr', number | null>;
  strongestSkill?: { name: string; band: number } | null;
  focusOpportunity?: { name: string; band: number } | null;
  scorePoints: Array<{ date: string; module: string; band: number }>;
  historyRows: PdfAttemptRow[];
}

const PINE: [number, number, number] = [15, 76, 69];
const PINE_DARK: [number, number, number] = [11, 56, 51];
const GOLD: [number, number, number] = [244, 166, 42];
const GOLD_TEXT: [number, number, number] = [138, 83, 0];
const INK: [number, number, number] = [14, 31, 30];
const MUTED: [number, number, number] = [86, 102, 100];
const SURFACE: [number, number, number] = [247, 249, 248];
const BORDER: [number, number, number] = [211, 221, 218];
const AMBER_BG: [number, number, number] = [254, 246, 232];
const AMBER_BORDER: [number, number, number] = [249, 213, 144];
const EMERALD_BG: [number, number, number] = [236, 253, 245];
const WHITE: [number, number, number] = [255, 255, 255];

/**
 * jsPDF built-in Helvetica supports Latin-1; normalize typographic punctuation and
 * non-Latin characters cleanly so PDFs never render garbled glyphs.
 */
function sanitizePdfText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022|\u00B7/g, ' | ')
    .replace(/\u2192/g, '->')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugFileSegment(input: string): string {
  return (
    sanitizePdfText(input)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'candidate'
  );
}

function getCefrFromBand(band: number | null): string {
  if (band === null || band < 0.5) return 'Not assessed';
  if (band >= 8.5) return 'C2 Mastery';
  if (band >= 7.0) return 'C1 Operational Proficiency';
  if (band >= 5.5) return 'B2 Independent User';
  if (band >= 4.0) return 'B1 Threshold';
  return 'A2 Waystage';
}

function formatBandCell(score: number | null | undefined, allowZero = false): string {
  const valid = validateOptionalHalfBand(score, allowZero ? 0.0 : 0.5);
  return valid !== null ? valid.toFixed(1) : 'Not assessed';
}

class PdfCursor {
  doc: JsPDFInstance;
  y = 16;
  readonly marginX = 14;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly contentWidth: number;

  constructor(doc: JsPDFInstance) {
    this.doc = doc;
    this.pageWidth = doc.internal.pageSize.getWidth();
    this.pageHeight = doc.internal.pageSize.getHeight();
    this.contentWidth = this.pageWidth - this.marginX * 2;
  }

  ensureSpace(neededHeight: number) {
    if (this.y + neededHeight > this.pageHeight - 18) {
      this.doc.addPage();
      this.y = 16;
    }
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(12);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10);
    this.doc.setTextColor(...PINE);
    this.doc.text(sanitizePdfText(title).toUpperCase(), this.marginX, this.y);
    this.y += 2;
    this.doc.setDrawColor(...BORDER);
    this.doc.setLineWidth(0.35);
    this.doc.line(this.marginX, this.y, this.marginX + this.contentWidth, this.y);
    this.y += 5;
  }
}

function applyPdfFooters(doc: JsPDFInstance, refText: string) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(
      sanitizePdfText(`BandSprint Practice Platform | ${refText}`),
      14,
      pageHeight - 8
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 8, {
      align: 'right'
    });
  }
}

export async function exportScorecardPdf(input: ScorecardPdfInput): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const c = new PdfCursor(doc);

  const generatedDate =
    input.generatedDate ||
    new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  const refId =
    input.referenceId || `BS-${Date.now().toString(36).toUpperCase().slice(-6)}`;

  // 1. Editorial Pine Header Band
  doc.setFillColor(...PINE);
  doc.roundedRect(c.marginX, c.y, c.contentWidth, 30, 3, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GOLD);
  doc.text('BANDSPRINT PRACTICE SCORECARD', c.marginX + 6, c.y + 7.5);

  doc.setFontSize(16);
  doc.setTextColor(...WHITE);
  doc.text(sanitizePdfText(input.reportTitle), c.marginX + 6, c.y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(225, 238, 235);
  const sub =
    input.subtitle ||
    `Generated ${generatedDate} | Ref: ${refId} | ${input.examMode}`;
  doc.text(sanitizePdfText(sub), c.marginX + 6, c.y + 23.5);

  // Overall Band Stamp inside Header
  const stampW = 42;
  const stampX = c.marginX + c.contentWidth - stampW - 5;
  doc.setFillColor(...PINE_DARK);
  doc.roundedRect(stampX, c.y + 4, stampW, 22, 2.5, 2.5, 'F');
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.roundedRect(stampX, c.y + 4, stampW, 22, 2.5, 2.5, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GOLD);
  doc.text('OVERALL BAND', stampX + stampW / 2, c.y + 9.5, { align: 'center' });

  doc.setFontSize(17);
  doc.setTextColor(...WHITE);
  const overallText =
    input.overallBand !== null ? input.overallBand.toFixed(1) : 'N/A';
  doc.text(overallText, stampX + stampW / 2, c.y + 18.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(225, 238, 235);
  const cefrShort = sanitizePdfText(
    input.cefrLabel || getCefrFromBand(input.overallBand)
  );
  doc.text(cefrShort.slice(0, 22), stampX + stampW / 2, c.y + 23.5, {
    align: 'center'
  });

  c.y += 35;

  // 2. Non-Affiliation Disclaimer Banner
  const noticeText =
    'BandSprint Practice Report - Not an official IELTS Test Report Form (TRF). Estimates reflect practice simulations for self-study tracking. BandSprint is not affiliated with Cambridge, British Council, or IDP.';
  const noticeLines = doc.splitTextToSize(noticeText, c.contentWidth - 8);
  const noticeH = noticeLines.length * 4 + 5;
  doc.setFillColor(...AMBER_BG);
  doc.setDrawColor(...AMBER_BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(c.marginX, c.y, c.contentWidth, noticeH, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...GOLD_TEXT);
  doc.text(noticeLines, c.marginX + 4, c.y + 4.8);
  c.y += noticeH + 5;

  // 3. Candidate Details Strip
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(c.marginX, c.y, c.contentWidth, 20, 2, 2, 'FD');
  const colW = c.contentWidth / 4;
  const metaCols = [
    {
      label: 'CANDIDATE',
      val: sanitizePdfText(input.candidateName || 'Candidate'),
      sub: sanitizePdfText(input.candidateEmailOrId || 'Practice Session')
    },
    {
      label: 'EXAM STREAM',
      val: sanitizePdfText(`IELTS ${input.examMode}`),
      sub: 'Computer-Delivered Prep'
    },
    {
      label: 'TARGET BAND',
      val:
        typeof input.targetBand === 'number'
          ? `Band ${input.targetBand.toFixed(1)}`
          : 'Not set',
      sub:
        input.overallBand !== null && typeof input.targetBand === 'number'
          ? input.overallBand >= input.targetBand
            ? 'Target achieved'
            : `Gap: -${(input.targetBand - input.overallBand).toFixed(1)}`
          : 'Baseline pending'
    },
    {
      label: 'EXAM DATE',
      val: sanitizePdfText(input.examDateLabel || generatedDate),
      sub:
        typeof input.daysLeft === 'number'
          ? `${input.daysLeft} days remaining`
          : `Issued ${generatedDate}`
    }
  ];

  metaCols.forEach((col, i) => {
    const x = c.marginX + i * colW + 3.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(col.label, x, c.y + 5.5);

    doc.setFontSize(9);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(col.val, colW - 6)[0] || '', x, c.y + 11.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(doc.splitTextToSize(col.sub, colW - 6)[0] || '', x, c.y + 16);
  });
  c.y += 26;

  // 4. Skill Band Breakdown Cards + Vector Bars
  c.drawSectionTitle('Module Band Breakdown');
  const skillCount = Math.max(1, input.skills.length);
  const gap = 3;
  const cardW = (c.contentWidth - gap * (skillCount - 1)) / skillCount;

  c.ensureSpace(32);
  input.skills.forEach((sk, idx) => {
    const x = c.marginX + idx * (cardW + gap);
    const valid = validateOptionalHalfBand(sk.band, sk.allowZero ? 0.0 : 0.5);
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(x, c.y, cardW, 27, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(
      doc.splitTextToSize(sanitizePdfText(sk.label), cardW - 5)[0] || '',
      x + 3,
      c.y + 5.5
    );

    doc.setFontSize(14);
    doc.setTextColor(...PINE);
    doc.text(valid !== null ? valid.toFixed(1) : '--', x + 3, c.y + 13.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text('/ 9.0', x + 15.5, c.y + 13.5);

    // Progress bar
    const barW = cardW - 6;
    doc.setFillColor(232, 239, 237);
    doc.roundedRect(x + 3, c.y + 17, barW, 2.2, 1, 1, 'F');
    if (valid !== null && valid > 0) {
      doc.setFillColor(...PINE);
      doc.roundedRect(
        x + 3,
        c.y + 17,
        Math.max(2, (Math.min(9, valid) / 9) * barW),
        2.2,
        1,
        1,
        'F'
      );
    }

    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(
      doc.splitTextToSize(
        sanitizePdfText(sk.note || (valid !== null ? 'Evaluated' : 'Not assessed')),
        cardW - 6
      )[0] || '',
      x + 3,
      c.y + 23.5
    );
  });
  c.y += 33;

  // 5. Optional Summary Paragraph
  if (input.summaryText) {
    const lines = doc.splitTextToSize(sanitizePdfText(input.summaryText), c.contentWidth - 8);
    const boxH = lines.length * 4.2 + 7;
    c.ensureSpace(boxH + 4);
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(c.marginX, c.y, c.contentWidth, boxH, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(lines, c.marginX + 4, c.y + 5.5);
    c.y += boxH + 6;
  }

  // 6. Optional Criterion Breakdown (Writing or Speaking)
  if (input.criteria && input.criteria.length > 0) {
    c.drawSectionTitle(input.criteriaTitle || 'Examiner Criterion Breakdown');
    for (const crit of input.criteria) {
      const commentLines = crit.comment
        ? doc.splitTextToSize(sanitizePdfText(crit.comment), c.contentWidth - 10)
        : [];
      const rowH = 9 + commentLines.length * 3.8;
      c.ensureSpace(rowH + 3);
      doc.setFillColor(...WHITE);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(c.marginX, c.y, c.contentWidth, rowH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...INK);
      doc.text(
        sanitizePdfText(`${crit.code} - ${crit.title}`),
        c.marginX + 4,
        c.y + 5.5
      );

      doc.setTextColor(...PINE);
      doc.text(
        typeof crit.band === 'number' ? `Band ${crit.band.toFixed(1)}` : 'N/A',
        c.marginX + c.contentWidth - 4,
        c.y + 5.5,
        { align: 'right' }
      );

      if (commentLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...MUTED);
        doc.text(commentLines, c.marginX + 4, c.y + 10);
      }
      c.y += rowH + 2.5;
    }
    c.y += 3;
  }

  // 7. Optional Strengths & Priority Weaknesses
  if ((input.strengths && input.strengths.length > 0) || (input.weaknesses && input.weaknesses.length > 0)) {
    c.drawSectionTitle('Examiner Feedback Highlights');
    if (input.strengths && input.strengths.length > 0) {
      c.ensureSpace(14);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...PINE);
      doc.text('Commendations (Strengths)', c.marginX, c.y);
      c.y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      for (const s of input.strengths.slice(0, 6)) {
        const lines = doc.splitTextToSize(`- ${sanitizePdfText(s)}`, c.contentWidth - 4);
        c.ensureSpace(lines.length * 4 + 2);
        doc.text(lines, c.marginX + 2, c.y);
        c.y += lines.length * 4 + 1;
      }
      c.y += 3;
    }
    if (input.weaknesses && input.weaknesses.length > 0) {
      c.ensureSpace(14);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...GOLD_TEXT);
      doc.text('Priority Areas to Improve', c.marginX, c.y);
      c.y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      for (const w of input.weaknesses.slice(0, 6)) {
        const lines = doc.splitTextToSize(`- ${sanitizePdfText(w)}`, c.contentWidth - 4);
        c.ensureSpace(lines.length * 4 + 2);
        doc.text(lines, c.marginX + 2, c.y);
        c.y += lines.length * 4 + 1;
      }
      c.y += 4;
    }
  }

  // 8. Study Health Strip
  if (input.studyHealth) {
    c.drawSectionTitle('Study Retention & Trap Diagnostics');
    c.ensureSpace(18);
    const boxW = (c.contentWidth - 6) / 3;
    const cards = [
      { label: 'MISTAKE VAULT (SM-2)', val: input.studyHealth.vaultSummary || 'No entries' },
      { label: 'SPELLING LAB', val: input.studyHealth.spellingSummary || 'Not started' },
      { label: 'PRIMARY ERROR TRAP', val: input.studyHealth.primaryTrap || 'None logged' }
    ];
    cards.forEach((card, i) => {
      const x = c.marginX + i * (boxW + 3);
      doc.setFillColor(...SURFACE);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(x, c.y, boxW, 15, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...MUTED);
      doc.text(card.label, x + 3, c.y + 5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      doc.text(
        doc.splitTextToSize(sanitizePdfText(card.val), boxW - 6)[0] || '',
        x + 3,
        c.y + 11
      );
    });
    c.y += 21;
  }

  // 9. Recent Practice & Mock History Table
  if (input.recentAttempts && input.recentAttempts.length > 0) {
    c.drawSectionTitle('Recorded Practice & Mock History');
    c.ensureSpace(12);
    doc.setFillColor(...PINE);
    doc.rect(c.marginX, c.y, c.contentWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...WHITE);
    doc.text('DATE', c.marginX + 3, c.y + 4.8);
    doc.text('ASSESSMENT', c.marginX + 30, c.y + 4.8);
    doc.text('DETAILS', c.marginX + 86, c.y + 4.8);
    doc.text('BAND', c.marginX + c.contentWidth - 3, c.y + 4.8, { align: 'right' });
    c.y += 7;

    for (const row of input.recentAttempts.slice(0, 12)) {
      c.ensureSpace(8);
      doc.setFillColor(...WHITE);
      doc.setDrawColor(...BORDER);
      doc.rect(c.marginX, c.y, c.contentWidth, 7, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(sanitizePdfText(row.date).slice(0, 14), c.marginX + 3, c.y + 4.8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...INK);
      doc.text(sanitizePdfText(row.title).slice(0, 32), c.marginX + 30, c.y + 4.8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(sanitizePdfText(row.detail).slice(0, 44), c.marginX + 86, c.y + 4.8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...PINE);
      doc.text(sanitizePdfText(row.score), c.marginX + c.contentWidth - 3, c.y + 4.8, {
        align: 'right'
      });
      c.y += 7;
    }
    c.y += 5;
  }

  // 10. Next 7-Day Priorities
  if (input.priorities && input.priorities.length > 0) {
    c.drawSectionTitle('Next 7-Day Action Priorities');
    for (let i = 0; i < input.priorities.length; i++) {
      const pLines = doc.splitTextToSize(
        `${i + 1}. ${sanitizePdfText(input.priorities[i])}`,
        c.contentWidth - 8
      );
      const boxH = pLines.length * 4 + 3;
      c.ensureSpace(boxH + 2);
      doc.setFillColor(...EMERALD_BG);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(c.marginX, c.y, c.contentWidth, boxH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      doc.text(pLines, c.marginX + 4, c.y + 4.5);
      c.y += boxH + 2;
    }
  }

  applyPdfFooters(doc, `Scorecard Ref: ${refId} | Generated ${generatedDate}`);

  const targetName =
    input.fileName ||
    `BandSprint-Scorecard-${slugFileSegment(input.candidateName)}-${new Date()
      .toISOString()
      .slice(0, 10)}.pdf`;
  doc.save(targetName);
  return targetName;
}

export async function exportAnalyticsReportPdf(
  input: AnalyticsReportPdfInput
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const c = new PdfCursor(doc);

  const generatedDate =
    input.generatedDate ||
    new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  const refId = `AN-${Date.now().toString(36).toUpperCase().slice(-6)}`;

  // 1. Header Banner
  doc.setFillColor(...PINE);
  doc.roundedRect(c.marginX, c.y, c.contentWidth, 28, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GOLD);
  doc.text('CANDIDATE PERFORMANCE ANALYTICS REPORT', c.marginX + 6, c.y + 7.5);

  doc.setFontSize(16);
  doc.setTextColor(...WHITE);
  doc.text('BandSprint Progress & Analytics Summary', c.marginX + 6, c.y + 15.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(225, 238, 235);
  doc.text(
    sanitizePdfText(
      `${input.candidateName}${input.candidateEmail ? ` (${input.candidateEmail})` : ''} | Format: ${input.selectedFormat} | Range: ${input.dateRangeLabel} | Generated ${generatedDate}`
    ),
    c.marginX + 6,
    c.y + 22.5
  );
  c.y += 33;

  // 2. 4 KPI Cards
  const kpiGap = 3;
  const kpiW = (c.contentWidth - kpiGap * 3) / 4;
  const deltaStr =
    typeof input.trendDelta === 'number'
      ? ` (${input.trendDelta >= 0 ? '+' : ''}${input.trendDelta.toFixed(1)})`
      : '';
  const kpis = [
    {
      label: 'LATEST EVALUATED',
      val: input.latestBand !== null ? `${input.latestBand.toFixed(1)}${deltaStr}` : '--',
      sub: input.latestBand !== null ? `${input.latestModule || ''} | ${input.latestDate || ''}` : 'Not assessed'
    },
    {
      label: 'FULL MOCKS',
      val: String(input.completedFullMocks),
      sub:
        input.bestOverallBand !== null
          ? `Best ${input.bestOverallBand.toFixed(1)} | Avg ${input.averageOverallBand?.toFixed(1) ?? '--'}`
          : `${input.totalRecorded} recorded sessions`
    },
    {
      label: 'EVALUATED SCORES',
      val: String(input.evaluatedCount),
      sub:
        input.excludedCount > 0
          ? `${input.excludedCount} unassessed excluded`
          : 'Verified records'
    },
    {
      label: 'COMPLETION RATE',
      val: input.completionRatePct !== null ? `${input.completionRatePct}%` : '--',
      sub: `${input.completedCount} completed | ${input.exitedCount} exited`
    }
  ];

  kpis.forEach((k, i) => {
    const x = c.marginX + i * (kpiW + kpiGap);
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(x, c.y, kpiW, 20, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(k.label, x + 3, c.y + 5.5);

    doc.setFontSize(12);
    doc.setTextColor(...PINE);
    doc.text(sanitizePdfText(k.val), x + 3, c.y + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(doc.splitTextToSize(sanitizePdfText(k.sub), kpiW - 6)[0] || '', x + 3, c.y + 17);
  });
  c.y += 26;

  // 3. Skill Comparison Chart (Vector Horizontal Bars)
  c.drawSectionTitle('4-Skill Evaluated Band Comparison');
  c.ensureSpace(44);
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(c.marginX, c.y, c.contentWidth, 38, 2, 2, 'FD');

  input.moduleBreakdown.forEach((mod, idx) => {
    const rowY = c.y + 7 + idx * 8.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(sanitizePdfText(mod.name), c.marginX + 4, rowY);

    const barStart = c.marginX + 34;
    const barMaxW = c.contentWidth - 88;
    doc.setFillColor(232, 239, 237);
    doc.roundedRect(barStart, rowY - 3, barMaxW, 3.6, 1, 1, 'F');
    if (mod.latestBand !== null && mod.latestBand > 0) {
      doc.setFillColor(...PINE);
      doc.roundedRect(
        barStart,
        rowY - 3,
        Math.max(2, (Math.min(9, mod.latestBand) / 9) * barMaxW),
        3.6,
        1,
        1,
        'F'
      );
    }

    const latestTxt = mod.latestBand !== null ? `Band ${mod.latestBand.toFixed(1)}` : 'Not assessed';
    const bestTxt = mod.bestBand !== null ? ` (Best ${mod.bestBand.toFixed(1)})` : '';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...PINE);
    doc.text(
      `${latestTxt}${bestTxt} | ${mod.evaluatedCount}/${mod.attemptedCount}`,
      c.marginX + c.contentWidth - 4,
      rowY,
      { align: 'right' }
    );
  });
  c.y += 44;

  // 4. Evaluated Band Progression Vector Chart (when >= 2 points)
  if (input.scorePoints.length >= 2) {
    c.drawSectionTitle(`Evaluated Band Progression (${input.scorePoints.length} Score Points)`);
    c.ensureSpace(46);
    const chartH = 38;
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(c.marginX, c.y, c.contentWidth, chartH, 2, 2, 'FD');

    const plotX = c.marginX + 12;
    const plotY = c.y + 5;
    const plotW = c.contentWidth - 20;
    const plotH = 24;

    // Horizontal grid lines at Band 3, 6, 9
    [3, 6, 9].forEach((b) => {
      const gy = plotY + plotH - (b / 9) * plotH;
      doc.setDrawColor(218, 226, 224);
      doc.setLineWidth(0.2);
      doc.line(plotX, gy, plotX + plotW, gy);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...MUTED);
      doc.text(b.toFixed(0), plotX - 3, gy + 1, { align: 'right' });
    });

    const pts = input.scorePoints.slice(-14);
    const coords = pts.map((pt, idx) => {
      const x =
        pts.length === 1
          ? plotX + plotW / 2
          : plotX + (idx / (pts.length - 1)) * plotW;
      const y = plotY + plotH - (Math.min(9, Math.max(0, pt.band)) / 9) * plotH;
      return { x, y, ...pt };
    });

    doc.setDrawColor(...PINE);
    doc.setLineWidth(0.8);
    for (let i = 1; i < coords.length; i++) {
      doc.line(coords[i - 1].x, coords[i - 1].y, coords[i].x, coords[i].y);
    }

    coords.forEach((pt, idx) => {
      doc.setFillColor(...GOLD);
      doc.circle(pt.x, pt.y, 1.3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...INK);
      doc.text(pt.band.toFixed(1), pt.x, Math.max(plotY + 2, pt.y - 2.2), {
        align: 'center'
      });

      if (idx === 0 || idx === coords.length - 1 || coords.length <= 7 || idx % 2 === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.setTextColor(...MUTED);
        doc.text(sanitizePdfText(pt.date).slice(0, 8), pt.x, plotY + plotH + 4.5, {
          align: 'center'
        });
      }
    });

    c.y += chartH + 6;
  }

  // 5. Diagnostic Insights + Criteria
  if (input.strongestSkill && input.focusOpportunity) {
    c.drawSectionTitle('Diagnostic Insights');
    c.ensureSpace(18);
    const halfW = (c.contentWidth - 4) / 2;

    doc.setFillColor(...EMERALD_BG);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(c.marginX, c.y, halfW, 14, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...PINE);
    doc.text('STRONGEST SKILL', c.marginX + 4, c.y + 5);
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(
      `${sanitizePdfText(input.strongestSkill.name)} - Band ${input.strongestSkill.band.toFixed(1)}`,
      c.marginX + 4,
      c.y + 10.8
    );

    const rightX = c.marginX + halfW + 4;
    doc.setFillColor(...AMBER_BG);
    doc.setDrawColor(...AMBER_BORDER);
    doc.roundedRect(rightX, c.y, halfW, 14, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...GOLD_TEXT);
    doc.text('FOCUS OPPORTUNITY', rightX + 4, c.y + 5);
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(
      `${sanitizePdfText(input.focusOpportunity.name)} - Band ${input.focusOpportunity.band.toFixed(1)}`,
      rightX + 4,
      c.y + 10.8
    );
    c.y += 20;
  }

  if (input.writingCriteria || input.speakingCriteria) {
    const wc = input.writingCriteria;
    const sc = input.speakingCriteria;
    const hasW = wc && Object.values(wc).some((v) => v !== null);
    const hasS = sc && Object.values(sc).some((v) => v !== null);
    if (hasW || hasS) {
      c.drawSectionTitle('Criterion Averages (Writing & Speaking)');
      c.ensureSpace(18);
      const lineParts: string[] = [];
      if (hasW && wc) {
        lineParts.push(
          `Writing: TA/TR ${formatBandCell(wc.ta)} | CC ${formatBandCell(wc.cc)} | LR ${formatBandCell(wc.lr)} | GRA ${formatBandCell(wc.gra)}`
        );
      }
      if (hasS && sc) {
        lineParts.push(
          `Speaking: FC ${formatBandCell(sc.fc)} | LR ${formatBandCell(sc.lr)} | GRA ${formatBandCell(sc.gra)} | PR ${formatBandCell(sc.pr)}`
        );
      }
      doc.setFillColor(...SURFACE);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(c.marginX, c.y, c.contentWidth, 8 + lineParts.length * 5, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      lineParts.forEach((line, i) => {
        doc.text(line, c.marginX + 4, c.y + 6 + i * 5);
      });
      c.y += 12 + lineParts.length * 5;
    }
  }

  // 6. Complete Assessment History Table
  if (input.historyRows.length > 0) {
    c.drawSectionTitle(`Recorded Assessment History (${input.historyRows.length})`);
    c.ensureSpace(12);
    doc.setFillColor(...PINE);
    doc.rect(c.marginX, c.y, c.contentWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...WHITE);
    doc.text('DATE', c.marginX + 3, c.y + 4.8);
    doc.text('ASSESSMENT', c.marginX + 30, c.y + 4.8);
    doc.text('SKILLS & STATUS', c.marginX + 86, c.y + 4.8);
    doc.text('SCORE', c.marginX + c.contentWidth - 3, c.y + 4.8, { align: 'right' });
    c.y += 7;

    for (const row of input.historyRows) {
      c.ensureSpace(8);
      doc.setFillColor(...WHITE);
      doc.setDrawColor(...BORDER);
      doc.rect(c.marginX, c.y, c.contentWidth, 7, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(sanitizePdfText(row.date).slice(0, 14), c.marginX + 3, c.y + 4.8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...INK);
      doc.text(sanitizePdfText(row.title).slice(0, 32), c.marginX + 30, c.y + 4.8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(sanitizePdfText(row.detail).slice(0, 44), c.marginX + 86, c.y + 4.8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...PINE);
      doc.text(sanitizePdfText(row.score), c.marginX + c.contentWidth - 3, c.y + 4.8, {
        align: 'right'
      });
      c.y += 7;
    }
  }

  applyPdfFooters(doc, `Analytics Report Ref: ${refId} | Generated ${generatedDate}`);

  const targetName =
    input.fileName ||
    `BandSprint-Analytics-Report-${slugFileSegment(input.candidateName)}-${new Date()
      .toISOString()
      .slice(0, 10)}.pdf`;
  doc.save(targetName);
  return targetName;
}
