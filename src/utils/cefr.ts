/** One IELTS band -> CEFR mapping for every report/scorecard/PDF.
 * Previously each surface invented its own thresholds and labels
 * (Band 7.0 was C1 in one report, B2 in another; 5.5 was both
 * "B2 Vantage" and "B2 Intermediate"). Thresholds follow the
 * commonly published IELTS/CEFR alignment; label wording is fixed. */
export interface CefrBand { level: string; label: string; desc: string }
export function cefrFromBand(band: number | null | undefined): CefrBand {
  if (band === null || band === undefined || !Number.isFinite(band) || band < 0.5) {
    return { level: 'Not assessed', label: 'Not assessed', desc: 'No assessed band yet — complete a diagnostic or mock to see a CEFR estimate.' };
  }
  if (band >= 8.5) return { level: 'C2', label: 'C2 Mastery', desc: 'Can understand with ease virtually everything heard or read. Fully fluent and precise.' };
  if (band >= 7.0) return { level: 'C1', label: 'C1 Effective Operational Proficiency', desc: 'Can express ideas fluently and spontaneously without much obvious searching for expressions.' };
  if (band >= 5.5) return { level: 'B2', label: 'B2 Vantage', desc: 'Can understand the main ideas of complex text on both concrete and abstract topics.' };
  if (band >= 4.0) return { level: 'B1', label: 'B1 Threshold', desc: 'Can understand the main points of clear standard input on familiar matters.' };
  return { level: 'A2', label: 'A2 Waystage', desc: 'Basic user with limited operational command.' };
}
export function cefrLabelFromBand(band: number | null | undefined): string {
  return cefrFromBand(band).label;
}
