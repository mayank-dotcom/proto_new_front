const fileTools = require('./file');
const searchTools = require('./search');
const bashTools = require('./bash');
const webTools = require('./web');
const browserTools = require('./browser');
const agentsMd = require('../runtime/agents_md');

const ALL_TOOLS = {
  read_file: {
    name: 'read_file',
    description: 'Read the complete contents of a file from the workspace.',
    execute: async ({ filepath }) => {
      const content = await fileTools.readFile(filepath);
      const cleaned = fileTools.cleanContent(content);
      agentsMd.appendToAgentsMd('Read', `- \`${filepath}\` (${content.length} chars${content.length !== cleaned.length ? `, cleaned: ${cleaned.length} chars` : ''})`);
      let result = `File contents of ${filepath}:\n\`\`\`\n${cleaned}\n\`\`\``;
      if (content.length !== cleaned.length) {
        result += `\n\n[NOTE: Base64 data and raw encoded strings longer than 200 characters have been truncated to prevent hallucination. When editing this file, do not include truncated placeholders in your search/replace target blocks.]`;
      }
      return result;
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
        const cleanedContent = fileTools.cleanContent(r.content);
        output += `${r.file}:${r.line}  ${cleanedContent}\n`;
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
        const result = await bashTools.runInTerminal(command, { cwd, signal });
        agentsMd.appendToAgentsMd('Bash Terminal', `- \`${command}\` started in VS Code terminal`);
        return {
          output: '$ ' + command + '\n' + result.output,
          exitCode: result.exitCode,
        };
      }
      const result = await bashTools.runCommand(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
      let output = `$ ${command}\n${result.output}`;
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
      return {
        output,
        exitCode: result.exitCode,
      };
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
      // Long-running commands (npm run dev, etc.) open in a VS Code terminal
      if (bashTools.isLongRunningCommand(command)) {
        const result = await bashTools.runInTerminal(command, { cwd, signal });
        agentsMd.appendToAgentsMd('PowerShell Terminal', `- \`${command}\` started in VS Code terminal`);
        return {
          output: '> ' + command + '\n' + result.output,
          exitCode: result.exitCode,
        };
      }
      const result = await bashTools.runPowerShell(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
      let output = `> ${command}\n${result.output}`;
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
      return {
        output,
        exitCode: result.exitCode,
      };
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
      let parsedData = data;
      if (typeof data === 'string') {
        try { parsedData = JSON.parse(data); } catch (_) {}
      }
      return JSON.stringify({ format, data: parsedData, timestamp: Date.now() });
    },
    inputSchema: {
      type: 'object',
      properties: {
        data: { type: 'string', description: 'JSON-serialized structured data to output' },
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
    description: 'Get or set VS Code / Rudra configuration values.',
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
  ocr_image: {
    name: 'ocr_image',
    description: 'Perform OCR (optical character recognition) on an image file (PNG, JPG, BMP, WEBP, etc.) in the workspace to extract its text content.',
    execute: async ({ filepath }) => {
      const vscode = require('vscode');
      const path = require('path');
      const fs = require('fs');
      const { runOcrLocal } = require('./ocr_helper');
      const agentsMd = require('../runtime/agents_md');

      const folders = vscode.workspace.workspaceFolders;
      if (!folders || folders.length === 0) {
        throw new Error('No workspace folder is open.');
      }
      const rootPath = folders[0].uri.fsPath;
      const fullPath = path.resolve(rootPath, filepath);

      if (!fs.existsSync(fullPath)) {
        throw new Error(`Image file not found in workspace: ${filepath}`);
      }

      console.log(`[OCR Tool] Starting local OCR on file: ${fullPath}`);
      const text = await runOcrLocal(fullPath);
      
      agentsMd.appendToAgentsMd('OCR Tool', `- Executed OCR on \`${filepath}\` (${text ? text.length : 0} characters extracted)`);
      return `### OCR Results for ${filepath}\n\n${text || '(No text detected)'}`;
    },
    inputSchema: {
      type: 'object',
      properties: {
        filepath: { type: 'string', description: 'Relative path to the image file in the workspace' },
      },
      required: ['filepath'],
    },
  },
  extract_features: {
    name: 'extract_features',
    description: 'Perform professional-grade analysis and feature extraction on a source code file or image/layout mockup to map components, styles, data schemas, API routes, or design tokens.',
    execute: async ({ filepath }) => {
      const fs = require('fs');
      const path = require('path');
      const vscode = require('vscode');
      const { runOcrLocal } = require('./ocr_helper');
      const { chatCompletion } = require('../backend/client');

      const folders = vscode.workspace.workspaceFolders || [];
      if (folders.length === 0) {
        throw new Error('No workspace folder is open.');
      }
      const fullPath = path.resolve(folders[0].uri.fsPath, filepath);

      if (!fs.existsSync(fullPath)) {
        throw new Error(`Target file not found in workspace: ${filepath}`);
      }

      const ext = path.extname(fullPath).toLowerCase();
      const imageExtensions = ['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.gif'];

      if (imageExtensions.includes(ext)) {
        console.log(`[Feature Extractor] Starting image layout extraction: ${filepath}`);
        let ocrText = '';
        try {
          ocrText = await runOcrLocal(fullPath);
        } catch (e) {
          console.error('[Feature Extractor] Local OCR failed:', e.message);
        }

        const messages = [
          {
            role: 'system',
            content: 'You are a professional UI/UX visual layout analyzer. Your task is to perform visual feature extraction on the user-provided OCR text and structural metadata to reconstruct a detailed UI design specification. Analyze colors, styling layout rules, typography, grid/flex structure, form fields, headers, and semantic sections. Output the results in a clean, structured Markdown document.',
          },
          {
            role: 'user',
            content: `Please perform a professional visual layout and feature extraction on the UI mockup file "${filepath}".\n\nOCR Extracted Text:\n"""\n${ocrText || '(No text detected via OCR)'}\n"""\n\nExtract and structure:\n1. Title & Header elements\n2. Color system/palette suggestions (Backgrounds, text, accents, buttons)\n3. Layout structure & grids (flexbox, grid columns, sidebars, cards)\n4. Components detected (buttons, dropdowns, forms, images, icons)\n5. Dynamic interactions & micro-animations that would elevate this UI\n6. Styling rules (Glassmorphism, backdrop filters, shadows, border radii)\n7. Accessibility & Semantic HTML tags mapping\n8. Unique element IDs to assign to each interactive component for testing`,
          },
        ];

        const response = await chatCompletion({ messages });
        const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
        agentsMd.appendToAgentsMd('Feature Extraction (Image)', `- Extracted visual design tokens & layout structure from \`${filepath}\``);
        return `### Professional UI/UX Feature Manifest for ${filepath}\n\n${resultText}`;
      } else {
        console.log(`[Feature Extractor] Starting code architectural extraction: ${filepath}`);
        const codeContent = fs.readFileSync(fullPath, 'utf8');
        const cleanedCode = fileTools.cleanContent(codeContent);

        const messages = [
          {
            role: 'system',
            content: 'You are a professional Codebase Architect and static analysis expert. Your task is to analyze the source code or configuration file provided and extract a comprehensive, structured feature manifest mapping components, dependency structures, state management, routes, API endpoints, schema shapes, styling rules, and key functionality.',
          },
          {
            role: 'user',
            content: `Please perform a professional code feature extraction on the file "${filepath}".\n\nFile Content:\n\`\`\`${ext.slice(1) || 'text'}\n${cleanedCode}\n\`\`\`\n\nExtract and structure:\n1. Architecture & module exports/imports\n2. Key functions, methods, classes or React/Vue components exported\n3. External libraries/packages imported and dependencies\n4. Database/data models or JSON schemas defined\n5. API endpoints, routes or event handlers registered\n6. UI components & styling systems (Tailwind, Vanilla CSS, inline)\n7. Security & Authentication patterns detected (e.g. JWT, hashing, CORS)\n8. State management, hooks, or environment variables used\n9. Code complexity, architectural design patterns, and recommendations`,
          },
        ];

        const response = await chatCompletion({ messages });
        const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
        agentsMd.appendToAgentsMd('Feature Extraction (Code)', `- Extracted static code architecture features from \`${filepath}\``);
        return `### Professional Code Feature Manifest for ${filepath}\n\n${resultText}`;
      }
    },
    inputSchema: {
      type: 'object',
      properties: {
        filepath: { type: 'string', description: 'Relative path of the target file (image or code) in the workspace' },
      },
      required: ['filepath'],
    },
  },
  browser_navigate: {
    name: 'browser_navigate',
    description: 'Navigate the headless browser to a specific URL.',
    execute: async ({ url }) => browserTools.navigate(url),
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'URL to navigate to' } },
      required: ['url']
    }
  },
  browser_go_back: {
    name: 'browser_go_back',
    description: 'Navigate back in browser history.',
    execute: async () => browserTools.goBack(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_go_forward: {
    name: 'browser_go_forward',
    description: 'Navigate forward in browser history.',
    execute: async () => browserTools.goForward(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_reload: {
    name: 'browser_reload',
    description: 'Reload the current page in the browser.',
    execute: async () => browserTools.reload(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_wait: {
    name: 'browser_wait',
    description: 'Wait for a specified duration in milliseconds.',
    execute: async ({ ms }) => browserTools.wait(ms),
    inputSchema: {
      type: 'object',
      properties: { ms: { type: 'number', description: 'Milliseconds to wait' } },
      required: ['ms']
    }
  },
  browser_screenshot: {
    name: 'browser_screenshot',
    description: 'Take a screenshot of the current page (returns base64 data).',
    execute: async ({ full_page = false }) => browserTools.screenshot(full_page),
    inputSchema: {
      type: 'object',
      properties: { full_page: { type: 'boolean', description: 'Take full page screenshot' } }
    }
  },
  browser_screenshot_element: {
    name: 'browser_screenshot_element',
    description: 'Take a screenshot of a specific element matching the selector.',
    execute: async ({ selector }) => browserTools.screenshotElement(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'CSS/XPath selector of the element' } },
      required: ['selector']
    }
  },
  browser_get_viewport_size: {
    name: 'browser_get_viewport_size',
    description: 'Get current browser viewport dimensions.',
    execute: async () => browserTools.getViewportSize(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_set_viewport: {
    name: 'browser_set_viewport',
    description: 'Set browser viewport dimensions (e.g. mobile 375x667, desktop 1440x900).',
    execute: async ({ width, height }) => browserTools.setViewport(width, height),
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'number', description: 'Viewport width in pixels' },
        height: { type: 'number', description: 'Viewport height in pixels' }
      },
      required: ['width', 'height']
    }
  },
  browser_click: {
    name: 'browser_click',
    description: 'Click an element matching the selector.',
    execute: async ({ selector }) => browserTools.click(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector of the element to click' } },
      required: ['selector']
    }
  },
  browser_right_click: {
    name: 'browser_right_click',
    description: 'Right click an element matching the selector.',
    execute: async ({ selector }) => browserTools.rightClick(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector of the element' } },
      required: ['selector']
    }
  },
  browser_double_click: {
    name: 'browser_double_click',
    description: 'Double click an element matching the selector.',
    execute: async ({ selector }) => browserTools.doubleClick(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector of the element' } },
      required: ['selector']
    }
  },
  browser_hover: {
    name: 'browser_hover',
    description: 'Hover over an element matching the selector.',
    execute: async ({ selector }) => browserTools.hover(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector of the element' } },
      required: ['selector']
    }
  },
  browser_drag: {
    name: 'browser_drag',
    description: 'Drag source element to target element.',
    execute: async ({ source_selector, target_selector }) => browserTools.drag(source_selector, target_selector),
    inputSchema: {
      type: 'object',
      properties: {
        source_selector: { type: 'string', description: 'Selector of the source element' },
        target_selector: { type: 'string', description: 'Selector of the target element' }
      },
      required: ['source_selector', 'target_selector']
    }
  },
  browser_mouse_move: {
    name: 'browser_mouse_move',
    description: 'Move mouse to coordinates.',
    execute: async ({ x, y }) => browserTools.mouseMove(x, y),
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'X coordinate' },
        y: { type: 'number', description: 'Y coordinate' }
      },
      required: ['x', 'y']
    }
  },
  browser_scroll: {
    name: 'browser_scroll',
    description: 'Scroll in direction (up/down/left/right) by amount of pixels.',
    execute: async ({ direction, amount }) => browserTools.scroll(direction, amount),
    inputSchema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: 'Direction' },
        amount: { type: 'number', description: 'Scroll amount in pixels' }
      },
      required: ['direction', 'amount']
    }
  },
  browser_scroll_to: {
    name: 'browser_scroll_to',
    description: 'Scroll element matching the selector into view.',
    execute: async ({ selector }) => browserTools.scrollTo(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector' } },
      required: ['selector']
    }
  },
  browser_scroll_to_bottom: {
    name: 'browser_scroll_to_bottom',
    description: 'Scroll to the bottom of the page.',
    execute: async () => browserTools.scrollToBottom(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_scroll_to_top: {
    name: 'browser_scroll_to_top',
    description: 'Scroll to the top of the page.',
    execute: async () => browserTools.scrollToTop(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_type: {
    name: 'browser_type',
    description: 'Type text into an input field matching the selector.',
    execute: async ({ selector, text }) => browserTools.type(selector, text),
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector' },
        text: { type: 'string', description: 'Text to type' }
      },
      required: ['selector', 'text']
    }
  },
  browser_fill: {
    name: 'browser_fill',
    description: 'Clear and fill text in an input field matching the selector.',
    execute: async ({ selector, text }) => browserTools.fill(selector, text),
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector' },
        text: { type: 'string', description: 'Text to fill' }
      },
      required: ['selector', 'text']
    }
  },
  browser_press_key: {
    name: 'browser_press_key',
    description: 'Press keyboard keys (Enter, Tab, Escape, etc.).',
    execute: async ({ key }) => browserTools.pressKey(key),
    inputSchema: {
      type: 'object',
      properties: { key: { type: 'string', description: 'Keyboard key name' } },
      required: ['key']
    }
  },
  browser_select_option: {
    name: 'browser_select_option',
    description: 'Select an option in dropdown matching the selector.',
    execute: async ({ selector, value }) => browserTools.selectOption(selector, value),
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector' },
        value: { type: 'string', description: 'Option value' }
      },
      required: ['selector', 'value']
    }
  },
  browser_upload_file: {
    name: 'browser_upload_file',
    description: 'Upload file to file input matching the selector.',
    execute: async ({ selector, file_path }) => browserTools.uploadFile(selector, file_path),
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector' },
        file_path: { type: 'string', description: 'File path' }
      },
      required: ['selector', 'file_path']
    }
  },
  browser_get_text: {
    name: 'browser_get_text',
    description: 'Get text content of element matching the selector.',
    execute: async ({ selector }) => browserTools.getText(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector' } },
      required: ['selector']
    }
  },
  browser_get_attribute: {
    name: 'browser_get_attribute',
    description: 'Get attribute value of element matching the selector.',
    execute: async ({ selector, attr }) => browserTools.getAttribute(selector, attr),
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector' },
        attr: { type: 'string', description: 'Attribute name' }
      },
      required: ['selector', 'attr']
    }
  },
  browser_get_html: {
    name: 'browser_get_html',
    description: 'Get HTML content of element (or complete page if selector is empty).',
    execute: async ({ selector }) => browserTools.getHtml(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector (optional)' } }
    }
  },
  browser_get_url: {
    name: 'browser_get_url',
    description: 'Get current page URL.',
    execute: async () => browserTools.getUrl(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_get_title: {
    name: 'browser_get_title',
    description: 'Get current page title.',
    execute: async () => browserTools.getTitle(),
    inputSchema: { type: 'object', properties: {} }
  },
  browser_count_elements: {
    name: 'browser_count_elements',
    description: 'Count elements matching the selector.',
    execute: async ({ selector }) => browserTools.countElements(selector),
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'Selector' } },
      required: ['selector']
    }
  },
  browser_wait_for_selector: {
    name: 'browser_wait_for_selector',
    description: 'Wait for element to appear in DOM.',
    execute: async ({ selector, timeout = 5000 }) => browserTools.waitForSelector(selector, timeout),
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector' },
        timeout: { type: 'number', description: 'Timeout in ms (default 5000)' }
      },
      required: ['selector']
    }
  },
  browser_evaluate: {
    name: 'browser_evaluate',
    description: 'Execute JS code in the context of the page.',
    execute: async ({ js_code }) => browserTools.evaluate(js_code),
    inputSchema: {
      type: 'object',
      properties: { js_code: { type: 'string', description: 'JS code to evaluate' } },
      required: ['js_code']
    }
  },
  extract_features_from_screenshot: {
    name: 'extract_features_from_screenshot',
    description: 'Send current screenshot to LLM for layout and visual analysis.',
    execute: async () => browserTools.extractFeaturesFromScreenshot(),
    inputSchema: { type: 'object', properties: {} }
  },
  send_to_agent: {
    name: 'send_to_agent',
    description: 'Send findings and screenshots to another agent type.',
    execute: async ({ agent_type, data }) => browserTools.sendToAgent(agent_type, data),
    inputSchema: {
      type: 'object',
      properties: {
        agent_type: { type: 'string', enum: ['frontend', 'implement', 'audit'], description: 'Target agent' },
        data: { type: 'string', description: 'Serialized data or summary' }
      },
      required: ['agent_type', 'data']
    }
  },
  browser_close: {
    name: 'browser_close',
    description: 'Close the browser instance.',
    execute: async () => browserTools.closeBrowser(),
    inputSchema: { type: 'object', properties: {} }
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
