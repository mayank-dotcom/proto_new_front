const { PORTED_COMMANDS } = require('./commands');
const { ALL_TOOLS } = require('../tools');
const { SubAgentType, getAllowedTools } = require('../agents/subagents');
const { getCommandGraph } = require('./command_graph');
const fs = require('fs');
const path = require('path');

function getLocalSkills() {
  try {
    const extPath = path.dirname(require.resolve('../package.json'));
    const skillsDir = path.join(extPath, 'skills');
    if (!fs.existsSync(skillsDir)) return [];
    return fs.readdirSync(skillsDir).filter(d =>
      fs.statSync(path.join(skillsDir, d)).isDirectory()
    );
  } catch {
    return [];
  }
}

function buildSystemInitMessage() {
  const graph = getCommandGraph();
  const sections = ['# Rudra Code — System Init\n'];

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

  const skills = getLocalSkills();
  if (skills.length > 0) {
    sections.push('\n## Skills');
    sections.push('  Available skills (use `skill(action="list")` to list all, `skill(action="load", skill_name="<name>")` to load):');
    skills.forEach(s => sections.push(`    - ${s}`));
  }

  sections.push('\n## Subsystems');
  sections.push('  runtime, commands, tools, permissions, sessions, agents');
  sections.push('  plugins (mirrored), skills (local), mcp (mirrored)');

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
