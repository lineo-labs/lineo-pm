import { useCallback, useEffect, useState } from "react";

import { fetchThread } from "../../lib/api";
import type { TaskCard, Thread, ThreadNote } from "../../lib/types";

/** Something only the human can move on. */
export type Waiting =
  | { kind: "blocked"; key: string; task: TaskCard; activity: { id: number; title: string } }
  | { kind: "paused"; key: string; task: TaskCard }
  | { kind: "question"; key: string; note: ThreadNote; thread: Thread };

/** The open questions of the threads that have some; reloaded when their number changes. */
const useQuestions = (threads: Thread[]) => {
  const [questions, setQuestions] = useState<{ note: ThreadNote; thread: Thread }[]>([]);
  const asking = threads.filter((t) => t.openQuestions > 0 && t.status !== "dropped");
  const signature = asking.map((t) => `${t.id}:${t.openQuestions}:${t.updatedAt.getTime()}`).join();
  const load = useCallback(async () => {
    const details = await Promise.all(asking.map((t) => fetchThread(t.id).catch(() => null)));
    return details.flatMap((d) => (d ? d.notes.filter((n) => n.kind === "question" && !n.resolved).map((note) => ({ note, thread: d })) : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  useEffect(() => {
    let cancelled = false;
    load().then((found) => !cancelled && setQuestions(found));
    return () => {
      cancelled = true;
    };
  }, [load]);
  return questions;
};

/** What waits for the human in a scope: blocked work first, then paused tasks, then questions. */
export const useWaiting = (tasks: TaskCard[], threads: Thread[], workspace?: string): Waiting[] => {
  const inScope = <T extends { workspace?: string }>(x: T) => !workspace || x.workspace === workspace;
  const questions = useQuestions(threads.filter(inScope));
  const mine = tasks.filter(inScope);
  return [
    ...mine.flatMap((task): Waiting[] =>
      task.status === "in_progress" && task.blockedActivity ? [{ kind: "blocked", key: `b${task.id}`, task, activity: task.blockedActivity }] : [],
    ),
    ...mine.filter((t) => t.status === "paused").map((task): Waiting => ({ kind: "paused", key: `p${task.id}`, task })),
    ...questions.map(({ note, thread }): Waiting => ({ kind: "question", key: `q${note.id}`, note, thread })),
  ];
};

/** Blocked, and nobody is on another of its activities. */
export const isStuck = (task: TaskCard) => !!task.blockedActivity && !task.currentActivity;
