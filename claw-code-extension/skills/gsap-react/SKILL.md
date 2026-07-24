---
name: gsap-react
description: |
  Official GSAP skill for React — useGSAP hook, refs, gsap.context(), cleanup. Use when the user wants animation in React or Next.js.
triggers:
  - "gsap react"
  - "usegsap"
  - "react animation"
  - "gsap context"
  - "react motion"
license: MIT
od:
  mode: prototype
  category: animation-motion
---

# GSAP with React

Use GSAP for animations in React and Next.js projects.

## Installation

```bash
npm install gsap @gsap/react
```

## Prefer the useGSAP() Hook

When @gsap/react is available, use the useGSAP() hook instead of useEffect():

```javascript
import { useGSAP } from "@gsap/react";
import gsap from "gsap";

const containerRef = useRef(null);

useGSAP(() => {
  gsap.to(".box", { x: 100, opacity: 1 });
  gsap.from(".item", { opacity: 0, stagger: 0.1 });
}, { scope: containerRef });
```

## Key Patterns

### Scoped Animations
Always use refs and scope to avoid global selector conflicts:

```javascript
const boxRef = useRef(null);
useGSAP(() => {
  gsap.to(boxRef.current, { rotate: 360 });
}, { scope: containerRef });
```

### Cleanup
useGSAP handles cleanup automatically. With useEffect, always revert:

```javascript
useEffect(() => {
  const ctx = gsap.context(() => {
    gsap.to(".item", { opacity: 1 });
  }, containerRef);
  return () => ctx.revert();
}, []);
```

### Timeline Chaining
```javascript
useGSAP(() => {
  const tl = gsap.timeline();
  tl.to(".header", { y: -100 })
    .to(".content", { opacity: 1 }, "-=0.5")
    .to(".footer", { y: 50 }, "-=0.3");
}, { scope: containerRef });
```
