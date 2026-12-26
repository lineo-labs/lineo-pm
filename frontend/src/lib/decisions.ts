/** "Choice: its why" → the two parts, when the text is written that way; otherwise all of it is the choice. */
export const splitDecision = (text: string): { choice: string; why?: string } => {
  const match = text.match(/^(.{18,170}?)(?:: |\. |; )(.+)$/s);
  if (!match) return { choice: text };
  // a bracket left open means the cut fell inside it
  const opened = (match[1].match(/\(/g) ?? []).length;
  if (opened > (match[1].match(/\)/g) ?? []).length) return { choice: text };
  // capitalize plain words only, never code (snake_case, paths, calls)
  const why = /^\p{Ll}+(?=[\s,'])/u.test(match[2]) ? match[2][0].toUpperCase() + match[2].slice(1) : match[2];
  return { choice: match[1], why };
};
