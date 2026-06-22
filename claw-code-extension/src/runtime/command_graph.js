const { PORTED_COMMANDS } = require('./commands');

const CommandCategory = Object.freeze({
  Builtin: 'builtin',
  Plugin: 'plugin',
  Skill: 'skill',
  MCP: 'mcp',
  Unknown: 'unknown',
});

const COMMAND_CATEGORIES = {
  help: CommandCategory.Builtin,
  plan: CommandCategory.Builtin,
  branch: CommandCategory.Builtin,
  commit: CommandCategory.Builtin,
  review: CommandCategory.Builtin,
  agents: CommandCategory.Builtin,
  config: CommandCategory.Builtin,
  context: CommandCategory.Builtin,
  init: CommandCategory.Builtin,
  session: CommandCategory.Builtin,
  memory: CommandCategory.Builtin,
  tasks: CommandCategory.Builtin,
  'add-dir': CommandCategory.Builtin,
  vim: CommandCategory.Builtin,
  voice: CommandCategory.Builtin,
  plugin: CommandCategory.Plugin,
  skills: CommandCategory.Skill,
  mcp: CommandCategory.MCP,
};

class CommandGraph {
  constructor() {
    this._categories = new Map();
    this._aliases = new Map();
  }

  categorize(name) {
    return COMMAND_CATEGORIES[name] || CommandCategory.Unknown;
  }

  registerAlias(alias, target) {
    this._aliases.set(alias, target);
  }

  resolve(name) {
    return this._aliases.get(name) || name;
  }

  getByCategory(category) {
    return PORTED_COMMANDS.filter(c => this.categorize(c.name) === category);
  }

  get builtins() {
    return this.getByCategory(CommandCategory.Builtin);
  }

  get plugins() {
    return this.getByCategory(CommandCategory.Plugin);
  }

  get skills() {
    return this.getByCategory(CommandCategory.Skill);
  }

  get mcp() {
    return this.getByCategory(CommandCategory.MCP);
  }

  get categories() {
    const result = {};
    for (const cat of Object.values(CommandCategory)) {
      result[cat] = this.getByCategory(cat).map(c => c.name);
    }
    return result;
  }
}

const _globalCommandGraph = new CommandGraph();
function getCommandGraph() {
  return _globalCommandGraph;
}

module.exports = {
  CommandCategory,
  CommandGraph,
  getCommandGraph,
  COMMAND_CATEGORIES,
};
