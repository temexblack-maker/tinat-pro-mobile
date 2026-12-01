import * as SQLite from 'expo-sqlite';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function generateUuid(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getOfflineDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('tinat_pro_offline.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS study_tasks (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL,
          subject TEXT,
          scheduled_date TEXT NOT NULL,
          duration_minutes INTEGER NOT NULL DEFAULT 30,
          source TEXT NOT NULL DEFAULT 'manual',
          completed INTEGER NOT NULL DEFAULT 0,
          completed_at TEXT,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS study_notes (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          subject TEXT,
          grade TEXT,
          title TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          ai_job_id TEXT,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS flashcards (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          subject TEXT,
          front TEXT NOT NULL,
          back TEXT NOT NULL,
          page_ref INTEGER,
          source_job_id TEXT,
          due_at TEXT NOT NULL,
          interval_days INTEGER NOT NULL DEFAULT 0,
          ease_factor REAL NOT NULL DEFAULT 2.5,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS focus_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          mode TEXT NOT NULL,
          planned_seconds INTEGER NOT NULL,
          actual_seconds INTEGER NOT NULL DEFAULT 0,
          subject TEXT,
          task_id TEXT,
          ambient_sound TEXT NOT NULL DEFAULT 'off',
          started_at TEXT NOT NULL,
          ended_at TEXT,
          completed INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS practice_attempts (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          question_id TEXT,
          subject TEXT NOT NULL,
          topic TEXT NOT NULL,
          selected_index INTEGER NOT NULL,
          is_correct INTEGER NOT NULL,
          exam_session_id TEXT,
          answered_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS saved_materials (
          id TEXT PRIMARY KEY NOT NULL,
          subject TEXT NOT NULL,
          grade TEXT NOT NULL,
          topic TEXT NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          source TEXT,
          local_file_uri TEXT,
          is_downloaded INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS practice_questions_cache (
          id TEXT PRIMARY KEY NOT NULL,
          subject TEXT NOT NULL,
          grade TEXT NOT NULL,
          topic TEXT NOT NULL,
          question TEXT NOT NULL,
          options_json TEXT NOT NULL,
          correct_index INTEGER NOT NULL,
          explanation TEXT NOT NULL DEFAULT '',
          is_exam_question INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_outbox (
          id TEXT PRIMARY KEY NOT NULL,
          table_name TEXT NOT NULL,
          record_id TEXT NOT NULL,
          operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );

        CREATE TABLE IF NOT EXISTS sync_metadata (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);

      // Safe migration for existing installs created before is_downloaded was added
      await db
        .execAsync(`ALTER TABLE saved_materials ADD COLUMN is_downloaded INTEGER NOT NULL DEFAULT 0;`)
        .catch(() => {});

      return db;
    })();
  }
  return dbPromise;
}

export async function enqueueSyncMutation(
  tableName: string,
  recordId: string,
  operation: 'upsert' | 'delete',
  payload: Record<string, unknown>
): Promise<void> {
  const db = await getOfflineDb();
  const outboxId = `${tableName}:${recordId}`;
  await db.runAsync(
    `INSERT INTO sync_outbox (id, table_name, record_id, operation, payload_json, created_at, attempts, last_error)
     VALUES (?, ?, ?, ?, ?, ?, 0, NULL)
     ON CONFLICT(id) DO UPDATE SET
       operation = excluded.operation,
       payload_json = excluded.payload_json,
       created_at = excluded.created_at,
       last_error = NULL`,
    outboxId,
    tableName,
    recordId,
    operation,
    JSON.stringify(payload),
    new Date().toISOString()
  );
}

export async function getPendingOutboxCount(): Promise<number> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM sync_outbox');
  return row?.count ?? 0;
}
