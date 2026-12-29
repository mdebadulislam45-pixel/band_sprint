/**
 * Lightweight speaking-partner index for global search.
 *
 * GlobalSearchModal is a lazy chunk; importing SPEAKING_PARTNERS there
 * would drag the whole partner/correction engine (~100KB) into search.
 * This index carries only what a search result needs. A unit test
 * asserts it stays in sync with SPEAKING_PARTNERS (id/name/title/accent),
 * so a new or renamed partner can never silently vanish from search —
 * searching "Clara" used to find no partner at all.
 */
export interface PartnerSearchEntry {
  id: string;
  name: string;
  title: string;
  accent: string;
}

export const PARTNER_SEARCH_INDEX: PartnerSearchEntry[] = [
  { id: 'clara', name: 'Dr. Clara Sterling', title: 'Friendly British Coach', accent: 'British' },
  { id: 'arthur', name: 'Prof. Arthur Pendelton', title: 'Strict Examiner', accent: 'British' },
  { id: 'natasha', name: 'Natasha Reid', title: 'Australian Mate', accent: 'Australian' },
  { id: 'william', name: 'William Fraser', title: 'Australian Storyteller', accent: 'Australian' },
  { id: 'aria', name: 'Aria Bennett', title: 'American Tutor', accent: 'American' },
  { id: 'christopher', name: 'Christopher Brooks', title: 'American Debate Partner', accent: 'American' },
  { id: 'emily', name: 'Dr. Emily Byrne', title: 'Irish Encourager', accent: 'Irish' },
  { id: 'reginald', name: 'Grandpa Reginald Whitmore', title: 'Elder Professor', accent: 'British' },
  { id: 'nasrin', name: 'Nasrin Rahman', title: 'Bangla-Supportive Mentor', accent: 'British — shared with Eleanor Vance' },
];

/** Selection page (per-card AI label + Call), never straight into a call. */
export const PARTNER_SEARCH_DESTINATION = '/learn/coaches/partners';
