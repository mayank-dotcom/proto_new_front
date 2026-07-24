const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { parseSketchDocument, buildSketchDocument, computeBounds, sketchItemsToText } = require('./sketch-model');

async function readSketchFile(filepath) {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new Error('No workspace folder is open.');
  }
  const rootPath = folders[0].uri.fsPath;
  const fullPath = path.resolve(rootPath, filepath);

    if (!fs.existsSync(fullPath)) {
    throw new Error(`Sketch file not found: ${filepath}`);
  }

  const text = fs.readFileSync(fullPath, 'utf8');
  const items = parseSketchDocument(text);
  const bounds = computeBounds(items);

  const desc = items.length === 0
    ? '(empty sketch)'
    : sketchItemsToText(items);

  return {
    filepath,
    itemCount: items.length,
    bounds,
    rawJson: text,
    description: desc,
  };
}

async function writeSketchFile(filepath, items) {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new Error('No workspace folder is open.');
  }
  const rootPath = folders[0].uri.fsPath;
  const fullPath = path.resolve(rootPath, filepath);

  if (!filepath.endsWith('.sketch.json')) {
    filepath = filepath.replace(/\.json$/, '') + '.sketch.json';
  }

  let actualItems = items;
  let canvasWidth = 1440;
  let canvasHeight = 900;
  if (!Array.isArray(items) && items && Array.isArray(items.items)) {
    actualItems = items.items;
    canvasWidth = items.canvasWidth || 1440;
    canvasHeight = items.canvasHeight || 900;
  } else if (Array.isArray(items)) {
    canvasWidth = items.canvasWidth || 1440;
    canvasHeight = items.canvasHeight || 900;
  }

  const doc = buildSketchDocument(actualItems, canvasWidth, canvasHeight);
  fs.writeFileSync(fullPath, JSON.stringify(doc, null, 2), 'utf8');
  return { path: fullPath, itemCount: actualItems.length };
}

module.exports = {
  readSketchFile,
  writeSketchFile,
};
