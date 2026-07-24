---
name: icons
description: |
  Instructions, CDN links, and code examples for using icons (specifically Font Awesome 6, Lucide, and Heroicons) in static HTML, React, Next.js, and other modern frontend frameworks.
triggers:
  - "font awesome"
  - "icons"
  - "use icons"
  - "add icons"
  - "font-awesome"
  - "lucide icons"
  - "heroicons"
---

# icons — Icon Library Integration Guide

Use this skill when you need to add icons to any frontend user interface (HTML, React, Next.js, Vue, Tailwind, etc.). Font Awesome 6 is the recommended icon suite for general layouts, along with Lucide React for modern minimal/clean web designs.

---

## 1. Font Awesome Integration

### A. Static HTML / Vanilla CSS (Via CDN)
Add this CDN link inside the `<head>` tag of your `index.html` file:
```html
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" integrity="sha512-iecdLmaskl7CVkqkXNQ/ZH/XLlvWZOJyj7Yy7tcenmpD1ypASozpmT/E0iPtmFIB46ZmdtAc9eNBvH0H/ZpiBw==" crossorigin="anonymous" referrerpolicy="no-referrer" />
```

Usage Examples:
```html
<i class="fas fa-home"></i> <!-- Solid Home -->
<i class="far fa-user"></i> <!-- Regular User -->
<i class="fab fa-github"></i> <!-- Brand Github -->
<i class="fas fa-envelope fa-spin"></i> <!-- Spinning Envelope -->
```

### B. Next.js (App Router / Pages Router)
For Next.js apps, it is recommended to load Font Awesome via the main `layout.tsx` / `_app.tsx` file using the CDN link or npm package.

**Method 1: Via Next.js `<head>` Link (Easiest & Non-blocking)**
In `src/app/layout.tsx` or `src/app/layout.js`:
```javascript
import Head from 'next/head';

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link 
          rel="stylesheet" 
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" 
          crossOrigin="anonymous" 
          referrerPolicy="no-referrer" 
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
```

**Method 2: React Component Imports (Via npm)**
```powershell
npm install @fortawesome/fontawesome-svg-core @fortawesome/free-solid-svg-icons @fortawesome/react-fontawesome
```
Usage in React/Next.js:
```javascript
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCoffee, faUser } from '@fortawesome/free-solid-svg-icons';

export default function Home() {
  return (
    <div>
      <FontAwesomeIcon icon={faCoffee} />
      <FontAwesomeIcon icon={faUser} />
    </div>
  );
}
```

---

## 2. Lucide Icons (Minimal & Vector Style)
For clean, ultra-responsive designs, Lucide is highly recommended.

### A. React / Next.js
Install the package:
```powershell
npm install lucide-react
```
Import and use components directly:
```javascript
import { Home, User, ShoppingCart, Settings } from 'lucide-react';

export default function Dashboard() {
  return (
    <div className="flex gap-4">
      <Home className="w-6 h-6 text-blue-500" />
      <User className="w-6 h-6 text-gray-500" />
      <ShoppingCart className="w-6 h-6 text-green-500" />
      <Settings className="w-6 h-6 animate-spin" />
    </div>
  );
}
```

### B. Static HTML (Via CDN Script)
Add this script to the bottom of the body tag:
```html
<script src="https://unpkg.com/lucide@latest"></script>
<script>
  lucide.createIcons();
</script>
```
In your HTML:
```html
<i data-lucide="home"></i>
<i data-lucide="user"></i>
```

---

## 3. Custom Styling (Sizing and Coloring)
Since icon libraries render as vector fonts or SVG paths, style them exactly like text or layout blocks using CSS or Tailwind:

```html
<!-- Tailwind CSS Sizing & Colors -->
<i class="fas fa-heart text-red-500 text-2xl hover:scale-110 transition-transform"></i>

<!-- Vanilla CSS Sizing & Colors -->
<style>
  .custom-icon {
    font-size: 24px;
    color: #8b5cf6;
    transition: color 0.3s ease;
  }
  .custom-icon:hover {
    color: #d946ef;
  }
</style>
<i class="fas fa-cog custom-icon"></i>
```
