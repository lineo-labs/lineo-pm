import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Route } from "../App";
import { fetchBrainstorms, fetchDecisions, fetchPages } from "../lib/api";
import { splitDecision } from "../lib/decisions";
import type { Decision, TaskCard, Thread } from "../lib/types";
import { Icon } from "./ui/Icon";

interface SearchProps {
  tasks: TaskCard[];
  threads: Thread[];
  workspace?: string;
  onGo: (route: Route) => void;
  onClose: () => void;
}

interface Entry {
  group: string;
  title: string;
  more?: string;
  route: Route;
  /** Folded text to look into: the title alone, and everything. */
  head: string;
  all: string;
}

const PER_GROUP = 5;
/** Without case or accents, so that "perche" finds "perché". */
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const entry = (group: string, title: string, more: string | undefined, route: Route, extra = ""): Entry => ({
  group,
  title,
  more,
  route,
  head: fold(title),
  all: fold(`${title} ${more ?? ""} ${extra}`),
});

export const decisionRoute = (d: Decision): Route => ({ name: d.source, id: d.sourceId });

/** The whole memory from one box: lines of work, decisions, pages, tasks, discussions. */
export const Search = ({ tasks, threads, workspace, onGo, onClose }: SearchProps) => {
  const [memory, setMemory] = useState<Entry[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    // one part failing must not hide the others
    Promise.all([
      fetchDecisions(workspace).catch(() => []),
      fetchPages({ workspace }).catch(() => []),
      fetchBrainstorms({ workspace }).catch(() => []),
    ]).then(([decisions, pages, brainstorms]) => {
      if (cancelled) return;
      setMemory([
        ...decisions.map((d) => {
          const { choice, why } = splitDecision(d.text);
          return entry("Decisions", choice, why ?? d.sourceTitle, decisionRoute(d));
        }),
        ...pages.filter((p) => !p.outdated).map((p) => entry("Pages", p.title, p.what, { name: "page", id: p.id }, p.how)),
        ...brainstorms.map((b) =>
          entry("Discussions", b.title || "Untitled discussion", b.summary, { name: "brainstorm", id: b.id }, b.notes.map((n) => n.text).join(" ")),
        ),
      ]);
    });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  const entries = useMemo(() => {
    const mine = <T extends { workspace?: string }>(x: T) => !workspace || x.workspace === workspace;
    return [
      ...threads.filter(mine).map((t) => entry("Lines of work", t.title, t.missing || t.goal, { name: "thread", id: t.id }, t.summary)),
      ...memory,
      ...tasks.filter(mine).map((t) => entry("Tasks", t.title, t.summary ?? t.description, { name: "task", id: t.id }, `#${t.id}`)),
    ];
  }, [memory, tasks, threads, workspace]);

  const words = fold(query).split(/\s+/).filter(Boolean);
  const groups = useMemo(() => {
    const found = words.length
      ? entries
          .filter((e) => words.every((w) => e.all.includes(w)))
          .map((e) => ({ e, score: words.filter((w) => e.head.includes(w)).length }))
          .sort((a, b) => b.score - a.score)
          .map(({ e }) => e)
      : entries.filter((e) => e.group === "Lines of work" || e.group === "Pages");
    const by = new Map<string, Entry[]>();
    for (const e of found) {
      const group = by.get(e.group) ?? [];
      if (group.length < PER_GROUP) by.set(e.group, [...group, e]);
    }
    return [...by.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, query]);
  const flat = groups.flatMap(([, items]) => items);
  const current = Math.min(selected, Math.max(0, flat.length - 1));

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const go = (e?: Entry) => {
    if (!e) return;
    onClose();
    onGo(e.route);
  };

  let index = -1;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 md:pt-[12vh]">
      <div className="fixed inset-0 animate-fade-in bg-black/50" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search the memory"
        className="relative flex max-h-[84dvh] w-full max-w-[660px] animate-scale-in flex-col overflow-hidden rounded-2xl bg-surface shadow-pop md:max-h-[70vh]"
      >
        <div className="flex items-center gap-3 border-b border-line/10 px-5 text-fg-subtle">
          <Icon name="search" size={18} />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={flat.length ? `search-${current}` : undefined}
            aria-label="Search the memory"
            placeholder="Search tasks, decisions, pages"
            autoComplete="off"
            className="h-14 min-w-0 flex-1 text-[17px] text-fg placeholder:text-fg-subtle focus:outline-none"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setSelected(Math.min(current + 1, flat.length - 1));
              else if (e.key === "ArrowUp") setSelected(Math.max(current - 1, 0));
              else if (e.key === "Enter") go(flat[current]);
              else if (e.key === "Tab") {
                /* the list is walked with the arrows: focus stays in the box */
              } else if (e.key === "Escape") onClose();
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          />
          <button type="button" className="kbd" onClick={onClose} aria-label="Close search">
            Esc
          </button>
        </div>
        <div ref={list} id="search-results" role="listbox" aria-label="Results" className="scroll-thin overflow-y-auto p-2">
          {groups.map(([group, items]) => (
            <div key={group} role="group" aria-label={group}>
              <p className="px-3 pb-1 pt-3 text-xs text-fg-subtle">{group}</p>
              {items.map((e) => {
                const mine = ++index;
                return (
                  <button
                    key={mine}
                    id={`search-${mine}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={mine === current}
                    onMouseMove={() => mine !== current && setSelected(mine)}
                    onClick={() => go(e)}
                    className="block w-full rounded-lg px-3 py-2 text-left aria-selected:bg-line/[0.07]"
                  >
                    <span className="block truncate font-medium">{e.title}</span>
                    {e.more && <span className="block truncate text-xs text-fg-subtle">{e.more}</span>}
                  </button>
                );
              })}
            </div>
          ))}
          {flat.length === 0 && (
            <p className="px-3 py-6 text-fg-muted">{words.length ? `Nothing about “${query.trim()}”. Try fewer words.` : "Nothing recorded yet."}</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
