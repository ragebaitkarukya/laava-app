/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "#F2F2F1",
        "paper-pure": "#FFFFFF",
        ink: {
          DEFAULT: "#1D1D1D",
          light: "#2B2B2B",
          muted: "rgba(29, 29, 29, 0.60)",
          faint: "rgba(29, 29, 29, 0.12)",
          ghost: "rgba(29, 29, 29, 0.06)",
        },
        flame: {
          500: "#F97316",
          600: "#EA580C",
          700: "#C2410C",
        },
      },
      fontFamily: {
        sans: ['Cabinet Grotesk', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        body: ['Cabinet Grotesk', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        display: ['Clash Display', 'Cabinet Grotesk', 'sans-serif'],
        mono: ['SF Mono', 'ui-monospace', 'Menlo', 'monospace'],
      },
      boxShadow: {
        tactile: '0 1px 2px rgba(29,29,29,0.06), 0 3px 6px rgba(29,29,29,0.04)',
        paper: '0 2px 8px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.06)',
        lift: '0 12px 24px -6px rgba(29,29,29,0.08), 0 4px 8px -2px rgba(29,29,29,0.04)',
      },
    },
  },
  plugins: [],
}
