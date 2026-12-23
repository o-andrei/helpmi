import type { Row, Table } from "../db/transfer";
import { readSet } from "../study/read";
import type { ConceptMap, StudySet } from "../study/types";

/** The newer version of each piece, then the pieces only the older one has. */
function pieces<T>(newer: T[], older: T[], keyOf: (piece: T) => string): T[] {
  const known = new Set(newer.map(keyOf));
  return [...newer, ...older.filter((piece) => !known.has(keyOf(piece)))];
}
const idOf = (piece: { id: string }) => piece.id;

function mergeMaps(newer: ConceptMap | null, older: ConceptMap | null): ConceptMap | null {
  if (!newer || !older) return newer ?? older;
  return { nodes: pieces(newer.nodes, older.nodes, idOf), links: pieces(newer.links, older.links, (l) => `${l.from} ${l.to}`) };
}

const mergeStudySets = (newer: StudySet, older: StudySet): StudySet => ({
  questions: pieces(newer.questions, older.questions, idOf),
  lessons: pieces(newer.lessons, older.lessons, idOf),
  flashcards: pieces(newer.flashcards, older.flashcards, idOf),
  notes: pieces(newer.notes, older.notes, idOf),
  conceptMap: mergeMaps(newer.conceptMap, older.conceptMap),
});

const PROGRESS = ["todo", "doing", "done"];

/**
 * One row that changed on two computers. The newer one wins, except where that would lose work.
 * Answers with `mine` or `theirs` itself when nothing had to be combined.
 */
export function mergeRows(table: Table, mine: Row, theirs: Row, isFirstMeeting: boolean): Row {
  const [newer, older] = mine.updated_at > theirs.updated_at ? [mine, theirs] : [theirs, mine];
  if (newer.deleted_at || older.deleted_at) return newer;
  const now = new Date().toISOString();
  if (table === "study_sets") {
    const [a, b] = [newer, older].map((row) => readSet(JSON.parse(String(row.content)), { isStored: true }).set);
    const content = JSON.stringify(mergeStudySets(a, b));
    return [theirs, mine].find((row) => row.content === content) ?? { ...newer, content, updated_at: now };
  }
  if (table === "assignments" && isFirstMeeting) {
    // A second computer that just read Canvas has newer rows that know nothing of what was done on the first.
    const status = PROGRESS[Math.max(...[mine, theirs].map((row) => PROGRESS.indexOf(String(row.status))))];
    const course_id = newer.course_id ?? older.course_id;
    const weight = newer.weight ?? older.weight;
    const isSame = status === newer.status && course_id === newer.course_id && weight === newer.weight;
    return isSame ? newer : { ...newer, status, course_id, weight, updated_at: now };
  }
  return newer;
}
