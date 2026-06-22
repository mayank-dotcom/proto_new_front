const vscode = require('vscode');
const path = require('path');

class StoredSession {
  constructor(sessionId, messages, inputTokens, outputTokens) {
    this.sessionId = sessionId;
    this.messages = messages || [];
    this.inputTokens = inputTokens || 0;
    this.outputTokens = outputTokens || 0;
  }
}

function getSessionsDir() {
  const baseDir = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
  return path.join(baseDir, '.claw-sessions');
}

async function saveSession(sessionOrId, messages, directory) {
  const fs = require('fs');
  let session;
  if (typeof sessionOrId === 'string') {
    session = new StoredSession(sessionOrId, messages || []);
  } else {
    session = sessionOrId;
    directory = messages;
  }
  const dir = directory || getSessionsDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const filePath = path.join(dir, `${session.sessionId}.json`);
  const data = JSON.stringify({
    sessionId: session.sessionId,
    messages: session.messages,
    inputTokens: session.inputTokens,
    outputTokens: session.outputTokens,
    savedAt: Date.now(),
  }, null, 2);
  fs.writeFileSync(filePath, data, 'utf8');
  return filePath;
}

function loadSession(sessionId, directory) {
  const fs = require('fs');
  const dir = directory || getSessionsDir();
  const filePath = path.join(dir, `${sessionId}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return new StoredSession(data.sessionId, data.messages || [], data.inputTokens || 0, data.outputTokens || 0);
  } catch (e) {
    return null;
  }
}

function listSessions(directory) {
  const fs = require('fs');
  const dir = directory || getSessionsDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => loadSession(f.replace('.json', ''), dir))
    .filter(Boolean);
}

function deleteSession(sessionId, directory) {
  const fs = require('fs');
  const dir = directory || getSessionsDir();
  const filePath = path.join(dir, `${sessionId}.json`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    return true;
  }
  return false;
}

module.exports = {
  StoredSession,
  saveSession,
  loadSession,
  listSessions,
  deleteSession,
  getSessionsDir,
};
