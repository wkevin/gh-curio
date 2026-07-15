import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // CSS variables are HSL triples (`H S% L%`) — must be wrapped in
        // `hsl()` to be valid CSS color values. Without the wrap, browsers
        // silently reject `background-color: var(--background)` (the raw
        // `0 0% 100%` is not a valid color), so utilities like `bg-background`
        // become no-ops — this is what broke the dark-mode toggle visually.
        //
        // `<alpha-value>` is Tailwind's placeholder so future `bg-background/50`
        // opacity modifiers work without a config change.
        shape: 'hsl(var(--tag-shape) / <alpha-value>)',
        modality: 'hsl(var(--tag-modality) / <alpha-value>)',
        task: 'hsl(var(--tag-task) / <alpha-value>)',
        'domain-app': 'hsl(var(--tag-domain-app) / <alpha-value>)',
        border: 'hsl(var(--border) / <alpha-value>)',
        background: 'hsl(var(--background) / <alpha-value>)',
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        card: 'hsl(var(--card) / <alpha-value>)',
        'card-foreground': 'hsl(var(--card-foreground) / <alpha-value>)',
        muted: 'hsl(var(--muted) / <alpha-value>)',
        'muted-foreground': 'hsl(var(--muted-foreground) / <alpha-value>)',
        accent: 'hsl(var(--accent) / <alpha-value>)',
        'accent-foreground': 'hsl(var(--accent-foreground) / <alpha-value>)',
        popover: 'hsl(var(--popover) / <alpha-value>)',
        'popover-foreground': 'hsl(var(--popover-foreground) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        lg: '0.75rem',
        md: '0.5rem',
        sm: '0.375rem',
      },
    },
  },
  plugins: [],
};

export default config;
