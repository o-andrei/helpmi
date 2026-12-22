/** An assignment found by an import, before it is saved. */
export interface AssignmentDraft {
  externalId: string | null;
  title: string;
  description: string;
  /** Same format as assignments.due_at. */
  dueAt: string | null;
  /** Course text from the source, such as "BIO 101 A". */
  courseHint: string | null;
  weight: number | null;
}
