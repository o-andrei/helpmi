CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL,
  term TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- due_at is 'YYYY-MM-DD' when there is no time, otherwise UTC 'YYYY-MM-DDTHH:MM:SSZ'.
CREATE TABLE assignments (
  id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses (id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_at TEXT,
  weight REAL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('canvas', 'ai', 'manual')),
  external_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE UNIQUE INDEX assignments_external ON assignments (source, external_id);

CREATE TABLE study_sessions (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  course_id TEXT REFERENCES courses (id),
  minutes INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
