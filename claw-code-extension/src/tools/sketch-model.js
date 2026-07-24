const MAX_ABS_COORDINATE = 100000;
const MAX_ITEM_SIZE = 4096;
const DEFAULT_SKETCH_COLOR = '#1c1b1a';
const DEFAULT_SKETCH_SHAPE_SIZE = 2;
const DEFAULT_SKETCH_TEXT_SIZE = 16;
const DEFAULT_SKETCH_VERSION = 1;

function isRecord(value) {
  return typeof value === 'object' && value !== null;
}

function readNumber(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clampNumber(value) {
  const numeric = readNumber(value);
  if (numeric === null) return 0;
  return Math.max(-MAX_ABS_COORDINATE, Math.min(MAX_ABS_COORDINATE, numeric));
}

function clampSize(value) {
  const numeric = readNumber(value);
  if (numeric === null) return 1;
  return Math.max(1, Math.min(MAX_ITEM_SIZE, numeric));
}

function normalizeVersion(value) {
  const numeric = readNumber(value);
  if (numeric === null || numeric < DEFAULT_SKETCH_VERSION) return DEFAULT_SKETCH_VERSION;
  return Math.trunc(numeric);
}

function normalizeColor(value) {
  return typeof value === 'string' && value.trim() ? value : DEFAULT_SKETCH_COLOR;
}

function normalizePoint(value) {
  if (!isRecord(value)) return null;
  const x = clampNumber(value.x);
  const y = clampNumber(value.y);
  return { x, y };
}

function normalizeCommon(src, dest) {
  if (src.color !== undefined) dest.color = typeof src.color === 'string' ? src.color : DEFAULT_SKETCH_COLOR;
  if (src.size !== undefined) dest.size = readNumber(src.size) !== null ? Math.max(1, Number(src.size)) : undefined;
  if (src.effect !== undefined) dest.effect = typeof src.effect === 'string' ? src.effect : undefined;
  if (src.effects !== undefined) dest.effects = Array.isArray(src.effects) ? src.effects.filter(e => typeof e === 'string') : undefined;
  if (src.comment !== undefined) dest.comment = typeof src.comment === 'string' ? src.comment : undefined;
  if (src.rotation !== undefined) dest.rotation = readNumber(src.rotation) !== null ? Number(src.rotation) : undefined;
  if (src.isBackground !== undefined) dest.isBackground = !!src.isBackground;
  
  // Glassmorphism parameters
  if (src.glassColor !== undefined) dest.glassColor = typeof src.glassColor === 'string' ? src.glassColor : undefined;
  if (src.glassOpacity !== undefined) dest.glassOpacity = readNumber(src.glassOpacity) !== null ? Number(src.glassOpacity) : undefined;
  
  // Shadow parameters
  if (src.shadowColor !== undefined) dest.shadowColor = typeof src.shadowColor === 'string' ? src.shadowColor : undefined;
  if (src.shadowBlur !== undefined) dest.shadowBlur = readNumber(src.shadowBlur) !== null ? Number(src.shadowBlur) : undefined;
  if (src.shadowDir !== undefined) dest.shadowDir = typeof src.shadowDir === 'string' ? src.shadowDir : undefined;
}

function normalizePenStroke(value) {
  if (!Array.isArray(value.points)) return null;
  const points = value.points.map(p => normalizePoint(p)).filter(Boolean);
  if (points.length === 0) return null;
  const res = {
    kind: 'pen',
    points,
    isEraser: !!value.isEraser,
  };
  normalizeCommon(value, res);
  return res;
}

function normalizeRect(value) {
  const res = {
    kind: 'rect',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.borderRadius !== undefined) res.borderRadius = readNumber(value.borderRadius) !== null ? Number(value.borderRadius) : undefined;
  if (value.fillType !== undefined) res.fillType = typeof value.fillType === 'string' ? value.fillType : undefined;
  if (value.fillColor !== undefined) res.fillColor = typeof value.fillColor === 'string' ? value.fillColor : undefined;
  if (value.fillColor2 !== undefined) res.fillColor2 = typeof value.fillColor2 === 'string' ? value.fillColor2 : undefined;
  if (value.fillImage !== undefined) res.fillImage = typeof value.fillImage === 'string' ? value.fillImage : undefined;
  if (value.fillImageBase64 !== undefined) res.fillImageBase64 = typeof value.fillImageBase64 === 'string' ? value.fillImageBase64 : undefined;
  if (value.fillVideo !== undefined) res.fillVideo = typeof value.fillVideo === 'string' ? value.fillVideo : undefined;
  return res;
}

function normalizeCircle(value) {
  const res = {
    kind: 'circle',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.fillType !== undefined) res.fillType = typeof value.fillType === 'string' ? value.fillType : undefined;
  if (value.fillColor !== undefined) res.fillColor = typeof value.fillColor === 'string' ? value.fillColor : undefined;
  if (value.fillColor2 !== undefined) res.fillColor2 = typeof value.fillColor2 === 'string' ? value.fillColor2 : undefined;
  return res;
}

function normalizeTriangle(value) {
  const res = {
    kind: 'triangle',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.borderRadius !== undefined) res.borderRadius = readNumber(value.borderRadius) !== null ? Number(value.borderRadius) : undefined;
  if (value.fillType !== undefined) res.fillType = typeof value.fillType === 'string' ? value.fillType : undefined;
  if (value.fillColor !== undefined) res.fillColor = typeof value.fillColor === 'string' ? value.fillColor : undefined;
  if (value.fillColor2 !== undefined) res.fillColor2 = typeof value.fillColor2 === 'string' ? value.fillColor2 : undefined;
  return res;
}

function normalizeCapsule(value) {
  const res = {
    kind: 'capsule',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.fillType !== undefined) res.fillType = typeof value.fillType === 'string' ? value.fillType : undefined;
  if (value.fillColor !== undefined) res.fillColor = typeof value.fillColor === 'string' ? value.fillColor : undefined;
  if (value.fillColor2 !== undefined) res.fillColor2 = typeof value.fillColor2 === 'string' ? value.fillColor2 : undefined;
  return res;
}

function normalizeLine(value) {
  const res = {
    kind: 'line',
    x1: clampNumber(value.x1),
    y1: clampNumber(value.y1),
    x2: clampNumber(value.x2),
    y2: clampNumber(value.y2),
  };
  normalizeCommon(value, res);
  return res;
}

function normalizeArrow(value) {
  const res = {
    kind: 'arrow',
    x1: clampNumber(value.x1),
    y1: clampNumber(value.y1),
    x2: clampNumber(value.x2),
    y2: clampNumber(value.y2),
  };
  normalizeCommon(value, res);
  return res;
}

function normalizeTextItem(value) {
  const res = {
    kind: 'text',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    text: typeof value.text === 'string' ? value.text : '',
  };
  normalizeCommon(value, res);
  if (value.w !== undefined) res.w = clampNumber(value.w);
  if (value.h !== undefined) res.h = clampNumber(value.h);
  if (value.fontFamily !== undefined) res.fontFamily = typeof value.fontFamily === 'string' ? value.fontFamily : undefined;
  if (value.fontWeight !== undefined) res.fontWeight = typeof value.fontWeight === 'string' ? value.fontWeight : undefined;
  if (value.fontStyle !== undefined) res.fontStyle = typeof value.fontStyle === 'string' ? value.fontStyle : undefined;
  if (value.textDecoration !== undefined) res.textDecoration = typeof value.textDecoration === 'string' ? value.textDecoration : undefined;
  if (value.underline !== undefined) res.underline = !!value.underline;
  return res;
}

function normalizeImage(value) {
  const res = {
    kind: 'image',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.content !== undefined) res.content = typeof value.content === 'string' ? value.content : undefined;
  if (value.contentBase64 !== undefined) res.contentBase64 = typeof value.contentBase64 === 'string' ? value.contentBase64 : undefined;
  if (value.assetPath !== undefined) res.assetPath = typeof value.assetPath === 'string' ? value.assetPath : undefined;
  if (value.mask !== undefined) res.mask = typeof value.mask === 'string' ? value.mask : undefined;
  if (value.borderRadius !== undefined) res.borderRadius = readNumber(value.borderRadius) !== null ? Number(value.borderRadius) : undefined;
  return res;
}

function normalizeVideo(value) {
  const res = {
    kind: 'video',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.content !== undefined) res.content = typeof value.content === 'string' ? value.content : undefined;
  if (value.contentBase64 !== undefined) res.contentBase64 = typeof value.contentBase64 === 'string' ? value.contentBase64 : undefined;
  if (value.assetPath !== undefined) res.assetPath = typeof value.assetPath === 'string' ? value.assetPath : undefined;
  if (value.mask !== undefined) res.mask = typeof value.mask === 'string' ? value.mask : undefined;
  if (value.borderRadius !== undefined) res.borderRadius = readNumber(value.borderRadius) !== null ? Number(value.borderRadius) : undefined;
  return res;
}

function normalizeIcon(value) {
  const res = {
    kind: 'icon',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
  };
  normalizeCommon(value, res);
  if (value.name !== undefined) res.name = typeof value.name === 'string' ? value.name : undefined;
  if (value.svgPath !== undefined) res.svgPath = typeof value.svgPath === 'string' ? value.svgPath : undefined;
  return res;
}

function normalizeGroup(value) {
  if (!Array.isArray(value.items)) return null;
  const items = value.items.map(it => normalizeItem(it)).filter(Boolean);
  const res = {
    kind: 'group',
    x: clampNumber(value.x),
    y: clampNumber(value.y),
    w: clampNumber(value.w),
    h: clampNumber(value.h),
    items,
  };
  normalizeCommon(value, res);
  return res;
}

function normalizeItem(value) {
  if (!isRecord(value) || typeof value.kind !== 'string') return null;
  switch (value.kind) {
    case 'pen': return normalizePenStroke(value);
    case 'rect': return normalizeRect(value);
    case 'circle': return normalizeCircle(value);
    case 'triangle': return normalizeTriangle(value);
    case 'capsule': return normalizeCapsule(value);
    case 'line': return normalizeLine(value);
    case 'arrow': return normalizeArrow(value);
    case 'text': return normalizeTextItem(value);
    case 'image': return normalizeImage(value);
    case 'video': return normalizeVideo(value);
    case 'icon': return normalizeIcon(value);
    case 'group': return normalizeGroup(value);
    default: return null;
  }
}

function parseSketchDocument(text) {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed.items)) return [];
    const items = parsed.items.map(item => normalizeItem(item)).filter(Boolean);
    items.canvasWidth = parsed.canvasWidth;
    items.canvasHeight = parsed.canvasHeight;
    return items;
  } catch {
    return [];
  }
}

