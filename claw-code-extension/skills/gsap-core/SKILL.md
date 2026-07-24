---
name: gsap-core
description: |
  Core GSAP skills for tweens and timelines. Use when user wants basic animation with GSAP - to(), from(), fromTo(), timeline().
triggers:
  - "gsap"
  - "animation"
  - "tween"
  - "timeline"
license: MIT
od:
  mode: prototype
  category: animation-motion
---

# gsap-core

Core GSAP animation patterns - tweens and timelines.

## Installation

```bash
npm install gsap
```

## Basic Tweens

```javascript
import gsap from "gsap";

// Simple animation
gsap.to(".element", { x: 100, duration: 1 });

// From state
gsap.from(".element", { opacity: 0, y: 50 });

// Custom from/to
gsap.fromTo(".element",
  { opacity: 0 },
  { opacity: 1, x: 100, duration: 1 }
);
```

## Timeline

```javascript
const tl = gsap.timeline();

// Chain animations
tl.to(".header", { y: -100, duration: 0.5 })
  .to(".content", { opacity: 1, duration: 0.5 }, "-=0.3")
  .to(".footer", { y: 50, duration: 0.3 }, "-=0.2");
```

## Common Properties

| Property | Type | Description |
|----------|------|-------------|
| x, y | number | Translate position |
| opacity | 0-1 | Fade |
| scale | number | Scale multiplier |
| rotation | degrees | Rotation |
| duration | seconds | Animation length |
| delay | seconds | Wait before start |

## Easing

Use built-in eases or custom:

```javascript
// Built-in
gsap.to(".el", { x: 100, ease: "power2.out" });

// Custom with CustomEase
import { CustomEase } from "gsap/CustomEase";
CustomEase.create("myEase", "M0,0 C0.4,0 0.2,1 1,1");
```
