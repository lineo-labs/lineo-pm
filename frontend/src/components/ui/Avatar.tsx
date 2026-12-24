import type { Agent } from "../../lib/types";

const hue = (seed: string) => {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
};

const initials = (name: string) =>
  name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

interface AvatarProps {
  agent?: Pick<Agent, "key" | "name"> | null;
  human?: boolean;
  size?: number;
  live?: boolean;
}

/** Deterministic-color avatar for an agent (or the human). */
export const Avatar = ({ agent, human = false, size = 22, live }: AvatarProps) => {
  const h = human ? 40 : hue(agent?.key ?? agent?.name ?? "?");
  const label = human ? "You" : agent?.name ?? "?";
  return (
    <span className="relative inline-flex shrink-0" title={label}>
      <span
        className="inline-flex items-center justify-center rounded-full font-semibold tracking-tight"
        style={{
          width: size,
          height: size,
          fontSize: Math.max(9, size * 0.4),
          color: `hsl(${h} 90% 82%)`,
          background: `linear-gradient(140deg, hsl(${h} 55% 32%), hsl(${(h + 40) % 360} 50% 22%))`,
          boxShadow: `inset 0 0 0 1px hsl(${h} 60% 60% / 0.25)`,
        }}
      >
        {human ? "◆" : initials(label)}
      </span>
      {live !== undefined && (
        <span
          className={`absolute -bottom-px -right-px h-2 w-2 rounded-full ring-2 ring-surface ${
            live ? "bg-st-done" : "bg-fg-faint"
          }`}
        />
      )}
    </span>
  );
};
