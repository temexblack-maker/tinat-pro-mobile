import { addisTodayKey, normalizeTaskDedupeKey } from '@/constants/curriculum';
import { enqueueSyncMutation, generateUuid, getOfflineDb } from '@/lib/offline-db';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { syncDailyStudyReminders } from '@/lib/study-reminders';
import type {
  Flashcard,
  FocusSession,
  GradeLevel,
  LearningContent,
  MistakeBankItem,
  PracticeQuestion,
  StudyNote,
  StudyStream,
  StudyTask,
  TopicMasteryItem,
} from '@/types/database';

export interface LocalMaterial extends Omit<LearningContent, 'review_status' | 'deleted_at'> {
  local_file_uri: string | null;
  is_downloaded: boolean;
}

export interface DashboardStats {
  todayFocusMinutes: number;
  todayCompletedTasks: number;
  todayTotalTasks: number;
  dueFlashcardsCount: number;
  accuracyPercent: number | null;
  totalAttempts: number;
  studyStreakDays: number;
  recentFocus: FocusSession[];
  todayTasks: StudyTask[];
}

// ----------------------------------------------------------------------------
// CURRICULUM FALLBACK SEED (Ensures offline usability before first online sync)
// ----------------------------------------------------------------------------

const LOCAL_SEED_MATERIALS: Omit<LocalMaterial, 'updated_at'>[] = [
  {
    id: '00000000-0000-4000-8000-000000000101',
    subject: 'mathematics',
    grade: '12',
    topic: 'Limits & Continuity',
    kind: 'material',
    title: 'Introduction to Limits and Derivatives',
    body:
      'A limit describes the value a function approaches as the input approaches a target point.\n\n' +
      'Key Rules:\n' +
      '1. Direct substitution works when the function is continuous at x = a.\n' +
      '2. Factoring or rationalizing removes 0/0 indeterminate forms.\n' +
      '3. Power rule for derivatives: d(x^n)/dx = n·x^(n-1).\n\n' +
      'Practice Tip: Sketch the left-hand and right-hand behavior whenever checking continuity.',
    source: 'Tinat Offline Foundation',
    storage_path: null,
    video_url: null,
    local_file_uri: null,
    is_downloaded: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000102',
    subject: 'physics',
    grade: '11',
    topic: 'Kinematics',
    kind: 'material',
    title: 'Uniformly Accelerated Motion',
    body:
      'When acceleration (a) is constant, three core equations link displacement (s), initial velocity (u), final velocity (v), and time (t):\n\n' +
      '1. v = u + a·t\n' +
      '2. s = u·t + ½·a·t²\n' +
      '3. v² = u² + 2·a·s\n\n' +
      'Always define your positive direction first before substituting signs for gravity (g ≈ 9.8 m/s²).',
    source: 'Tinat Offline Foundation',
    storage_path: null,
    video_url: null,
    local_file_uri: null,
    is_downloaded: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000103',
    subject: 'aptitude',
    grade: 'exam_prep',
    topic: 'Quantitative Reasoning',
    kind: 'material',
    title: 'Number Series & Ratio Shortcuts',
    body:
      'National Exam Aptitude questions reward pattern recognition under time pressure.\n\n' +
      'Strategy:\n' +
      '• Check first differences, second differences, and alternating terms.\n' +
      '• For percentage changes: multiply directly (e.g., +20% then -20% = 1.2 × 0.8 = 0.96, a 4% net drop).',
    source: 'Tinat Exam Prep',
    storage_path: null,
    video_url: null,
    local_file_uri: null,
    is_downloaded: true,
  },
];

const LOCAL_SEED_QUESTIONS: Omit<PracticeQuestion, 'review_status' | 'deleted_at' | 'updated_at'>[] = [
  {
    id: '00000000-0000-4000-8000-000000000201',
    subject: 'mathematics',
    grade: '12',
    topic: 'Limits & Continuity',
    question: 'What is the derivative of f(x) = 3x² - 4x + 7?',
    options: ['6x - 4', '3x - 4', '6x + 7', 'x² - 4'],
    correct_index: 0,
    explanation: 'By the power rule, d/dx(3x²) = 6x, d/dx(-4x) = -4, and d/dx(7) = 0.',
    is_exam_question: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    subject: 'mathematics',
    grade: '12',
    topic: 'Limits & Continuity',
    question: 'Evaluate lim (x → 2) of (x² - 4) / (x - 2).',
    options: ['0', '2', '4', 'Undefined'],
    correct_index: 2,
    explanation: 'Factor numerator as (x - 2)(x + 2). Cancel (x - 2) for x ≠ 2, then substitute x = 2.',
    is_exam_question: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000203',
    subject: 'physics',
    grade: '11',
    topic: 'Kinematics',
    question: 'A car accelerates uniformly from rest at 3 m/s² for 4 seconds. What distance does it cover?',
    options: ['12 m', '24 m', '36 m', '48 m'],
    correct_index: 1,
    explanation: 'Using s = ut + ½at² with u = 0: s = ½(3)(16) = 24 m.',
    is_exam_question: false,
  },
  {
    id: '00000000-0000-4000-8000-000000000204',
    subject: 'aptitude',
    grade: 'exam_prep',
    topic: 'Quantitative Reasoning',
    question: "An item's price increases by 20% and then decreases by 20%. Compared to the original price, the final price is:",
    options: ['Same as original', '4% higher', '4% lower', '2% lower'],
    correct_index: 2,
    explanation: '1.20 × 0.80 = 0.96, which is 4% lower than the original price.',
    is_exam_question: true,
  },
];

