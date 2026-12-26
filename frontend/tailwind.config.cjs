const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: token("canvas"),
        surface: { DEFAULT: token("surface"), 2: token("surface-2"), 3: token("surface-3") },
        line: token("line"),
        fg: { DEFAULT: token("fg"), muted: token("fg-muted"), subtle: token("fg-subtle"), faint: token("fg-faint") },
        accent: { DEFAULT: token("accent"), strong: token("accent-strong"), soft: token("accent-soft"), fg: token("accent-fg") },
        st: {
          todo: token("st-todo"),
          progress: token("st-progress"),
          blocked: token("st-blocked"),
          done: token("st-done"),
          danger: token("st-danger"),
          hold: token("st-hold"),
        },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      fontSize: {
        "2xs": ["12px", { lineHeight: "16px" }],
        xs: ["13px", { lineHeight: "19px" }],
        sm: ["14px", { lineHeight: "21px" }],
        base: ["15px", { lineHeight: "24px" }],
      },
      boxShadow: {
        card: "0 0 0 1px rgb(var(--line) / 0.06), 0 1px 2px rgb(var(--shadow) / 0.08)",
        pop: "0 0 0 1px rgb(var(--line) / 0.08), 0 12px 32px -8px rgb(var(--shadow) / 0.35), 0 4px 12px -4px rgb(var(--shadow) / 0.2)",
        glow: "0 0 0 1px rgb(var(--st-hold) / 0.35), 0 0 32px -8px rgb(var(--st-hold) / 0.45)",
      },
      keyframes: {
        "fade-in": { from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } },
        "scale-in": { from: { opacity: 0, transform: "scale(0.97)" }, to: { opacity: 1, transform: "none" } },
        flash: { from: { backgroundColor: "rgb(var(--accent) / 0.14)" }, to: { backgroundColor: "transparent" } },
        breathe: { "0%,100%": { opacity: 1 }, "50%": { opacity: 0.35 } },
        shimmer: { from: { backgroundPosition: "200% 0" }, to: { backgroundPosition: "-200% 0" } },
      },
      animation: {
        "fade-in": "fade-in 220ms cubic-bezier(.2,.8,.2,1)",
        "scale-in": "scale-in 160ms cubic-bezier(.2,.8,.2,1)",
        flash: "flash 2.4s ease-out",
        breathe: "breathe 1.8s ease-in-out infinite",
        shimmer: "shimmer 1.6s linear infinite",
      },
    },
  },
  plugins: [],
};
