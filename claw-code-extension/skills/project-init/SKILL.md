---
name: project-init
description: |
  Exact project scaffolding commands for 20+ web, app, and backend frameworks.
  Use this whenever the user asks to create/initialize/scaffold a new project.
  Always run the EXACT command listed here — never improvise or modify flags.
  All commands are Windows PowerShell compatible and non-interactive (no prompts).
triggers:
  - "create project"
  - "init project"
  - "new project"
  - "scaffold"
  - "project setup"
  - "next js project"
  - "nextjs project"
  - "react project"
  - "vue project"
  - "svelte project"
  - "nuxt project"
  - "expo project"
  - "react native"
  - "tauri project"
  - "electron project"
  - "express project"
  - "nestjs project"
  - "remix project"
  - "astro project"
  - "angular project"
  - "vite project"
  - "django project"
  - "flask project"
  - "fastapi project"
  - "hono project"
  - "t3 stack"
  - "qwik project"
  - "solidjs project"
od:
  mode: utility
  category: scaffolding
---

# project-init — Framework Scaffolding Commands

## CRITICAL RULES (Follow Always)
- ALWAYS use the EXACT command listed below for the requested framework
- **STRICT MANDATE**: Whenever a plan calls for React.js, Next.js, or any framework setup, ALWAYS execute the project creation scaffolding command below. NEVER manually create individual files (package.json, tsconfig.json, App.tsx, etc.) one-by-one by hand.
- NEVER run interactive CLI commands that prompt for user input — use the non-interactive flags shown
- Run commands in the CURRENT directory using ./ as the project path (unless user specifies a name)
- After scaffolding: ALWAYS run the rudra-assets copy step (see Post-Init Setup below)
- After scaffolding: run `npm install` if not auto-installed, then `npm run dev`
- All commands below are tested and Windows PowerShell compatible
- **RUDRA-ASSETS RULE**: After EVERY project creation, copy all files from the workspace-root `rudra-assets/` folder into the project's `public/rudra-assets/` folder. This is MANDATORY — never skip it.

---

## 1. Next.js (App Router) — Full-stack React

> [!IMPORTANT]
> **CRITICAL SCAFFOLDING RULE**: If the current directory has files (like `.claw`, `rudra-assets/`, etc.), running `npx create-next-app@latest ./` will fail because the folder is not empty. You MUST create the project in a subdirectory (e.g. `coretan-app` or `site`) by running the command below, and then change the current working directory (`cwd`) for all subsequent commands (like `npm install`, `npm run dev`) to that subdirectory.

```powershell
# In a subdirectory (RECOMMENDED if workspace has files / is not empty)
npx create-next-app@latest coretan-app --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --yes

# In current directory (ONLY if it is completely empty)
npx create-next-app@latest ./ --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --yes
```

Dev: `npm run dev` → http://localhost:3000

---

## 2. Next.js (Pages Router)

```powershell
# In a subdirectory (RECOMMENDED)
npx create-next-app@latest coretan-app --typescript --tailwind --eslint --src-dir --import-alias "@/*" --yes

# In current directory
npx create-next-app@latest ./ --typescript --tailwind --eslint --src-dir --import-alias "@/*" --yes
```

---

## 3. React + Vite — Lightweight SPA

```powershell
# TypeScript (recommended)
npm create vite@latest ./ -- --template react-ts

# JavaScript
npm create vite@latest ./ -- --template react
```

Dev: `npm run dev` → http://localhost:5173

---

## 4. Vue 3 + Vite

```powershell
# Simple, non-interactive (RECOMMENDED)
npm create vite@latest ./ -- --template vue-ts

# Full-featured (may show prompts)
npm create vue@latest my-app
```

Dev: `npm run dev` → http://localhost:5173

---

## 5. Nuxt 3 — Full-stack Vue

```powershell
npx nuxi@latest init . --packageManager npm --gitInit false --no-install
npm install
```

Dev: `npm run dev` → http://localhost:3000

---

## 6. SvelteKit

```powershell
npx sv create ./ --template minimal --types ts --no-add-ons
```

Dev: `npm run dev` → http://localhost:5173

---

## 7. Angular

```powershell
npx @angular/cli@latest new my-app --routing --style=scss --skip-git --skip-install
cd my-app
npm install
```

Dev: `npm start` → http://localhost:4200

---

## 8. Remix — Full-stack React

```powershell
npx create-remix@latest ./ --yes
```

Dev: `npm run dev` → http://localhost:3000

---

## 9. Astro — Content / SSG

```powershell
npm create astro@latest ./ -- --template basics --install --no-git
```

Dev: `npm run dev` → http://localhost:4321

---

## 10. SolidJS

```powershell
npm create solid@latest ./ -- --template ts
```

Dev: `npm run dev` → http://localhost:3000

---

## 11. Qwik

```powershell
npm create qwik@latest ./ -- empty
```

Dev: `npm start` → http://localhost:5173

---

## 12. Expo / React Native — Mobile

```powershell
# Blank TypeScript
npx create-expo-app@latest ./ --template blank-typescript

# With navigation tabs
npx create-expo-app@latest my-app --template tabs
```

Run: `npx expo start`

---

## 13. Tauri — Desktop App (Rust + Web)

```powershell
npm create tauri-app@latest ./ -- --template react-ts --manager npm --yes
```

