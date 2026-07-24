---
name: browser-setup
description: |
  Fix browser/Playwright issues. Use when browser agent fails to launch or navigate.
triggers:
  - "playwright"
  - "browser not found"
  - "chromium"
  - "browser error"
  - "playwright install"
od:
  mode: utility
  category: utility
---

# browser-setup

Fix Playwright browser issues in VS Code extension.

## Common Issues

### "Browser not found" or "executable not found"

Run this command in terminal:

```bash
npx playwright install chromium
```

If that fails, try:

```bash
# Install with dependencies
npx playwright install --with-deps chromium

# Or install all browsers
npx playwright install
```

### Browser launches but navigation fails

1. Make sure browser_navigate is called FIRST before any other browser action
2. Use full URLs: `https://example.com` not `example.com`

### Timeout errors

For slow websites, the agent may need to wait:

```javascript
browser_navigate({ url: "https://example.com" })
browser_wait({ ms: 3000 })  // Wait 3 seconds for page to fully load
browser_screenshot({ full_page: true })
```

## Browser Agent Workflow

1. **Start**: `browser_navigate({ url: "https://..." })`
2. **Interact**: `browser_click({ selector: "button" })` or `browser_type({ selector: "input", text: "..." })`
3. **Wait**: `browser_wait({ ms: 1000 })` for pages to respond
4. **Capture**: `browser_screenshot({ full_page: true })` or `browser_screenshot_element({ selector: ".card" })`
5. **Done**: `browser_close()`

## Testing Locally

To test a webpage manually:

```bash
# Open in default browser (not headless)
start https://example.com
```

## Troubleshooting Checklist

- [ ] Run `npx playwright install chromium`
- [ ] Use full URLs with https://
- [ ] Wait for page load before interacting
- [ ] Use correct CSS selectors
- [ ] Close browser when done