export async function ensureLocalCurriculumSeed(): Promise<void> {
  const db = await getOfflineDb();
  const matCount = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM saved_materials'
  );
  const now = new Date().toISOString();

  if ((matCount?.count ?? 0) === 0) {
    for (const m of LOCAL_SEED_MATERIALS) {
      await db.runAsync(
        `INSERT OR IGNORE INTO saved_materials (id, subject, grade, topic, kind, title, body, source, local_file_uri, is_downloaded, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        m.id,
        m.subject,
        m.grade,
        m.topic,
        m.kind,
        m.title,
        m.body,
        m.source,
        m.local_file_uri,
        m.is_downloaded ? 1 : 0,
        now
      );
    }
  }

  const qCount = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM practice_questions_cache'
  );
  if ((qCount?.count ?? 0) === 0) {
    for (const q of LOCAL_SEED_QUESTIONS) {
      await db.runAsync(
        `INSERT OR IGNORE INTO practice_questions_cache (id, subject, grade, topic, question, options_json, correct_index, explanation, is_exam_question, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        q.id,
        q.subject,
        q.grade,
        q.topic,
        q.question,
        JSON.stringify(q.options),
        q.correct_index,
        q.explanation,
        q.is_exam_question ? 1 : 0,
        now
      );
    }
  }
}

// ----------------------------------------------------------------------------
// STUDY TASKS (WEEKLY PLANNER)
// ----------------------------------------------------------------------------

interface TaskDbRow {
  id: string;
  user_id: string;
  title: string;
  subject: string | null;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes: number;
  source: 'manual' | 'ai_suggested' | 'wrong_answer';
  completed: number;
  completed_at: string | null;
  updated_at: string;
  deleted_at: string | null;
}

function mapTask(row: TaskDbRow): StudyTask {
  return { ...row, completed: row.completed === 1 };
}

export async function listStudyTasks(userId: string): Promise<StudyTask[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<TaskDbRow>(
    `SELECT * FROM study_tasks
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY scheduled_date ASC, COALESCE(scheduled_time, '23:59') ASC, completed ASC, updated_at DESC`,
    userId
  );
  const seen = new Set<string>();
  const unique: StudyTask[] = [];
  for (const row of rows) {
    const key = normalizeTaskDedupeKey(row.title, row.scheduled_date);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(mapTask(row));
  }
  return unique;
}

export async function createStudyTask(params: {
  userId: string;
  title: string;
  subject: string | null;
  scheduledDate: string;
  scheduledTime?: string | null;
  durationMinutes: number;
  source?: 'manual' | 'ai_suggested' | 'wrong_answer';
}): Promise<StudyTask> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const task: StudyTask = {
    id: generateUuid(),
    user_id: params.userId,
    title: params.title.trim(),
    subject: params.subject,
    scheduled_date: params.scheduledDate,
    scheduled_time: params.scheduledTime ?? null,
    duration_minutes: params.durationMinutes,
    source: params.source ?? 'manual',
    completed: false,
    completed_at: null,
    updated_at: now,
    deleted_at: null,
  };

  await db.runAsync(
    `INSERT INTO study_tasks (id, user_id, title, subject, scheduled_date, scheduled_time, duration_minutes, source, completed, completed_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, NULL)`,
    task.id,
    task.user_id,
    task.title,
    task.subject,
    task.scheduled_date,
    task.scheduled_time ?? null,
    task.duration_minutes,
    task.source,
    task.updated_at
  );
  await enqueueSyncMutation('study_tasks', task.id, 'upsert', { ...task });
  return task;
}

