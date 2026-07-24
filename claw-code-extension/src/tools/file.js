const vscode = require('vscode');
const path = require('path');

function resolveUri(filepath) {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  const activeEditor = vscode.window.activeTextEditor;

  const isAbsolute = /^[a-zA-Z]:[\\/]/.test(filepath) || filepath.startsWith('/') || filepath.startsWith('\\');
  if (isAbsolute) return vscode.Uri.file(filepath);
  if (workspaceFolder) {
    return vscode.Uri.file(path.resolve(workspaceFolder.uri.fsPath, filepath));
  }
  if (activeEditor) {
    return vscode.Uri.file(path.resolve(path.dirname(activeEditor.document.uri.fsPath), filepath));
  }
  return vscode.Uri.file(path.resolve(filepath));
}

async function readFile(filepath) {
  try {
    const uri = resolveUri(filepath);
    const bytes = await vscode.workspace.fs.readFile(uri);
    return Buffer.from(bytes).toString('utf8');
  } catch (err) {
    throw new Error(`Cannot read "${filepath}": ${err.message}`);
  }
}

async function writeFile(filepath, content) {
  try {
    const uri = resolveUri(filepath);
    const parentDir = vscode.Uri.joinPath(uri, '..');
    await vscode.workspace.fs.createDirectory(parentDir);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf8'));
    const stat = await vscode.workspace.fs.stat(uri);
    return { path: filepath, size: stat.size };
  } catch (err) {
    throw new Error(`Cannot write "${filepath}": ${err.message}`);
  }
}

async function editFile(filepath, oldText, newText) {
  try {
    const uri = resolveUri(filepath);
    const bytes = await vscode.workspace.fs.readFile(uri);
    let content = Buffer.from(bytes).toString('utf8');

    if (!content.includes(oldText)) {
      throw new Error(`Could not find the specified text in "${filepath}"`);
    }

    content = content.replace(oldText, newText);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf8'));

    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);

    return { path: filepath, replaced: true };
  } catch (err) {
    throw new Error(`Cannot edit "${filepath}": ${err.message}`);
  }
}

async function deleteFile(filepath) {
  try {
    const uri = resolveUri(filepath);
    await vscode.workspace.fs.delete(uri, { useTrash: true });
    return { path: filepath, deleted: true };
  } catch (err) {
    throw new Error(`Cannot delete "${filepath}": ${err.message}`);
  }
}

async function readMultipleFiles(filepaths) {
  const results = [];
  for (const fp of filepaths) {
    try {
      const content = await readFile(fp);
      results.push({ path: fp, content, success: true });
    } catch (err) {
      results.push({ path: fp, error: err.message, success: false });
    }
  }
  return results;
}

function cleanContent(content) {
  if (typeof content !== 'string') return content;

  // Replace base64 data URLs: data:image/png;base64,...
  let clean = content.replace(/(data:[a-zA-Z0-9\/+\.-]+;base64,)([A-Za-z0-9+\/=\s\r\n\t]{100,})/g, (match, prefix, base64) => {
    return `${prefix}[Base64 data truncated (original length: ${base64.length} chars)]`;
  });

  // Replace long raw base64-like words (longer than 200 chars) containing only alphanumeric, +, /, and =
  clean = clean.replace(/([A-Za-z0-9+\/=]{200,})/g, (match, base64) => {
    return `[Base64 string truncated (original length: ${base64.length} chars)]`;
  });

  return clean;
}

module.exports = {
  readFile, writeFile, editFile, deleteFile, readMultipleFiles, resolveUri, cleanContent,
};
