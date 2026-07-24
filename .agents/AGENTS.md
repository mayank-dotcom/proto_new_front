# Project Rules

## Framework & Project Scaffolding Rule
- Whenever a task or plan requires creating or initializing a React.js, Next.js, Vue, or any other framework project, ALWAYS use the official non-interactive CLI project creation command (e.g., `npx create-next-app@latest ... --yes` or `npm create vite@latest ...`).
- NEVER create framework boilerplate files (such as `package.json`, `tsconfig.json`, `index.html`, `App.tsx`, `layout.tsx`, etc.) manually one-by-one by hand.
- **Directory Conflict Rule**: If `create-next-app` or `create-vite` fails because the target directory is not empty (contains `.claw`, `.kombai`, etc.), DO NOT fall back to manual file creation. Instead, run the command specifying a subdirectory name (e.g., `npx create-next-app@latest site --typescript --tailwind --yes`) and set `cwd` to that subdirectory for all subsequent commands.
- **Preferred Framework Rule**: For all Web Apps and Landing Pages, ALWAYS PREFER **Next.js (App Router)** via `npx create-next-app@latest site --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --yes`. Next.js provides zero-config TypeScript (`@types/react`), Tailwind CSS, and React 19 without Vite/npm peer dependency mismatches.

## Dependency Resolution Rule
- If `npm install` throws `ERESOLVE unable to resolve dependency tree` (due to Vite 8 / peer dependency mismatches), immediately retry with `--legacy-peer-deps` (e.g., `npm install --legacy-peer-deps`).

## Tailwind CSS Rule
- For Next.js projects: ALWAYS pass the `--tailwind` flag during `create-next-app` initialization so Tailwind CSS is pre-configured automatically. NEVER run `npx tailwindcss init` or attempt manual PostCSS/Tailwind setup after using `--tailwind`.
- For React/Vite projects requiring Tailwind CSS v4: DO NOT run `npx tailwindcss init -p` (which fails in v4 with "could not determine executable to run"). Instead, install `@tailwindcss/postcss` and `@import "tailwindcss";` in your main CSS file, or install `tailwindcss@3` explicitly if `tailwind.config.js` is required.
