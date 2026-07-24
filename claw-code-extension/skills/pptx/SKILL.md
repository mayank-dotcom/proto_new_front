---
name: pptx
description: |
  Create PowerPoint presentations programmatically. Use when user wants slides, decks, or presentation files.
triggers:
  - "pptx"
  - "powerpoint"
  - "slides"
  - "presentation"
  - "deck"
od:
  mode: prototype
  category: slides
---

# pptx

Create PowerPoint presentations programmatically using pptxgenjs.

## Installation

```bash
npm install pptxgenjs
```

## Basic Example

```javascript
import PptxGenJS from "pptxgenjs";

const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_16x9";
pptx.title = "My Presentation";
pptx.author = "AI Agent";

// Slide 1
let slide = pptx.addSlide();
slide.addText("Welcome", {
  x: 0.5, y: 2.5, w: 9, h: 1,
  fontSize: 48, bold: true, align: "center"
});
slide.addText("Subtitle here", {
  x: 0.5, y: 3.5, w: 9, h: 0.8,
  fontSize: 24, align: "center", color: "666666"
});

// Slide 2 - with bullets
slide = pptx.addSlide();
slide.addText("Key Points", {
  x: 0.5, y: 0.5, w: 9, h: 0.8,
  fontSize: 36, bold: true
});
slide.addText([
  { text: "First point", options: { bullet: true, breakLine: true } },
  { text: "Second point", options: { bullet: true, breakLine: true } },
  { text: "Third point", options: { bullet: true } }
], { x: 0.5, y: 1.5, w: 9, h: 3, fontSize: 20 });

// Save
pptx.writeFile({ fileName: "presentation.pptx" });
```

## Layouts

- `LAYOUT_16x9` (default, 10x5.625 inches)
- `LAYOUT_16x9_WIDE`
- `LAYOUT_4x3`
- `LAYOUT_USTANDARD` (16:9)

## Tips

1. Keep text concise - slides are visual aids, not documents
2. Use 24pt+ font for titles, 18pt+ for body
3. Limit bullets to 5-6 per slide
4. Use high contrast colors for readability
