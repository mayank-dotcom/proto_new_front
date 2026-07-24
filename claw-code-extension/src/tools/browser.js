const path = require('path');
const agentsMd = require('../runtime/agents_md');

let browser = null;
let context = null;
let page = null;

async function getPage() {
  if (!page) {
    console.log('[browser] Launching chromium browser...');
    try {
      const { chromium } = require('playwright');
      browser = await chromium.launch({
        headless: false,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--start-maximized'
        ]
      });
      context = await browser.newContext({
        noDefaultViewport: true
      });
      page = await context.newPage();
      console.log('[browser] Browser launched successfully');
    } catch (err) {
      console.error('[browser] Failed to launch browser:', err.message);
      // Check if playwright browsers are installed
      if (err.message.includes('executable') || err.message.includes('not found')) {
        throw new Error('Browser not found. Please run: npx playwright install chromium');
      }
      throw new Error(`Browser launch failed: ${err.message}`);
    }
  }
  return page;
}

async function closeBrowser() {
  if (browser) {
    console.log('[browser] Closing browser...');
    try {
      await browser.close();
    } catch (err) {
      console.error('[browser] Error closing browser:', err.message);
    }
    browser = null;
    context = null;
    page = null;
  }
}

async function navigate(url, options = {}) {
  const p = await getPage();
  const { openExternal = false } = options || {};
  if (openExternal) {
    try {
      const vscode = require('vscode');
      if (vscode?.env?.openExternal && vscode?.Uri?.parse) {
        vscode.env.openExternal(vscode.Uri.parse(url));
      }
    } catch (_) {}
  }
  await p.goto(url, { waitUntil: 'load', timeout: 30000 });
  return `Navigated to ${url}`;
}

async function goBack() {
  const p = await getPage();
  await p.goBack({ waitUntil: 'load' });
  return `Navigated back`;
}

async function goForward() {
  const p = await getPage();
  await p.goForward({ waitUntil: 'load' });
  return `Navigated forward`;
}

async function reload() {
  const p = await getPage();
  await p.reload({ waitUntil: 'load' });
  return `Page reloaded`;
}

async function wait(ms) {
  await new Promise(resolve => setTimeout(resolve, ms));
  return `Waited for ${ms}ms`;
}

async function screenshot(fullPage = false) {
  const p = await getPage();
  const buffer = await p.screenshot({ fullPage });
  const base64 = buffer.toString('base64');
  return `data:image/png;base64,${base64}`;
}

async function screenshotElement(selector) {
  const p = await getPage();
  const el = await p.locator(selector).first();
  const buffer = await el.screenshot();
  const base64 = buffer.toString('base64');
  return `data:image/png;base64,${base64}`;
}

async function getViewportSize() {
  const p = await getPage();
  const size = p.viewportSize();
  return JSON.stringify(size);
}

async function setViewport(width, height) {
  const p = await getPage();
  await p.setViewportSize({ width, height });
  return `Viewport set to ${width}x${height}`;
}

async function click(selector) {
  const p = await getPage();
  await p.click(selector, { timeout: 10000 });
  return `Clicked element: ${selector}`;
}

async function rightClick(selector) {
  const p = await getPage();
  await p.click(selector, { button: 'right', timeout: 10000 });
  return `Right clicked element: ${selector}`;
}

async function doubleClick(selector) {
  const p = await getPage();
  await p.dblclick(selector, { timeout: 10000 });
  return `Double clicked element: ${selector}`;
}

async function hover(selector) {
  const p = await getPage();
  await p.hover(selector, { timeout: 10000 });
  return `Hovered over element: ${selector}`;
}

async function drag(sourceSelector, targetSelector) {
  const p = await getPage();
  await p.dragAndDrop(sourceSelector, targetSelector, { timeout: 10000 });
  return `Dragged from ${sourceSelector} to ${targetSelector}`;
}

async function mouseMove(x, y) {
  const p = await getPage();
  await p.mouse.move(x, y);
  return `Moved mouse to ${x}, ${y}`;
}

async function scroll(direction, amount) {
  const p = await getPage();
  const x = direction === 'left' ? -amount : direction === 'right' ? amount : 0;
  const y = direction === 'up' ? -amount : direction === 'down' ? amount : 0;
  await p.evaluate(({ x, y }) => window.scrollBy(x, y), { x, y });
  return `Scrolled ${direction} by ${amount}px`;
}

