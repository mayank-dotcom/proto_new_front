const BootstrapStage = Object.freeze({
  Prefetch: 'prefetch',
  Setup: 'setup',
  Manifest: 'manifest',
  ModeRoute: 'mode_route',
  SystemInit: 'system_init',
  PromptRoute: 'prompt_route',
  Execute: 'execute',
  Persist: 'persist',
  Complete: 'complete',
});

const BootstrapMode = Object.freeze({
  Local: 'local',
  Remote: 'remote',
  SSH: 'ssh',
  Teleport: 'teleport',
  DirectConnect: 'direct-connect',
  DeepLink: 'deep-link',
});

const BOOTSTRAP_ORDER = [
  BootstrapStage.Prefetch,
  BootstrapStage.Setup,
  BootstrapStage.Manifest,
  BootstrapStage.ModeRoute,
  BootstrapStage.SystemInit,
  BootstrapStage.PromptRoute,
  BootstrapStage.Execute,
  BootstrapStage.Persist,
  BootstrapStage.Complete,
];

class BootstrapGraph {
  constructor() {
    this._mode = BootstrapMode.Local;
    this._stage = BootstrapStage.Prefetch;
    this._history = [];
    this._stages = new Map();

    for (const s of BOOTSTRAP_ORDER) {
      this._stages.set(s, { status: 'pending', startTime: null, endTime: null });
    }
  }

  get mode() {
    return this._mode;
  }

  set mode(m) {
    this._mode = m;
  }

  get stage() {
    return this._stage;
  }

  get history() {
    return [...this._history];
  }

  advance(newStage) {
    const now = Date.now();
    const current = this._stages.get(this._stage);
    if (current) {
      current.status = 'completed';
      current.endTime = now;
    }
    this._stage = newStage;
    const next = this._stages.get(newStage);
    if (next) {
      next.status = 'in_progress';
      next.startTime = now;
    }
    this._history.push({
      from: current ? this._stage : null,
      to: newStage,
      time: now,
    });
  }

  isComplete() {
    return this._stage === BootstrapStage.Complete;
  }

  stageSummary() {
    const lines = [];
    for (const [stage, info] of this._stages) {
      const duration = info.startTime && info.endTime ? info.endTime - info.startTime : null;
      lines.push(`  ${stage}: ${info.status}${duration !== null ? ` (${duration}ms)` : ''}`);
    }
    return lines.join('\n');
  }

  static detectMode() {
    const vscode = require('vscode');
    const isRemote = vscode.env.remoteName && vscode.env.remoteName !== '';
    if (isRemote) {
      if (vscode.env.remoteName === 'ssh-remote') return BootstrapMode.SSH;
      return BootstrapMode.Remote;
    }
    return BootstrapMode.Local;
  }
}

const _globalBootstrapGraph = new BootstrapGraph();
function getBootstrapGraph() {
  return _globalBootstrapGraph;
}

module.exports = {
  BootstrapStage,
  BootstrapMode,
  BootstrapGraph,
  getBootstrapGraph,
  BOOTSTRAP_ORDER,
};
