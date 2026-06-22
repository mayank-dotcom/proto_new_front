const { PORTED_COMMANDS } = require('./commands');
const { ALL_TOOLS } = require('../tools');
const { SubAgentType, getAllowedTools } = require('../agents/subagents');
const { getCommandGraph } = require('./command_graph');

function buildSystemInitMessage() {
  const graph = getCommandGraph();
  const sections = ['# Claw Code — System Init\n'];

  sections.push('## Commands');
  const byCategory = graph.categories;
  for (const [cat, names] of Object.entries(byCategory)) {
    if (names.length > 0) {
      sections.push(`  ${cat}: ${names.join(', ')}`);
    }
  }

  sections.push('\n## Tools');
  for (const [name, tool] of Object.entries(ALL_TOOLS)) {
    sections.push(`  - ${name}: ${tool.description}`);
  }

  sections.push('\n## Agents');
  for (const type of Object.values(SubAgentType)) {
    const tools = getAllowedTools(type);
    sections.push(`  - ${type}: ${tools.length} tools`);
  }

  sections.push('\n## Subsystems');
  sections.push('  runtime, commands, tools, permissions, sessions, agents');
  sections.push('  plugins (mirrored), skills (mirrored), mcp (mirrored)');

  return sections.join('\n');
}

function buildSystemMessage(systemPrompt) {
  const init = buildSystemInitMessage();
  return `${systemPrompt}\n\n${init}`;
}

module.exports = {
  buildSystemInitMessage,
  buildSystemMessage,
};
