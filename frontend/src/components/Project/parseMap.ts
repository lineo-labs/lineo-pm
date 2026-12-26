/** Reads the text of the project map (backend `map_service.render_map`) back into sections to click on. */

export interface MapRef {
  kind: "t" | "th" | "b" | "p";
  id: number;
}

export interface MapEntry {
  ref?: MapRef;
  text: string;
  cost?: string;
}

export interface MapSection {
  title: string;
  entries: MapEntry[];
}

const ENTRY = /^ {2}(th|t|b|p)(\d+) (.*?)(?: {2}(~[\d.]+k?))?$/;
const DECISION = /^ {2}- (.*) \((th|t|b|p)(\d+)\)$/;

const toEntry = (line: string): MapEntry => {
  const entry = line.match(ENTRY);
  if (entry) return { ref: { kind: entry[1] as MapRef["kind"], id: Number(entry[2]) }, text: entry[3], cost: entry[4] };
  const decision = line.match(DECISION);
  if (decision) return { ref: { kind: decision[2] as MapRef["kind"], id: Number(decision[3]) }, text: decision[1] };
  return { text: line.trim().replace(/^(\+\d+ more).*$/, "$1") };
};

// The first block is the project line and how to read the costs: the page shows both on its own.
export const parseMap = (text: string): MapSection[] =>
  text
    .split("\n\n")
    .slice(1)
    .map((block) => {
      const [title, ...lines] = block.split("\n");
      const name = title.toLowerCase();
      return { title: name.charAt(0).toUpperCase() + name.slice(1), entries: lines.map(toEntry) };
    });
