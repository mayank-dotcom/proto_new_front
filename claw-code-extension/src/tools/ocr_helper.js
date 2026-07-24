const path = require('path');
const os = require('os');
const fs = require('fs');

let extensionContext = null;
let ocrCachePath = null;

/**
 * Configure the extension context to resolve the storage path.
 * @param {import('vscode').ExtensionContext} context 
 */
function setOcrContext(context) {
  extensionContext = context;
  if (context && context.globalStorageUri) {
    ocrCachePath = context.globalStorageUri.fsPath;
  }
}

/**
 * Get or create the OCR cache directory.
 * @returns {string}
 */
function getOcrCachePath() {
  if (ocrCachePath) {
    if (!fs.existsSync(ocrCachePath)) {
      try {
        fs.mkdirSync(ocrCachePath, { recursive: true });
      } catch (e) {
        console.error('[OCR] Failed to create global storage directory:', e);
      }
    }
    return ocrCachePath;
  }

  // Fallback to temp directory if context storage is unavailable
  const fallbackPath = path.join(os.tmpdir(), 'claw-ocr-cache');
  if (!fs.existsSync(fallbackPath)) {
    try {
      fs.mkdirSync(fallbackPath, { recursive: true });
    } catch (e) {
      console.error('[OCR] Failed to create temp directory:', e);
    }
  }
  return fallbackPath;
}

/**
 * Perform OCR on a file path, Buffer, or Base64 image.
 * @param {string|Buffer} imageInput 
 * @returns {Promise<string>} Extracted text
 */
async function runOcrLocal(imageInput) {
  let base64 = '';
  let mimeType = 'image/png';

  if (typeof imageInput === 'string' && imageInput.startsWith('data:image/')) {
    const commaIdx = imageInput.indexOf(',');
    if (commaIdx !== -1) {
      const header = imageInput.substring(0, commaIdx);
      const match = header.match(/data:(image\/\w+);base64/);
      if (match) mimeType = match[1];
      base64 = imageInput.substring(commaIdx + 1);
    }
  } else if (typeof imageInput === 'string' && !fs.existsSync(imageInput) && /^[a-zA-Z0-9+/=]+$/.test(imageInput.trim())) {
    base64 = imageInput.trim();
  } else {
    // If it is a file path
    const filePath = imageInput;
    if (fs.existsSync(filePath)) {
      const bytes = fs.readFileSync(filePath);
      base64 = bytes.toString('base64');
      const ext = path.extname(filePath).toLowerCase().replace('.', '');
      if (['jpg', 'jpeg'].includes(ext)) mimeType = 'image/jpeg';
      else if (ext === 'webp') mimeType = 'image/webp';
      else if (ext === 'gif') mimeType = 'image/gif';
      else if (ext === 'bmp') mimeType = 'image/bmp';
    }
  }

  // Attempt AI-powered vision OCR first
  if (base64) {
    try {
      console.log('[OCR] Attempting AI-powered vision OCR using gpt-4o-mini...');
      const { chatCompletion } = require('../backend/client');
      const imageUrl = `data:${mimeType};base64,${base64}`;

      const messages = [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Perform OCR on this image. Extract all text exactly as written, including handwriting, handwritten notes, tables, symbols, or paragraphs. Preserve the visual structure, layout, and line breaks. Output ONLY the extracted text with no other conversation or introduction.'
            },
            {
              type: 'image_url',
              image_url: { url: imageUrl }
            }
          ]
        }
      ];

      const response = await chatCompletion({ messages, model: 'openai/gpt-4o-mini' });
      const text = response.content || response.choices?.[0]?.message?.content;
      if (text) {
        console.log(`[OCR] AI-powered recognition complete. Extracted ${text.length} characters.`);
        return text.trim();
      }
    } catch (aiErr) {
      console.error('[OCR] AI-powered vision OCR failed. Falling back to local Tesseract...', aiErr.message);
    }
  }

  // Fallback to local Tesseract OCR
  let tesseractInput = imageInput;
  if (base64) {
    tesseractInput = Buffer.from(base64, 'base64');
  }

  const cachePath = getOcrCachePath();
  console.log(`[OCR] Initializing Tesseract worker with cachePath: ${cachePath}`);

  const { createWorker } = require('tesseract.js');
  const worker = await createWorker('eng', 1, {
    cachePath: cachePath,
    cacheMethod: 'write',
    logger: m => console.log(`[OCR Worker] ${m.status}: ${Math.round(m.progress * 100)}%`),
  });

  try {
    console.log('[OCR Tesseract] Beginning local recognition...');
    const { data: { text } } = await worker.recognize(tesseractInput);
    console.log(`[OCR Tesseract] Local recognition complete. Extracted ${text ? text.length : 0} characters.`);
    return text || '';
  } catch (err) {
    console.error('[OCR Tesseract] Error during local recognition:', err);
    throw err;
  } finally {
    await worker.terminate();
    console.log('[OCR Tesseract] Worker terminated.');
  }
}

module.exports = {
  setOcrContext,
  getOcrCachePath,
  runOcrLocal
};
