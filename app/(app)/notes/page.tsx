"use client";

import { useApp } from "@/components/app/app-context";
import { NotesTab } from "@/components/notes-tab";

export default function NotesPage() {
  const { bloom } = useApp();
  return (
    <NotesTab
      value={bloom.notes}
      onChange={bloom.setNotes}
      saveState={bloom.notesSaveState}
      loaded={bloom.notesLoaded}
    />
  );
}
