import { join } from 'node:path';
import { DATA_DIR } from './paths.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const path = process.env.APPCEPTION_DB ?? join(DATA_DIR, 'appception.db');
mkdirSync(dirname(path), { recursive: true });

export const db = new DatabaseSync(path);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT '',
    audience TEXT NOT NULL DEFAULT '',
    written_at TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL DEFAULT '',
    source_prompt TEXT NOT NULL DEFAULT '',
    source_word_limit INTEGER,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    org TEXT NOT NULL DEFAULT '',
    deadline TEXT NOT NULL DEFAULT '',
    vibe_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    prompt_text TEXT NOT NULL,
    word_limit INTEGER,
    limit_kind TEXT NOT NULL DEFAULT 'max'
  );

  CREATE TABLE IF NOT EXISTS generations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prompt_id INTEGER NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
    output_json TEXT NOT NULL,
    text TEXT NOT NULL,
    word_count INTEGER NOT NULL,
    verbatim_pct REAL NOT NULL,
    instruction TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Adds columns introduced after the first release.
if (!(db.prepare('PRAGMA table_info(documents)').all() as { name: string }[]).some((c) => c.name === 'application')) {
  db.exec("ALTER TABLE documents ADD COLUMN application TEXT NOT NULL DEFAULT ''");
}

// Add the writing/cv split to databases created before CVs existed.
for (const t of ['documents', 'applications']) {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === 'kind')) {
    db.exec(`ALTER TABLE ${t} ADD COLUMN kind TEXT NOT NULL DEFAULT 'writing'`);
  }
}

// Add the project tag to databases created before projects existed.
for (const t of ['documents', 'applications']) {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === 'project')) {
    db.exec(`ALTER TABLE ${t} ADD COLUMN project TEXT NOT NULL DEFAULT ''`);
  }
}

// Which project is a newer version of which (e.g. "Tide Tables" grew out of "Salt Marsh").
db.exec(`
  CREATE TABLE IF NOT EXISTS project_links (
    project TEXT PRIMARY KEY,
    predecessor TEXT NOT NULL
  );
`);
