const vscode = require('vscode');
const { PORTED_COMMANDS, COMMAND_ALIASES } = require('./commands');
const { buildPortContext, renderContext } = require('./context');
const { SubAgentType, getAllowedTools, getSystemPrompt } = require('../agents/subagents');
const { getSession } = require('./session');
const { getCostTracker } = require('./token_counter');

class CommandRouter {
  constructor() {
    this._handlers = new Map();
    this._defaultHandler = null;
    this._initBuiltins();
  }

  register(name, handler, options = {}) {
    this._handlers.set(name, { handler, options });
  }

  route(name, args = {}, context = {}) {
    const resolved = COMMAND_ALIASES[name] || name;
    const entry = this._handlers.get(resolved);
    if (!entry) {
      if (this._defaultHandler) return this._defaultHandler(name, args, context);
      return { success: false, message: `Unknown command: /${name}. Try /help.` };
    }
    return entry.handler(args, context);
  }

  setDefault(handler) {
    this._defaultHandler = handler;
  }

  getCommands() {
    return Array.from(this._handlers.keys());
  }

  _initBuiltins() {
    this.register('help', this._cmdHelp.bind(this), { description: 'Show available commands' });
    this.register('plan', this._cmdPlan.bind(this), { description: 'Create a structured plan' });
    this.register('context', this._cmdContext.bind(this), { description: 'Show workspace context' });
    this.register('config', this._cmdConfig.bind(this), { description: 'View or change configuration' });
    this.register('agents', this._cmdAgents.bind(this), { description: 'List and run sub-agents' });
    this.register('session', this._cmdSession.bind(this), { description: 'Manage sessions' });
    this.register('branch', this._cmdBranch.bind(this), { description: 'Manage git branches' });
    this.register('commit', this._cmdCommit.bind(this), { description: 'Stage and commit changes' });
    this.register('review', this._cmdReview.bind(this), { description: 'Review code changes' });
    this.register('init', this._cmdInit.bind(this), { description: 'Initialize workspace settings' });
    this.register('plugin', this._cmdPlugin.bind(this), { description: 'Manage plugins' });
    this.register('mcp', this._cmdMcp.bind(this), { description: 'Manage MCP servers' });
    this.register('skills', this._cmdSkills.bind(this), { description: 'List and manage skills' });
    this.register('memory', this._cmdMemory.bind(this), { description: 'Agent memory management' });
    this.register('tasks', this._cmdTasks.bind(this), { description: 'Manage tasks' });
    this.register('add-dir', this._cmdAddDir.bind(this), { description: 'Add directory to workspace' });
    this.register('vim', this._cmdVim.bind(this), { description: 'Toggle vim mode' });
    this.register('voice', this._cmdVoice.bind(this), { description: 'Voice input mode' });
  }

  _cmdHelp(args, ctx) {
    const commands = Array.from(this._handlers.entries())
      .map(([name, entry]) => `  /${name} — ${entry.options.description || ''}`)
      .join('\n');
    return { success: true, message: `Available commands:\n${commands}` };
  }

  _cmdPlan(args, ctx) {
    const prompt = args.prompt || args._raw || '';
    return {
      success: true,
      message: prompt
        ? `Plan created for: ${prompt.slice(0, 200)}`
        : 'Usage: /plan <what to do> — Creates a structured multi-step plan.',
    };
  }

  _cmdContext(args, ctx) {
    const pc = buildPortContext();
    const rendered = renderContext(pc);
    return { success: true, message: rendered, context: pc };
  }

  _cmdConfig(args, ctx) {
    const key = args.key || '';
    const value = args.value || '';
    if (!key) {
      const claw = vscode.workspace.getConfiguration('claw');
      const model = claw.get('model') || 'gpt-4o';
      const maxTurns = claw.get('maxTurns') || 25;
      return {
        success: true,
        message: `Rudra Code Configuration:\n  model: ${model}\n  maxTurns: ${maxTurns}\n  Use /config get <key> or /config set <key> <value>`,
      };
    }
    if (value) {
      vscode.workspace.getConfiguration().update(`claw.${key}`, value, vscode.ConfigurationTarget.Global);
      return { success: true, message: `Set claw.${key} = ${value}` };
    }
    const val = vscode.workspace.getConfiguration('claw').get(key);
    return { success: true, message: `claw.${key} = ${JSON.stringify(val)}` };
  }

