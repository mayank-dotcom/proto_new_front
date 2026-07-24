# skills

This directory holds **functional skills** — specialized capabilities the agent can invoke during design and development tasks.

## Skill Structure

Each skill is a folder containing a `SKILL.md` file with:
- Frontmatter: name, description, triggers, category
- Body: Detailed usage instructions, code examples, best practices

## Using Skills

Use the `skill` tool to interact with skills:

```javascript
// List all available skills
skill(action="list")

// Load a specific skill's full documentation
skill(action="load", skill_name="shadcn-ui")
```

## Available Skills

| Skill | Category | Description |
|-------|----------|-------------|
| shadcn-ui | design-systems | Build accessible UI components |
| design-md | design-systems | Create DESIGN.md documentation |
| gsap-react | animation-motion | GSAP animations in React |
| gsap-core | animation-motion | Core GSAP tweens/timelines |
| poster-hero | prototype | Marketing posters & social images |
| imagegen | image-generation | AI image generation |
| pptx | slides | PowerPoint generation |
| pdf | documents | PDF document generation |
| stitch-loop | design-systems | Design iteration loop |
| taste-skill | design-systems | Design critique & evaluation |
| threejs | 3d-shaders | 3D graphics with Three.js |
| screenshot | screenshots | Page screenshot capture |
| tailwind-setup | scaffolding | Tailwind CSS installation, config & troubleshooting |

## Adding New Skills

1. Create a folder under `skills/` (e.g., `skills/my-skill/`)
2. Add a `SKILL.md` file with frontmatter and documentation
3. The skill will automatically appear in `skill(action="list")`

## Skill Frontmatter Format

```yaml
---
name: my-skill
description: |
  Brief description of what this skill does.
triggers:
  - "trigger phrase 1"
  - "trigger phrase 2"
od:
  mode: prototype  # or: design-system, utility, image
  category: design-systems  # matches Settings filter
---
```
