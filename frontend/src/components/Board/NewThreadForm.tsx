import { useState } from "react";

/** Title and goal of a new line of work. */
export const NewThreadForm = ({ onCreate }: { onCreate: (title: string, goal: string) => void }) => {
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onCreate(title.trim(), goal.trim());
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        Title
        <input autoFocus className="field" placeholder="Lineo as a memory" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        Goal — what does “finished” mean?
        <textarea
          className="field min-h-[72px]"
          placeholder="A new agent finds the why behind any past work"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={!title.trim()}>
          Create thread
        </button>
      </div>
    </form>
  );
};
