const { loadSession: storeLoadSession, listSessions: storeListSessions, deleteSession: storeDeleteSession } = require('./session_store');

const sessions = new Map();

class Session {
  constructor(id) {
    this.id = id || `session_${Date.now()}`;
    this.messages = [];
    this.createdAt = Date.now();
    this.updatedAt = Date.now();
    this.metadata = {};
  }

  addMessage(role, content, extra = {}) {
    this.messages.push({ role, content, ...extra, timestamp: Date.now() });
    this.updatedAt = Date.now();
  }

  getMessages() {
    return this.messages;
  }

  getContextMessages(maxTokens = 64000) {
    const msgs = this.messages.slice(-200);
    return msgs;
  }

  clear() {
    this.messages = [];
    this.updatedAt = Date.now();
  }
}

function getSession(id) {
  if (!sessions.has(id)) {
    sessions.set(id, new Session(id));
  }
  return sessions.get(id);
}

function deleteSession(id) {
  sessions.delete(id);
}

function listSessions() {
  return Array.from(sessions.keys());
}

function clearAllSessions() {
  sessions.clear();
}

async function loadSessionIntoMemory(id) {
  const loaded = await storeLoadSession(id);
  const session = new Session(id);
  if (loaded) {
    session.messages = loaded.messages || [];
    session.inputTokens = loaded.inputTokens || 0;
    session.outputTokens = loaded.outputTokens || 0;
  }
  sessions.set(id, session);
  return session;
}

async function deleteStoredSession(id) {
  sessions.delete(id);
  await storeDeleteSession(id);
}

async function listStoredSessions() {
  return await storeListSessions();
}

module.exports = {
  Session,
  getSession,
  deleteSession,
  listSessions,
  clearAllSessions,
  loadSessionIntoMemory,
  deleteStoredSession,
  listStoredSessions,
};
