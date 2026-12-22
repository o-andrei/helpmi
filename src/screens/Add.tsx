import { useState } from "react";
import { AssignmentForm } from "../components/AssignmentForm";
import { Card, PageHeader } from "../components/ui";

export function Add() {
  const [added, setAdded] = useState("");
  return (
    <>
      <PageHeader title="Add" subtitle="Import assignments or add one by hand" />
      <Card className="max-w-[760px] p-5">
        <AssignmentForm onSaved={(saved) => setAdded(saved.title)} />
        {added && (
          <p role="status" className="mt-3 text-sm text-muted">
            Added “{added}”.
          </p>
        )}
      </Card>
    </>
  );
}
