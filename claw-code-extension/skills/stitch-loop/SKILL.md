---
name: stitch-loop
description: |
  The design iteration loop: brief → sketch → prototype → critique → refine. Use when building UI and want structured iteration.
triggers:
  - "iterate"
  - "stitch"
  - "design loop"
  - "refine"
  - "improve design"
od:
  mode: prototype
  category: design-systems
---

# stitch-loop

The design iteration loop for structured UI development.

## The Loop

```
Brief → Sketch → Prototype → Critique → Refine → [Prototype]
              ↑__________________________________________|
```

## Phase 1: Brief

Understand what needs to be built:
- Who is the user?
- What is the goal?
- What are the constraints?
- Any reference designs?

## Phase 2: Sketch

Create low-fidelity representations:
- Wireframes on paper or Figma
- Layout structure
- Component hierarchy
- User flow

## Phase 3: Prototype

Build working HTML/CSS/JS:
- Use realistic content
- Implement interactions
- Match visual style from brief

## Phase 4: Critique

Evaluate against criteria:
- **Usability**: Can users complete tasks?
- **Aesthetics**: Does it look professional?
- **Performance**: Fast loading, smooth interactions?
- **Accessibility**: Works for all users?

## Phase 5: Refine

Based on critique:
- Fix identified issues
- Polish details
- Test responsive behavior

## When to Stop

- Brief requirements are met
- No critical issues remain
- 2-3 iterations complete
- Time-box reached

## Integration with Other Skills

Use with:
- `gsap-react` for animations
- `shadcn-ui` for components
- `poster-hero` for marketing assets
- `imagegen` for visual assets
