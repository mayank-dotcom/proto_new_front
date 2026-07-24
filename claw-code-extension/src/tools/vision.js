const path = require('path');
const https = require('https');
const http = require('http');
const { URL } = require('url');

let visionBrowser = null;
let visionContext = null;
let visionPage = null;
let captureMode = false;
let capturedElements = [];
let functionExposed = false;

function normalizeUrl(url) {
  url = (url || '').trim();
  if (!url) throw new Error('URL is empty');
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url;
  }
  return url;
}

function isBrowserAlive() {
  try {
    return visionBrowser && visionBrowser.isConnected();
  } catch (_) {
    return false;
  }
}

async function ensureBrowser() {
  if (visionPage && isBrowserAlive()) {
    try {
      await visionPage.evaluate(() => 1);
      return visionPage;
    } catch (_) {
      console.log('[vision] Page is dead, relaunching...');
      await cleanupBrowser();
    }
  } else if (visionBrowser) {
    await cleanupBrowser();
  }

  const { chromium } = require('playwright');
  visionBrowser = await chromium.launch({
    headless: false,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--start-maximized']
  });
  visionBrowser.on('disconnected', () => {
    console.log('[vision] Browser disconnected');
    visionBrowser = null;
    visionContext = null;
    visionPage = null;
    functionExposed = false;
    captureMode = false;
  });
  visionContext = await visionBrowser.newContext({
    noDefaultViewport: true
  });
  visionPage = await visionContext.newPage();
  await visionPage.setViewportSize({ width: visionPage.viewportSize().width || 1920, height: visionPage.viewportSize().height || 1080 });
  functionExposed = false;
  console.log('[vision] Browser launched');
  return visionPage;
}

async function cleanupBrowser() {
  captureMode = false;
  functionExposed = false;
  try { if (visionPage) await visionPage.close().catch(() => {}); } catch (_) {}
  try { if (visionContext) await visionContext.close().catch(() => {}); } catch (_) {}
  try { if (visionBrowser) await visionBrowser.close().catch(() => {}); } catch (_) {}
  visionPage = null;
  visionContext = null;
  visionBrowser = null;
}

async function launchVisionBrowser() {
  await cleanupBrowser();
  return await ensureBrowser();
}

async function closeVisionBrowser() {
  await cleanupBrowser();
}

async function navigateToUrl(url) {
  try {
    url = normalizeUrl(url);
    const page = await ensureBrowser();
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    return { url: page.url(), title: await page.title() };
  } catch (e) {
    console.error('[vision] navigateToUrl failed:', e.message);
    throw new Error('Failed to load "' + url + '": ' + e.message);
  }
}

