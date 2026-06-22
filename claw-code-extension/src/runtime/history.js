class HistoryLog {
  constructor() {
    this._entries = [];
  }

  add(title, detail) {
    this._entries.push({
      title,
      detail: detail || '',
      timestamp: Date.now(),
    });
  }

  asMarkdown() {
    if (this._entries.length === 0) return '*No history entries.*';
    return this._entries.map(e => {
      const time = new Date(e.timestamp).toISOString().slice(11, 19);
      return `- [${time}] **${e.title}**${e.detail ? `: ${e.detail}` : ''}`;
    }).join('\n');
  }

  asText() {
    if (this._entries.length === 0) return 'No history entries.';
    return this._entries.map(e => {
      const time = new Date(e.timestamp).toISOString();
      return `${time} | ${e.title}${e.detail ? ` | ${e.detail}` : ''}`;
    }).join('\n');
  }

  get entries() {
    return [...this._entries];
  }

  clear() {
    this._entries = [];
  }

  get length() {
    return this._entries.length;
  }
}

module.exports = { HistoryLog };
