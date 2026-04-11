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
        border: { subtle: "#1F2937", strong: "#374151" },
        text: { primary: "#E5E7EB", secondary: "#9CA3AF", muted: "#6B7280" },
        accent: { DEFAULT: "#4F46E5", hover: "#6366F1" },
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
