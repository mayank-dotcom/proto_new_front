const { PORTED_COMMANDS } = require('./commands');
const { ALL_TOOLS } = require('../tools');
const { buildPortContext } = require('./context');
const { SubAgentType } = require('../agents/subagents');

const SUBSYSTEM_NAMES = [
  'runtime', 'commands', 'tools', 'permissions', 'sessions',
  'agents', 'plugins', 'skills', 'mcp', 'hooks',
  'streaming', 'transcript', 'context', 'bootstrap',
];

class PortManifest {
  constructor() {
    this._subsystems = new Map();
  }

  register(name, info) {
    this._subsystems.set(name, {
      name,
      moduleCount: info.moduleCount || 0,
      sampleFiles: info.sampleFiles || [],
      status: info.status || 'mirrored',
      ported: info.ported || false,
    });
  }

  get subsystems() {
    return Array.from(this._subsystems.values());
  }

  get summary() {
    const vals = [...this._subsystems.values()];
    const total = this._subsystems.size;
    const ported = vals.filter(s => s.ported).length;
    return {
      total,
      ported,
      mirrored: total - ported,
      subsystemNames: Array.from(this._subsystems.keys()),
    };
  }

  toJSON() {
    return {
      manifest: this.subsystems,
      summary: this.summary,
      commands: PORTED_COMMANDS.length,
      tools: Object.keys(ALL_TOOLS).length,
      agents: Object.keys(SubAgentType).length,
    };
  }

  static build() {
    const m = new PortManifest();
    m.register('runtime', { moduleCount: 18, status: 'ported', ported: true });
    m.register('commands', { moduleCount: PORTED_COMMANDS.length, status: 'ported', ported: true });
    m.register('tools', { moduleCount: Object.keys(ALL_TOOLS).length, status: 'ported', ported: true });
    m.register('permissions', { moduleCount: 4, status: 'ported', ported: true });
    m.register('sessions', { moduleCount: 2, status: 'ported', ported: true });
    m.register('agents', { moduleCount: Object.keys(SubAgentType).length, status: 'ported', ported: true });
    m.register('plugins', { moduleCount: 1, status: 'mirrored', ported: false });
    m.register('skills', { moduleCount: 1, status: 'mirrored', ported: false });
    m.register('mcp', { moduleCount: 1, status: 'mirrored', ported: false });
    m.register('hooks', { moduleCount: 0, status: 'mirrored', ported: false });
    m.register('streaming', { moduleCount: 2, status: 'ported', ported: true });
    m.register('transcript', { moduleCount: 1, status: 'ported', ported: true });
    m.register('context', { moduleCount: 1, status: 'ported', ported: true });
    m.register('bootstrap', { moduleCount: 5, status: 'ported', ported: true });
    return m;
  }
}

const _globalManifest = PortManifest.build();

function getPortManifest() {
  return _globalManifest;
}

module.exports = {
  PortManifest,
  getPortManifest,
  SUBSYSTEM_NAMES,
};
