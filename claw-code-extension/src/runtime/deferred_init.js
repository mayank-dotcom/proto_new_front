class DeferredInitResult {
  constructor(name) {
    this.name = name;
    this.status = 'pending';
    this.trusted = false;
    this.error = null;
    this.data = null;
  }

  approve() {
    this.trusted = true;
  }

  fulfill(data) {
    this.status = 'fulfilled';
    this.data = data;
  }

  reject(error) {
    this.status = 'rejected';
    this.error = error;
  }

  get isFulfilled() {
    return this.status === 'fulfilled';
  }

  get isRejected() {
    return this.status === 'rejected';
  }

  get isPending() {
    return this.status === 'pending';
  }

  toJSON() {
    return {
      name: this.name,
      status: this.status,
      trusted: this.trusted,
      error: this.error,
    };
  }
}

class DeferredInitManager {
  constructor() {
    this._items = new Map();
  }

  register(name) {
    const item = new DeferredInitResult(name);
    this._items.set(name, item);
    return item;
  }

  get(name) {
    return this._items.get(name) || null;
  }

  approveAll() {
    for (const item of this._items.values()) {
      item.approve();
    }
  }

  get pending() {
    return Array.from(this._items.values()).filter(i => i.isPending);
  }

  get all() {
    return Array.from(this._items.values());
  }

  get summary() {
    const vals = [...this._items.values()];
    const all = this._items.size;
    const fulfilled = vals.filter(i => i.isFulfilled).length;
    const rejected = vals.filter(i => i.isRejected).length;
    const pending = vals.filter(i => i.isPending).length;
    return { all, fulfilled, rejected, pending };
  }
}

const _globalDeferredInit = new DeferredInitManager();
_globalDeferredInit.register('plugin_init');
_globalDeferredInit.register('skill_init');
_globalDeferredInit.register('mcp_prefetch');
_globalDeferredInit.register('session_hooks');

function getDeferredInit() {
  return _globalDeferredInit;
}

module.exports = {
  DeferredInitResult,
  DeferredInitManager,
  getDeferredInit,
};
