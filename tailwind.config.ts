import type { Config } from "tailwindcss";

// Colours come from CSS variables so the storefront ("storybook" theme) and the
// admin panel (original green theme) can share the same class names.
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        leaf: { 50: v("leaf-50"), 100: v("leaf-100"), 200: v("leaf-200"), 500: v("leaf-500"), 600: v("leaf-600"), 700: v("leaf-700"), 800: v("leaf-800"), 900: v("leaf-900") },
        grain: { 50: v("grain-50"), 100: v("grain-100"), 300: v("grain-300"), 500: v("grain-500"), 600: v("grain-600"), 700: v("grain-700") },
        ink: { DEFAULT: v("ink"), soft: v("ink-soft"), faint: v("ink-faint") },
        line: v("line"),
        paper: v("paper"),
        // Storybook accents (storefront only)
        candy: { 100: "#ffe3ee", 400: "#ff86b0", 500: "#f2588f" },
        mint: { 100: "#d9f7ec", 400: "#5fd6ad", 500: "#2fb88a" },
        sky: { 100: "#e4f3ff", 200: "#c9e6ff", 400: "#7cc4ff" },
        lilac: { 100: "#efe8ff", 300: "#c8b6ff" },
      },
      fontFamily: {
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
      },
      maxWidth: { site: "1200px" },
      keyframes: {
        drift: { "0%,100%": { transform: "translateX(0)" }, "50%": { transform: "translateX(18px)" } },
        bob: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-8px)" } },
        twinkle: { "0%,100%": { opacity: "1", transform: "scale(1)" }, "50%": { opacity: ".35", transform: "scale(.7)" } },
        wiggle: { "0%,100%": { transform: "rotate(0)" }, "25%": { transform: "rotate(-3deg)" }, "75%": { transform: "rotate(3deg)" } },
      },
      animation: {
        drift: "drift 9s ease-in-out infinite",
        bob: "bob 3.5s ease-in-out infinite",
        twinkle: "twinkle 2.4s ease-in-out infinite",
        wiggle: "wiggle .5s ease-in-out",
      },
    },
  },
  plugins: [],
} satisfies Config;
