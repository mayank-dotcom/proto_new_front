const { ALL_TOOLS } = require('../tools');

class MirroredCommand {
  constructor(name, sourceHint) {
    this.name = name;
    this.sourceHint = sourceHint || '';
  }

  async execute(prompt) {
    return {
      handled: true,
      message: `[Command: ${this.name}] Mirrored command — execution shim. Prompt: ${prompt.slice(0, 100)}`,
    };
  }
}

class MirroredTool {
  constructor(name, sourceHint) {
    this.name = name;
    this.sourceHint = sourceHint || '';
  }

  async execute(payload) {
    const tool = ALL_TOOLS[this.name];
    if (!tool) {
      return { handled: false, message: `Tool "${this.name}" not found in registry` };
    }
    try {
      const result = await tool.execute(payload);
      return { handled: true, message: result };
    } catch (err) {
      return { handled: true, message: `Error: ${err.message}` };
    }
  }
}

class ExecutionRegistry {
  constructor(commands, tools) {
    this._commands = commands || [];
    this._tools = tools || [];
    this._commandMap = new Map();
    this._toolMap = new Map();

    for (const cmd of this._commands) {
      this._commandMap.set(cmd.name, cmd);
    }
    for (const tool of this._tools) {
      this._toolMap.set(tool.name, tool);
    }
  }

  command(name) {
    return this._commandMap.get(name) || null;
  }

  tool(name) {
    return this._toolMap.get(name) || null;
  }

  get commands() {
    return [...this._commands];
  }

  get tools() {
    return [...this._tools];
  }
}

function buildExecutionRegistry() {
  const tools = Object.keys(ALL_TOOLS).map(name => new MirroredTool(name, `tools/${name}/`));
  return new ExecutionRegistry([], tools);
}

module.exports = {
  MirroredCommand,
  MirroredTool,
  ExecutionRegistry,
  buildExecutionRegistry,
};
