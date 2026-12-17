import type { SQLiteDatabase } from 'expo-sqlite';
import { getOfflineDb, getPendingOutboxCount } from '@/lib/offline-db';
import { cleanupDuplicateSuggestedTasks } from '@/lib/student-repo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  Flashcard,
  FocusSession,
  LearningContent,
  MistakeBankItem,
  PracticeQuestion,
  StudyNote,
  StudyTask,
} from '@/types/database';

interface OutboxRow {
  id: string;
  table_name: string;
  record_id: string;
  operation: 'upsert' | 'delete';
  payload_json: string;
  attempts: number;
}

export interface SyncResult {
  pushed: number;
  failed: number;
  pulled: number;
  pendingCount: number;
}

let inFlightSync: Promise<SyncResult> | null = null;

async function getCursor(db: SQLiteDatabase, key: string): Promise<string> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_metadata WHERE key = ?',
    key
  );
  return row?.value ?? '1970-01-01T00:00:00.000Z';
}

async function setCursor(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_metadata (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value
  );
}

async function pushOutbox(db: SQLiteDatabase): Promise<{ pushed: number; failed: number }> {
  const rows = await db.getAllAsync<OutboxRow>(
    'SELECT id, table_name, record_id, operation, payload_json, attempts FROM sync_outbox ORDER BY created_at ASC'
  );

  let pushed = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
      const { error } = await supabase
        .from(row.table_name)
        .upsert(payload, { onConflict: 'id' });

      if (error) {
        failed += 1;
        await db.runAsync(
          'UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?',
          error.message,
          row.id
        );
      } else {
        pushed += 1;
        await db.runAsync('DELETE FROM sync_outbox WHERE id = ?', row.id);
      }
    } catch (err) {
      failed += 1;
      await db.runAsync(
        'UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?',
        err instanceof Error ? err.message : 'Sync push failed',
        row.id
      );
    }
  }

  return { pushed, failed };
}

async function getQueuedIds(db: SQLiteDatabase, tableName: string): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ record_id: string }>(
    'SELECT record_id FROM sync_outbox WHERE table_name = ?',
    tableName
  );
  return new Set(rows.map((r) => r.record_id));
}

