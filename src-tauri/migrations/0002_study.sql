-- study_sessions.note holds what was learned.
ALTER TABLE study_sessions ADD COLUMN practiced TEXT NOT NULL DEFAULT '';

CREATE TABLE exams (
  id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses (id),
  name TEXT NOT NULL,
  exam_date TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE exam_materials (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams (id),
  bucket TEXT NOT NULL CHECK (bucket IN ('lecture', 'practice')),
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- One per exam, sharing its id. content is JSON.
CREATE TABLE study_sets (
  id TEXT PRIMARY KEY REFERENCES exams (id),
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- days is a list such as '1,3,5', with Sunday as 0. Dates and times are local.
CREATE TABLE recurring_events (
  id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses (id),
  title TEXT NOT NULL,
  days TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