function buildSketchDocument(items, canvasWidth, canvasHeight) {
  const serializeItem = (item) => {
    if (!item) return null;
    const copy = { ...item };
    if (copy.items && Array.isArray(copy.items)) {
      copy.items = copy.items.map(serializeItem).filter(Boolean);
    }
    return copy;
  };
  return {
    version: DEFAULT_SKETCH_VERSION,
    canvasWidth: canvasWidth || items.canvasWidth || 1440,
    canvasHeight: canvasHeight || items.canvasHeight || 900,
    items: items.map(serializeItem).filter(Boolean),
  };
}

function computeBounds(items) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x, y, pad) => {
    minX = Math.min(minX, x - pad);
    minY = Math.min(minY, y - pad);
    maxX = Math.max(maxX, x + pad);
    maxY = Math.max(maxY, y + pad);
  };
  for (const item of items) {
    if (item.kind === 'pen') {
      const pad = Math.max(1, clampSize(item.size) / 2);
      for (const p of item.points) include(clampNumber(p.x), clampNumber(p.y), pad);
    } else if (item.kind === 'rect' || item.kind === 'circle' || item.kind === 'triangle' || item.kind === 'capsule' || item.kind === 'image' || item.kind === 'video' || item.kind === 'icon' || item.kind === 'group') {
      const pad = Math.max(1, clampSize(item.size) / 2);
      const x = clampNumber(item.x), y = clampNumber(item.y);
      const w = clampNumber(item.w), h = clampNumber(item.h);
      include(Math.min(x, x + w), Math.min(y, y + h), pad);
      include(Math.max(x, x + w), Math.max(y, y + h), pad);
    } else if (item.kind === 'line') {
      const pad = Math.max(1, clampSize(item.size) / 2);
      include(clampNumber(item.x1), clampNumber(item.y1), pad);
      include(clampNumber(item.x2), clampNumber(item.y2), pad);
    } else if (item.kind === 'arrow') {
      const pad = Math.max(1, clampSize(item.size) / 2) + 16;
      include(clampNumber(item.x1), clampNumber(item.y1), pad);
      include(clampNumber(item.x2), clampNumber(item.y2), pad);
    } else if (item.kind === 'text') {
      const x = clampNumber(item.x), y = clampNumber(item.y);
      const fs = Math.max(12, clampSize(item.size));
      const tw = Math.max(fs, item.text.length * fs * 0.62);
      include(x, y - fs, 4);
      include(x + tw, y + fs * 0.2, 4);
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 320, maxY: 200 };
  return { minX, minY, maxX, maxY };
}

