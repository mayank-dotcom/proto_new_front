---
name: screenshot
description: |
  Take screenshots of web pages, elements, or full pages. Use with browser tool for visual verification and documentation.
triggers:
  - "screenshot"
  - "capture"
  - "screen capture"
  - "page image"
od:
  mode: prototype
  category: screenshots
---

# screenshot

Take screenshots for documentation and visual verification.

## Usage with Browser Tool

The `browser_screenshot` tool captures the current viewport:

```javascript
// Take full page screenshot
browser_screenshot({ fullPage: true })

// Take element screenshot
browser_screenshot_element({ selector: ".hero-section" })

// Take viewport screenshot
browser_screenshot()
```

## Screenshot Types

| Type | Use Case |
|------|----------|
| Viewport | Quick preview, bug report |
| Full Page | Long pages, documentation |
| Element | Specific component |
| Comparison | Before/after changes |

## Workflow for Visual QA

1. **Before changes**: `browser_navigate` → `browser_screenshot({ fullPage: true })`
2. **Make changes**: Implement your design
3. **After changes**: `browser_screenshot({ fullPage: true })`
4. **Compare**: Use both screenshots to verify

## Best Practices

- Set viewport size first with `browser_set_viewport`
- Wait for animations to complete before screenshot
- Use `browser_wait` for SPAs to fully render
- Take screenshots at multiple breakpoints for responsive designs

## Common Resolutions

| Device | Width | Height |
|--------|-------|--------|
| Desktop | 1440 | 900 |
| Tablet | 768 | 1024 |
| Mobile | 375 | 667 |

```javascript
// Mobile screenshot
browser_set_viewport({ width: 375, height: 667 })
browser_screenshot({ name: "mobile-home" })
```
