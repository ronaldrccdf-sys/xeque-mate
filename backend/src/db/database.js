const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'meetiq.db');
const dbDir = path.dirname(dbPath);

if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

// Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS meetings (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    platform TEXT,
    role TEXT,
    status TEXT DEFAULT 'setup',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    started_at DATETIME,
    ended_at DATETIME,
    summary TEXT
  );

  CREATE TABLE IF NOT EXISTS participants (
    id TEXT PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    name TEXT NOT NULL,
    role_hint TEXT,
    voice_sample TEXT,
    comm_style TEXT,
    disc_profile TEXT,
    FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS utterances (
    id TEXT PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    participant_id TEXT,
    speaker_label TEXT,
    text TEXT NOT NULL,
    confidence REAL,
    sentiment TEXT,
    timestamp_ms INTEGER,
    corrected INTEGER DEFAULT 0,
    FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE,
    FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS memory_blocks (
    id TEXT PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    block_index INTEGER NOT NULL,
    summary TEXT,
    utterance_from TEXT,
    utterance_to TEXT,
    FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS insights (
    id TEXT PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    type TEXT,
    content TEXT, -- JSON
    role TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS action_items (
    id TEXT PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    participant_id TEXT,
    who TEXT,
    what TEXT,
    due_when TEXT,
    done INTEGER DEFAULT 0,
    FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE,
    FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE SET NULL
  );

  -- Indices
  CREATE INDEX IF NOT EXISTS idx_utterances_meeting_ts ON utterances(meeting_id, timestamp_ms);
  CREATE INDEX IF NOT EXISTS idx_participants_meeting ON participants(meeting_id);
  CREATE INDEX IF NOT EXISTS idx_memory_blocks_meeting_idx ON memory_blocks(meeting_id, block_index);
  CREATE INDEX IF NOT EXISTS idx_insights_meeting_created ON insights(meeting_id, created_at DESC);
`);

module.exports = db;
