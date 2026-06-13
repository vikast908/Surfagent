import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: "#0B0F14", surface: "#111827", elevated: "#1F2937" },
        border: { subtle: "#2A3340", strong: "#3D4757" },
        // text.muted lifted #6B7280 -> #8B94A3 to clear WCAG AA (4.5:1) on the
        // dark surfaces; faint/tertiary is the old value, only for non-text decoration.
        text: { primary: "#E5E7EB", secondary: "#A8B0BD", muted: "#8B94A3", faint: "#6B7280" },
        accent: { DEFAULT: "#4F46E5", hover: "#6366F1", text: "#A5B4FC" },
        success: "#22C55E",
        error: "#EF4444",
        warning: "#F59E0B",
        info: "#38BDF8",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      borderRadius: {
        card: "12px",
        btn: "10px",
      },
    },
  },
  plugins: [],
};
export default config;