Dev: `npm run tauri dev`

---

## 14. Electron + Vite — Desktop App

```powershell
npm create electron-vite@latest ./ -- --template react-ts
```

Run: `npm start`

---

## 15. Express.js — Node Backend API

```powershell
# Quick JavaScript setup
npm init -y
npm install express cors dotenv
New-Item index.js

# TypeScript setup
npm init -y
npm install express cors dotenv
npm install -D typescript @types/node @types/express ts-node nodemon
npx tsc --init
```

Run: `node index.js` or `npx ts-node src/index.ts`

---

## 16. NestJS — Enterprise Node Backend

```powershell
npx @nestjs/cli@latest new . --package-manager npm --skip-git --strict
```

Dev: `npm run start:dev` → http://localhost:3000

---

## 17. Fastify — Fast Node Backend

```powershell
npm init fastify@latest ./ -- --integrate
npm install
```

Dev: `npm run dev` → http://localhost:3000

---

## 18. Hono — Edge / Cloudflare / Bun API

```powershell
# Node.js
npm create hono@latest ./ -- --template nodejs

# Cloudflare Workers
npm create hono@latest ./ -- --template cloudflare-workers

# Bun
npm create hono@latest ./ -- --template bun
```

---

## 19. T3 Stack — Next.js + tRPC + Prisma + Tailwind

```powershell
npx create-t3-app@latest ./ --CI --nextAuth --prisma --tailwind --trpc --appRouter
```

Dev: `npm run dev` → http://localhost:3000

---

## 20. FastAPI — Python Backend

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install fastapi uvicorn[standard] python-dotenv
New-Item main.py
```

Run: `uvicorn main:app --reload` → http://localhost:8000

---

## 21. Django — Python Full-stack

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install django djangorestframework python-dotenv
django-admin startproject myproject .
python manage.py migrate
```

Run: `python manage.py runserver` → http://localhost:8000

---

## 22. Flask — Lightweight Python API

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install flask flask-cors python-dotenv
New-Item app.py
```

Run: `flask run` → http://localhost:5000

---

## Post-Init Setup (Run These Steps After EVERY Project Creation)

### Step 1 — Install Dependencies
```powershell
npm install
```

### Step 2 — Copy rudra-assets → public/ (MANDATORY)

After project is created, ALWAYS run this to copy workspace assets into the new project's public folder.
This makes all images/videos from the canvas design available at `/rudra-assets/` in the app.

```powershell
# Check if rudra-assets exists in workspace root, then copy to project public folder
$src = Join-Path (Get-Location) "rudra-assets"
$dest = Join-Path (Get-Location) "public" "rudra-assets"

if (Test-Path $src) {
    # Create public/rudra-assets/ if it doesn't exist
    if (-not (Test-Path $dest)) {
        New-Item -ItemType Directory -Path $dest -Force | Out-Null
    }
    # Copy all files recursively
    Copy-Item -Path "$src\*" -Destination $dest -Recurse -Force
    Write-Host "[claw] Copied rudra-assets to public/rudra-assets/ successfully" -ForegroundColor Green
} else {
    Write-Host "[claw] No rudra-assets folder found — skipping copy" -ForegroundColor Yellow
}
```

**Important path notes by framework:**
- **Next.js / Remix / Astro / SvelteKit / NestJS**: `public/rudra-assets/` → served at `/rudra-assets/filename`
- **Vite (React/Vue/Solid/Qwik)**: `public/rudra-assets/` → served at `/rudra-assets/filename`
- **Nuxt 3**: `public/rudra-assets/` → served at `/rudra-assets/filename`
- **Angular**: `src/assets/rudra-assets/` (use `src/assets/` as public root)
- **Expo / React Native**: assets go in `assets/rudra-assets/` (require with `require('./assets/rudra-assets/file.png')`)

For Angular projects specifically:
```powershell
$src = Join-Path (Get-Location) "rudra-assets"
$dest = Join-Path (Get-Location) "src" "assets" "rudra-assets"
if (Test-Path $src) {
    if (-not (Test-Path $dest)) { New-Item -ItemType Directory -Path $dest -Force | Out-Null }
    Copy-Item -Path "$src\*" -Destination $dest -Recurse -Force
    Write-Host "[claw] Copied rudra-assets to src/assets/rudra-assets/" -ForegroundColor Green
}
```

### Step 3 — Create .env File
```powershell
New-Item .env.local -Force
```

### Step 4 — Start Dev Server
```powershell
npm run dev
```

---

## Framework Selection Guide

| Need | Framework |
|------|-----------|
| Full-stack React web app | Next.js (App Router) |
| Simple React SPA | React + Vite |
| Vue.js project | Vue 3 + Vite or Nuxt 3 |
| Content / Blog / SSG | Astro |
| Svelte project | SvelteKit |
| Angular project | Angular CLI |
| Mobile app (cross-platform) | Expo (React Native) |
| Desktop app (web tech) | Tauri or Electron |
| Node REST API (simple) | Express.js |
| Node REST API (enterprise) | NestJS |
| Ultra-fast Node API | Fastify |
| Edge / serverless API | Hono |
| Full-stack with auth+DB | T3 Stack |
| Python API (modern) | FastAPI |
| Python web (full-stack) | Django |
| Python API (lightweight) | Flask |
