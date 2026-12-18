import type { GradeLevel, StudyStream } from '@/types/database';

export interface SubjectMeta {
  id: string;
  name: string;
  amharic: string;
  description: string;
  accent: string;
  badgeBg: string;
}

export const SUBJECTS: SubjectMeta[] = [
  {
    id: 'mathematics',
    name: 'Mathematics',
    amharic: 'ሂሳብ',
    description: 'Algebra, geometry, trigonometry & calculus foundations',
    accent: '#2563EB',
    badgeBg: '#DBEAFE',
  },
  {
    id: 'physics',
    name: 'Physics',
    amharic: 'ፊዚክስ',
    description: 'Mechanics, waves, electricity & modern physics',
    accent: '#4F46E5',
    badgeBg: '#E0E7FF',
  },
  {
    id: 'chemistry',
    name: 'Chemistry',
    amharic: 'ኬሚስትሪ',
    description: 'Atomic structure, reactions, equilibrium & organic chemistry',
    accent: '#059669',
    badgeBg: '#D1FAE5',
  },
  {
    id: 'biology',
    name: 'Biology',
    amharic: 'ባዮሎጂ',
    description: 'Cell biology, genetics, ecology & human physiology',
    accent: '#0D9488',
    badgeBg: '#CCFBF1',
  },
  {
    id: 'english',
    name: 'English',
    amharic: 'እንግሊዝኛ',
    description: 'Grammar, reading comprehension & exam writing',
    accent: '#D97706',
    badgeBg: '#FEF3C7',
  },
  {
    id: 'history',
    name: 'History',
    amharic: 'ታሪክ',
    description: 'Ethiopian and world historical foundations',
    accent: '#EA580C',
    badgeBg: '#FFEDD5',
  },
  {
    id: 'geography',
    name: 'Geography',
    amharic: 'ጂኦግራፊ',
    description: 'Physical geography, climate, population & map reading',
    accent: '#0284C7',
    badgeBg: '#E0F2FE',
  },
  {
    id: 'economics',
    name: 'Economics',
    amharic: 'ኢኮኖሚክስ',
    description: 'Microeconomics, macroeconomics & development concepts',
    accent: '#7C3AED',
    badgeBg: '#EDE9FE',
  },
  {
    id: 'aptitude',
    name: 'Aptitude',
    amharic: 'አፕቲቲዩድ',
    description: 'Verbal & quantitative reasoning for National Exam Prep',
    accent: '#E11D48',
    badgeBg: '#FFE4E6',
  },
];

export const GRADES: { id: GradeLevel; label: string }[] = [
  { id: '9', label: 'Grade 9' },
  { id: '10', label: 'Grade 10' },
  { id: '11', label: 'Grade 11' },
  { id: '12', label: 'Grade 12' },
  { id: 'exam_prep', label: 'EUEE Prep' },
];

export const STREAMS: { id: StudyStream; label: string }[] = [
  { id: 'natural', label: 'Natural Science' },
  { id: 'social', label: 'Social Science' },
  { id: 'general', label: 'General (Grades 9–10)' },
];

export const ADMIN_EMAIL = 'temexblack@gmail.com';

export const PRO_MONTHLY_PRICE_ETB = 120;
export const PRO_YEARLY_PRICE_ETB = 690;
export const FREE_DAILY_AI_TUTOR_LIMIT = 5;
export const EUEE_TARGET_DATE_ISO = '2027-06-15';

export function getDaysUntilEuee(targetIso = EUEE_TARGET_DATE_ISO): number {
  const targetMs = new Date(`${targetIso}T06:00:00Z`).getTime();
  if (!Number.isFinite(targetMs)) return 0;
  const diffDays = Math.ceil((targetMs - Date.now()) / 86_400_000);
  return Math.max(0, diffDays);
}

export function addisTodayKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Normalize raw grade values (e.g. '12', 12, 'grade_12', 'Grade 12', 'euee') to canonical GradeLevel. */
export function normalizeGradeValue(raw?: string | number | null): GradeLevel | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!cleaned) return null;
  if (cleaned === 'exam_prep' || cleaned === 'euee' || cleaned === 'euee_prep' || cleaned === 'national_exam_prep') {
    return 'exam_prep';
  }
  const match = cleaned.match(/(?:grade_)?(9|10|11|12)$/);
  if (match) return match[1] as GradeLevel;
  return null;
}

/** Normalize raw study stream values with safe grade-aware fallback. */
export function normalizeStreamValue(
  raw?: string | null,
  normalizedGrade?: GradeLevel | null
): StudyStream {
  if (normalizedGrade === '9' || normalizedGrade === '10') {
    return 'general';
  }
  if (raw) {
    const cleaned = String(raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (cleaned === 'natural' || cleaned === 'natural_science') return 'natural';
    if (cleaned === 'social' || cleaned === 'social_science') return 'social';
    if (cleaned === 'general' && !normalizedGrade) return 'general';
  }
  return 'natural';
}

/** Normalize subject names or slugs to canonical SUBJECTS id. */
export function normalizeSubjectId(raw?: string | null): string {
  if (!raw) return '';
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/** Look up subject metadata by id or name. */
export function getSubjectMeta(subject?: string | null): SubjectMeta | undefined {
  const norm = normalizeSubjectId(subject);
  if (!norm) return undefined;
  return SUBJECTS.find((s) => s.id === norm || s.name.toLowerCase() === norm);
}

/** Display-friendly subject name. */
export function formatSubjectLabel(subject?: string | null): string {
  const meta = getSubjectMeta(subject);
  if (meta) return meta.name;
  if (!subject) return 'General';
  return subject.charAt(0).toUpperCase() + subject.slice(1);
}

/** Display-friendly grade label without raw database slugs. */
export function formatGradeLabel(grade?: string | null): string {
  if (grade === 'top_scorers') return 'Top Scorers';
  const norm = normalizeGradeValue(grade);
  if (norm === 'exam_prep') return 'EUEE Prep';
  if (norm) return `Grade ${norm}`;
  if (!grade) return '';
  return grade;
}

/** Format YYYY-MM-DD as short readable date such as 'Dec 4'. */
export function formatShortDate(dateKey: string): string {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    month: 'short',
    day: 'numeric',
  }).format(dt);
}

/** Normalized key for deduplicating tasks on the same scheduled date. */
export function normalizeTaskDedupeKey(title: string, scheduledDate: string): string {
  const cleanTitle = title.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${scheduledDate.trim()}::${cleanTitle}`;
}
