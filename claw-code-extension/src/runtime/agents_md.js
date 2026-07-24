let vscode = null;
try {
  vscode = require('vscode');
} catch (_) {
  vscode = null;
}
const path = require('path');
const fs = require('fs');

const CLAW_DIR = '.claw';
const AGENTS_MD_FILE = 'AGENTS.md';

function getWorkspaceRoot() {
  if (vscode?.workspace?.workspaceFolders?.length) {
    return vscode.workspace.workspaceFolders[0].uri?.fsPath || null;
  }
  return process.cwd();
}

function getClawDir() {
  const root = getWorkspaceRoot();
  if (!root) return null;
  return path.join(root, CLAW_DIR);
}

function getAgentsMdPath() {
  const dir = getClawDir();
  if (!dir) return null;
  return path.join(dir, AGENTS_MD_FILE);
}

function ensureClawDir() {
  const dir = getClawDir();
  if (!dir) return null;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function appendToAgentsMd(section, content, sessionId) {
  try {
    const filePath = getAgentsMdPath();
    if (!filePath) return false;
    ensureClawDir();
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    
    // Extract first line of content for a clean, short summary description
    let firstLine = content.trim().split('\n')[0].replace(/^[-*\s`]+|[`]+$/g, '');
    if (firstLine.length > 80) {
      firstLine = firstLine.slice(0, 77) + '...';
    }
    
    const entry = `\n<details>\n<summary><b>[${section}]</b> ${firstLine} — ${timestamp}</summary>\n\n${content}\n\n</details>\n`;
    fs.appendFileSync(filePath, entry, 'utf8');
    return true;
  } catch (e) {
    console.log(`[claw] AGENTS.md write error: ${e.message}`);
    return false;
  }
}

function readAgentsMd() {
  try {
    const filePath = getAgentsMdPath();
    if (!filePath || !fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return '';
  }
}

function getContextSummary(maxChars = 3000) {
  const content = readAgentsMd();
  if (!content) return '';
  if (content.length <= maxChars) return content;
  const lines = content.split('\n');
  let result = [];
  let totalLen = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (totalLen + line.length + 1 > maxChars) break;
    result.unshift(line);
    totalLen += line.length + 1;
  }
  return result.join('\n') + `\n\n*(... ${content.length - totalLen} older chars truncated)*`;
}

function clearAgentsMd() {
  const filePath = getAgentsMdPath();
  if (!filePath) return false;
  ensureClawDir();
  fs.writeFileSync(filePath, `# AGENTS.md — Exploration Log\n\nTrack of files read, directories explored, and searches performed.\n`, 'utf8');
  return true;
}

module.exports = {
  appendToAgentsMd,
  readAgentsMd,
  getContextSummary,
  getAgentsMdPath,
  getClawDir,
  clearAgentsMd,
};
