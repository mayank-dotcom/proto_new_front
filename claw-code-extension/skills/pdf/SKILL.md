---
name: pdf
description: |
  Generate PDF documents programmatically. Use when user wants reports, invoices, certificates, or printable documents.
triggers:
  - "pdf"
  - "document"
  - "report"
  - "printable"
od:
  mode: prototype
  category: documents
---

# pdf

Generate PDF documents programmatically.

## Options

### Option 1: Browser Print (Simplest)

Generate an HTML file optimized for print, then use `browser_navigate` with `window.print()`:

```javascript
// In browser console or via browser_evaluate
window.print();
// Or use a print-specific CSS link
```

### Option 2: pdf-lib (Pure JS)

```bash
npm install pdf-lib
```

```javascript
import { PDFDocument, rgb } from "pdf-lib";

async function createPDF() {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]); // A4 size in points
  
  page.drawText("Hello World", {
    x: 50, y: 750, size: 24,
    color: rgb(0, 0, 0)
  });
  
  const pdfBytes = await pdfDoc.save();
  // Save using write_file tool
  return pdfBytes;
}
```

### Option 3: Print HTML to PDF

Create a well-structured HTML with print styles, save it, and provide instructions to print to PDF.

## Print-Friendly HTML Template

```html
<!DOCTYPE html>
<html>
<head>
  <style>
    @page { size: A4; margin: 2cm; }
    body { font-family: Inter, sans-serif; color: #333; }
    h1 { font-size: 24pt; border-bottom: 2px solid #000; }
    .page-break { page-break-after: always; }
  </style>
</head>
<body>
  <!-- Content -->
</body>
</html>
```

## Best Practices

1. Use print-friendly fonts (not just web fonts)
2. Define @page rules for proper sizing
3. Test by printing to actual PDF
4. Keep margins consistent
