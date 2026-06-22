const vscode = require('vscode');
const path = require('path');
const fs = require('fs');

function globToRegExp(pattern) {
  let p = pattern.replace(/\\/g, '/');
  if (!p.includes('/') && !p.startsWith('**/')) {
    p = '**/' + p;
  }
  // escape regex characters
  p = p.replace(/[.+^${}()|[\]]/g, '\\$&');
  // convert glob wildcards to regex
  p = p.replace(/\?/g, '.');
  p = p.replace(/\*\*/g, '.*');
  p = p.replace(/(?<!\.)\*/g, '[^/]*');
  return new RegExp('^' + p + '$', 'i');
}

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next',
  'vendor', '.venv', 'venv', '__pycache__',
  '.mypy_cache', '.pytest_cache', '.sass-cache',
  '.parcel-cache', '.yarn', '.pnp', '.pnpm-store',
  'target', 'bin', 'obj', 'coverage', '.nyc_output',
  '.vscode', '.idea',
]);

function findFilesRecursively(dir, baseDir, results = [], maxResults = 10000) {
  if (results.length >= maxResults) return results;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= maxResults) break;
      const name = entry.name;
      if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
      const fullPath = path.join(dir, name);
      if (entry.isDirectory()) {
        findFilesRecursively(fullPath, baseDir, results, maxResults);
      } else if (entry.isFile()) {
        const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
        results.push({ fullPath, relPath });
      }
    }
  } catch (e) {
    // ignore
  }
  return results;
}

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp3', '.mp4', '.avi', '.mov', '.wav', '.ogg',
  '.zip', '.tar', '.gz', '.rar', '.7z',
  '.exe', '.dll', '.so', '.dylib', '.bin',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.wasm', '.o', '.a', '.lib', '.obj',
]);

function isLikelyBinary(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return BINARY_EXTENSIONS.has(ext);
}

async function globSearch(pattern, options = {}) {
  const { maxResults = 200 } = options;
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) throw new Error('No workspace folder open');
  const rootPath = workspaceFolder.uri.fsPath;

  const allFiles = findFilesRecursively(rootPath, rootPath, [], 10000);
  const regex = globToRegExp(pattern);

  const matched = [];
  for (const file of allFiles) {
    if (matched.length >= maxResults) break;
    if (regex.test(file.relPath)) {
      matched.push(file.relPath);
    }
  }
  return matched;
}

async function grepSearch(pattern, options = {}) {
  const { include = '**/*', maxResults = 100, contextLines = 0 } = options;

  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) throw new Error('No workspace folder open');
  const rootPath = workspaceFolder.uri.fsPath;

  const allFiles = findFilesRecursively(rootPath, rootPath, [], 10000);
  const includeRegex = globToRegExp(include);

  const matchedFiles = allFiles.filter(f => includeRegex.test(f.relPath));
  const results = [];
  let count = 0;

  const lowerPattern = pattern.toLowerCase();

  for (const file of matchedFiles) {
    if (count >= maxResults) break;
    if (isLikelyBinary(file.fullPath)) continue;
    try {
      const content = fs.readFileSync(file.fullPath, 'utf8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        if (count >= maxResults) break;
        if (lines[i].toLowerCase().includes(lowerPattern)) {
          let match = { file: file.relPath, line: i + 1, content: lines[i].trim() };
          if (contextLines > 0) {
            const start = Math.max(0, i - contextLines);
            const end = Math.min(lines.length, i + contextLines + 1);
            match.context = lines.slice(start, end).map((l, idx) => ({
              line: start + idx + 1,
              content: l.trim(),
              isMatch: (start + idx) === i,
            }));
          }
          results.push(match);
          count++;
        }
      }
    } catch (e) {
      // skip unreadable files
    }
  }
  return results;
}

async function listDirectory(dirPath, options = {}) {
  const { recursive = false, includePattern } = options;
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) throw new Error('No workspace folder open');

  const targetPath = dirPath || '.';
  let rootUri;
  if (path.isAbsolute(targetPath)) {
    rootUri = vscode.Uri.file(targetPath);
  } else {
    rootUri = vscode.Uri.file(path.resolve(workspaceFolder.uri.fsPath, targetPath));
  }
  const entries = [];

  async function scan(uri, depth) {
    if (depth > (recursive ? 10 : 1)) return;
    try {
      const dirEntries = await vscode.workspace.fs.readDirectory(uri);
      for (const [name, type] of dirEntries) {
        if (name.startsWith('.') || name === 'node_modules') continue;
        const relPath = path.join(vscode.workspace.asRelativePath(uri), name);
        if (includePattern && !name.endsWith(includePattern.replace('*', ''))) continue;
        entries.push({ name, path: relPath, isDir: type === vscode.FileType.Directory });
        if (type === vscode.FileType.Directory && recursive) {
          await scan(vscode.Uri.joinPath(uri, name), depth + 1);
        }
      }
    } catch (e) { /* skip unreadable dirs */ }
  }

  await scan(rootUri, 0);
  return entries;
}

module.exports = { globSearch, grepSearch, listDirectory };
