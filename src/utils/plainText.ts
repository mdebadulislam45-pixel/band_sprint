/**
 * Strip lightweight markdown markers from AI-generated explanation text so
 * students never see raw "**" or "`" in plain-text rendering (Phase A5).
 * Only formatting markers are removed; the words themselves are untouched.
 */
export function stripMarkdownMarkers(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();
}
