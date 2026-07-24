---
name: design-md
description: |
  Create and manage DESIGN.md files. Useful for capturing design direction, tokens, and visual rules in a single source of truth.
triggers:
  - "design.md"
  - "design doc"
  - "design tokens"
  - "visual rules"
od:
  mode: design-system
  category: design-systems
---

# design-md

Create and manage DESIGN.md files. Useful for capturing design direction, tokens, and visual rules in a single source of truth.

## When to Use

- Start a new project and want to document design decisions
- Capture brand guidelines, color tokens, typography
- Define component API conventions
- Record what makes the design "on brand"

## Template

```markdown
# Design System

## Brand Voice
- Tone: [professional/friendly/minimal]
- Language: [English/Hindi/mixed]

## Colors
| Token | Hex | Usage |
|-------|-----|-------|
| primary | #000000 | Main actions |
| secondary | #666666 | Supporting |

## Typography
- Headings: [font, size, weight]
- Body: [font, size, weight]

## Components
- Button states: default, hover, active, disabled
- Input patterns: validation states
```

## Usage

Create `DESIGN.md` in the project root when starting design work.
Update it as design decisions are made during implementation.
