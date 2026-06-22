class TranscriptStore {
  constructor() {
    this.entries = [];
    this.flushed = false;
  }

  append(event) {
    this.entries.push({ ...event, timestamp: Date.now() });
  }

  compact(keepLast = 50) {
    if (this.entries.length > keepLast) {
      this.entries = this.entries.slice(-keepLast);
    }
  }

  replay() {
    return [...this.entries];
  }

  flush() {
    this.flushed = true;
    return this.replay();
  }

  clear() {
    this.entries = [];
    this.flushed = false;
  }
}

module.exports = { TranscriptStore };
