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

  getContextMessages(maxTokens = 8000) {
    const msgs = this.messages.slice(-50);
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

module.exports = {
  Session,
  getSession,
  deleteSession,
  listSessions,
  clearAllSessions,
};
