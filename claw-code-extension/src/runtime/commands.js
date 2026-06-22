const { PortingModule } = require('./models');

const PORTED_COMMANDS = [
  new PortingModule('plan', 'Create a structured plan for a task', 'commands/plan/'),
  new PortingModule('branch', 'Create and manage git branches', 'commands/branch/'),
  new PortingModule('commit', 'Stage and commit changes', 'commands/commit/'),
  new PortingModule('review', 'Review code changes', 'commands/review/'),
  new PortingModule('agents', 'List and run sub-agents', 'commands/agents/'),
  new PortingModule('config', 'View or change configuration', 'commands/config/'),
  new PortingModule('context', 'View workspace context', 'commands/context/'),
  new PortingModule('help', 'Show help information', 'commands/help/'),
  new PortingModule('init', 'Initialize workspace settings', 'commands/init/'),
  new PortingModule('plugin', 'Manage plugins', 'commands/plugin/'),
  new PortingModule('mcp', 'Manage MCP servers', 'commands/mcp/'),
  new PortingModule('skills', 'List and manage skills', 'commands/skills/'),
  new PortingModule('session', 'Manage sessions', 'commands/session/'),
  new PortingModule('memory', 'Agent memory management', 'commands/memory/'),
  new PortingModule('tasks', 'Manage tasks', 'commands/tasks/'),
  new PortingModule('add-dir', 'Add a directory to workspace', 'commands/add-dir/'),
  new PortingModule('vim', 'Toggle vim mode', 'commands/vim/'),
  new PortingModule('voice', 'Voice input mode', 'commands/voice/'),
];

const COMMAND_ALIASES = {
  plugins: 'plugin',
  marketplace: 'plugin',
  help: 'help',
};

function getCommand(name) {
  const resolved = COMMAND_ALIASES[name] || name;
  return PORTED_COMMANDS.find(c => c.name === resolved) || null;
}

function getCommands(filter) {
  return PORTED_COMMANDS.filter(c => {
    if (!filter) return true;
    return c.name.includes(filter) || c.responsibility.includes(filter);
  });
}

function findCommands(query, limit = 5) {
  const q = query.toLowerCase();
  const scored = PORTED_COMMANDS.map(c => {
    let score = 0;
    if (c.name === q) score = 100;
    else if (c.name.includes(q)) score = 50;
    else if (c.responsibility.toLowerCase().includes(q)) score = 25;
    return { cmd: c, score };
  }).filter(s => s.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(s => s.cmd);
}

function buildCommandBacklog() {
  return PORTED_COMMANDS.filter(c => c.status === 'mirrored').map(c => c.name);
}

module.exports = {
  PORTED_COMMANDS,
  COMMAND_ALIASES,
  getCommand,
  getCommands,
  findCommands,
  buildCommandBacklog,
};
