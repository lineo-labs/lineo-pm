import { Suspense, lazy } from "react";

const Plain = ({ text }: { text: string }) => <div className="whitespace-pre-wrap break-words">{text}</div>;

// the renderer is only fetched where there is something to render; without it the text is still readable
const Body = lazy(() => import("./MarkdownBody").catch(() => ({ default: Plain })));

/** Text written by agents (Markdown, with tables and task lists). */
export const Markdown = ({ text }: { text: string }) => (
  <Suspense fallback={<Plain text={text} />}>
    <Body text={text} />
  </Suspense>
);