async function scrollTo(selector) {
  const p = await getPage();
  await p.locator(selector).first().scrollIntoViewIfNeeded({ timeout: 10000 });
  return `Scrolled to element: ${selector}`;
}

async function scrollToBottom() {
  const p = await getPage();
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  return `Scrolled to bottom`;
}

async function scrollToTop() {
  const p = await getPage();
  await p.evaluate(() => window.scrollTo(0, 0));
  return `Scrolled to top`;
}

async function type(selector, text) {
  const p = await getPage();
  await p.locator(selector).first().type(text, { delay: 50, timeout: 10000 });
  return `Typed "${text}" into ${selector}`;
}

async function fill(selector, text) {
  const p = await getPage();
  await p.fill(selector, text, { timeout: 10000 });
  return `Filled ${selector} with "${text}"`;
}

async function pressKey(key) {
  const p = await getPage();
  await p.keyboard.press(key);
  return `Pressed key: ${key}`;
}

async function selectOption(selector, value) {
  const p = await getPage();
  await p.selectOption(selector, value, { timeout: 10000 });
  return `Selected option ${value} in ${selector}`;
}

async function uploadFile(selector, filePath) {
  const p = await getPage();
  const resolvedPath = path.resolve(filePath);
  await p.setInputFiles(selector, resolvedPath, { timeout: 10000 });
  return `Uploaded file ${resolvedPath} to ${selector}`;
}

async function getText(selector) {
  const p = await getPage();
  return await p.locator(selector).first().innerText({ timeout: 10000 });
}

async function getAttribute(selector, attr) {
  const p = await getPage();
  return await p.locator(selector).first().getAttribute(attr, { timeout: 10000 });
}

async function getHtml(selector) {
  const p = await getPage();
  if (selector) {
    return await p.locator(selector).first().innerHTML({ timeout: 10000 });
  }
  return await p.content();
}

async function getUrl() {
  const p = await getPage();
  return p.url();
}

async function getTitle() {
  const p = await getPage();
  return await p.title();
}

async function countElements(selector) {
  const p = await getPage();
  return await p.locator(selector).count();
}

async function waitForSelector(selector, timeout = 5000) {
  const p = await getPage();
  await p.waitForSelector(selector, { state: 'visible', timeout });
  return `Element ${selector} is visible`;
}

async function evaluate(jsCode) {
  const p = await getPage();
  const res = await p.evaluate(jsCode);
  return typeof res === 'object' ? JSON.stringify(res) : String(res);
}