async function startCapture(onElementCaptured) {
  const page = await ensureBrowser();
  captureMode = true;
  capturedElements = [];

  if (!functionExposed) {
    try {
      await page.exposeFunction('__visionCapture', async (data) => {
        // Capture pixel-perfect screenshot of the entire element
        try {
          if (data.selector) {
            const ss = await captureElementScreenshot(data.selector);
            if (ss) data.elementScreenshot = ss;
          }
          if (!data.elementScreenshot && data.rect) {
            const scrollAdjustedRect = {
              x: data.rect.x + (data.scrollX || 0),
              y: data.rect.y + (data.scrollY || 0),
              w: data.rect.width,
              h: data.rect.height
            };
            const ss = await captureRectScreenshot(scrollAdjustedRect);
            if (ss) data.elementScreenshot = ss;
          }
        } catch (_) {}

        if (data.images && data.images.length > 0) {
          for (const img of data.images) {
            if (img.type === 'svg' || img.type === 'icon-font' || img.type === 'pseudo-icon') {
              try {
                let screenshotDataUrl = null;
                if (img.selector) screenshotDataUrl = await captureElementScreenshot(img.selector);
                if (!screenshotDataUrl && img.vid) screenshotDataUrl = await captureVidScreenshot(img.vid);
                if (screenshotDataUrl) {
                  img.screenshotDataUrl = screenshotDataUrl;
                }
              } catch (_) {}
            }
          }
        }
        capturedElements.push(data);
        if (onElementCaptured) onElementCaptured(data);
      });
      functionExposed = true;
    } catch (e) {
      if (!e.message.includes('already been added')) {
        throw e;
      }
      functionExposed = true;
    }
  }

  await page.evaluate(() => {
    if (window.__visionOverlayInjected) return;
    window.__visionOverlayInjected = true;

    const style = document.createElement('style');
    style.id = 'vision-overlay-styles';
    style.textContent = `
      .vision-highlight {
        outline: 2px solid #3b82f6 !important;
        outline-offset: -1px !important;
        cursor: crosshair !important;
        transition: outline 0.1s ease !important;
      }
      .vision-highlight * {
        cursor: crosshair !important;
      }
      .vision-tooltip {
        position: fixed;
        background: rgba(0,0,0,0.85);
        color: #fff;
        padding: 6px 10px;
        border-radius: 6px;
        font-size: 12px;
        font-family: monospace;
        pointer-events: none;
        z-index: 999999;
        white-space: nowrap;
        backdrop-filter: blur(4px);
        border: 1px solid #3b82f6;
      }
    `;
    document.head.appendChild(style);

    let currentHighlight = null;
    let tooltip = document.createElement('div');
    tooltip.className = 'vision-tooltip';
    tooltip.style.display = 'none';
    document.body.appendChild(tooltip);

    document.addEventListener('mouseover', (e) => {
      if (!window.__visionCaptureMode) return;
      e.stopPropagation();
      if (currentHighlight) currentHighlight.classList.remove('vision-highlight');
      const el = e.target;
      if (el === document.body || el === document.documentElement || el === tooltip) return;
      el.classList.add('vision-highlight');
      currentHighlight = el;
      const tag = el.tagName.toLowerCase();
      const id = el.id ? '#' + el.id : '';
      const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      tooltip.textContent = tag + id + cls;
      tooltip.style.display = 'block';
      const r = el.getBoundingClientRect();
      tooltip.style.left = (r.left) + 'px';
      tooltip.style.top = (r.top - 30) + 'px';
    }, true);

    document.addEventListener('mouseout', (e) => {
      if (!window.__visionCaptureMode) return;
      if (currentHighlight) {
        currentHighlight.classList.remove('vision-highlight');
        currentHighlight = null;
      }
      tooltip.style.display = 'none';
    }, true);

    document.addEventListener('click', (e) => {
      if (!window.__visionCaptureMode) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const el = e.target;
      if (el === document.body || el === document.documentElement || el === tooltip) return;

      const rect = el.getBoundingClientRect();
      const styles = window.getComputedStyle(el);

      const extractStyles = [
        'backgroundColor', 'color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
        'lineHeight', 'letterSpacing', 'textAlign', 'textDecoration', 'textTransform',
        'padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
        'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
        'border', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft',
        'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius',
        'borderColor', 'borderStyle', 'borderWidth',
        'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor',
        'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
        'borderTopStyle', 'borderRightStyle', 'borderBottomStyle', 'borderLeftStyle',
        'boxShadow', 'opacity', 'display', 'flexDirection', 'justifyContent',
        'alignItems', 'alignSelf', 'alignContent', 'flexWrap', 'flexGrow', 'flexShrink',
        'gap', 'rowGap', 'columnGap', 'gridTemplateColumns', 'gridTemplateRows',
        'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
        'overflow', 'overflowX', 'overflowY',
        'position', 'top', 'left', 'right', 'bottom', 'zIndex',
        'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat', 'backgroundAttachment',
        'backdropFilter', 'filter',
        'transform', 'transformOrigin', 'transition', 'animation',
        'backgroundClip', 'webkitBackgroundClip', 'webkitTextFillColor',
        'textShadow', 'objectFit', 'objectPosition',
        'cursor', 'visibility', 'pointerEvents',
        'verticalAlign', 'whiteSpace', 'wordBreak', 'wordSpacing',
        'textIndent', 'listStyleType', 'outline', 'outlineColor', 'outlineWidth', 'outlineStyle',
        'textOverflow', 'overflowWrap',
        'fontVariant', 'fontStretch', 'caretColor',
        'boxDecorationBreak', 'clip', 'clipPath',
        'content', 'counterIncrement', 'counterReset',
        'lineBreak', 'writingMode', 'direction',
        'imageRendering', 'isolation',
        'mixBlendMode', 'userSelect',
        'appearance', 'resize',
        'tableLayout', 'borderCollapse', 'borderSpacing', 'captionSide', 'emptyCells',
        'listStylePosition', 'listStyleImage',
        'columnCount', 'columnWidth', 'columnGap', 'columnRule',
        'widows', 'orphans', 'pageBreakAfter', 'pageBreakBefore', 'pageBreakInside',
        'quotes', 'unicodeBidi',
        'stroke', 'strokeWidth', 'fill', 'fillOpacity', 'strokeOpacity',
        'scrollBehavior', 'scrollbarWidth',
        'aspectRatio'
      ];

      const computedStyles = {};
      // Capture ALL properties from getComputedStyle (the complete list)
      for (const prop of extractStyles) {
        try {
          const val = styles[prop] || styles.getPropertyValue(prop.replace(/([A-Z])/g, '-$1').toLowerCase());
          if (val !== undefined && val !== null && val !== '') {
            computedStyles[prop] = val;
          }
        } catch (_) {}
      }

      // Also grab the raw cssText for perfect inline CSS
      let fullCssText = '';
      try {
        const allProps = [];
        for (let i = 0; i < styles.length; i++) {
          const propName = styles[i];
          const propVal = styles.getPropertyValue(propName);
          if (propVal && propVal !== '' && propVal !== 'initial') {
            allProps.push(propName + ':' + propVal);
          }
        }
        fullCssText = allProps.join(';');
      } catch (_) {}


      const inheritedProps = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textTransform', 'textAlign'];
      for (const prop of inheritedProps) {
        if (!computedStyles[prop] || computedStyles[prop] === 'inherit') {
          let parent = el.parentElement;
          while (parent && parent !== document.body && parent !== document.documentElement) {
            const ps = window.getComputedStyle(parent);
            const pv = ps[prop];
            if (pv && pv !== 'inherit' && pv !== 'initial' && pv !== '' && pv !== 'normal' && pv !== 'none') {
              computedStyles[prop] = pv;
              break;
            }
            parent = parent.parentElement;
          }
        }
      }

      const ICON_FONT_MAP = {
        'fa': 'Font Awesome', 'fab': 'Font Awesome Brands', 'fas': 'Font Awesome Solid',
        'far': 'Font Awesome Regular', 'fal': 'Font Awesome Light', 'fad': 'Font Awesome Duotone',
        'fa-brands': 'Font Awesome Brands', 'fa-solid': 'Font Awesome Solid', 'fa-regular': 'Font Awesome Regular',
        'material-icons': 'Material Icons', 'material-icons-outlined': 'Material Icons Outlined',
        'material-icons-round': 'Material Icons Round', 'material-icons-sharp': 'Material Icons Sharp',
        'material-icons-two-tone': 'Material Icons Two Tone',
        'glyphicon': 'Glyphicons', 'bi': 'Bootstrap Icons',
        'icon': 'Iconify', 'lnr': 'Line Icons', 'ri': 'Remix Icon',
        'mdi': 'Material Design Icons', 'fi': 'Feather Icons', 'hi': 'Heroicons'
      };

      function getSvgString(svgEl) {
        try {
          const clone = svgEl.cloneNode(true);
          if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          const cs = window.getComputedStyle(svgEl);
          if (!clone.getAttribute('width')) clone.setAttribute('width', cs.width || svgEl.clientWidth || '24');
          if (!clone.getAttribute('height')) clone.setAttribute('height', cs.height || svgEl.clientHeight || '24');
          if (!clone.getAttribute('viewBox') && !clone.getAttribute('width')) {
            clone.setAttribute('viewBox', '0 0 24 24');
          }
          const svgStr = new XMLSerializer().serializeToString(clone);
          return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgStr)));
        } catch (_) { return null; }
      }

      function detectIconFont(el) {
        const cls = (typeof el.className === 'string') ? el.className : '';
        const tag = el.tagName.toLowerCase();
        if (tag === 'i' || tag === 'span' || tag === 'em') {
          for (const [prefix, name] of Object.entries(ICON_FONT_MAP)) {
            if (cls.split(/\s+/).some(c => c === prefix || c.startsWith(prefix + ' ') || c.startsWith(prefix + '-') || c.startsWith(prefix + ' '))) {
              return { fontFamily: name, char: el.textContent.trim() || el.innerText.trim() };
            }
          }
        }
        const cs = window.getComputedStyle(el);
        const ff = (cs.fontFamily || '').toLowerCase();
        for (const [prefix, name] of Object.entries(ICON_FONT_MAP)) {
          if (ff.includes(prefix.toLowerCase()) || ff.includes(name.toLowerCase())) {
            return { fontFamily: name, char: el.textContent.trim() || el.innerText.trim() };
          }
        }
        return null;
      }

      function buildCssSelector(el) {
        if (el.id) return '#' + CSS.escape(el.id);
        const parts = [];
        let cur = el;
        while (cur && cur !== document.body && cur !== document.documentElement && parts.length < 4) {
          let sel = cur.tagName.toLowerCase();
          if (cur.id) { parts.unshift('#' + CSS.escape(cur.id)); break; }
          if (cur.className && typeof cur.className === 'string' && cur.className.trim()) {
            const cls = cur.className.trim().split(/\s+/).filter(c => !c.includes('--') && !c.includes('vision-')).slice(0, 2);
            if (cls.length) sel += '.' + cls.map(c => CSS.escape(c)).join('.');
          }
          const parent = cur.parentElement;
          if (parent) {
            const siblings = Array.from(parent.children).filter(c => c.tagName === cur.tagName);
            if (siblings.length > 1) {
              const idx = siblings.indexOf(cur) + 1;
              sel += ':nth-of-type(' + idx + ')';
            }
          }
          parts.unshift(sel);
          cur = cur.parentElement;
        }
        return parts.join(' > ');
      }

      const images = [];
      let imgIdx = 0;

      el.querySelectorAll('svg').forEach(svg => {
        if (svg.hasAttribute('data-vid')) return;
        const r = svg.getBoundingClientRect();
        const dataUrl = getSvgString(svg);
        const vid = 'vi-' + (imgIdx++);
        svg.setAttribute('data-vid', vid);
        images.push({ src: dataUrl, type: 'svg', width: Math.round(r.width), height: Math.round(r.height), vid: vid, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
      });

      el.querySelectorAll('img').forEach(img => {
        if (img.src) {
          const ir = img.getBoundingClientRect();
          const vid = 'vi-' + (imgIdx++);
          img.setAttribute('data-vid', vid);
          const selector = buildCssSelector(img);
          images.push({
            src: img.src,
            alt: img.alt || '',
            type: 'img',
            width: ir.width > 0 ? Math.round(ir.width) : img.naturalWidth,
            height: ir.height > 0 ? Math.round(ir.height) : img.naturalHeight,
            vid: vid,
            selector: selector,
            rect: { x: Math.round(ir.x), y: Math.round(ir.y), w: Math.round(ir.width || img.naturalWidth), h: Math.round(ir.height || img.naturalHeight) }
          });
        }
      });

      el.querySelectorAll('video').forEach(vid => {
        if (vid.src) images.push({ src: vid.src, type: 'video', width: vid.videoWidth, height: vid.videoHeight });
        vid.querySelectorAll('source').forEach(src => {
          if (src.src) images.push({ src: src.src, type: 'video' });
        });
      });

      if (styles.backgroundImage && styles.backgroundImage !== 'none') {
        const bgMatch = styles.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
        if (bgMatch && bgMatch[1] && !bgMatch[1].startsWith('data:')) {
          images.push({ src: bgMatch[1], type: 'background-image' });
        }
      }

      const iconFont = detectIconFont(el);
      if (iconFont && iconFont.char) {
        const r = el.getBoundingClientRect();
        const vid = 'vi-' + (imgIdx++);
        el.setAttribute('data-vid', vid);
        const selector = buildCssSelector(el);
        images.push({ type: 'icon-font', iconLibrary: iconFont.fontFamily, char: iconFont.char, vid: vid, selector: selector, width: Math.round(r.width), height: Math.round(r.height), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
      }

      const beforeCs = window.getComputedStyle(el, '::before');
      const beforeContent = beforeCs.getPropertyValue('content');
      if (beforeContent && beforeContent !== 'none' && beforeContent !== 'normal' && beforeContent !== '""' && beforeContent !== "''") {
        const bChar = beforeContent.replace(/["']/g, '');
        if (bChar && bChar.length <= 4) {
          const r = el.getBoundingClientRect();
          const vid = 'vi-' + (imgIdx++);
          el.setAttribute('data-vid', vid);
          const selector = buildCssSelector(el);
          images.push({ type: 'pseudo-icon', pseudo: '::before', char: bChar, vid: vid, selector: selector, width: Math.round(r.width), height: Math.round(r.height), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
        }
      }
      const afterCs = window.getComputedStyle(el, '::after');
      const afterContent = afterCs.getPropertyValue('content');
      if (afterContent && afterContent !== 'none' && afterContent !== 'normal' && afterContent !== '""' && afterContent !== "''") {
        const aChar = afterContent.replace(/["']/g, '');
        if (aChar && aChar.length <= 4) {
          const r = el.getBoundingClientRect();
          const vid = 'vi-' + (imgIdx++);
          el.setAttribute('data-vid', vid);
          const selector = buildCssSelector(el);
          images.push({ type: 'pseudo-icon', pseudo: '::after', char: aChar, vid: vid, selector: selector, width: Math.round(r.width), height: Math.round(r.height), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
        }
      }

      el.querySelectorAll('i[data-icon], i[class*="fa"], i[class*="material"], i[class*="glyphicon"], i[class*="bi-"], i[class*="ri-"], i[class*="mdi-"], i[class*="lnr"], i[class*="hi-"], i[class*="fi-"]').forEach(iconEl => {
        if (iconEl === el) return;
        if (iconEl.hasAttribute('data-vid')) return;
        const iFont = detectIconFont(iconEl);
        if (iFont && iFont.char) {
          const ir = iconEl.getBoundingClientRect();
          const vid = 'vi-' + (imgIdx++);
          iconEl.setAttribute('data-vid', vid);
          const selector = buildCssSelector(iconEl);
          images.push({ type: 'icon-font', iconLibrary: iFont.fontFamily, char: iFont.char, vid: vid, selector: selector, width: Math.round(ir.width), height: Math.round(ir.height), rect: { x: Math.round(ir.x), y: Math.round(ir.y), w: Math.round(ir.width), h: Math.round(ir.height) } });
        }
        const iBeforeCs = window.getComputedStyle(iconEl, '::before');
        const iBeforeContent = iBeforeCs.getPropertyValue('content');
        if (iBeforeContent && iBeforeContent !== 'none' && iBeforeContent !== 'normal' && iBeforeContent !== '""' && iBeforeContent !== "''") {
          const ibChar = iBeforeContent.replace(/["']/g, '');
          if (ibChar && ibChar.length <= 4) {
            const ir = iconEl.getBoundingClientRect();
            const vid = 'vi-' + (imgIdx++);
            iconEl.setAttribute('data-vid', vid);
            const selector = buildCssSelector(iconEl);
            images.push({ type: 'pseudo-icon', pseudo: '::before', char: ibChar, vid: vid, selector: selector, width: Math.round(ir.width), height: Math.round(ir.height), rect: { x: Math.round(ir.x), y: Math.round(ir.y), w: Math.round(ir.width), h: Math.round(ir.height) } });
          }
        }
        const iAfterCs = window.getComputedStyle(iconEl, '::after');
        const iAfterContent = iAfterCs.getPropertyValue('content');
        if (iAfterContent && iAfterContent !== 'none' && iAfterContent !== 'normal' && iAfterContent !== '""' && iAfterContent !== "''") {
          const iaChar = iAfterContent.replace(/["']/g, '');
          if (iaChar && iaChar.length <= 4) {
            const ir = iconEl.getBoundingClientRect();
            const vid = 'vi-' + (imgIdx++);
            iconEl.setAttribute('data-vid', vid);
            const selector = buildCssSelector(iconEl);
            images.push({ type: 'pseudo-icon', pseudo: '::after', char: iaChar, vid: vid, selector: selector, width: Math.round(ir.width), height: Math.round(ir.height), rect: { x: Math.round(ir.x), y: Math.round(ir.y), w: Math.round(ir.width), h: Math.round(ir.height) } });
          }
        }
      });

      // Build a pixel-perfect HTML snapshot with fully-inlined computed CSS
      let htmlSnapshot = '';
      try {
        let clone = el.cloneNode(true);
        // Remove vision-specific classes/attributes
        clone.classList.remove('vision-highlight');
        clone.removeAttribute('data-vid');
        // Apply the full computed CSS inline so it renders identically anywhere
        // Strip transform (positioning is handled by canvas) and content (breaks XML)
        const rootCss = fullCssText
          .replace(/transform\s*:\s*[^;]+;?/gi, '')
          .replace(/content\s*:\s*[^;]+;?/gi, '');
        clone.setAttribute('style', rootCss + ';position:absolute;left:0;top:0;margin:0;box-sizing:border-box;');
        // Inline computed styles on ALL child elements too
        // Only skip properties that truly break XML/SVG foreignObject
        const origChildren = el.querySelectorAll('*');
        const cloneChildren = clone.querySelectorAll('*');
        const SKIP_CSS_PROPS = /^(content$|counter-increment$|counter-reset$|animation|transition|page-break|orphans|widows|quotes|unicode-bidi|speak|ime-mode|user-modify)/;
        for (let i = 0; i < origChildren.length && i < cloneChildren.length; i++) {
          try {
            const childCs = window.getComputedStyle(origChildren[i]);
            const childCssProps = [];
            for (let j = 0; j < childCs.length; j++) {
              const propName = childCs[j];
              if (SKIP_CSS_PROPS.test(propName)) continue;
              const propVal = childCs.getPropertyValue(propName);
              if (propVal && propVal !== '' && propVal !== 'initial') {
                childCssProps.push(propName + ':' + propVal);
              }
            }
            const childStyle = childCssProps.join(';');
            if (childStyle) {
              const existingStyle = cloneChildren[i].getAttribute('style') || '';
              cloneChildren[i].setAttribute('style', existingStyle + childStyle);
            }
          } catch (_) {}
        }
        // Fix images: convert relative to absolute src
        clone.querySelectorAll('img[src]').forEach(img => {
          try {
            img.src = new URL(img.getAttribute('src'), window.location.href).href;
          } catch (_) {}
        });
        // Fix videos: remove src to prevent loading issues in SVG
        clone.querySelectorAll('video').forEach(vid => {
          vid.removeAttribute('src');
          vid.removeAttribute('autoplay');
        });
        // Strip style/script/link/noscript tags — they break SVG foreignObject XML parsing
        clone.querySelectorAll('style, script, link, noscript').forEach(el => el.remove());
        // Replace form elements with styled divs (input/textarea/select can't render in SVG foreignObject)
        // CRITICAL: we must inline ALL computed CSS so the replacement div looks identical
        function getFullInlineStyle(origEl) {
          try {
            const cs = window.getComputedStyle(origEl);
            const props = [];
            const important = ['display','position','width','height','box-sizing',
              'background-color','background-image','background-size','background-position','background-repeat',
              'color','font-family','font-size','font-weight','font-style','line-height','letter-spacing','text-align','text-decoration','text-transform',
              'border','border-top','border-right','border-bottom','border-left',
              'border-width','border-style','border-color',
              'border-top-width','border-right-width','border-bottom-width','border-left-width',
              'border-top-style','border-right-style','border-bottom-style','border-left-style',
              'border-top-color','border-right-color','border-bottom-color','border-left-color',
              'border-radius','border-top-left-radius','border-top-right-radius','border-bottom-left-radius','border-bottom-right-radius',
              'padding','padding-top','padding-right','padding-bottom','padding-left',
              'margin','margin-top','margin-right','margin-bottom','margin-left',
              'box-shadow','opacity','outline','cursor','overflow',
              'min-width','min-height','max-width','max-height',
              'flex-direction','justify-content','align-items','gap','flex-wrap',
              'text-shadow','white-space','word-break','text-overflow',
              'appearance','-webkit-appearance','-moz-appearance'
            ];
            for (const p of important) {
              try {
                const v = cs.getPropertyValue(p);
                if (v && v !== '' && v !== 'initial' && v !== 'inherit') {
                  props.push(p + ':' + v);
                }
              } catch(_) {}
            }
            return props.join(';');
          } catch(_) { return ''; }
        }
        const VOID_TAGS_ROOT = ['input', 'textarea', 'select'];
        const rootTag = clone.tagName ? clone.tagName.toLowerCase() : '';
        if (VOID_TAGS_ROOT.includes(rootTag)) {
          try {
            const div = document.createElement('div');
            div.setAttribute('style', getFullInlineStyle(el));
            if (rootTag === 'input' || rootTag === 'textarea') {
              div.textContent = el.value || el.getAttribute('placeholder') || '';
            } else if (rootTag === 'select') {
              const opt = el.options[el.selectedIndex];
              div.textContent = opt ? opt.textContent : '';
            }
            clone.parentNode.replaceChild(div, clone);
            clone = div;
          } catch (_) {}
        }
        clone.querySelectorAll('input, textarea, select').forEach(input => {
          try {
            const div = document.createElement('div');
            div.setAttribute('style', getFullInlineStyle(input));
            const placeholder = input.getAttribute('placeholder') || '';
            const value = input.value || '';
            const displayText = value || placeholder || '';
            div.textContent = displayText;
            // If placeholder and no value, dim the text to look like placeholder
            if (!value && placeholder) {
              div.style.opacity = div.style.opacity || '0.5';
            }
            // Copy classes so CSS selectors still apply
            if (input.className && typeof input.className === 'string') {
              div.className = input.className;
            }
            if (input.parentNode) {
              input.parentNode.replaceChild(div, input);
            }
          } catch (_) {}
        });
        // Fix SVGs: add xmlns
        clone.querySelectorAll('svg').forEach(svg => {
          if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        });
        htmlSnapshot = clone.outerHTML;
        // Final XML-safety pass: escape < and > inside style attributes (they break SVG foreignObject)
        htmlSnapshot = htmlSnapshot.replace(/style="([^"]*)"/g, function(_, css) {
          return 'style="' + css.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '"';
        });
      } catch (_) {}

      // Build structured child elements array — each child with its own HTML/CSS
      const childElements = [];
      try {
        const directChildren = el.children;
        for (let ci = 0; ci < directChildren.length && ci < 50; ci++) {
          const child = directChildren[ci];
          try {
            const childRect = child.getBoundingClientRect();
            const childCs = window.getComputedStyle(child);
            const childStyles = {};
            for (let pi = 0; pi < childCs.length; pi++) {
              const pn = childCs[pi];
              const pv = childCs.getPropertyValue(pn);
              if (pv && pv !== '' && pv !== 'initial') childStyles[pn] = pv;
            }
            childElements.push({
              tag: child.tagName.toLowerCase(),
              id: child.id || '',
              classes: (typeof child.className === 'string' ? child.className : '').trim().split(/\s+/).filter(Boolean),
              html: child.outerHTML ? child.outerHTML.substring(0, 5000) : '',
              text: (child.innerText || '').trim().substring(0, 500),
              styles: childStyles,
              rect: {
                x: Math.round(childRect.x), y: Math.round(childRect.y),
                width: Math.round(childRect.width), height: Math.round(childRect.height)
              },
              childCount: child.children.length
            });
          } catch (_) {}
        }
      } catch (_) {}

      const elementData = {
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        classes: (typeof el.className === 'string' ? el.className : '').trim().split(/\s+/).filter(Boolean),
        text: (function() {
          let t = el.innerText ? el.innerText.trim().substring(0, 2000) : '';
          if (!t) {
            const inputs = el.querySelectorAll('input, textarea');
            for (const inp of inputs) {
              const val = inp.value || inp.getAttribute('placeholder') || '';
              if (val) { t = val.substring(0, 2000); break; }
            }
          }
          if (!t) {
            const sel = el.querySelector('select');
            if (sel) {
              const opt = sel.options[sel.selectedIndex];
              if (opt) t = opt.textContent.trim().substring(0, 2000);
            }
          }
          return t;
        })(),
        html: el.innerHTML ? el.innerHTML.substring(0, 50000) : '',
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        // Page-absolute position (rect + scroll) for correct placement regardless of scroll position
        pageRect: {
          x: Math.round(rect.x + window.scrollX),
          y: Math.round(rect.y + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
        styles: computedStyles,
        fullCssText: fullCssText,
        htmlSnapshot: htmlSnapshot.substring(0, 200000),
        resolvedBgColor: (function() {
          const bg = window.getComputedStyle(el).backgroundColor;
          return (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') ? bg : null;
        })(),
        resolvedColor: (function() {
          const c = window.getComputedStyle(el).color;
          return (c && c !== 'inherit' && c !== 'initial') ? c : null;
        })(),
        images: images,
        outerHTML: el.outerHTML ? el.outerHTML.substring(0, 10000) : '',
        childElements: childElements,
        selector: buildCssSelector(el),
        timestamp: Date.now()
      };


      window.__visionCapture(elementData);
    }, true);
  });

  await visionPage.evaluate(() => { window.__visionCaptureMode = true; });
  return 'Capture mode started. Click on any element to capture it.';
}

async function stopCapture() {
  captureMode = false;
  if (visionPage && isBrowserAlive()) {
    try {
      await visionPage.evaluate(() => {
        window.__visionCaptureMode = false;
        document.querySelectorAll('.vision-highlight').forEach(el => el.classList.remove('vision-highlight'));
        const tt = document.querySelector('.vision-tooltip');
        if (tt) tt.style.display = 'none';
      });
    } catch (_) {}
  }
  return 'Capture mode stopped.';
}

async function getCapturedElements() {
  return capturedElements;
}

async function clearCapturedElements() {
  capturedElements = [];
  return 'Captured elements cleared.';
}

async function downloadImageToAssets(imageUrl, workspacePath) {
  return new Promise((resolve, reject) => {
    try {
      const parsedUrl = new URL(imageUrl);
      const client = parsedUrl.protocol === 'https:' ? https : http;
      const req = client.get(imageUrl, { timeout: 10000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return downloadImageToAssets(res.headers.location, workspacePath).then(resolve).catch(reject);
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const contentType = res.headers['content-type'] || 'image/png';
          let ext = 'png';
          if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = 'jpg';
          else if (contentType.includes('gif')) ext = 'gif';
          else if (contentType.includes('svg')) ext = 'svg';
          else if (contentType.includes('webp')) ext = 'webp';
          else if (contentType.includes('png')) ext = 'png';

          const filename = 'vision_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8) + '.' + ext;
          resolve({ filename, buffer, ext });
        });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    } catch (e) {
      reject(e);
    }
  });
}

async function screenshotPage() {
  if (!visionPage || !isBrowserAlive()) return null;
  const buffer = await visionPage.screenshot({ fullPage: false });
  return 'data:image/png;base64,' + buffer.toString('base64');
}

async function captureElementScreenshot(selector) {
  if (!visionPage || !isBrowserAlive()) return null;
  try {
    const loc = visionPage.locator('css=' + selector).first();
    const box = await loc.boundingBox({ timeout: 3000 });
    if (!box) return null;
    const padding = 2;
    const clip = {
      x: Math.max(0, box.x - padding),
      y: Math.max(0, box.y - padding),
      width: box.width + padding * 2,
      height: box.height + padding * 2
    };
    const buffer = await visionPage.screenshot({ clip });
    return 'data:image/png;base64,' + buffer.toString('base64');
  } catch (_) {
    return null;
  }
}

async function captureVidScreenshot(vid) {
  if (!visionPage || !isBrowserAlive()) return null;
  try {
    const handle = await visionPage.$('[data-vid="' + vid + '"]');
    if (!handle) return null;
    const buffer = await handle.screenshot();
    return 'data:image/png;base64,' + buffer.toString('base64');
  } catch (_) {
    return null;
  }
}

async function captureRectScreenshot(rect) {
  if (!visionPage || !isBrowserAlive()) return null;
  try {
    if (!rect || rect.w <= 0 || rect.h <= 0) return null;
    const padding = 2;
    const clip = {
      x: Math.max(0, rect.x - padding),
      y: Math.max(0, rect.y - padding),
      width: rect.w + padding * 2,
      height: rect.h + padding * 2
    };
    const buffer = await visionPage.screenshot({ clip });
    return 'data:image/png;base64,' + buffer.toString('base64');
  } catch (_) {
    return null;
  }
}


async function getPageInfo() {
  if (!visionPage || !isBrowserAlive()) return null;
  let viewportWidth = 1920;
  let viewportHeight = 1080;
  try {
    const vp = await visionPage.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    viewportWidth = vp.w;
    viewportHeight = vp.h;
  } catch (_) {}
  return {
    url: visionPage.url(),
    title: await visionPage.title(),
    viewportWidth: viewportWidth,
    viewportHeight: viewportHeight
  };
}

function rgbToHex(rgb) {
  if (!rgb || rgb === 'transparent' || rgb === 'rgba(0, 0, 0, 0)') return null;
  const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  const r = parseInt(m[1]), g = parseInt(m[2]), b = parseInt(m[3]);
  const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
  if (a === 0) return null;
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

function buildCssText(obj) {
  const parts = [];
  for (const [key, val] of Object.entries(obj)) {
    if (val && val !== '') {
      const prop = key.replace(/([A-Z])/g, '-$1').toLowerCase();
      parts.push(prop + ':' + val);
    }
  }
  return parts.join(';');
}

function elementToSketchItems(elementData, canvasWidth, canvasHeight) {
  const items = [];
  const vw = elementData.viewportWidth || 1440;
  const vh = elementData.viewportHeight || 900;
  const r = elementData.pageRect || elementData.rect;
  const s = elementData.styles || {};

  const x = (r.x / vw) * canvasWidth;
  const y = (r.y / vh) * canvasHeight;
  const w = (r.width / vw) * canvasWidth;
  const h = (r.height / vh) * canvasHeight;

  // Still extract image items so they can be saved to rudra-assets
  const scrollX = elementData.scrollX || 0;
  const scrollY = elementData.scrollY || 0;
  if (elementData.images && elementData.images.length > 0) {
    for (const img of elementData.images) {
      let ix, iy, iw, ih;
      if (img.rect) {
        ix = ((img.rect.x + scrollX) / vw) * canvasWidth;
        iy = ((img.rect.y + scrollY) / vh) * canvasHeight;
        iw = (img.rect.w / vw) * canvasWidth;
        ih = (img.rect.h / vh) * canvasHeight;
      } else {
        iw = img.width && img.width > 0 ? (img.width / vw) * canvasWidth : w * 0.5;
        ih = img.height && img.height > 0 ? (img.height / vh) * canvasHeight : h * 0.5;
        ix = x + (w - iw) / 2;
        iy = y + (h - ih) / 2;
      }
      items.push({
        kind: 'image',
        x: ix, y: iy,
        w: iw, h: ih,
        content: '',
        assetPath: img.filename ? 'rudra-assets/' + img.filename : 'rudra-assets/vision_image.png',
        effect: '',
        comment: 'Captured from web: ' + elementData.tag + (elementData.id ? '#' + elementData.id : '') + (img.type ? ' [' + img.type + ']' : ''),
        isBackground: false
      });
    }
  }

  // Build the full border-radius string (may differ per corner)
  const borderRadiusTL = s.borderTopLeftRadius || s.borderRadius || '0px';
  const borderRadiusTR = s.borderTopRightRadius || s.borderRadius || '0px';
  const borderRadiusBR = s.borderBottomRightRadius || s.borderRadius || '0px';
  const borderRadiusBL = s.borderBottomLeftRadius || s.borderRadius || '0px';
  const borderRadiusCSS = [borderRadiusTL, borderRadiusTR, borderRadiusBR, borderRadiusBL].join(' ');

  // Parse box-shadow for canvas effects
  const effects = [];
  let shadowColor = '#000000';
  let shadowBlur = 10;
  let shadowDir = 'all';
  if (s.boxShadow && s.boxShadow !== 'none') {
    effects.push('shadow');
    const bs = s.boxShadow;
    const colorMatch = bs.match(/(rgba?\([^)]+\)|#[0-9a-fA-F]{3,8})\s*$/);
    if (colorMatch) shadowColor = colorMatch[1];
    else {
      const parts = bs.split(/\s+/);
      for (const p of parts) {
        if (p.startsWith('#') || p.startsWith('rgb')) { shadowColor = p; break; }
      }
    }
    const blurMatch = bs.match(/(\d+(?:\.\d+)?)\s*px\s*(?:\d+(?:\.\d+)?)\s*px\s*(\d+(?:\.\d+)?)\s*px/);
    if (blurMatch) {
      shadowBlur = parseInt(blurMatch[2]) || 10;
      const ox = parseFloat(blurMatch[1]) || 0;
      if (ox > 0) shadowDir = 'right';
      else if (ox < 0) shadowDir = 'left';
    } else {
      const simpleBlur = bs.match(/(\d+(?:\.\d+)?)\s*px/);
      if (simpleBlur) shadowBlur = parseInt(simpleBlur[1]) || 10;
    }
  }

  if (s.backdropFilter && s.backdropFilter.includes('blur')) {
    effects.push('glassmorphism');
  }

  const opacity = s.opacity && s.opacity !== '1' ? parseFloat(s.opacity) : 1;

  // Check if element is a simple text element (no complex children)
  const htmlLower = (elementData.html || '').toLowerCase();
  const hasComplexChildren =
    htmlLower.includes('<img') || htmlLower.includes('<svg') || htmlLower.includes('<video') ||
    htmlLower.includes('<button') || htmlLower.includes('<input') || htmlLower.includes('<select') ||
    htmlLower.includes('<textarea') || htmlLower.includes('<canvas') || htmlLower.includes('<iframe') ||
    htmlLower.includes('<table') || htmlLower.includes('<form');
  const isTextElement = !hasComplexChildren &&
    elementData.text && elementData.text.trim().length > 0;

  if (isTextElement) {
    // Simple text element: create rect (background/border) + text items
    const bgColor = elementData.resolvedBgColor || rgbToHex(s.backgroundColor) || null;
    const textColor = elementData.resolvedColor || rgbToHex(s.color) || '#000000';
    const hasBg = bgColor && bgColor !== 'transparent';
    const hasBorder = s.borderWidth && parseInt(s.borderWidth) > 0 && s.borderStyle && s.borderStyle !== 'none';

    const groupChildren = [];

    // Only create rect if element has background or border
    if (hasBg || hasBorder) {
      groupChildren.push({
        kind: 'rect',
        x: x, y: y,
        w: w, h: h,
        borderRadius: parseInt(borderRadiusTL) || 0,
        fillColor: bgColor || 'transparent',
        fillType: hasBg ? 'solid' : 'none',
        color: hasBorder ? (rgbToHex(s.borderColor) || 'transparent') : 'transparent',
        size: hasBorder ? parseInt(s.borderWidth) : 0,
        strokeColor: rgbToHex(s.borderColor) || 'transparent',
        strokeWidth: hasBorder ? parseInt(s.borderWidth) : 0,
        effects: effects,
        shadowColor: shadowColor,
        shadowBlur: shadowBlur,
        shadowDir: shadowDir,
        opacity: opacity,
        isBackground: false,
        comment: ''
      });
    }

    // Create text item
    const fontSize = parseInt(s.fontSize) || 16;
    const fontFamilyRaw = (s.fontFamily || 'sans-serif').split(',')[0].trim().replace(/"/g, '');
    const textX = x + (parseInt(s.paddingLeft) || 0);
    const textW = w - (parseInt(s.paddingLeft) || 0) - (parseInt(s.paddingRight) || 0);

    let resolvedTextColor = textColor;
    if (opacity < 1) {
      const c = rgbToHex(textColor);
      if (c) {
        const cr = parseInt(c.substring(1, 3), 16);
        const cg = parseInt(c.substring(3, 5), 16);
        const cb = parseInt(c.substring(5, 7), 16);
        resolvedTextColor = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + opacity + ')';
      }
    }

    const textEffects = [];
    if (s.textShadow && s.textShadow !== 'none') {
      textEffects.push('shadow');
    }

    groupChildren.push({
      kind: 'text',
      x: textX,
      y: y + (parseInt(s.paddingTop) || 0) + fontSize,
      w: textW,
      h: h - (parseInt(s.paddingTop) || 0) - (parseInt(s.paddingBottom) || 0),
      text: elementData.text.trim().substring(0, 500),
      color: resolvedTextColor,
      size: fontSize,
      fontFamily: fontFamilyRaw,
      fontWeight: s.fontWeight || 'normal',
      fontStyle: s.fontStyle || 'normal',
      textDecoration: s.textDecoration || 'none',
      underline: s.textDecoration && s.textDecoration.includes('underline'),
      textAlign: s.textAlign || 'left',
      letterSpacing: s.letterSpacing || 'normal',
      lineHeight: s.lineHeight || 'normal',
      effects: textEffects,
      opacity: opacity,
      comment: 'Captured from web: ' + elementData.tag + (elementData.id ? '#' + elementData.id : '')
    });

    if (groupChildren.length === 1) {
      items.push(groupChildren[0]);
    } else if (groupChildren.length > 1) {
      items.push({
        kind: 'group',
        x: x, y: y,
        w: w, h: h,
        items: groupChildren,
        comment: 'Captured from web: ' + elementData.tag + (elementData.id ? '#' + elementData.id : '')
      });
    }

    return items;
  }

  // --- Complex element: webElement with full CSS for pixel-perfect rendering ---
  items.push({
    kind: 'webElement',
    x: x, y: y,
    w: w, h: h,
    // All the CSS properties needed for pixel-perfect rendering
    css: {
      // Box model
      backgroundColor: s.backgroundColor || 'transparent',
      color: s.color || '#000000',
      // Borders
      border: s.border || '',
      borderTop: s.borderTop || '',
      borderRight: s.borderRight || '',
      borderBottom: s.borderBottom || '',
      borderLeft: s.borderLeft || '',
      borderWidth: s.borderWidth || '',
      borderStyle: s.borderStyle || '',
      borderColor: s.borderColor || '',
      borderTopWidth: s.borderTopWidth || '',
      borderRightWidth: s.borderRightWidth || '',
      borderBottomWidth: s.borderBottomWidth || '',
      borderLeftWidth: s.borderLeftWidth || '',
      borderTopStyle: s.borderTopStyle || '',
      borderRightStyle: s.borderRightStyle || '',
      borderBottomStyle: s.borderBottomStyle || '',
      borderLeftStyle: s.borderLeftStyle || '',
      borderTopColor: s.borderTopColor || '',
      borderRightColor: s.borderRightColor || '',
      borderBottomColor: s.borderBottomColor || '',
      borderLeftColor: s.borderLeftColor || '',
      // Border radius per corner
      borderRadius: borderRadiusCSS || '',
      borderTopLeftRadius: s.borderTopLeftRadius || '',
      borderTopRightRadius: s.borderTopRightRadius || '',
      borderBottomLeftRadius: s.borderBottomLeftRadius || '',
      borderBottomRightRadius: s.borderBottomRightRadius || '',
      // Typography
      fontFamily: s.fontFamily || '',
      fontSize: s.fontSize || '',
      fontWeight: s.fontWeight || '',
      fontStyle: s.fontStyle || '',
      lineHeight: s.lineHeight || '',
      letterSpacing: s.letterSpacing || '',
      textAlign: s.textAlign || '',
      textDecoration: s.textDecoration || '',
      textTransform: s.textTransform || '',
      textShadow: s.textShadow || '',
      whiteSpace: s.whiteSpace || '',
      wordBreak: s.wordBreak || '',
      textOverflow: s.textOverflow || '',
      // Spacing
      padding: s.padding || '',
      paddingTop: s.paddingTop || '',
      paddingRight: s.paddingRight || '',
      paddingBottom: s.paddingBottom || '',
      paddingLeft: s.paddingLeft || '',
      margin: s.margin || '0px',
      marginTop: s.marginTop || '',
      marginRight: s.marginRight || '',
      marginBottom: s.marginBottom || '',
      marginLeft: s.marginLeft || '',
      // Effects
      boxShadow: s.boxShadow || '',
      opacity: s.opacity || '',
      backdropFilter: s.backdropFilter || '',
      filter: s.filter || '',
      transform: s.transform || '',
      transformOrigin: s.transformOrigin || '',
      // Background
      backgroundImage: s.backgroundImage || '',
      backgroundSize: s.backgroundSize || '',
      backgroundPosition: s.backgroundPosition || '',
      backgroundRepeat: s.backgroundRepeat || '',
      backgroundClip: s.backgroundClip || '',
      // Layout (for content rendering)
      display: s.display || '',
      flexDirection: s.flexDirection || '',
      justifyContent: s.justifyContent || '',
      alignItems: s.alignItems || '',
      gap: s.gap || '',
      flexWrap: s.flexWrap || '',
      // Misc
      outline: s.outline || '',
      overflow: s.overflow || '',
      overflowX: s.overflowX || '',
      overflowY: s.overflowY || '',
      objectFit: s.objectFit || '',
      cursor: 'default',
      visibility: s.visibility || '',
      mixBlendMode: s.mixBlendMode || ''
    },
    // Raw CSS text for generateing inline style (most accurate)
    fullCssText: elementData.fullCssText || buildCssText({
      backgroundColor: s.backgroundColor,
      color: s.color,
      border: s.border,
      borderWidth: s.borderWidth,
      borderStyle: s.borderStyle,
      borderColor: s.borderColor,
      borderTopWidth: s.borderTopWidth,
      borderTopStyle: s.borderTopStyle,
      borderTopColor: s.borderTopColor,
      borderRadius: borderRadiusCSS,
      borderTopLeftRadius: s.borderTopLeftRadius,
      borderTopRightRadius: s.borderTopRightRadius,
      borderBottomLeftRadius: s.borderBottomLeftRadius,
      borderBottomRightRadius: s.borderBottomRightRadius,
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
      fontStyle: s.fontStyle,
      lineHeight: s.lineHeight,
      letterSpacing: s.letterSpacing,
      textAlign: s.textAlign,
      textDecoration: s.textDecoration,
      padding: s.padding,
      paddingTop: s.paddingTop,
      paddingRight: s.paddingRight,
      paddingBottom: s.paddingBottom,
      paddingLeft: s.paddingLeft,
      margin: s.margin,
      boxShadow: s.boxShadow,
      backgroundImage: s.backgroundImage,
      backgroundSize: s.backgroundSize,
      display: s.display,
      flexDirection: s.flexDirection,
      justifyContent: s.justifyContent,
      alignItems: s.alignItems,
      gap: s.gap,
      overflow: s.overflow,
      opacity: s.opacity
    }),
    // Inner HTML snapshot for complex element content
    htmlSnapshot: elementData.htmlSnapshot || '',
    // Inner text for simpler rendering
    text: elementData.text || '',
    // Full outerHTML for AI context
    outerHTML: elementData.outerHTML || '',
    // Structured child elements with individual HTML/CSS
    childElements: elementData.childElements || [],
    // Raw innerHTML (may be huge)
    html: elementData.html || '',
    // Dimensions as captured (for re-scaling)
    capturedWidth: r.width,
    capturedHeight: r.height,
    // For selection/resize compatibility with canvas
    effects: effects,
    shadowColor: shadowColor,
    shadowBlur: shadowBlur,
    shadowDir: shadowDir,
    opacity: opacity,
    // Fallback fill for non-HTML rendering
    fillColor: elementData.resolvedBgColor || rgbToHex(s.backgroundColor) || 'transparent',
    fillType: (elementData.resolvedBgColor || (s.backgroundColor && s.backgroundColor !== 'rgba(0, 0, 0, 0)')) ? 'solid' : 'none',
    borderRadius: parseInt(borderRadiusTL) || 0,
    color: (s.borderWidth && parseInt(s.borderWidth) > 0) ? (rgbToHex(s.borderColor) || 'transparent') : 'transparent',
    size: parseInt(s.borderWidth) || 0,
    isBackground: false,
    comment: 'Captured from web: ' + elementData.tag + (elementData.id ? '#' + elementData.id : '')
  });

  return items;
}

module.exports = {
  launchVisionBrowser,
  closeVisionBrowser,
  navigateToUrl,
  startCapture,
  stopCapture,
  getCapturedElements,
  clearCapturedElements,
  downloadImageToAssets,
  screenshotPage,
  captureElementScreenshot,
  captureVidScreenshot,
  captureRectScreenshot,
  getPageInfo,
  elementToSketchItems
};
