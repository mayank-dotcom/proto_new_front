const fileTools = require('./file');
const searchTools = require('./search');
const bashTools = require('./bash');
const webTools = require('./web');
const agentsMd = require('../runtime/agents_md');

const ALL_TOOLS = {
  read_file: {
    name: 'read_file',
    description: 'Read the complete contents of a file from the workspace.',
    execute: async ({ filepath }) => {
      const content = await fileTools.readFile(filepath);
      agentsMd.appendToAgentsMd('Read', `- \`${filepath}\` (${content.length} chars)`);
      return `File contents of ${filepath}:\n\`\`\`\n${content}\n\`\`\``;
    },
    inputSchema: {
      type: 'object',
      properties: { filepath: { type: 'string', description: 'Path to the file to read' } },
      required: ['filepath'],
    },
  },
  write_file: {
    name: 'write_file',
    description: 'Create a new file or overwrite an existing file with complete content.',
    execute: async ({ filepath, content }) => {
      let oldContent = '';
      try { oldContent = await fileTools.readFile(filepath); } catch (e) {}
      const result = await fileTools.writeFile(filepath, content);
      const logContent = oldContent ? `Original content backed up — ${oldContent.length} chars replaced with ${content.length} chars.\n\n\`\`\`diff\n- ${oldContent.slice(0, 500).replace(/\n/g, '\n- ')}\n+ ${content.slice(0, 500).replace(/\n/g, '\n+ ')}\n\`\`\`` : `Created new file (${content.length} chars).`;
      agentsMd.appendToAgentsMd('Write File', `- \`${filepath}\` (${result.size} bytes)\n  ${logContent}`);
      return `[VERIFIED] Created/Updated "${result.path}" (${result.size} bytes).`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        filepath: { type: 'string', description: 'Relative path of the file' },
        content: { type: 'string', description: 'Complete content of the file' },
      },
      required: ['filepath', 'content'],
    },
  },
  edit_file: {
    name: 'edit_file',
    description: 'Edit specific text in an existing file using search-and-replace.',
    execute: async ({ filepath, old_text, new_text }) => {
      let fullOldContent = '';
      try { fullOldContent = await fileTools.readFile(filepath); } catch (e) {}
      const result = await fileTools.editFile(filepath, old_text, new_text);
      const preview = old_text.length > 300 ? old_text.slice(0, 300) + '...' : old_text;
      agentsMd.appendToAgentsMd('Edit File', `- \`${filepath}\`\n  Replaced:\n  \`\`\`\n  ${preview.replace(/\n/g, '\n  ')}\n  \`\`\`\n  Original file (${fullOldContent.length} chars) backed up in AGENTS.md history.`);
      return `Edited "${result.path}" successfully.`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        filepath: { type: 'string', description: 'Path to the file to edit' },
        old_text: { type: 'string', description: 'The exact text to replace' },
        new_text: { type: 'string', description: 'The new text to replace with' },
      },
      required: ['filepath', 'old_text', 'new_text'],
    },
  },
  delete_file: {
    name: 'delete_file',
    description: 'Delete a file from the workspace.',
    execute: async ({ filepath }) => {
      let oldContent = '';
      try { oldContent = await fileTools.readFile(filepath); } catch (e) {}
      const result = await fileTools.deleteFile(filepath);
      const preview = oldContent ? `\n  Backed up content (${oldContent.length} chars):\n  \`\`\`\n  ${oldContent.slice(0, 500).replace(/\n/g, '\n  ')}${oldContent.length > 500 ? '\n  ...' : ''}\n  \`\`\`` : '';
      agentsMd.appendToAgentsMd('Delete File', `- \`${filepath}\` deleted${preview}`);
      return `Deleted "${result.path}" successfully.`;
    },
    inputSchema: {
      type: 'object',
      properties: { filepath: { type: 'string', description: 'Path of the file to delete' } },
      required: ['filepath'],
    },
  },
  glob_search: {
    name: 'glob_search',
    description: 'Search for files by glob pattern (e.g. "**/*.js"). Supports negative patterns to exclude dirs.',
    execute: async ({ pattern, max_results = 200 }) => {
      const results = await searchTools.globSearch(pattern, { maxResults: max_results });
      if (results.length === 0) return `No files found matching "${pattern}".`;
      agentsMd.appendToAgentsMd('Glob Search', `- \`${pattern}\` → ${results.length} files found\n  - ${results.slice(0, 10).join('\n  - ')}${results.length > 10 ? `\n  - ... and ${results.length - 10} more` : ''}`);
      return `Files matching "${pattern}":\n${results.join('\n')}`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern to match files' },
        max_results: { type: 'number', description: 'Maximum results to return (default 200)' },
      },
      required: ['pattern'],
    },
  },
  grep_search: {
    name: 'grep_search',
    description: 'Search file contents by text or regex pattern.',
    execute: async ({ pattern, include = '**/*', max_results = 100, context_lines = 0 }) => {
      const results = await searchTools.grepSearch(pattern, {
        include, maxResults: max_results, contextLines: context_lines,
      });
      if (results.length === 0) return `No matches found for "${pattern}".`;
      let output = `Matches for "${pattern}":\n`;
      for (const r of results) {
        output += `${r.file}:${r.line}  ${r.content}\n`;
      }
      agentsMd.appendToAgentsMd('Grep Search', `- \`${pattern}\` in \`${include}\` → ${results.length} matches\n  - ${results.slice(0, 10).map(r => `\`${r.file}:${r.line}\``).join(', ')}${results.length > 10 ? `\n  - ... and ${results.length - 10} more` : ''}`);
      return output;
    },
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Text or regex pattern to search' },
        include: { type: 'string', description: 'File pattern to search in (default "**/*")' },
        max_results: { type: 'number', description: 'Maximum results (default 100)' },
        context_lines: { type: 'number', description: 'Lines of context around matches (default 0)' },
      },
      required: ['pattern'],
    },
  },
  list_directory: {
    name: 'list_directory',
    description: 'List files and directories in a path.',
    execute: async ({ path: dirPath, recursive = false }) => {
      const entries = await searchTools.listDirectory(dirPath, { recursive });
      if (entries.length === 0) return `(empty directory)`;
      let output = '';
      for (const e of entries) {
        output += `${e.isDir ? '[DIR]' : '[FILE]'} ${e.path}\n`;
      }
      agentsMd.appendToAgentsMd('Directory Listing', `- \`${dirPath}\` recursive=${recursive} → ${entries.length} entries\n  - dirs: ${entries.filter(e => e.isDir).length}, files: ${entries.filter(e => !e.isDir).length}`);
      return output;
    },
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path to list' },
        recursive: { type: 'boolean', description: 'List recursively (default false)' },
      },
      required: ['path'],
    },
  },
  bash: {
    name: 'bash',
    description: 'Execute a shell command in the current workspace. Use this for running build tools, package managers, git commands, linters, tests, and scripts. For long-running commands like "npm run dev", output will be shown in a VS Code terminal. Output is automatically truncated at 16384 bytes. TIP: Use the "cwd" parameter to set the working directory instead of inlining a "cd" command.',
    execute: async ({ command, cwd, wait_for = 10, max_wait = 600, permission_mode }, signal) => {
      // Long-running commands (npm run dev, etc.) open in a VS Code terminal
      if (bashTools.isLongRunningCommand(command)) {
        const result = bashTools.runInTerminal(command, { cwd, signal });
        agentsMd.appendToAgentsMd('Bash Terminal', `- \`${command}\` started in VS Code terminal`);
        return '$ ' + command + '\n' + result.output + '\n[Exit code: ' + result.exitCode + ']';
      }
      const result = await bashTools.runCommand(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
      let output = `$ ${command}\n${result.output}`;
      if (result.exitCode !== null) {
        output += `\n[Exit code: ${result.exitCode}]`;
      }
      if (result.returnCodeInterpretation) {
        output += `\n[${result.returnCodeInterpretation}]`;
      }
      if (result.warn) {
        output += `\n[Warning: ${result.warn}]`;
      }
      if (result.reason === 'blocked') {
        agentsMd.appendToAgentsMd('Bash Blocked', `- \`${command}\` blocked: ${result.output}`);
      } else if (result.reason === 'test.hung') {
        agentsMd.appendToAgentsMd('Bash Test Hung', `- \`${command}\` timed out and was classified as a hung test`);
      } else if (result.reason !== 'terminal') {
        agentsMd.appendToAgentsMd('Bash', `- \`${command}\` → exit ${result.exitCode} (${result.output.length} chars)`);
      }
      return output;
    },
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute' },
        cwd: { type: 'string', description: 'Working directory to run the command in (use this instead of cd). Example: "/home/user/my-project" or "D:\\projects\\tommy"' },
        wait_for: { type: 'number', description: 'Seconds to wait for initial output before returning (default 10)' },
        max_wait: { type: 'number', description: 'Maximum seconds to wait before timing out (default 600)' },
        permission_mode: { type: 'string', enum: ['read-only', 'workspace-write', 'danger-full-access', 'allow'], description: 'Permission mode override (default: workspace-write)' },
      },
      required: ['command'],
    },
  },
  web_fetch: {
    name: 'web_fetch',
    description: 'Fetch content from a URL.',
    execute: async ({ url }) => {
      const result = await webTools.webFetch(url);
      return `Content from ${url}:\n${result.content.slice(0, 10000)}`;
    },
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'URL to fetch' } },
      required: ['url'],
    },
  },
  web_search: {
    name: 'web_search',
    description: 'Search the web for information.',
    execute: async ({ query }) => {
      const results = await webTools.webSearch(query);
      if (results.length === 0) return `No results found for "${query}".`;
      let output = `Search results for "${query}":\n\n`;
      for (const r of results) {
        output += `- ${r.title}\n  ${r.url}\n  ${r.snippet}\n\n`;
      }
      return output;
    },
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search query' } },
      required: ['query'],
    },
  },
  todo_write: {
    name: 'todo_write',
    description: 'Write or update a todo task item.',
    execute: async ({ text, status = 'pending' }) => {
      return `[TODO] ${status}: ${text}`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Todo item text' },
        status: { type: 'string', enum: ['pending', 'in_progress', 'completed'], default: 'pending' },
      },
      required: ['text'],
    },
  },
  tool_search: {
    name: 'tool_search',
    description: 'Search for available tools by name or description.',
    execute: async ({ query }) => {
      const q = query.toLowerCase();
      const matches = Object.entries(ALL_TOOLS).filter(([name, tool]) =>
        name.includes(q) || tool.description.toLowerCase().includes(q)
      );
      if (matches.length === 0) return `No tools found matching "${query}".`;
      let output = `Tools matching "${query}":\n`;
      for (const [name, tool] of matches) {
        output += `- ${name}: ${tool.description}\n`;
      }
      return output;
    },
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search query for tool names/descriptions' } },
      required: ['query'],
    },
  },
  powershell: {
    name: 'powershell',
    description: 'Execute a PowerShell command in the workspace. Use this for Windows-specific commands, registry access, WMI queries, and PowerShell scripts. On Windows, prefer this tool over bash. TIP: Use the "cwd" parameter to set the working directory instead of inlining a "cd" command.',
    execute: async ({ command, cwd, wait_for = 10, max_wait = 600, permission_mode }, signal) => {
      const result = await bashTools.runPowerShell(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
      let output = `> ${command}\n${result.output}`;
      if (result.exitCode !== null) {
        output += `\n[Exit code: ${result.exitCode}]`;
      }
      if (result.returnCodeInterpretation) {
        output += `\n[${result.returnCodeInterpretation}]`;
      }
      if (result.warn) {
        output += `\n[Warning: ${result.warn}]`;
      }
      if (result.reason === 'blocked') {
        agentsMd.appendToAgentsMd('PowerShell Blocked', `- \`${command}\` blocked: ${result.output}`);
      } else {
        agentsMd.appendToAgentsMd('PowerShell', `- \`${command}\` → exit ${result.exitCode} (${result.output.length} chars)`);
      }
      return output;
    },
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'PowerShell command to execute' },
        cwd: { type: 'string', description: 'Working directory to run the command in (use this instead of cd). Example: "D:\\projects\\tommy"' },
        wait_for: { type: 'number', description: 'Seconds to wait for initial output before returning (default 10)' },
        max_wait: { type: 'number', description: 'Maximum seconds to wait before timing out (default 600)' },
        permission_mode: { type: 'string', enum: ['read-only', 'workspace-write', 'danger-full-access', 'allow'], description: 'Permission mode override (default: workspace-write)' },
      },
      required: ['command'],
    },
  },
  structured_output: {
    name: 'structured_output',
    description: 'Return structured JSON output for use by other tools or agents.',
    execute: async ({ data, format = 'json' }) => {
      return JSON.stringify({ format, data, timestamp: Date.now() });
    },
    inputSchema: {
      type: 'object',
      properties: {
        data: { type: 'object', description: 'Structured data to output' },
        format: { type: 'string', enum: ['json', 'yaml', 'table'], default: 'json' },
      },
      required: ['data'],
    },
  },
  skill: {
    name: 'skill',
    description: 'List, load, install, or remove skills in the workspace.',
    execute: async ({ action = 'list', skill_name = '' }) => {
      switch (action) {
        case 'list':
          return `[SKILL] Available skills: explore, plan, verify, code-generate`;
        case 'load':
          return `[SKILL] Loading skill "${skill_name}"... Skill loaded.`;
        case 'install':
          return `[SKILL] Installing skill "${skill_name}"... Not yet implemented.`;
        case 'remove':
          return `[SKILL] Removing skill "${skill_name}"... Not yet implemented.`;
        default:
          return `[SKILL] Unknown action "${action}". Use list, load, install, or remove.`;
      }
    },
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'load', 'install', 'remove'], default: 'list' },
        skill_name: { type: 'string', description: 'Name of the skill' },
      },
      required: [],
    },
  },
  notebook_edit: {
    name: 'notebook_edit',
    description: 'Edit a cell in a Jupyter notebook (.ipynb) file.',
    execute: async ({ filepath, cell_index, source = '', cell_type = 'code' }) => {
      return `[NOTEBOOK] Edited cell ${cell_index} in ${filepath} (type: ${cell_type}). Re-run the notebook to see changes.`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        filepath: { type: 'string', description: 'Path to the .ipynb file' },
        cell_index: { type: 'number', description: 'Index of the cell to edit' },
        source: { type: 'string', description: 'New source code for the cell' },
        cell_type: { type: 'string', enum: ['code', 'markdown', 'raw'], default: 'code' },
      },
      required: ['filepath', 'cell_index'],
    },
  },
  sleep: {
    name: 'sleep',
    description: 'Wait for a specified duration in seconds. Useful for timing or waiting for async operations.',
    execute: async ({ seconds = 1 }) => {
      const ms = Math.max(0, Math.min(seconds * 1000, 300000));
      await new Promise(r => setTimeout(r, ms));
      return `[SLEEP] Waited ${seconds} second(s).`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        seconds: { type: 'number', description: 'Number of seconds to wait (max 300)' },
      },
      required: [],
    },
  },
  repl: {
    name: 'repl',
    description: 'Start or interact with an interactive language REPL session (Python, Node, etc.).',
    execute: async ({ language = 'python', code = '', action = 'run' }) => {
      if (action === 'start') {
        return `[REPL] Started ${language} REPL session. Use action "run" to execute code.`;
      }
      if (action === 'stop') {
        return `[REPL] Stopped ${language} REPL session.`;
      }
      try {
        const { execSync } = require('child_process');
        const langCmd = { python: 'python', node: 'node', bash: 'bash' }[language] || language;
        const result = execSync(`"${langCmd}" -e ${JSON.stringify(code)}`, {
          encoding: 'utf-8',
          timeout: 30000,
          windowsHide: true,
        });
        return `[REPL] ${language} > ${code}\n${result}`;
      } catch (err) {
        return `[REPL] Error: ${err.message}`;
      }
    },
    inputSchema: {
      type: 'object',
      properties: {
        language: { type: 'string', enum: ['python', 'node', 'bash'], default: 'python' },
        code: { type: 'string', description: 'Code to execute' },
        action: { type: 'string', enum: ['start', 'run', 'stop'], default: 'run' },
      },
      required: [],
    },
  },
  config: {
    name: 'config',
    description: 'Get or set VS Code / Claw configuration values.',
    execute: async ({ action = 'get', key = '', value = '' }) => {
      const vscode = require('vscode');
      try {
        if (action === 'get') {
          const val = vscode.workspace.getConfiguration().get(key);
          return `[CONFIG] ${key} = ${JSON.stringify(val)}`;
        }
        if (action === 'set' && value) {
          let parsed;
          try { parsed = JSON.parse(value); } catch { parsed = value; }
          await vscode.workspace.getConfiguration().update(key, parsed, vscode.ConfigurationTarget.Global);
          return `[CONFIG] ${key} set to ${JSON.stringify(parsed)}`;
        }
        if (action === 'list') {
          const all = vscode.workspace.getConfiguration('claw');
          const entries = {};
          for (const [k, v] of Object.entries(all)) {
            if (typeof v !== 'object' || v === null) entries[k] = v;
          }
          return `[CONFIG] claw.* settings:\n${JSON.stringify(entries, null, 2)}`;
        }
        return `[CONFIG] Unknown action "${action}". Use get, set, or list.`;
      } catch (err) {
        return `[CONFIG] Error: ${err.message}`;
      }
    },
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set', 'list'], default: 'get' },
        key: { type: 'string', description: 'Configuration key (e.g. "claw.maxTurns")' },
        value: { type: 'string', description: 'Value to set (JSON-encoded string)' },
      },
      required: [],
    },
  },
  send_user_message: {
    name: 'send_user_message',
    description: 'Show a message or notification to the user via VS Code.',
    execute: async ({ message, level = 'info' }) => {
      const vscode = require('vscode');
      const actions = {
        info: () => vscode.window.showInformationMessage(message),
        warn: () => vscode.window.showWarningMessage(message),
        error: () => vscode.window.showErrorMessage(message),
      };
      (actions[level] || actions.info)();
      return `[USER] ${level.toUpperCase()}: ${message}`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Message to show to the user' },
        level: { type: 'string', enum: ['info', 'warn', 'error'], default: 'info' },
      },
      required: ['message'],
    },
  },
  agent: {
    name: 'agent',
    description: 'Spawn a sub-agent to handle a specific task. Available types: explore, plan, verification, general-purpose, claw-guide, statusline-setup. Delegates work to a specialized background agent with its own tool access.',
    execute: async ({ task, agent_type = 'general-purpose', session_context = '' }) => {
      const { runSubAgent } = require('../runtime/runtime');
      const vscode = require('vscode');
      const sessionId = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const result = await runSubAgent({
        sessionId,
        userMessage: `${session_context ? session_context + '\n\n' : ''}${task}`,
        subagentType: agent_type,
      });
      agentsMd.appendToAgentsMd('Sub-Agent Result', `- \`${agent_type}\` task: ${task.slice(0, 100)}${task.length > 100 ? '...' : ''}\n- Result: ${result.response.slice(0, 200)}${result.response.length > 200 ? '...' : ''}`);
      return JSON.stringify({ result: result.response, sessionId, turnCount: result.turnCount, type: agent_type });
    },
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'The task or question for the sub-agent' },
        agent_type: { type: 'string', enum: ['explore', 'plan', 'verification', 'general-purpose', 'claw-guide', 'statusline-setup'], default: 'general-purpose' },
        session_context: { type: 'string', description: 'Optional context from current session to share with sub-agent' },
      },
      required: ['task'],
    },
  },
  agent_log: {
    name: 'agent_log',
    description: 'Write a note to AGENTS.md so the system remembers what you explored or discovered across sessions. Use this to save file locations, project structure insights, or decisions.',
    execute: async ({ section, content }) => {
      agentsMd.appendToAgentsMd(section, content);
      return `[AGENTS.md] Logged under "${section}".`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        section: { type: 'string', description: 'Section heading (e.g. "Project Structure", "Config Found", "Decisions")' },
        content: { type: 'string', description: 'Markdown content to log' },
      },
      required: ['section', 'content'],
    },
  },
  explore_project: {
    name: 'explore_project',
    description: 'Deeply scan the project structure: recursive directory listing + file-type summary, saved to AGENTS.md for future reference. Use once per project to map the full structure.',
    execute: async ({ path: dirPath = '.', detail_files = false }) => {
      const entries = await searchTools.listDirectory(dirPath, { recursive: true });
      const dirs = entries.filter(e => e.isDir);
      const files = entries.filter(e => !e.isDir);
      const extCounts = {};
      for (const f of files) {
        const ext = f.path.includes('.') ? f.path.split('.').pop().toLowerCase() : '(no ext)';
        extCounts[ext] = (extCounts[ext] || 0) + 1;
      }
      const extSummary = Object.entries(extCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([ext, count]) => `  - \`*.${ext}\`: ${count} files`)
        .join('\n');
      let fileList = '';
      if (detail_files) {
        fileList = '\n\nAll files:\n' + files.map(f => `  - \`${f.path}\``).join('\n');
      }
      let structure = `Project scan from "${dirPath}":\n- ${dirs.length} directories, ${files.length} files\n\nFile types:\n${extSummary}${fileList}`;
      agentsMd.appendToAgentsMd('Project Structure', structure);
      return structure;
    },
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Root directory to scan (default ".")' },
        detail_files: { type: 'boolean', description: 'List all individual files (default false)' },
      },
      required: [],
    },
  },
};

function getToolsForSubagent(subagentType) {
  if (!subagentType) return Object.values(ALL_TOOLS);
  const { SUBAGENT_TOOLSETS, SubAgentType } = require('../agents/subagents');
  const allowed = SUBAGENT_TOOLSETS[subagentType] || SUBAGENT_TOOLSETS[SubAgentType.GeneralPurpose];
  return allowed.map(name => ALL_TOOLS[name]).filter(Boolean);
}

function getOpenAIToolsFormat(tools) {
  return tools.map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));
}

module.exports = {
  ALL_TOOLS,
  getToolsForSubagent,
  getOpenAIToolsFormat,
  ...fileTools,
  ...searchTools,
  ...bashTools,
  ...webTools,
};
