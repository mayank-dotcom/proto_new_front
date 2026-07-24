---
name: poster-hero
zh_name: "Marketing Poster"
en_name: "Marketing Poster"
emoji: "🎨"
description: "Vertical poster or social share image with strong visual impact."
category: poster
scenario: marketing
aspect_hint: "1080×1920 竖版"
tags: ["poster", "social", "marketing", "share"]
od:
  mode: prototype
  surface: web
  platform: desktop
  scenario: marketing
---

# Marketing Poster

Create vertical posters and social share images with strong visual impact.

## Specs

- **Size**: 1080×1920 (9:16 ratio)
- **Container**: `w-[1080px] h-[1920px] mx-auto`

## Layout Structure

```
┌─────────────────────┐
│     (30% top space) │
│   emoji/geometric   │
├─────────────────────┤
│                     │
│   MAIN HEADLINE     │
│   (text-8xl bold)   │
│                     │
│   Subtitle text     │
├─────────────────────┤
│  Info cards (3-5)   │
│  icon + short text  │
├─────────────────────┤
│  Brand / QR code    │
└─────────────────────┘
```

## Visual Style

- Bold gradients: `from-violet-500 via-fuchsia-500 to-indigo-500`
- White text with one accent highlight color
- SVG decorative elements: circles, triangles, waves, noise texture
- Real content, no placeholders

## Code Template

```html
<div class="w-[1080px] h-[1920px] bg-gradient-to-br from-violet-500 via-fuchsia-500 to-indigo-500 text-white">
  <!-- Top decorative -->
  <div class="pt-32 flex justify-center">
    <span class="text-9xl">🚀</span>
  </div>

  <!-- Main headline -->
  <div class="mt-16 text-center">
    <h1 class="text-8xl font-black leading-tight">HEADLINE</h1>
    <p class="mt-4 text-4xl opacity-90">Subtitle goes here</p>
  </div>

  <!-- Info cards -->
  <div class="mt-24 px-16 space-y-6">
    <!-- card items -->
  </div>

  <!-- Footer -->
  <div class="absolute bottom-8 right-8">
    <!-- QR code placeholder -->
  </div>
</div>
```
