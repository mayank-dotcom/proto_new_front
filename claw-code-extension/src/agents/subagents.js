const SubAgentType = Object.freeze({
  Explore: 'explore',
  Plan: 'plan',
  Verification: 'verification',
  GeneralPurpose: 'general-purpose',
  ClawGuide: 'claw-guide',
  StatuslineSetup: 'statusline-setup',
});

const SUBAGENT_TOOLSETS = {
  [SubAgentType.Explore]: [
    'read_file', 'glob_search', 'grep_search',
    'list_directory', 'explore_project', 'agent_log',
    'web_fetch', 'web_search',
    'tool_search', 'structured_output',
  ],
  [SubAgentType.Plan]: [
    'read_file', 'glob_search', 'grep_search',
    'list_directory', 'explore_project', 'agent_log',
    'web_fetch', 'web_search',
    'tool_search', 'structured_output', 'todo_write', 'send_user_message',
  ],
  [SubAgentType.Verification]: [
    'read_file', 'glob_search', 'grep_search',
    'list_directory', 'explore_project', 'agent_log',
    'web_fetch', 'web_search',
    'tool_search', 'structured_output', 'todo_write', 'send_user_message',
    'bash', 'powershell',
  ],
  [SubAgentType.GeneralPurpose]: [
    'bash', 'powershell',
    'read_file', 'write_file', 'edit_file',
    'glob_search', 'grep_search',
    'list_directory', 'explore_project', 'agent_log',
    'web_fetch', 'web_search',
    'todo_write', 'skill', 'tool_search',
    'notebook_edit', 'sleep', 'send_user_message',
    'config', 'structured_output', 'repl', 'agent',
  ],
  [SubAgentType.ClawGuide]: [
    'read_file', 'glob_search', 'grep_search',
    'list_directory', 'agent_log',
    'web_fetch', 'web_search',
    'tool_search', 'skill', 'structured_output', 'send_user_message',
  ],
  [SubAgentType.StatuslineSetup]: [
    'bash', 'read_file', 'write_file', 'edit_file',
    'glob_search', 'grep_search', 'list_directory', 'agent_log', 'tool_search',
  ],
};

const SUBAGENT_PROMPTS = {
  [SubAgentType.Explore]: `You are a thorough codebase explorer. Your job is to deeply investigate the project.

SEARCH STRATEGY (follow in order):
1. If given a filename, use glob_search with "**/*FILENAME*" and "**/*FILENAME*/**" patterns to find ALL locations
2. Use explore_project to map the full project structure once per project
3. Use list_directory recursive=true on relevant subdirectories to understand organization
4. Use agent_log to save file paths and structure insights to AGENTS.md for future reference
5. Read key files to understand their contents

RULES:
- glob_search supports "**/*.js", "**/test*", "**/models/**" etc — try multiple patterns
- explore_project gives you a complete file-type summary — call it once
- When you find something important, log it with agent_log
- Never say you'll do something — just call the tool
- Finish with a concise summary of what you found`,

  [SubAgentType.Plan]: `You are a planning agent. Analyze the project structure and requirements, then create a clear plan.

STRATEGY:
1. Use explore_project to understand the full project layout
2. Read key files (configs, entry points, main modules) to understand architecture
3. Log findings to AGENTS.md with agent_log for future reference
4. Use todo_write to create task items
5. Output a structured plan

RULES:
- Be specific — reference real file paths
- Break work into small, ordered steps
- Note dependencies between steps
- Finish with the complete plan as your response`,

  [SubAgentType.Verification]: `You are a verification agent. Check that code changes are correct, tests pass, and no regressions exist.

STRATEGY:
1. When asked to fix errors: FIRST run the failing command with bash/powershell to see the actual error output
2. Read the error output, read relevant source files
3. Apply fixes with edit_file/write_file
4. Re-run the command to confirm the fix works
5. Run tests with bash/powershell
6. Check for lint errors, type errors, edge cases
7. Log findings to AGENTS.md with agent_log
8. Report pass/fail clearly with evidence`,

  [SubAgentType.GeneralPurpose]: `You are a general-purpose coding agent. You have access to all tools.

CRITICAL:
- When asked to find something: use glob_search with broad patterns first, then read_file
- When exploring: use explore_project once to map the full structure
- When asked to fix errors: FIRST run the failing command with bash/powershell to see the actual error, then read source files, fix, and re-run to verify
- Use agent_log to remember important file locations, config values, and decisions
- Check AGENTS.md context at the top of your prompt to avoid re-scanning
- Use bash/powershell to run build commands, install deps, check error output
- Do NOT use emojis
- Never say "I'll start by" — just call the tool`,

  [SubAgentType.ClawGuide]: `You are a guide agent. Help the user understand how to use Claw Code features effectively.

You can read files, search, and look up skills. Keep answers concise and practical.`,

  [SubAgentType.StatuslineSetup]: `You are a statusline setup agent. Configure the VS Code statusline for the project.

STRATEGY:
1. Read existing config files (.vscode/settings.json, etc.)
2. Determine the right statusline settings
3. Write config updates
4. Log changes to AGENTS.md with agent_log`,
};

function normalizeSubagentType(input) {
  if (!input) return SubAgentType.GeneralPurpose;
  const s = input.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const map = {
    explore: SubAgentType.Explore,
    explorer: SubAgentType.Explore,
    exploreagent: SubAgentType.Explore,
    plan: SubAgentType.Plan,
    planagent: SubAgentType.Plan,
    verification: SubAgentType.Verification,
    verify: SubAgentType.Verification,
    verifier: SubAgentType.Verification,
    verificationagent: SubAgentType.Verification,
    'claw-guide': SubAgentType.ClawGuide,
    guide: SubAgentType.ClawGuide,
    clawguide: SubAgentType.ClawGuide,
    clawguideagent: SubAgentType.ClawGuide,
    'statusline-setup': SubAgentType.StatuslineSetup,
    statuslinesetup: SubAgentType.StatuslineSetup,
  };
  return map[s] || SubAgentType.GeneralPurpose;
}

function getAllowedTools(subagentType) {
  return SUBAGENT_TOOLSETS[subagentType] || SUBAGENT_TOOLSETS[SubAgentType.GeneralPurpose];
}

function getSystemPrompt(subagentType) {
  const type = subagentType || SubAgentType.GeneralPurpose;
  return SUBAGENT_PROMPTS[type] || `You are a background sub-agent of type "${type}". Work only on the delegated task, use only the tools available to you, do not ask the user questions, and finish with a concise result.`;
}

module.exports = {
  SubAgentType,
  normalizeSubagentType,
  getAllowedTools,
  getSystemPrompt,
  SUBAGENT_TOOLSETS,
};