export async function updateStudyTask(params: {
  userId: string;
  taskId: string;
  title: string;
  subject: string | null;
  scheduledDate: string;
  scheduledTime?: string | null;
  durationMinutes: number;
}): Promise<void> {
  const db = await getOfflineDb();
  const existing = await db.getFirstAsync<TaskDbRow>(
    'SELECT * FROM study_tasks WHERE id = ? AND user_id = ?',
    params.taskId,
    params.userId
  );
  if (!existing) return;

  const now = new Date().toISOString();
  const cleanTitle = params.title.trim();
  const nextTime = params.scheduledTime ?? null;

  await db.runAsync(
    `UPDATE study_tasks
     SET title = ?, subject = ?, scheduled_date = ?, scheduled_time = ?, duration_minutes = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    cleanTitle,
    params.subject,
    params.scheduledDate,
    nextTime,
    params.durationMinutes,
    now,
    params.taskId,
    params.userId
  );

  await enqueueSyncMutation('study_tasks', params.taskId, 'upsert', {
    ...mapTask(existing),
    title: cleanTitle,
    subject: params.subject,
    scheduled_date: params.scheduledDate,
    scheduled_time: nextTime,
    duration_minutes: params.durationMinutes,
    updated_at: now,
  });
}

export async function toggleStudyTask(userId: string, taskId: string): Promise<void> {
  const db = await getOfflineDb();
  const existing = await db.getFirstAsync<TaskDbRow>(
    'SELECT * FROM study_tasks WHERE id = ? AND user_id = ?',
    taskId,
    userId
  );
  if (!existing) return;

  const nextCompleted = existing.completed === 1 ? 0 : 1;
  const now = new Date().toISOString();
  const completedAt = nextCompleted === 1 ? now : null;

  await db.runAsync(
    'UPDATE study_tasks SET completed = ?, completed_at = ?, updated_at = ? WHERE id = ?',
    nextCompleted,
    completedAt,
    now,
    taskId
  );

  await enqueueSyncMutation('study_tasks', taskId, 'upsert', {
    ...mapTask(existing),
    completed: nextCompleted === 1,
    completed_at: completedAt,
    updated_at: now,
  });

  if (nextCompleted === 1) {
    void syncDailyStudyReminders({ completedToday: true });
  }
}

export async function deleteStudyTask(userId: string, taskId: string): Promise<void> {
  const db = await getOfflineDb();
  const existing = await db.getFirstAsync<TaskDbRow>(
    'SELECT * FROM study_tasks WHERE id = ? AND user_id = ?',
    taskId,
    userId
  );
  if (!existing) return;

  const now = new Date().toISOString();
  await db.runAsync(
    'UPDATE study_tasks SET deleted_at = ?, updated_at = ? WHERE id = ?',
    now,
    now,
    taskId
  );
  await enqueueSyncMutation('study_tasks', taskId, 'delete', {
    ...mapTask(existing),
    deleted_at: now,
    updated_at: now,
  });
}

const STREAM_SUBJECT_POOLS: Record<StudyStream, string[]> = {
  natural: ['mathematics', 'physics', 'chemistry', 'biology', 'english'],
  social: ['mathematics', 'history', 'geography', 'economics', 'english'],
  general: ['mathematics', 'physics', 'chemistry', 'biology', 'english', 'history', 'geography'],
};

export async function cleanupDuplicateSuggestedTasks(userId: string): Promise<number> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<TaskDbRow>(
    `SELECT * FROM study_tasks
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY completed DESC, updated_at ASC`,
    userId
  );

  const seen = new Set<string>();
  const now = new Date().toISOString();
  let removed = 0;

  for (const r of rows) {
    const dedupeKey = normalizeTaskDedupeKey(r.title, r.scheduled_date);
    if (seen.has(dedupeKey)) {
      await db.runAsync(
        'UPDATE study_tasks SET deleted_at = ?, updated_at = ? WHERE id = ?',
        now,
        now,
        r.id
      );
      await enqueueSyncMutation('study_tasks', r.id, 'delete', {
        ...mapTask(r),
        deleted_at: now,
        updated_at: now,
      });
      removed += 1;
    } else {
      seen.add(dedupeKey);
    }
  }
  return removed;
}

export async function suggestWeeklyPlan(params: {
  userId: string;
  subjects: string[];
  stream?: StudyStream | null;
  minutesPerDay: number;
}): Promise<number> {
  await cleanupDuplicateSuggestedTasks(params.userId);

  const streamPool = STREAM_SUBJECT_POOLS[params.stream ?? 'general'] ?? STREAM_SUBJECT_POOLS.general;
  const cleanedUserSubjects = Array.from(
    new Set(params.subjects.map((s) => s.trim().toLowerCase()).filter(Boolean))
  );
  const pool =
    cleanedUserSubjects.length >= 2
      ? cleanedUserSubjects
      : Array.from(new Set([...cleanedUserSubjects.filter((s) => s !== 'aptitude'), ...streamPool]));

  const existingTasks = await listStudyTasks(params.userId);
  const existingDaySubject = new Set(
    existingTasks.map((t) => `${t.scheduled_date}:${(t.subject ?? '').toLowerCase()}`)
  );
  const existingTitleKeys = new Set(
    existingTasks.map((t) => normalizeTaskDedupeKey(t.title, t.scheduled_date))
  );

  const perTaskMinutes = Math.max(20, Math.min(60, Math.round(params.minutesPerDay)));
  const today = new Date();
  let created = 0;

  for (let i = 0; i < 7; i += 1) {
    const d = new Date(today.getTime() + i * 86400000);
    const dateKey = addisTodayKey(d);
    const subject = pool[i % pool.length];
    const label = subject.charAt(0).toUpperCase() + subject.slice(1);
    const title = `${label} — Foundation review & practice`;
    const titleKey = normalizeTaskDedupeKey(title, dateKey);

    if (existingDaySubject.has(`${dateKey}:${subject}`) || existingTitleKeys.has(titleKey)) {
      continue;
    }

    await createStudyTask({
      userId: params.userId,
      title,
      subject,
      scheduledDate: dateKey,
      durationMinutes: perTaskMinutes,
      source: 'ai_suggested',
    });
    existingDaySubject.add(`${dateKey}:${subject}`);
    existingTitleKeys.add(titleKey);
    created += 1;
  }
  return created;
}

// ----------------------------------------------------------------------------
// STUDY NOTES
// ----------------------------------------------------------------------------

export async function listStudyNotes(userId: string): Promise<StudyNote[]> {
  const db = await getOfflineDb();
  return db.getAllAsync<StudyNote>(
    `SELECT * FROM study_notes
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY updated_at DESC`,
    userId
  );
}

export async function saveStudyNote(params: {
  id?: string;
  userId: string;
  title: string;
  content: string;
  subject: string | null;
  grade?: string | null;
}): Promise<StudyNote> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const note: StudyNote = {
    id: params.id ?? generateUuid(),
    user_id: params.userId,
    subject: params.subject,
    grade: params.grade ?? null,
    title: params.title.trim() || 'Untitled note',
    content: params.content,
    ai_job_id: null,
    updated_at: now,
    deleted_at: null,
  };

  await db.runAsync(
    `INSERT INTO study_notes (id, user_id, subject, grade, title, content, ai_job_id, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET
       subject = excluded.subject,
       grade = excluded.grade,
       title = excluded.title,
       content = excluded.content,
       updated_at = excluded.updated_at`,
    note.id,
    note.user_id,
    note.subject,
    note.grade,
    note.title,
    note.content,
    note.updated_at
  );
  await enqueueSyncMutation('study_notes', note.id, 'upsert', { ...note });
  return note;
}

export async function deleteStudyNote(userId: string, noteId: string): Promise<void> {
  const db = await getOfflineDb();
  const existing = await db.getFirstAsync<StudyNote>(
    'SELECT * FROM study_notes WHERE id = ? AND user_id = ?',
    noteId,
    userId
  );
  if (!existing) return;
  const now = new Date().toISOString();
  await db.runAsync(
    'UPDATE study_notes SET deleted_at = ?, updated_at = ? WHERE id = ?',
    now,
    now,
    noteId
  );
  await enqueueSyncMutation('study_notes', noteId, 'delete', {
    ...existing,
    deleted_at: now,
    updated_at: now,
  });
}

// ----------------------------------------------------------------------------
// FLASHCARDS (SPACED REPETITION)
// ----------------------------------------------------------------------------

export async function listFlashcards(userId: string): Promise<Flashcard[]> {
  const db = await getOfflineDb();
  return db.getAllAsync<Flashcard>(
    `SELECT * FROM flashcards
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY due_at ASC`,
    userId
  );
}

export async function createFlashcard(params: {
  userId: string;
  front: string;
  back: string;
  subject: string | null;
}): Promise<Flashcard> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const card: Flashcard = {
    id: generateUuid(),
    user_id: params.userId,
    subject: params.subject,
    front: params.front.trim(),
    back: params.back.trim(),
    page_ref: null,
    source_job_id: null,
    due_at: now,
    interval_days: 0,
    ease_factor: 2.5,
    updated_at: now,
    deleted_at: null,
  };

  await db.runAsync(
    `INSERT INTO flashcards (id, user_id, subject, front, back, page_ref, source_job_id, due_at, interval_days, ease_factor, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, 0, 2.5, ?, NULL)`,
    card.id,
    card.user_id,
    card.subject,
    card.front,
    card.back,
    card.due_at,
    card.updated_at
  );
  await enqueueSyncMutation('flashcards', card.id, 'upsert', { ...card });
  return card;
}

export async function reviewFlashcard(
  userId: string,
  cardId: string,
  rating: 'again' | 'good' | 'easy'
): Promise<void> {
  const db = await getOfflineDb();
  const card = await db.getFirstAsync<Flashcard>(
    'SELECT * FROM flashcards WHERE id = ? AND user_id = ?',
    cardId,
    userId
  );
  if (!card) return;

  let intervalDays = card.interval_days;
  let ease = Number(card.ease_factor || 2.5);

  if (rating === 'again') {
    intervalDays = 0;
    ease = Math.max(1.3, ease - 0.2);
  } else if (rating === 'good') {
    intervalDays = intervalDays === 0 ? 1 : intervalDays === 1 ? 3 : Math.round(intervalDays * ease);
  } else {
    ease = Math.min(3.0, ease + 0.15);
    intervalDays = intervalDays === 0 ? 3 : Math.round(intervalDays * ease * 1.3);
  }

  const nowMs = Date.now();
  const dueAt = new Date(nowMs + Math.max(0, intervalDays) * 86400000 + (rating === 'again' ? 600000 : 0)).toISOString();
  const now = new Date(nowMs).toISOString();

  await db.runAsync(
    'UPDATE flashcards SET due_at = ?, interval_days = ?, ease_factor = ?, updated_at = ? WHERE id = ?',
    dueAt,
    intervalDays,
    ease,
    now,
    cardId
  );

  await enqueueSyncMutation('flashcards', cardId, 'upsert', {
    ...card,
    due_at: dueAt,
    interval_days: intervalDays,
    ease_factor: ease,
    updated_at: now,
  });
}

// ----------------------------------------------------------------------------
// MISTAKE BANK (Personal wrong-answer flashcards)
// ----------------------------------------------------------------------------

interface MistakeDbRow {
  id: string;
  user_id: string;
  subject: string;
  question: string;
  options_json: string;
  correct_index: number;
  user_wrong_index: number;
  explanation: string;
  mastered: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapMistake(row: MistakeDbRow): MistakeBankItem {
  let options: string[] = [];
  try {
    options = JSON.parse(row.options_json) as string[];
  } catch {
    options = [];
  }
  return {
    id: row.id,
    user_id: row.user_id,
    subject: row.subject,
    question: row.question,
    options,
    correct_index: row.correct_index,
    user_wrong_index: row.user_wrong_index,
    explanation: row.explanation,
    mastered: row.mastered === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  };
}

export async function listMistakeBank(userId: string): Promise<MistakeBankItem[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<MistakeDbRow>(
    `SELECT * FROM mistake_bank
     WHERE user_id = ? AND mastered = 0 AND deleted_at IS NULL
     ORDER BY updated_at DESC`,
    userId
  );
  return rows.map(mapMistake);
}

export async function saveMistakeToBank(params: {
  userId: string;
  subject: string;
  question: string;
  options: string[];
  correctIndex: number;
  userWrongIndex: number;
  explanation: string;
}): Promise<MistakeBankItem> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const cleanQuestion = params.question.trim();

  const existing = await db.getFirstAsync<MistakeDbRow>(
    `SELECT * FROM mistake_bank
     WHERE user_id = ? AND LOWER(TRIM(question)) = LOWER(TRIM(?)) AND deleted_at IS NULL`,
    params.userId,
    cleanQuestion
  );

  const item: MistakeBankItem = {
    id: existing?.id ?? generateUuid(),
    user_id: params.userId,
    subject: params.subject,
    question: cleanQuestion,
    options: params.options,
    correct_index: params.correctIndex,
    user_wrong_index: params.userWrongIndex,
    explanation: params.explanation.trim(),
    mastered: false,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    deleted_at: null,
  };

  await db.runAsync(
    `INSERT INTO mistake_bank (id, user_id, subject, question, options_json, correct_index, user_wrong_index, explanation, mastered, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET
       subject = excluded.subject,
       options_json = excluded.options_json,
       correct_index = excluded.correct_index,
       user_wrong_index = excluded.user_wrong_index,
       explanation = excluded.explanation,
       mastered = 0,
       updated_at = excluded.updated_at,
       deleted_at = NULL`,
    item.id,
    item.user_id,
    item.subject,
    item.question,
    JSON.stringify(item.options),
    item.correct_index,
    item.user_wrong_index,
    item.explanation,
    item.created_at ?? now,
    item.updated_at
  );

  await enqueueSyncMutation('mistake_bank', item.id, 'upsert', {
    id: item.id,
    user_id: item.user_id,
    subject: item.subject,
    question: item.question,
    options: item.options,
    correct_index: item.correct_index,
    user_wrong_index: item.user_wrong_index,
    explanation: item.explanation,
    mastered: false,
    created_at: item.created_at ?? now,
    updated_at: item.updated_at,
    deleted_at: null,
  });

  return item;
}

export async function markMistakeMastered(userId: string, mistakeId: string): Promise<void> {
  const db = await getOfflineDb();
  const existing = await db.getFirstAsync<MistakeDbRow>(
    'SELECT * FROM mistake_bank WHERE id = ? AND user_id = ?',
    mistakeId,
    userId
  );
  if (!existing) return;

  const now = new Date().toISOString();
  await db.runAsync(
    'UPDATE mistake_bank SET mastered = 1, deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    now,
    now,
    mistakeId,
    userId
  );

  const mapped = mapMistake(existing);
  await enqueueSyncMutation('mistake_bank', mistakeId, 'upsert', {
    id: mapped.id,
    user_id: mapped.user_id,
    subject: mapped.subject,
    question: mapped.question,
    options: mapped.options,
    correct_index: mapped.correct_index,
    user_wrong_index: mapped.user_wrong_index,
    explanation: mapped.explanation,
    mastered: true,
    created_at: mapped.created_at ?? now,
    updated_at: now,
    deleted_at: now,
  });
}

// ----------------------------------------------------------------------------
// FOCUS SESSIONS (POMODORO LOGGING)
// ----------------------------------------------------------------------------

interface FocusDbRow {
  id: string;
  user_id: string;
  mode: 'focus' | 'short_break' | 'long_break';
  planned_seconds: number;
  actual_seconds: number;
  subject: string | null;
  task_id: string | null;
  ambient_sound: string;
  started_at: string;
  ended_at: string | null;
  completed: number;
  updated_at: string;
  deleted_at: string | null;
}

export async function logFocusSession(params: {
  id?: string;
  userId: string;
  mode: 'focus' | 'short_break' | 'long_break';
  plannedSeconds: number;
  actualSeconds: number;
  subject: string | null;
  taskId: string | null;
  ambientSound?: string;
  startedAtIso: string;
  endedAtIso: string;
  completed: boolean;
}): Promise<FocusSession> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const session: FocusSession = {
    id: params.id ?? generateUuid(),
    user_id: params.userId,
    mode: params.mode,
    planned_seconds: params.plannedSeconds,
    actual_seconds: Math.max(0, Math.round(params.actualSeconds)),
    subject: params.subject,
    task_id: params.taskId,
    ambient_sound: params.ambientSound ?? 'off',
    started_at: params.startedAtIso,
    ended_at: params.endedAtIso,
    completed: params.completed,
    updated_at: now,
    deleted_at: null,
  };

  await db.runAsync(
    `INSERT INTO focus_sessions (id, user_id, mode, planned_seconds, actual_seconds, subject, task_id, ambient_sound, started_at, ended_at, completed, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET
       actual_seconds = excluded.actual_seconds,
       ended_at = excluded.ended_at,
       completed = excluded.completed,
       updated_at = excluded.updated_at`,
    session.id,
    session.user_id,
    session.mode,
    session.planned_seconds,
    session.actual_seconds,
    session.subject,
    session.task_id,
    session.ambient_sound,
    session.started_at,
    session.ended_at,
    session.completed ? 1 : 0,
    session.updated_at
  );
  await enqueueSyncMutation('focus_sessions', session.id, 'upsert', { ...session });
  if (session.completed) {
    void syncDailyStudyReminders({ completedToday: true });
  }
  return session;
}

export async function listFocusSessions(userId: string, limit = 15): Promise<FocusSession[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<FocusDbRow>(
    `SELECT * FROM focus_sessions
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY started_at DESC LIMIT ?`,
    userId,
    limit
  );
  return rows.map((r) => ({ ...r, completed: r.completed === 1 }));
}

// ----------------------------------------------------------------------------
// CURRICULUM MATERIALS & QUIZZES
// ----------------------------------------------------------------------------

interface MaterialDbRow {
  id: string;
  subject: string;
  grade: GradeLevel;
  topic: string;
  kind: 'material' | 'video';
  title: string;
  body: string;
  source: string | null;
  local_file_uri: string | null;
  is_downloaded: number;
  updated_at: string;
}

export async function listMaterials(filters?: {
  subject?: string;
  grade?: string;
  onlyDownloaded?: boolean;
}): Promise<LocalMaterial[]> {
  await ensureLocalCurriculumSeed();
  const db = await getOfflineDb();
  const clauses: string[] = [];
  const args: (string | number)[] = [];

  if (filters?.subject && filters.subject !== 'all') {
    clauses.push('subject = ?');
    args.push(filters.subject);
  }
  if (filters?.grade && filters.grade !== 'all') {
    clauses.push('grade = ?');
    args.push(filters.grade);
  }
  if (filters?.onlyDownloaded) {
    clauses.push('is_downloaded = 1');
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.getAllAsync<MaterialDbRow>(
    `SELECT * FROM saved_materials ${where} ORDER BY updated_at DESC`,
    ...args
  );

  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    grade: r.grade,
    topic: r.topic,
    kind: r.kind,
    title: r.title,
    body: r.body,
    source: r.source,
    storage_path: null,
    video_url: null,
    local_file_uri: r.local_file_uri,
    is_downloaded: r.is_downloaded === 1,
    updated_at: r.updated_at,
  }));
}

export async function toggleMaterialDownloaded(materialId: string, downloaded: boolean): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    'UPDATE saved_materials SET is_downloaded = ? WHERE id = ?',
    downloaded ? 1 : 0,
    materialId
  );
}

interface QuestionDbRow {
  id: string;
  subject: string;
  grade: GradeLevel;
  topic: string;
  chapter: string | null;
  exam_year: number | null;
  question: string;
  options_json: string;
  correct_index: number;
  explanation: string;
  is_exam_question: number;
  updated_at: string;
}

export async function listPracticeQuestions(filters?: {
  subject?: string;
  grade?: string;
}): Promise<Omit<PracticeQuestion, 'review_status' | 'deleted_at'>[]> {
  await ensureLocalCurriculumSeed();
  const db = await getOfflineDb();
  const clauses: string[] = [];
  const args: string[] = [];

  if (filters?.subject && filters.subject !== 'all') {
    clauses.push('subject = ?');
    args.push(filters.subject);
  }
  if (filters?.grade && filters.grade !== 'all') {
    clauses.push('grade = ?');
    args.push(filters.grade);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.getAllAsync<QuestionDbRow>(
    `SELECT * FROM practice_questions_cache ${where} ORDER BY subject ASC`,
    ...args
  );

  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    grade: r.grade,
    topic: r.topic,
    chapter: r.chapter ?? null,
    exam_year: r.exam_year ?? null,
    question: r.question,
    options: JSON.parse(r.options_json) as string[],
    correct_index: r.correct_index,
    explanation: r.explanation,
    is_exam_question: r.is_exam_question === 1,
    updated_at: r.updated_at,
  }));
}

export async function recordPracticeAttempt(params: {
  userId: string;
  questionId: string;
  subject: string;
  topic: string;
  selectedIndex: number;
  isCorrect: boolean;
  examSessionId?: string | null;
}): Promise<void> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const attempt = {
    id: generateUuid(),
    user_id: params.userId,
    question_id: params.questionId,
    subject: params.subject,
    topic: params.topic,
    selected_index: params.selectedIndex,
    is_correct: params.isCorrect,
    exam_session_id: params.examSessionId ?? null,
    answered_at: now,
    updated_at: now,
  };

  await db.runAsync(
    `INSERT INTO practice_attempts (id, user_id, question_id, subject, topic, selected_index, is_correct, exam_session_id, answered_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    attempt.id,
    attempt.user_id,
    attempt.question_id,
    attempt.subject,
    attempt.topic,
    attempt.selected_index,
    attempt.is_correct ? 1 : 0,
    attempt.exam_session_id,
    attempt.answered_at,
    attempt.updated_at
  );
  await enqueueSyncMutation('practice_attempts', attempt.id, 'upsert', attempt);
  void syncDailyStudyReminders({ completedToday: true });
}

export interface SubjectProgress {
  attempted: number;
  total: number;
  percent: number;
}

export async function getSubjectProgressMap(
  userId: string
): Promise<Record<string, SubjectProgress>> {
  await ensureLocalCurriculumSeed();
  const db = await getOfflineDb();

  const [questionTotals, attemptTotals] = await Promise.all([
    db.getAllAsync<{ subject: string; total: number }>(
      'SELECT subject, COUNT(*) as total FROM practice_questions_cache GROUP BY subject'
    ),
    db.getAllAsync<{ subject: string; attempted: number }>(
      `SELECT subject, COUNT(DISTINCT COALESCE(question_id, id)) as attempted
       FROM practice_attempts WHERE user_id = ? GROUP BY subject`,
      userId
    ),
  ]);

  const map: Record<string, SubjectProgress> = {};
  for (const row of questionTotals) {
    map[row.subject] = { attempted: 0, total: row.total, percent: 0 };
  }
  for (const row of attemptTotals) {
    const prev = map[row.subject] ?? { attempted: 0, total: row.attempted, percent: 0 };
    const total = Math.max(prev.total, row.attempted);
    const percent = total > 0 ? Math.min(100, Math.round((row.attempted / total) * 100)) : 0;
    map[row.subject] = { attempted: row.attempted, total, percent };
  }
  return map;
}

// ----------------------------------------------------------------------------
// DASHBOARD AGGREGATION
// ----------------------------------------------------------------------------

export async function getDashboardStats(userId: string): Promise<DashboardStats> {
  const db = await getOfflineDb();
  const today = addisTodayKey();
  const nowIso = new Date().toISOString();

  const [todayTasksRows, recentFocus, dueRow, attemptStats] = await Promise.all([
    db.getAllAsync<TaskDbRow>(
      `SELECT * FROM study_tasks
       WHERE user_id = ? AND scheduled_date = ? AND deleted_at IS NULL
       ORDER BY completed ASC, updated_at DESC`,
      userId,
      today
    ),
    listFocusSessions(userId, 5),
    db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count FROM mistake_bank
       WHERE user_id = ? AND mastered = 0 AND deleted_at IS NULL`,
      userId
    ),
    db.getFirstAsync<{ total: number; correct: number }>(
      `SELECT COUNT(*) as total, COALESCE(SUM(is_correct), 0) as correct
       FROM practice_attempts WHERE user_id = ?`,
      userId
    ),
  ]);

  const [todayFocusRows, streakFocusRows, streakAttemptRows, streakTaskRows] = await Promise.all([
    db.getAllAsync<{ actual_seconds: number }>(
      `SELECT actual_seconds FROM focus_sessions
       WHERE user_id = ? AND mode = 'focus' AND deleted_at IS NULL
         AND substr(started_at, 1, 10) = ?`,
      userId,
      today
    ),
    db.getAllAsync<{ started_at: string }>(
      `SELECT started_at FROM focus_sessions
       WHERE user_id = ? AND deleted_at IS NULL AND actual_seconds >= 60
       ORDER BY started_at DESC LIMIT 120`,
      userId
    ),
    db.getAllAsync<{ answered_at: string }>(
      `SELECT answered_at FROM practice_attempts
       WHERE user_id = ?
       ORDER BY answered_at DESC LIMIT 200`,
      userId
    ),
    db.getAllAsync<{ completed_at: string | null; scheduled_date: string }>(
      `SELECT completed_at, scheduled_date FROM study_tasks
       WHERE user_id = ? AND completed = 1 AND deleted_at IS NULL
       ORDER BY scheduled_date DESC LIMIT 120`,
      userId
    ),
  ]);

  const activeDays = new Set<string>();
  for (const r of streakFocusRows) {
    if (r.started_at) activeDays.add(addisTodayKey(new Date(r.started_at)));
  }
  for (const r of streakAttemptRows) {
    if (r.answered_at) activeDays.add(addisTodayKey(new Date(r.answered_at)));
  }
  for (const r of streakTaskRows) {
    if (r.completed_at) activeDays.add(addisTodayKey(new Date(r.completed_at)));
    else if (r.scheduled_date) activeDays.add(r.scheduled_date);
  }

  let studyStreakDays = 0;
  const now = new Date();
  let cursor = new Date(now);
  if (!activeDays.has(addisTodayKey(cursor))) {
    cursor = new Date(now.getTime() - 86400000);
  }
  while (activeDays.has(addisTodayKey(cursor))) {
    studyStreakDays += 1;
    cursor = new Date(cursor.getTime() - 86400000);
  }

  const todayFocusMinutes = Math.round(
    todayFocusRows.reduce((sum, r) => sum + r.actual_seconds, 0) / 60
  );
  const mappedTasks = todayTasksRows.map(mapTask);
  const seenTaskKeys = new Set<string>();
  const todayTasks = mappedTasks.filter((t) => {
    const k = `${t.subject ?? ''}:${t.title.trim().toLowerCase()}`;
    if (seenTaskKeys.has(k)) return false;
    seenTaskKeys.add(k);
    return true;
  });
  const todayCompletedTasks = todayTasks.filter((t) => t.completed).length;
  const totalAttempts = attemptStats?.total ?? 0;
  const accuracyPercent =
    totalAttempts > 0 ? Math.round(((attemptStats?.correct ?? 0) / totalAttempts) * 100) : null;

  return {
    todayFocusMinutes,
    todayCompletedTasks,
    todayTotalTasks: todayTasks.length,
    dueFlashcardsCount: dueRow?.count ?? 0,
    accuracyPercent,
    totalAttempts,
    studyStreakDays,
    recentFocus,
    todayTasks,
  };
}

export interface WeakestTopicSummary {
  subject: string;
  topic: string;
  correctCount: number;
  totalCount: number;
  accuracyPercent: number;
}

export async function recordTopicMastery(params: {
  userId: string;
  subject: string;
  topic: string;
  isCorrect: boolean;
}): Promise<void> {
  const cleanSubject = (params.subject || 'general').trim().toLowerCase();
  const cleanTopic = (params.topic || 'Core Concepts').trim().slice(0, 80);
  if (!cleanTopic) return;

  const db = await getOfflineDb();
  const now = new Date().toISOString();
  const existing = await db.getFirstAsync<{
    id: string;
    correct_count: number;
    total_count: number;
  }>(
    'SELECT id, correct_count, total_count FROM topic_mastery WHERE user_id = ? AND subject = ? AND topic = ?',
    params.userId,
    cleanSubject,
    cleanTopic
  );

  const nextCorrect = (existing?.correct_count ?? 0) + (params.isCorrect ? 1 : 0);
  const nextTotal = (existing?.total_count ?? 0) + 1;
  const recordId = existing?.id ?? generateUuid();

  await db.runAsync(
    `INSERT INTO topic_mastery (id, user_id, subject, topic, correct_count, total_count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, subject, topic) DO UPDATE SET
       correct_count = excluded.correct_count,
       total_count = excluded.total_count,
       updated_at = excluded.updated_at`,
    recordId,
    params.userId,
    cleanSubject,
    cleanTopic,
    nextCorrect,
    nextTotal,
    now
  );

  if (isSupabaseConfigured) {
    void Promise.resolve(
      supabase.from('topic_mastery').upsert(
        {
          user_id: params.userId,
          subject: cleanSubject,
          topic: cleanTopic,
          correct_count: nextCorrect,
          total_count: nextTotal,
          updated_at: now,
        },
        { onConflict: 'user_id,subject,topic' }
      )
    ).catch(() => {});
  }
}

export async function getWeakestTopic(
  userId: string,
  isOnline = true
): Promise<WeakestTopicSummary | null> {
  const db = await getOfflineDb();

  if (isOnline && isSupabaseConfigured) {
    try {
      const { data } = await supabase
        .from('topic_mastery')
        .select('*')
        .eq('user_id', userId)
        .limit(80);
      for (const row of (data ?? []) as TopicMasteryItem[]) {
        await db
          .runAsync(
            `INSERT INTO topic_mastery (id, user_id, subject, topic, correct_count, total_count, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(user_id, subject, topic) DO UPDATE SET
               correct_count = MAX(topic_mastery.correct_count, excluded.correct_count),
               total_count = MAX(topic_mastery.total_count, excluded.total_count),
               updated_at = excluded.updated_at`,
            row.id ?? generateUuid(),
            userId,
            row.subject,
            row.topic,
            row.correct_count,
            row.total_count,
            row.updated_at ?? new Date().toISOString()
          )
          .catch(() => {});
      }
    } catch {
      // Fall back to local SQLite
    }
  }

  const rows = await db.getAllAsync<{
    subject: string;
    topic: string;
    correct_count: number;
    total_count: number;
  }>(
    'SELECT subject, topic, correct_count, total_count FROM topic_mastery WHERE user_id = ? AND total_count >= 1',
    userId
  );

  if (rows.length === 0) return null;

  let weakest: WeakestTopicSummary | null = null;
  for (const r of rows) {
    const pct = Math.round((r.correct_count / Math.max(1, r.total_count)) * 100);
    if (
      !weakest ||
      pct < weakest.accuracyPercent ||
      (pct === weakest.accuracyPercent && r.total_count > weakest.totalCount)
    ) {
      weakest = {
        subject: r.subject,
        topic: r.topic,
        correctCount: r.correct_count,
        totalCount: r.total_count,
        accuracyPercent: pct,
      };
    }
  }
  return weakest;
}
