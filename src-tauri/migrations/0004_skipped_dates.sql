-- Dates a weekly event does not take place, such as '2026-01-07,2026-01-19'.
ALTER TABLE recurring_events ADD COLUMN skipped_dates TEXT;
