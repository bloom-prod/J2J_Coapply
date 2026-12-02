import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // shadcn tokens (mapped to the bloom palette in globals.css)
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // semantic bloom tokens (defined in globals.css, theme-aware) — prefer
        // these over the raw palette below in new code
        surface: {
          DEFAULT: "var(--surface)",
          raised: "var(--surface-raised)",
          tint: "var(--surface-tint)",
        },
        ink: {
          strong: "var(--ink-strong)",
          muted: "var(--ink-muted)",
          subtle: "var(--ink-subtle)",
        },
        line: {
          subtle: "var(--line-subtle)",
          strong: "var(--line-strong)",
        },
        brand: {
          DEFAULT: "var(--brand)",
          strong: "var(--brand-strong)",
        },
        calm: {
          DEFAULT: "var(--calm)",
          strong: "var(--calm-strong)",
        },
        // raw bloom palette for bespoke visuals (pills, charts, forest, feed)
        bloom: {
          pink50: "#FDF0F5",
          pink100: "#F9D6E7",
          pink200: "#F2AECF",
          pink400: "#D4537E",
          pink600: "#993556",
          sage50: "#F0F5F0",
          sage100: "#D4E4D4",
          sage200: "#A8C9A8",
          sage400: "#6B9E6B",
          sage600: "#3D6B3D",
          cream: "#FDFAF7",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        feedIn: {
          from: { opacity: "0", transform: "translateY(-8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        feedIn: "feedIn 0.45s ease",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
