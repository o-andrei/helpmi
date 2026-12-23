-- How well each question and flashcard is known. item_id is its id inside the exam's study set.
-- state is the scheduler's own record, as JSON.
CREATE TABLE study_reviews (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams (id),
  item_id TEXT NOT NULL,
  due TEXT NOT NULL,
  state TEXT NOT NULL,
  right_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX study_reviews_exam ON study_reviews (exam_id);
