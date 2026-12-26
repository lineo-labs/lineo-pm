/** One line of text where `code` and **strong** are shown as such: for titles and notes, where full Markdown is too much. */
export const InlineCode = ({ text }: { text: string }) => (
  <>
    {text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, i) =>
      part.length > 2 && part.startsWith("`") && part.endsWith("`") ? (
        <code key={i} className="rounded bg-line/[0.08] px-1 py-px font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      ) : part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      ) : (
        part
      ),
    )}
  </>
);
