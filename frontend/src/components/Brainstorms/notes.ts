import type { NoteKind } from "../../lib/types";

export const NOTE_KINDS: NoteKind[] = ["idea", "decision", "question", "reference"];

export const NOTE_STYLE: Record<NoteKind, { icon: "sparkle" | "check" | "flag" | "note"; tone: string; label: string; one: string }> = {
  idea: { icon: "sparkle", tone: "text-accent-fg", label: "Ideas", one: "Idea" },
  decision: { icon: "check", tone: "text-st-done", label: "Decisions", one: "Decision" },
  question: { icon: "flag", tone: "text-st-hold", label: "Open questions", one: "Question" },
  reference: { icon: "note", tone: "text-st-progress", label: "References", one: "Reference" },
};

export const brainstormTitle = (title?: string) => title || "Untitled discussion";

export const isUrl = (text: string) => /^https?:\/\/\S+$/.test(text.trim());
