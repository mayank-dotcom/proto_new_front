const vscode = require('vscode');

class PortContext {
  constructor(sourceRoot, testRoot, assetsRoot, fileCount, testFileCount, assetFileCount) {
    this.sourceRoot = sourceRoot || '';
    this.testRoot = testRoot || '';
    this.assetsRoot = assetsRoot || '';
    this.fileCount = fileCount || 0;
    this.testFileCount = testFileCount || 0;
    this.assetFileCount = assetFileCount || 0;
    this.activeFile = '';
    this.activeLanguage = '';
    this.workspaceFolders = [];
  }
}

function buildPortContext() {
  const ctx = new PortContext();
  const folders = vscode.workspace.workspaceFolders;
  if (folders) {
    ctx.workspaceFolders = folders.map(f => f.uri.fsPath);
    if (folders.length > 0) {
      ctx.sourceRoot = folders[0].uri.fsPath;
    }
  }
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    ctx.activeFile = vscode.workspace.asRelativePath(editor.document.uri);
    ctx.activeLanguage = editor.document.languageId;
  }
  return ctx;
}

function renderContext(context) {
  let result = '';
  if (context.workspaceFolders.length > 0) {
    result += `Workspace: ${context.workspaceFolders.join(', ')}\n`;
  } else {
    result += 'No workspace folder open.\n';
  }
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const relPath = vscode.workspace.asRelativePath(editor.document.uri);
    result += `Active file: ${relPath} (${editor.document.languageId})`;
    const selection = editor.selection;
    if (!selection.isEmpty) {
      const text = editor.document.getText(selection);
      result += `\nSelected code:\n\`\`\`${editor.document.languageId}\n${text}\n\`\`\``;
    }
  }
  return result;
}

module.exports = {
  PortContext,
  buildPortContext,
  renderContext,
};
