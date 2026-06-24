const { chromium } = require('playwright');
const path = require('path');
const agentsMd = require('../runtime/agents_md');

let browser = null;
let context = null;
let page = null;

async function getPage() {
  if (!page) {
    console.log('[browser] Launching chromium browser...');
    browser = await chromium.launch({
      headless: false,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    context = await browser.newContext();
    page = await context.newPage();
  }
  return page;
}

async function closeBrowser() {
  if (browser) {
    console.log('[browser] Closing browser...');
    await browser.close();
    browser = null;
    context = null;
    page = null;
  }
}

async function navigate(url) {
  const p = await getPage();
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
      content: 'You are a professional UI/UX visual layout analyzer. Reconstruct a detailed UI design specification. Analyze colors, styling layout rules, typography, grid/flex structure, form fields, headers, and semantic sections.'
    },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Please perform a professional visual layout and feature extraction on this live screenshot.' },
        { type: 'image_url', image_url: { url: base64Img } }
      ]
    }
  ];
  
  const { chatCompletion } = require('../backend/client');
  const response = await chatCompletion({ messages, model: 'google/gemini-2.5-flash' });
  const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
  agentsMd.appendToAgentsMd('Browser Feature Extraction', `- Extracted layout features from live browser screenshot.`);
  return resultText;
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