function sketchItemsToText(items) {
  const parts = items.map((item, i) => {
    const base = `[${i}] kind: ${item.kind}`;
    const rot = item.rotation ? `, rotation: ${item.rotation}°` : '';
    const comm = item.comment ? `, comment: "${item.comment}"` : '';
    const eff = item.effect ? `, effect: ${item.effect}` : '';
    const extra = `${rot}${comm}${eff}`;

    if (item.kind === 'pen') {
      const pts = item.points.map(p => `(${Math.round(p.x)},${Math.round(p.y)})`).join(' ');
      return `${base}, points: ${pts}, color: ${item.color}, size: ${item.size}${extra}`;
    }
    if (item.kind === 'rect' || item.kind === 'circle' || item.kind === 'triangle' || item.kind === 'capsule') {
      const fill = item.fillType ? `, fill: ${item.fillType}` : '';
      return `${base}, x:${Math.round(item.x)} y:${Math.round(item.y)} w:${Math.round(item.w)} h:${Math.round(item.h)}, color: ${item.color}, size: ${item.size}${fill}${extra}`;
    }
    if (item.kind === 'line' || item.kind === 'arrow') {
      return `${base}, from:(${Math.round(item.x1)},${Math.round(item.y1)}) to:(${Math.round(item.x2)},${Math.round(item.y2)}), color: ${item.color}, size: ${item.size}${extra}`;
    }
    if (item.kind === 'text') {
      return `${base}, at:(${Math.round(item.x)},${Math.round(item.y)}), text: "${item.text}", color: ${item.color}, size: ${item.size}${extra}`;
    }
    if (item.kind === 'image' || item.kind === 'video') {
      const mask = item.mask ? `, mask: ${item.mask}` : '';
      return `${base}, x:${Math.round(item.x)} y:${Math.round(item.y)} w:${Math.round(item.w)} h:${Math.round(item.h)}${mask}${extra}`;
    }
    if (item.kind === 'icon') {
      return `${base}, name: "${item.name}", x:${Math.round(item.x)} y:${Math.round(item.y)} w:${Math.round(item.w)} h:${Math.round(item.h)}, color: ${item.color}, size: ${item.size}${extra}`;
    }
    if (item.kind === 'group') {
      const childrenDesc = sketchItemsToText(item.items).replace(/\n/g, '\n  ');
      return `${base}, x:${Math.round(item.x)} y:${Math.round(item.y)} w:${Math.round(item.w)} h:${Math.round(item.h)}${extra}, children:\n  ${childrenDesc}`;
    }
    return base;
  });
  return parts.join('\n');
}

module.exports = {
  parseSketchDocument,
  buildSketchDocument,
  computeBounds,
  sketchItemsToText,
  normalizeItem,
};
