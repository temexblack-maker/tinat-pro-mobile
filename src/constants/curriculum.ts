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
    accent: '#7C3AED',
    badgeBg: '#EDE9FE',
  },
  {
    id: 'chemistry',
    name: 'Chemistry',
    amharic: 'ኬሚስትሪ',
    description: 'Atomic structure, reactions, equilibrium & organic chemistry',
    accent: '#0D9488',
    badgeBg: '#CCFBF1',
  },
  {
    id: 'biology',
    name: 'Biology',
    amharic: 'ባዮሎጂ',
    description: 'Cell biology, genetics, ecology & human physiology',
    accent: '#16A34A',
    badgeBg: '#DCFCE7',
  },
  {
    id: 'english',
    name: 'English',
    amharic: 'እንግሊዝኛ',
    description: 'Grammar, reading comprehension & exam writing',
    accent: '#EA580C',
    badgeBg: '#FFEDD5',
  },
  {
    id: 'history',
    name: 'History',
    amharic: 'ታሪክ',
    description: 'Ethiopian and world historical foundations',
    accent: '#B45309',
    badgeBg: '#FEF3C7',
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
    accent: '#4F46E5',
    badgeBg: '#E0E7FF',
  },
  {
    id: 'aptitude',
    name: 'Aptitude',
    amharic: 'አፕቲቲዩድ',
    description: 'Verbal & quantitative reasoning for National Exam Prep',
    accent: '#DB2777',
    badgeBg: '#FCE7F3',
  },
];

export const GRADES: { id: GradeLevel; label: string }[] = [
  { id: '9', label: 'Grade 9' },
  { id: '10', label: 'Grade 10' },
  { id: '11', label: 'Grade 11' },
  { id: '12', label: 'Grade 12' },
  { id: 'exam_prep', label: 'National Exam Prep' },
];

export const STREAMS: { id: StudyStream; label: string }[] = [
  { id: 'natural', label: 'Natural Science' },
  { id: 'social', label: 'Social Science' },
  { id: 'general', label: 'General (Grades 9–10)' },
];

export const ADMIN_EMAIL = 'temexblack@gmail.com';

export function addisTodayKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
