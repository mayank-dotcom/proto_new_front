---
name: shadcn-ui
description: |
  Build UI components with shadcn/ui. Pairs with the design loop to ship structured, accessible components quickly.
triggers:
  - "shadcn"
  - "shadcn ui"
  - "shadcn components"
  - "accessible components"
od:
  mode: design-system
  category: design-systems
  upstream: "https://github.com/google-labs-code/skills"
---

# shadcn-ui

Build UI components with shadcn/ui. Pairs with the design loop to ship structured, accessible components quickly.

## Source

- Upstream: https://github.com/google-labs-code/skills
- Category: `design-systems`

## How to use

Ask the agent to invoke this skill by name (`shadcn-ui`) or with one of the trigger phrases.

## Common Patterns

```bash
# Initialize shadcn-ui in a project
npx shadcn-ui@latest init

# Add components
npx shadcn-ui@latest add button card dialog input
```

## Component Examples

```tsx
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"

export function MyComponent() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Title</CardTitle>
      </CardHeader>
      <CardContent>
        <Button>Click me</Button>
      </CardContent>
    </Card>
  )
}
```
