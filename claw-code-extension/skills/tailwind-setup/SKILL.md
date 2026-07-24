---
name: tailwind-setup
description: |
  Tailwind CSS installation, configuration, and troubleshooting. Resolves common errors
  like "could not determine executable to run" when running npx tailwindcss.
triggers:
  - "tailwind error"
  - "tailwindcss init"
  - "tailwind setup"
  - "could not determine executable to run"
  - "tailwind config"
  - "postcss"
od:
  mode: utility
  category: scaffolding
---

# tailwind-setup

Tailwind CSS setup & troubleshooting for common CLI errors.

> [!IMPORTANT]
> **When to Skip Manual Setup:**
> - **Next.js**: If the project was initialized using `npx create-next-app` with the `--tailwind` flag, Tailwind CSS is already configured. **Do not run** manual install or `init` commands.
> - **Expo / React Native**: If the project is an Expo app, Tailwind (typically using NativeWind) has a framework-specific integration. **Do not run** standard Tailwind CSS installation or `npx tailwindcss init` commands. Follow the official NativeWind / Expo setup guides instead.

## 🔴 "could not determine executable to run"

This error occurs when you attempt to run `npx tailwindcss init -p` on a project that has Tailwind v4 installed.
- **Why it happens**: Tailwind CSS v4 is now installed by default (via `npm install -D tailwindcss`). In v4, the `init` command is **removed**, and the `tailwindcss` package itself no longer exposes a CLI executable. Instead, the CLI has been split into `@tailwindcss/cli`.
- **How to fix it**: Choose between installing Tailwind v3 (Legacy) or using the new v4 CSS-first configuration.


### Fix — Tailwind v3 (Legacy)

If your project requires `tailwind.config.js` or uses Tailwind v3 features, you must install version 3 explicitly.

```bash
# 1. Install Tailwind CSS v3 explicitly
npm install -D tailwindcss@3 postcss autoprefixer

# 2. Initialize the configuration files (tailwind.config.js and postcss.config.js)
npx tailwindcss init -p
```

*Note: If `npx tailwindcss init` still fails on Windows, use the direct binary path:*
```bash
.\node_modules\.bin\tailwindcss init -p
```

This will successfully create `tailwind.config.js` + `postcss.config.js`.

### Fix — Tailwind v4 (Modern, Recommended)

Tailwind v4 is configuration-free and CSS-first. **Do not run `npx tailwindcss init`**.

#### Option A: PostCSS integration (Vite, Next.js, etc.)
```bash
# 1. Install Tailwind CSS v4 and the official PostCSS plugin
npm install -D tailwindcss @tailwindcss/postcss postcss
```

Create `postcss.config.js` in your project root:
```js
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
}
```

Add this to your main CSS file (e.g., `src/index.css`):
```css
@import "tailwindcss";
```

All custom configurations go directly in your CSS file using the `@theme` directive, not in a `tailwind.config.js` file:
```css
@import "tailwindcss";

@theme {
  --color-primary: #3b82f6;
  --font-heading: "Inter", sans-serif;
}
```

#### Option B: Standalone CLI
If you are not using a bundler/PostCSS and just want the CLI, install `@tailwindcss/cli`:
```bash
# 1. Install Tailwind CSS and the CLI package
npm install -D tailwindcss @tailwindcss/cli
```

Use `npx @tailwindcss/cli` to build your CSS:
```bash
npx @tailwindcss/cli -i ./src/input.css -o ./src/output.css --watch
```

## ✅ Verify installation

```bash
# Check the installed version of tailwindcss in your project
npm list tailwindcss

# Check available CLI for v3
npx tailwindcss --help

# Check available CLI for v4
npx @tailwindcss/cli --help
```

## 📁 Recommended postcss.config.js (v3)

```js
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}
```

## 📁 Recommended tailwind.config.js (v3)

```js
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
    "./index.html",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}
```

## 🪟 Windows-specific tips

- If `npx` fails to resolve the path on Windows, use the direct binary: `.\node_modules\.bin\tailwindcss` (v3) or `.\node_modules\.bin\tailwindcss-cli` (v4)
- If `npm install -D tailwindcss` shows "up to date" but you cannot run the package, clear the npm cache: `npm cache clean --force` and then run the install command again
- Always ensure you run these commands from the project root directory containing your `package.json` file.