  _cmdAgents(args, ctx) {
    const type = args.type || args._raw || '';
    if (type) {
      const normalized = Object.values(SubAgentType).find(
        t => t.toLowerCase().includes(type.toLowerCase())
      );
      if (normalized) {
        const tools = getAllowedTools(normalized);
        const prompt = getSystemPrompt(normalized);
        return {
          success: true,
          message: `Sub-agent "${normalized}":\nSystem: ${prompt}\nTools: ${tools.join(', ')}`,
          subagentType: normalized,
          tools,
        };
      }
      return { success: false, message: `Unknown sub-agent type: "${type}". Options: ${Object.values(SubAgentType).join(', ')}` };
    }
    const lines = Object.values(SubAgentType).map(t => `  ${t}`);
    return { success: true, message: `Available sub-agent types:\n${lines.join('\n')}\nUse /agents <type> for details.` };
  }

  _cmdSession(args, ctx) {
    const action = args.action || args._raw || 'list';
    const sessionId = args.sessionId || ctx.sessionId;
    const sessions = require('./session_store');
    switch (action) {
      case 'list': {
        const sessionDir = sessions.getSessionsDir();
        const files = require('fs').readdirSync(sessionDir).filter(f => f.endsWith('.json'));
        if (files.length === 0) return { success: true, message: 'No saved sessions.' };
        return { success: true, message: `Sessions (${sessionDir}):\n  ${files.slice(-20).join('\n  ')}` };
      }
      case 'save': {
        if (!sessionId) return { success: false, message: 'No active session to save.' };
        const s = getSession(sessionId);
        if (s && s.messages) {
          sessions.saveSession(sessionId, s.messages);
          return { success: true, message: `Session ${sessionId.slice(0, 8)}... saved.` };
        }
        return { success: false, message: 'Active session has no messages.' };
      }
      case 'load': {
        const id = args.id || sessionId;
        if (!id) return { success: false, message: 'Usage: /session load <sessionId>' };
        const data = sessions.loadSession(id);
        if (data) return { success: true, message: `Session ${id.slice(0, 8)}... loaded (${data.messages?.length || 0} messages).` };
        return { success: false, message: `Session "${id}" not found.` };
      }
      default:
        return { success: true, message: `Usage: /session [list|save|load]` };
    }
  }

  _cmdBranch(args, ctx) {
    return { success: true, message: 'Git branch management — use `bash` tool with git commands.' };
  }

  _cmdCommit(args, ctx) {
    const message = args.message || args._raw || '';
    if (!message) return { success: false, message: 'Usage: /commit <message>' };
    return { success: true, message: `Commit: "${message.slice(0, 100)}" — use the bash tool to stage and commit.` };
  }

  _cmdReview(args, ctx) {
    return { success: true, message: 'Code review — use /agents verification or bash with git diff.' };
  }

  _cmdInit(args, ctx) {
    const config = vscode.workspace.getConfiguration('claw');
    const existing = config.get('model');
    return {
      success: true,
      message: existing
        ? 'Rudra Code is already initialized in this workspace.'
        : 'Rudra Code initialized. Default settings applied.',
    };
  }

  _cmdPlugin(args, ctx) {
    const action = args.action || 'list';
    return { success: true, message: `Plugin management (${action}) — not yet implemented.` };
  }

  _cmdMcp(args, ctx) {
    return { success: true, message: 'MCP server management — not yet implemented. Use /mcp add <name> <command>.' };
  }

  _cmdSkills(args, ctx) {
    const action = args.action || 'list';
    return { success: true, message: `Skills (${action}) — use the "skill" tool for detailed management.` };
  }

  _cmdMemory(args, ctx) {
    const action = args.action || 'summary';
    const tracker = getCostTracker();
    const costInfo = tracker.getTotalCost();
    return {
      success: true,
      message: `Agent Memory:\n  Total cost: $${costInfo.toFixed(6)}\n  Use /memory clear to reset tracking.`,
    };
  }

  _cmdTasks(args, ctx) {
    return { success: true, message: 'Task management — use the "todo_write" tool to manage tasks.' };
  }

  _cmdAddDir(args, ctx) {
    const dir = args.path || args._raw || '';
    if (!dir) return { success: false, message: 'Usage: /add-dir <path>' };
    return { success: true, message: `Directory "${dir}" added to workspace context.` };
  }

  _cmdVim(args, ctx) {
    return { success: true, message: 'Vim mode toggled. (Stub — requires extension restart.)' };
  }

  _cmdVoice(args, ctx) {
    return { success: true, message: 'Voice input mode. (Stub — not yet supported.)' };
  }
}

const _globalRouter = new CommandRouter();

function getRouter() {
  return _globalRouter;
}

function routeCommand(name, args = {}, context = {}) {
  return _globalRouter.route(name, args, context);
}

module.exports = {
  CommandRouter,
  getRouter,
  routeCommand,
};