async function pullUserTables(db: SQLiteDatabase, userId: string): Promise<number> {
  let pulled = 0;

  // 1. study_tasks
  {
    const cursorKey = `cursor:${userId}:study_tasks`;
    const since = await getCursor(db, cursorKey);
    const { data, error } = await supabase
      .from('study_tasks')
      .select('*')
      .eq('user_id', userId)
      .gt('updated_at', since)
      .order('updated_at', { ascending: true })
      .limit(500);

    if (!error && data && data.length > 0) {
      const queued = await getQueuedIds(db, 'study_tasks');
      let maxTs = since;
      for (const item of data as StudyTask[]) {
        if (item.updated_at > maxTs) maxTs = item.updated_at;
        if (queued.has(item.id)) continue;
        await db.runAsync(
          `INSERT INTO study_tasks (id, user_id, title, subject, scheduled_date, scheduled_time, duration_minutes, source, completed, completed_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             subject = excluded.subject,
             scheduled_date = excluded.scheduled_date,
             scheduled_time = excluded.scheduled_time,
             duration_minutes = excluded.duration_minutes,
             source = excluded.source,
             completed = excluded.completed,
             completed_at = excluded.completed_at,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE excluded.updated_at >= study_tasks.updated_at`,
          item.id,
          item.user_id,
          item.title,
          item.subject,
          item.scheduled_date,
          item.scheduled_time ?? null,
          item.duration_minutes,
          item.source,
          item.completed ? 1 : 0,
          item.completed_at,
          item.updated_at,
          item.deleted_at
        );
        pulled += 1;
      }
      await setCursor(db, cursorKey, maxTs);
    }
  }

  // 2. study_notes
  {
    const cursorKey = `cursor:${userId}:study_notes`;
    const since = await getCursor(db, cursorKey);
    const { data, error } = await supabase
      .from('study_notes')
      .select('*')
      .eq('user_id', userId)
      .gt('updated_at', since)
      .order('updated_at', { ascending: true })
      .limit(500);

    if (!error && data && data.length > 0) {
      const queued = await getQueuedIds(db, 'study_notes');
      let maxTs = since;
      for (const item of data as StudyNote[]) {
        if (item.updated_at > maxTs) maxTs = item.updated_at;
        if (queued.has(item.id)) continue;
        await db.runAsync(
          `INSERT INTO study_notes (id, user_id, subject, grade, title, content, ai_job_id, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             subject = excluded.subject,
             grade = excluded.grade,
             title = excluded.title,
             content = excluded.content,
             ai_job_id = excluded.ai_job_id,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE excluded.updated_at >= study_notes.updated_at`,
          item.id,
          item.user_id,
          item.subject,
          item.grade,
          item.title,
          item.content,
          item.ai_job_id,
          item.updated_at,
          item.deleted_at
        );
        pulled += 1;
      }
      await setCursor(db, cursorKey, maxTs);
    }
  }

  // 3. flashcards
  {
    const cursorKey = `cursor:${userId}:flashcards`;
    const since = await getCursor(db, cursorKey);
    const { data, error } = await supabase
      .from('flashcards')
      .select('*')
      .eq('user_id', userId)
      .gt('updated_at', since)
      .order('updated_at', { ascending: true })
      .limit(500);

    if (!error && data && data.length > 0) {
      const queued = await getQueuedIds(db, 'flashcards');
      let maxTs = since;
      for (const item of data as Flashcard[]) {
        if (item.updated_at > maxTs) maxTs = item.updated_at;
        if (queued.has(item.id)) continue;
        await db.runAsync(
          `INSERT INTO flashcards (id, user_id, subject, front, back, page_ref, source_job_id, due_at, interval_days, ease_factor, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             subject = excluded.subject,
             front = excluded.front,
             back = excluded.back,
             page_ref = excluded.page_ref,
             source_job_id = excluded.source_job_id,
             due_at = excluded.due_at,
             interval_days = excluded.interval_days,
             ease_factor = excluded.ease_factor,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE excluded.updated_at >= flashcards.updated_at`,
          item.id,
          item.user_id,
          item.subject,
          item.front,
          item.back,
          item.page_ref,
          item.source_job_id,
          item.due_at,
          item.interval_days,
          Number(item.ease_factor),
          item.updated_at,
          item.deleted_at
        );
        pulled += 1;
      }
      await setCursor(db, cursorKey, maxTs);
    }
  }

  // 4. focus_sessions
  {
    const cursorKey = `cursor:${userId}:focus_sessions`;
    const since = await getCursor(db, cursorKey);
    const { data, error } = await supabase
      .from('focus_sessions')
      .select('*')
      .eq('user_id', userId)
      .gt('updated_at', since)
      .order('updated_at', { ascending: true })
      .limit(500);

    if (!error && data && data.length > 0) {
      const queued = await getQueuedIds(db, 'focus_sessions');
      let maxTs = since;
      for (const item of data as FocusSession[]) {
        if (item.updated_at > maxTs) maxTs = item.updated_at;
        if (queued.has(item.id)) continue;
        await db.runAsync(
          `INSERT INTO focus_sessions (id, user_id, mode, planned_seconds, actual_seconds, subject, task_id, ambient_sound, started_at, ended_at, completed, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             actual_seconds = excluded.actual_seconds,
             ended_at = excluded.ended_at,
             completed = excluded.completed,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE excluded.updated_at >= focus_sessions.updated_at`,
          item.id,
          item.user_id,
          item.mode,
          item.planned_seconds,
          item.actual_seconds,
          item.subject,
          item.task_id,
          item.ambient_sound,
          item.started_at,
          item.ended_at,
          item.completed ? 1 : 0,
          item.updated_at,
          item.deleted_at
        );
        pulled += 1;
      }
      await setCursor(db, cursorKey, maxTs);
    }
  }

  // 5. practice_attempts
  {
    const cursorKey = `cursor:${userId}:practice_attempts`;
    const since = await getCursor(db, cursorKey);
    const { data, error } = await supabase
      .from('practice_attempts')
      .select('*')
      .eq('user_id', userId)
      .gt('updated_at', since)
      .order('updated_at', { ascending: true })
      .limit(500);

    if (!error && data && data.length > 0) {
      const queued = await getQueuedIds(db, 'practice_attempts');
      let maxTs = since;
      for (const item of data as {
        id: string;
        user_id: string;
        question_id: string | null;
        subject: string;
        topic: string;
        selected_index: number;
        is_correct: boolean;
        exam_session_id: string | null;
        answered_at: string;
        updated_at: string;
      }[]) {
        if (item.updated_at > maxTs) maxTs = item.updated_at;
        if (queued.has(item.id)) continue;
        await db.runAsync(
          `INSERT INTO practice_attempts (id, user_id, question_id, subject, topic, selected_index, is_correct, exam_session_id, answered_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO NOTHING`,
          item.id,
          item.user_id,
          item.question_id,
          item.subject,
          item.topic,
          item.selected_index,
          item.is_correct ? 1 : 0,
          item.exam_session_id,
          item.answered_at,
          item.updated_at
        );
        pulled += 1;
      }
      await setCursor(db, cursorKey, maxTs);
    }
  }

  // 6. mistake_bank
  {
    const cursorKey = `cursor:${userId}:mistake_bank`;
    const since = await getCursor(db, cursorKey);
    const { data, error } = await supabase
      .from('mistake_bank')
      .select('*')
      .eq('user_id', userId)
      .gt('updated_at', since)
      .order('updated_at', { ascending: true })
      .limit(500);

    if (!error && data && data.length > 0) {
      const queued = await getQueuedIds(db, 'mistake_bank');
      let maxTs = since;
      for (const item of data as MistakeBankItem[]) {
        if (item.updated_at > maxTs) maxTs = item.updated_at;
        if (queued.has(item.id)) continue;
        await db.runAsync(
          `INSERT INTO mistake_bank (id, user_id, subject, question, options_json, correct_index, user_wrong_index, explanation, mastered, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             subject = excluded.subject,
             question = excluded.question,
             options_json = excluded.options_json,
             correct_index = excluded.correct_index,
             user_wrong_index = excluded.user_wrong_index,
             explanation = excluded.explanation,
             mastered = excluded.mastered,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE excluded.updated_at >= mistake_bank.updated_at`,
          item.id,
          item.user_id,
          item.subject,
          item.question,
          JSON.stringify(item.options ?? []),
          item.correct_index ?? 0,
          item.user_wrong_index ?? 0,
          item.explanation ?? '',
          item.mastered ? 1 : 0,
          item.created_at ?? item.updated_at,
          item.updated_at,
          item.deleted_at ?? null
        );
        pulled += 1;
      }
      await setCursor(db, cursorKey, maxTs);
    }
  }

  return pulled;
}