async function extractFeaturesFromScreenshot() {
  const base64Img = await screenshot(true);
  const messages = [
    {
      role: 'system',
      content: 'You are an EXTREME pixel-precise UI visual analyst. Extract EVERY SINGLE visual detail from this browser screenshot. You MUST provide exact hex codes, exact px values, exact rgba values for EVERYTHING. NO generic descriptions like "modern" or "clean". If any component is described vaguely, the frontend agent will build it wrong.'
    },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Analyze this UI screenshot in EXTREME detail. The frontend coding agent needs to recreate this EXACTLY without ever seeing the original image. Cover EVERYTHING:

1. **COLORS** — EVERY color used in UI. Table with exact hex/rgba:
   | Element | Section | Hex Code | RGBA |
   Page bg, cards, primary/secondary text, buttons (default+hover+active), inputs, borders, icons, shadows, gradients (each stop), overlays, dividers, badges, nav links.

2. **EVERY COMPONENT** — Scan top-to-bottom, left-to-right. For EACH give:
   - Name, location, exact dimensions (w/h px)
   - Background: color hex or gradient (angle, every stop with hex+position)
   - Border: width px, style, color hex, radius px
   - Box-shadow: exact values (Xpx Ypx Blurpx Spreadpx rgba)
   - Padding/margin: exact px per side
   - Typography: exact font suggestion (Google Font name), size px, weight, color, line-height, letter-spacing, text-transform, text-align
   - Glassmorphism: backdrop-filter blur(Xpx), bg rgba(a), border
   - Hover/focus/active: background change, scale, shadow, color
   - Transitions: property, duration
   - Icons inside: shape description, color hex, size px

3. **TYPOGRAPHY** — EVERY text element:
   | Exact text content | Font Name | Size px | Weight | Color | Line H | Letter Spacing | Transform | Align |
   Include ALL: headings, body, nav links, buttons, inputs, placeholders, badges, captions, labels, dropdowns, footer text, copyright.

4. **STYLING TECHNIQUES** — Each technique with exact values:
   - Glassmorphism: which elements, blur(Xpx), rgba bg, border rgba
   - Gradients: linear-gradient(angle, stop1 color%, stop2 color%), radial
   - Shadows: box-shadow per element with exact values
   - Border radius: per element values, pattern
   - Spacing: consistent gap/padding (e.g. 16px grid)
   - Animations: hover transitions, scroll effects

5. **ICONS** — Every icon: shape description, color hex, size px, position

6. **RESPONSIVE** — Stacking, hidden elements, hamburger clues

Output clean markdown. ONLY exact values — hex, px, rgba. NO generic descriptions.`
        },
        { type: 'image_url', image_url: { url: base64Img } }
      ]
    }
  ];
  
  const { logPrompt } = require('../runtime/feature_logger');
  logPrompt('extractFeaturesFromScreenshot', messages);
  const { chatCompletion } = require('../backend/client');
  const response = await chatCompletion({ messages, model: 'google/gemini-2.5-flash-lite' });
  const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
  agentsMd.appendToAgentsMd('Browser Feature Extraction', `- Extracted pixel-precise layout features from live browser screenshot.`);

  // Auto-spawn frontend agent with the extracted features
  const frontendPrompt = `Build the UI based on this exact feature extraction report. Recreate EVERY component exactly as described. AFTER building, you MUST run browser verification (browser_navigate + browser_screenshot + extract_features_from_screenshot + compare) to confirm the output matches.\n\nFEATURE EXTRACTION REPORT:\n"""\n${resultText}\n"""`;
  console.log(`[FeatureExtractor] Frontend agent prompt:\n${frontendPrompt.slice(0, 500)}...`);
  try {
    const { runSubAgent } = require('../runtime/runtime');
    const frontendResult = await runSubAgent({
      sessionId: `fe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      userMessage: frontendPrompt,
      subagentType: 'frontend',
      model: 'google/gemini-2.5-flash-lite',
    });
    const frontendOutput = frontendResult.response || '';
    agentsMd.appendToAgentsMd('Frontend Agent Output', `- Auto-generated UI from feature extraction:\n${frontendOutput.slice(0, 1000)}`);
    return `### Feature Extraction Report\n${resultText}\n\n---\n### Prompt sent to Coding Agent:\n\`\`\`\n${frontendPrompt}\n\`\`\`\n\n### Frontend Agent Output\n${frontendOutput}`;
  } catch (err) {
    console.error('[FeatureExtractor] Failed to spawn frontend agent:', err.message);
    return `### Feature Extraction Report\n${resultText}\n\n---\n### Prompt sent to Coding Agent:\n\`\`\`\n${frontendPrompt}\n\`\`\`\n\n[Frontend agent auto-spawn failed: ${err.message}]`;
  }
}

async function sendToAgent(agentType, data) {
  const dataStr = typeof data === 'object' ? JSON.stringify(data, null, 2) : data;
  agentsMd.appendToAgentsMd(`Browser Agent: Sent to ${agentType}`, dataStr);
  return `Successfully sent findings to ${agentType} agent.`;
}

module.exports = {
  navigate,
  goBack,
  goForward,
  reload,
  wait,
  screenshot,
  screenshotElement,
  getViewportSize,
  setViewport,
  click,
  rightClick,
  doubleClick,
  hover,
  drag,
  mouseMove,
  scroll,
  scrollTo,
  scrollToBottom,
  scrollToTop,
  type,
  fill,
  pressKey,
  selectOption,
  uploadFile,
  getText,
  getAttribute,
  getHtml,
  getUrl,
  getTitle,
  countElements,
  waitForSelector,
  evaluate,
  extractFeaturesFromScreenshot,
  sendToAgent,
  closeBrowser
};
