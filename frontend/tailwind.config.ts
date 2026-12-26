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
        // Set by .strap[data-tone] in globals.css.
        "on-strap": "rgb(var(--on-strap) / <alpha-value>)",
        "field-you": "rgb(var(--field-you) / <alpha-value>)",
        "field-needs": "rgb(var(--field-needs) / <alpha-value>)",
        "on-needs": "rgb(var(--on-needs) / <alpha-value>)",
        "field-done": "rgb(var(--field-done) / <alpha-value>)",
        screen: "rgb(var(--screen) / <alpha-value>)",
        "on-screen": "rgb(var(--on-screen) / <alpha-value>)",
        "on-done": "rgb(var(--on-done) / <alpha-value>)",
        scrim: "rgb(var(--scrim) / 0.6)",
      },
      fontFamily: {
        sans: ["Archivo Variable", "system-ui", "sans-serif"],
      },
      // Nothing is smaller than 13px.
      fontSize: {
        xs: ["0.8125rem", { lineHeight: "1.1875rem" }],
        sm: ["0.9375rem", { lineHeight: "1.4375rem" }],
        lg: ["1.125rem", { lineHeight: "1.5rem" }],
        xl: ["1.375rem", { lineHeight: "1.75rem" }],
        "2xl": ["1.75rem", { lineHeight: "2.125rem", letterSpacing: "-0.015em" }],
      },
      borderRadius: {
        card: "14px",
        btn: "10px",
      },
      boxShadow: { overlay: "var(--shadow-overlay)" },
      zIndex: { dialog: "60", toast: "70" },
      // Controls are 40px, and 44px where touch is the main input.
      minHeight: { control: "2.5rem", touch: "2.75rem", strap: "4.5rem" },
      width: { chat: "var(--chat-width)" },
      minWidth: { control: "2.5rem", address: "10rem" },
      maxWidth: { tab: "12rem" },
      // The live page gives way so the strap and some steps always fit under it.
      gridTemplateRows: {
        phone: "auto minmax(0, 1fr) auto auto",
        desk: "fit-content(calc(100dvh - 13rem)) auto minmax(0, 1fr)",
      },
      gridTemplateColumns: { desk: "var(--chat-width) 0.5rem minmax(0, 1fr)" },
      transitionTimingFunction: { settle: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      // Scrolling regions stay small enough to keep the composer on screen.
      // The approval sheet stays below the live page, unless that leaves it less than half the screen.
      maxHeight: { sheet: "max(100%, 50dvh)", panel: "40dvh", composer: "30dvh", palette: "50dvh" },
    },
  },
  plugins: [],
};
export default config;