async function pullPublicCurriculum(db: SQLiteDatabase): Promise<number> {
  let pulled = 0;

  const contentSince = await getCursor(db, 'cursor:public:learning_content');
  const { data: contentData } = await supabase
    .from('learning_content')
    .select('*')
    .eq('review_status', 'reviewed')
    .is('deleted_at', null)
    .gt('updated_at', contentSince)
    .order('updated_at', { ascending: true })
    .limit(500);

  if (contentData && contentData.length > 0) {
    let maxTs = contentSince;
    for (const item of contentData as LearningContent[]) {
      if (item.updated_at > maxTs) maxTs = item.updated_at;
      await db.runAsync(
        `INSERT INTO saved_materials (id, subject, grade, topic, kind, title, body, source, local_file_uri, is_downloaded, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
         ON CONFLICT(id) DO UPDATE SET
           subject = excluded.subject,
           grade = excluded.grade,
           topic = excluded.topic,
           kind = excluded.kind,
           title = excluded.title,
           body = excluded.body,
           source = excluded.source,
           updated_at = excluded.updated_at`,
        item.id,
        item.subject,
        item.grade,
        item.topic,
        item.kind,
        item.title,
        item.body,
        item.source,
        item.updated_at
      );
      pulled += 1;
    }
    await setCursor(db, 'cursor:public:learning_content', maxTs);
  }

  const qSince = await getCursor(db, 'cursor:public:practice_questions');
  const { data: qData } = await supabase
    .from('practice_questions')
    .select('*')
    .eq('review_status', 'reviewed')
    .is('deleted_at', null)
    .gt('updated_at', qSince)
    .order('updated_at', { ascending: true })
    .limit(500);

  if (qData && qData.length > 0) {
    let maxTs = qSince;
    for (const q of qData as PracticeQuestion[]) {
      if (q.updated_at > maxTs) maxTs = q.updated_at;
      await db.runAsync(
        `INSERT INTO practice_questions_cache (id, subject, grade, topic, chapter, exam_year, question, options_json, correct_index, explanation, is_exam_question, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           subject = excluded.subject,
           grade = excluded.grade,
           topic = excluded.topic,
           chapter = excluded.chapter,
           exam_year = excluded.exam_year,
           question = excluded.question,
           options_json = excluded.options_json,
           correct_index = excluded.correct_index,
           explanation = excluded.explanation,
           is_exam_question = excluded.is_exam_question,
           updated_at = excluded.updated_at`,
        q.id,
        q.subject,
        q.grade,
        q.topic,
        q.chapter ?? null,
        q.exam_year ?? null,
        q.question,
        JSON.stringify(q.options),
        q.correct_index,
        q.explanation,
        q.is_exam_question ? 1 : 0,
        q.updated_at
      );
      pulled += 1;
    }
    await setCursor(db, 'cursor:public:practice_questions', maxTs);
  }

  return pulled;
}

export async function syncAll(userId: string): Promise<SyncResult> {
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    const db = await getOfflineDb();
    if (!isSupabaseConfigured) {
      return {
        pushed: 0,
        failed: 0,
        pulled: 0,
        pendingCount: await getPendingOutboxCount(),
      };
    }

    const { pushed, failed } = await pushOutbox(db);
    const userPulled = await pullUserTables(db, userId).catch(() => 0);
    if (userPulled > 0) {
      await cleanupDuplicateSuggestedTasks(userId).catch(() => 0);
    }
    const publicPulled = await pullPublicCurriculum(db).catch(() => 0);
    const pendingCount = await getPendingOutboxCount();

    return {
      pushed,
      failed,
      pulled: userPulled + publicPulled,
      pendingCount,
    };
  })().finally(() => {
    inFlightSync = null;
  });

  return inFlightSync;
}
