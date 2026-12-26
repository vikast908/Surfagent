import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Tokens resolve to CSS vars (RGB channels) defined in globals.css so a
        // single [data-theme] swap retints the whole app; <alpha-value> keeps
        // every /opacity utility (bg-accent/10, text-error/80, …) working.
        bg: {
          DEFAULT: "rgb(var(--bg) / <alpha-value>)",
          surface: "rgb(var(--bg-surface) / <alpha-value>)",
          elevated: "rgb(var(--bg-elevated) / <alpha-value>)",
        },
        border: {
          subtle: "rgb(var(--border-subtle) / <alpha-value>)",
          strong: "rgb(var(--border-strong) / <alpha-value>)",
        },
        text: {
          primary: "rgb(var(--text-primary) / <alpha-value>)",
          secondary: "rgb(var(--text-secondary) / <alpha-value>)",
          muted: "rgb(var(--text-muted) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "rgb(var(--accent) / <alpha-value>)",
          hover: "rgb(var(--accent-hover) / <alpha-value>)",
          text: "rgb(var(--accent-text) / <alpha-value>)",
        },
        success: "rgb(var(--success) / <alpha-value>)",
        error: "rgb(var(--error) / <alpha-value>)",
        warning: "rgb(var(--warning) / <alpha-value>)",
        danger: {
          DEFAULT: "rgb(var(--danger) / <alpha-value>)",
          hover: "rgb(var(--danger-hover) / <alpha-value>)",
        },
        "on-accent": "rgb(var(--on-accent) / <alpha-value>)",
        scrim: "rgb(var(--scrim) / 0.6)",
      },
      fontFamily: {
        sans: ["Inter Variable", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono Variable", "monospace"],
      },
      borderRadius: {
        card: "12px",
        btn: "8px",
      },
      boxShadow: { overlay: "var(--shadow-overlay)" },
      zIndex: { dialog: "60", toast: "70" },
      width: { chat: "var(--chat-width)" },
      // Controls are at least 32px, and 44px where touch is the main input.
      minHeight: { control: "2rem", touch: "2.75rem" },
      minWidth: { control: "2rem", address: "10rem" },
      maxWidth: { tab: "12rem" },
      // Scrolling regions stay small enough to keep the composer on screen.
      maxHeight: { panel: "40dvh", composer: "30dvh", palette: "50dvh" },
    },
  },
  plugins: [],
};
export default config;
