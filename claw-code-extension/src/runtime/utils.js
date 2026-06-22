class PromiseQueue {
  constructor(concurrency = 3) {
    this._concurrency = concurrency;
    this._running = 0;
    this._queue = [];
  }

  async add(fn) {
    return new Promise((resolve, reject) => {
      this._queue.push({ fn, resolve, reject });
      this._next();
    });
  }

  _next() {
    if (this._running >= this._concurrency || this._queue.length === 0) return;
    const { fn, resolve, reject } = this._queue.shift();
    this._running++;
    Promise.resolve().then(() => fn()).then(resolve, reject).finally(() => {
      this._running--;
      this._next();
    });
  }

  get pending() {
    return this._queue.length;
  }

  get running() {
    return this._running;
  }
}

module.exports = {
  PromiseQueue,
};
