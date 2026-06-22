const { getBootstrapGraph } = require('./bootstrap_graph');

class PrefetchManager {
  constructor() {
    this._results = new Map();
  }

  async startMdmRawRead() {
    console.log('[claw] Prefetch: start_mdm_raw_read');
    this._results.set('mdm_raw_read', { status: 'started', time: Date.now() });
    return { status: 'started' };
  }

  async startKeychainPrefetch() {
    console.log('[claw] Prefetch: start_keychain_prefetch');
    this._results.set('keychain', { status: 'started', time: Date.now() });
    return { status: 'started' };
  }

  async startProjectScan(root) {
    console.log('[claw] Prefetch: start_project_scan');
    this._results.set('project_scan', { status: 'started', root, time: Date.now() });
    return { status: 'started', root };
  }

  async runAll(workspaceRoot) {
    const graph = getBootstrapGraph();
    graph.advance('prefetch');

    await Promise.allSettled([
      this.startMdmRawRead(),
      this.startKeychainPrefetch(),
      this.startProjectScan(workspaceRoot || process.cwd()),
    ]);

    return this._results;
  }

  get results() {
    return new Map(this._results);
  }
}

const _globalPrefetch = new PrefetchManager();

function getPrefetchManager() {
  return _globalPrefetch;
}

module.exports = {
  PrefetchManager,
  getPrefetchManager,
};
