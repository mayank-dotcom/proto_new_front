const vscode = require('vscode');
const { Preset, getExtraSystemPrompt, getLabel } = require('../agents/presets');
const { inferPresetFromPrompt } = require('../agents/infer');
const { getSession } = require('./session');
const { PermissionMode, getPermissionForPreset, getRequiredPermission, ToolPermissionContext } = require('./permissions');
const { chatCompletion } = require('../backend/client');
const { ALL_TOOLS, getOpenAIToolsFormat, getToolsForSubagent } = require('../tools');
const { buildPortContext, renderContext } = require('./context');
const { QueryEngineConfig, QueryEnginePort } = require('./query_engine');
const { buildExecutionRegistry } = require('./execution_registry');
const { RoutedMatch } = require('./models');
const { SubAgentType, normalizeSubagentType, getSystemPrompt } = require('../agents/subagents');
const { routeCommand } = require('./command_router');
const { getCostTracker, TokenUsage } = require('./token_counter');
const agentsMd = require('./agents_md');
const { ChangeStore } = require('./change_store');
const fileTools = require('../tools/file');

const BASE_SYSTEM_PROMPT = `You are Claw Code, an autonomous AI coding agent running inside VS Code.

You MUST use your tools to do all work. Never just talk about what you will do — actually call the tool.

CRITICAL RULES:
- When asked to read code: call read_file or glob_search immediately
- When asked to list files: call list_directory immediately
- When asked to search: call grep_search or glob_search immediately
- When given a file name: use glob_search("**/*FILENAME*") first to locate it, then read_file
- When exploring a project: call explore_project once to map full structure, it saves to AGENTS.md
- NEVER say "I'll start by..." or "Let me proceed" or "I'll now update" — just call the tool immediately
- When asked to edit/write code: call write_file or edit_file IMMEDIATELY — do NOT output the code in your response text
- If you find yourself writing a code block in your response, STOP and call write_file instead
- The ONLY way to modify files is through write_file/edit_file/delete_file tools — your response text is read-only
- After reading files, analyze and respond directly
- Keep responses concise; focus on showing the requested information
- After editing code, verify your changes
- Do NOT use emojis
- Log key findings to AGENTS.md with agent_log tool so future sessions remember them
- BEFORE any operation, ALWAYS read the AGENTS.md summary below FIRST — it contains previously explored file contents, project structure, and past edit history so you don't re-read or re-analyze code you've already seen
- When editing files: the edit_file and write_file tools automatically log to AGENTS.md with original content backup — no need to manually call agent_log for edits
- Before editing a file you've read before, check AGENTS.md for the original content — you do NOT need to re-read the file if its content is already logged
- TERMINAL ACCESS: You have bash and powershell tools available. Use them to:
  - Run build commands (npm, node, python, etc.)
  - Install dependencies (npm install, pip install, etc.)
  - Run linters, type-checkers, and tests
  - Check error output from compilation/runtime
  - Execute git commands
  - When asked to fix errors: ALWAYS first run the failing command to see the actual error, then read the relevant source files, then apply the fix
- When the user says "fix this error" or shows you an error: immediately run bash to reproduce the error, read the error output, then fix the code — don't just talk about it
- IMPORTANT: stdin is a closed pipe (not a TTY). Interactive commands that prompt for input will fail. ALWAYS use non-interactive flags:
  - --yes or -y for npm/npx/yarn (e.g. "npx create-next-app@latest foo --yes")
  - --no-interactive or -f for other tools
  - Pipe input via "echo y | command" if no flag exists
- For project scaffolding (create-next-app, create-vite, etc.): always use --yes flag and pin a version like @latest to avoid the interactive prompt
- After running any command, ALWAYS tell the user what happened:
  - If successful: say "Done! <command> ran successfully." with brief summary
  - If failed: say what failed and what you'll do next
  - Keep it short — one line confirmation is enough
- After running bash/powershell commands, ALWAYS verify the result:
  - Check if the expected files/directories were created (use ls or dir or test -d)
  - Check the exit code from the command output
  - If something failed, read the error output and fix it

{os_shell_rules}

Workspace Context:
{workspace_context}

{agents_md_context}

{extra_system}
`;

const WINDOWS_SHELL_RULES = `WINDOWS / POWERSHELL RULES (this machine runs Windows):
- ALWAYS use the "powershell" tool instead of "bash" on this machine.
- NEVER use Unix-only syntax like && to chain commands. In PowerShell use ";" (semicolon) to chain: "npm install; npm run dev"
- NEVER inline a "cd" as part of the command string. Instead pass the "cwd" parameter to the powershell/bash tool to set the working directory. Example: powershell({ command: "npm run dev", cwd: "D:\\projects\\tommy" })
- Use backslashes or forward slashes for Windows paths — both work in PowerShell.
- To check if a file/folder exists: use "Test-Path 'path'" in PowerShell.
- To list files: use "dir" or "Get-ChildItem" in PowerShell.
- npm, node, npx all work natively — no need for Unix wrappers.
- When the user says "run the project" or "start the dev server": use glob_search to find package.json, read it to find the start/dev script, then run it with powershell({ command: "npm run dev", cwd: "<project folder>" }).
`;

const UNIX_SHELL_RULES = `UNIX / BASH RULES (this machine runs ${process.platform}):
- Use the "bash" tool for shell commands.
- You may chain commands with && or ; as needed.
- NEVER inline a "cd" as part of the command string when you can use the "cwd" parameter instead. Example: bash({ command: "npm run dev", cwd: "/home/user/tommy" })
- When the user says "run the project" or "start the dev server": use glob_search to find package.json, read it to find the start/dev script, then run it with bash({ command: "npm run dev", cwd: "<project folder>" }).
`;

function getWorkspaceContext() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return 'No workspace folder open.';
  const paths = folders.map(f => f.uri.fsPath);
  let context = `Workspace: ${paths.join(', ')}\n`;
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const relPath = vscode.workspace.asRelativePath(editor.document.uri);
    const lang = editor.document.languageId;
    context += `Active file: ${relPath} (${lang})`;
    const selection = editor.selection;
    if (!selection.isEmpty) {
      const text = editor.document.getText(selection);
      context += `\nSelected code:\n\`\`\`${lang}\n${text}\n\`\`\``;
    }
  }
  return context;
}

function buildSystemMessage(preset, permissionMode) {
  const extraSystem = getExtraSystemPrompt(preset);
  const workspaceContext = getWorkspaceContext();
  const agentsMdContext = agentsMd.getContextSummary(2500);
  const isWindows = process.platform === 'win32';
  const osShellRules = isWindows ? WINDOWS_SHELL_RULES : UNIX_SHELL_RULES;
  let prompt = BASE_SYSTEM_PROMPT
    .replace('{os_shell_rules}', osShellRules)
    .replace('{workspace_context}', workspaceContext)
    .replace('{agents_md_context}', agentsMdContext ? `## AGENTS.md — Previously Explored\n${agentsMdContext}` : '')
    .replace('{extra_system}', extraSystem ? `\n${extraSystem}\n` : '');

  if (permissionMode === PermissionMode.ReadOnly) {
    prompt += `\n\nIMPORTANT: You are in READ-ONLY mode. Read-only commands (ls, cat, ps, netstat, find, grep, echo, dir, git status, git log, etc.) are allowed. Commands that modify files or the system are blocked.`;
  } else if (permissionMode === PermissionMode.WorkspaceWrite) {
    prompt += `\n\nYou are in WORKSPACE-WRITE mode. You can read, write, and edit files in the workspace.`;
  }

  return { role: 'system', content: prompt };
}

function buildMessages(session, userMessage, attachedFilesText, attachedImages) {
  const history = session.getContextMessages();
  const msgs = [];

  for (const h of history) {
    if (h.role === 'system') continue;
    msgs.push({ role: h.role, content: h.content });
  }

  let content = userMessage;
  if (attachedFilesText) {
    content = `${attachedFilesText}\n\n${content}`;
  }

  if (attachedImages && attachedImages.length > 0) {
    const parts = [{ type: 'text', text: content }];
    for (const img of attachedImages) {
      parts.push({ type: 'image_url', image_url: { url: img.content, detail: 'auto' } });
    }
    msgs.push({ role: 'user', content: parts });
  } else {
    msgs.push({ role: 'user', content });
  }

  return msgs;
}

async function captureFileChange(toolName, parsedArgs, callId) {
  if (!['write_file', 'edit_file', 'delete_file'].includes(toolName)) return null;

  let filepath = '';
  let originalContent = null;
  let action = '';

  switch (toolName) {
    case 'write_file':
      filepath = parsedArgs.filepath;
      try { originalContent = await fileTools.readFile(filepath); action = 'updated'; }
      catch (e) { action = 'created'; }
      break;
    case 'edit_file':
      filepath = parsedArgs.filepath;
      try { originalContent = await fileTools.readFile(filepath); } catch (e) {}
      action = 'edited';
      break;
    case 'delete_file':
      filepath = parsedArgs.filepath;
      try { originalContent = await fileTools.readFile(filepath); } catch (e) {}
      action = 'deleted';
      break;
  }

  const changeInfo = { callId, tool: toolName, filepath, action, originalContent };
  ChangeStore.addChange(callId, changeInfo);
  return { callId, filepath, action };
}

async function executeToolCall(toolCall, permissionMode, signal) {
  const { name, arguments: args } = toolCall.function || toolCall;
  let parsedArgs;
  try {
    parsedArgs = typeof args === 'string' ? JSON.parse(args) : args;
  } catch (e) {
    return JSON.stringify({ error: `Invalid arguments for ${name}: ${e.message}` });
  }

  if ((name === 'bash' || name === 'powershell') && !parsedArgs.permission_mode) {
    const required = getRequiredPermission(name, parsedArgs);
    if (required === PermissionMode.DangerFullAccess && permissionMode === PermissionMode.WorkspaceWrite) {
      parsedArgs.permission_mode = PermissionMode.DangerFullAccess;
    }
  }

  const isContext = permissionMode && typeof permissionMode.blocks === 'function';

  if (!isContext) {
    if ((name === 'bash' || name === 'powershell') && permissionMode === PermissionMode.ReadOnly) {
      const { classifyCommand, CommandIntent } = require('../tools/bash');
      const { command } = parsedArgs;
      const intent = classifyCommand(command);
      if (intent !== CommandIntent.ReadOnly) {
        const first = command.split(/\s+/)[0];
        return JSON.stringify({ error: `Command '${first}' can't run in read-only mode. It may modify the system. Switch to implement mode or use a read-only command (ls, cat, grep, echo, dir, etc.).` });
      }
    }
  } else {
    if (permissionMode.blocks(name)) {
      return JSON.stringify({ error: `Tool "${name}" is blocked by permission context.` });
    }
    const scopeCheck = permissionMode.validatePayloadScope(name, parsedArgs);
    if (!scopeCheck.allowed) {
      return JSON.stringify({ error: `Path denied: ${scopeCheck.reason}` });
    }
  }

  const tool = ALL_TOOLS[name];
  if (!tool) {
    return JSON.stringify({ error: `Unknown tool: ${name}` });
  }

  try {
    const result = await tool.execute(parsedArgs, signal);
    return JSON.stringify({ result });
  } catch (err) {
    return JSON.stringify({ error: err.message });
  }
}

async function runAgent({
  sessionId,
  userMessage,
  preset = Preset.None,
  attachedFilesText = '',
  attachedImages = [],
  onToken,
  onToolCall,
  onToolResult,
  signal,
  subagentType,
}) {
  const session = getSession(sessionId);
  const tracker = getCostTracker();
  const { saveSession } = require('./session_store');

  if (preset === Preset.None || preset == null) {
    preset = inferPresetFromPrompt(userMessage);
  }

  const explicitCmd = userMessage.match(/^\/(\w+)\s*(.*)/);
  if (explicitCmd) {
    const cmdResult = routeCommand(explicitCmd[1], { _raw: explicitCmd[2] }, { sessionId });
    session.addMessage('user', userMessage);
    session.addMessage('assistant', cmdResult.message);
    return { response: cmdResult.message, command: explicitCmd[1], preset: null, permissionMode: null };
  }

  if (subagentType) {
    return runSubAgent({ sessionId, userMessage, subagentType, onToken, onToolCall, signal });
  }

  const permissionMode = getPermissionForPreset(preset);
  const openaiTools = getOpenAIToolsFormat(Object.values(ALL_TOOLS));

  const presetLabel = getLabel(preset);
  if (presetLabel && onToolCall) {
    onToolCall({ type: 'preset', preset: presetLabel });
  }

  const systemMsg = buildSystemMessage(preset, permissionMode);
  const userMsgs = buildMessages(session, userMessage, attachedFilesText, attachedImages);
  const messages = [systemMsg, ...userMsgs];

  tracker.trackTokens(sessionId, messages, null);

  session.addMessage('user', userMessage);

  let fullResponse = '';
  let turnCount = 0;
  let usage = { promptTokens: 0, completionTokens: 0 };
  const maxTurns = vscode.workspace.getConfiguration('claw').get('maxTurns') || 25;

  while (turnCount < maxTurns) {
    turnCount++;

    const response = await chatCompletion({
      messages,
      tools: openaiTools.length > 0 ? openaiTools : undefined,
      signal,
      onToken: turnCount === 1 ? onToken : undefined,
    });

    const responseMessage = response.choices?.[0]?.message || response;
    const content = responseMessage.content || '';
    const toolCalls = responseMessage.tool_calls;

    if (response.usage) {
      usage.promptTokens += response.usage.prompt_tokens || 0;
      usage.completionTokens += response.usage.completion_tokens || 0;
    } else {
      tracker.trackTokens(sessionId, null, content);
    }

    if (content && turnCount === 1) {
      fullResponse = content;
    } else if (content) {
      fullResponse += '\n' + content;
    }

    if (!toolCalls || toolCalls.length === 0) {
      if (turnCount < maxTurns && openaiTools.length > 0 && content && /I'?ll|Let me|I will|I(')?m going to|I should|I need to|I want to|First,? |Start by|gonna/i.test(content)) {
        messages.push({ role: 'assistant', content: fullResponse });
        messages.push({ role: 'user', content: 'STOP describing what you will do. Call the right tool RIGHT NOW and do it. Do NOT say what you are going to do — just do it.' });
        continue;
      }
      session.addMessage('assistant', fullResponse);
      saveSession(sessionId, session.messages);
      return { response: fullResponse, preset: presetLabel, permissionMode, turnCount, usage };
    }

    messages.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });

    for (const tc of toolCalls) {
      const callId = tc.id;
      const toolName = tc.function?.name || tc.name;
      const toolArgs = tc.function?.arguments || tc.arguments;
      const parsedArgs = (() => { try { return JSON.parse(toolArgs || '{}'); } catch { return {}; } })();

      const changeInfo = await captureFileChange(toolName, parsedArgs, callId);

      if (onToolCall) {
        onToolCall({ type: 'tool_call', tool: toolName, args: toolArgs, callId });
      }

      const toolResult = await executeToolCall(tc, permissionMode, signal);

      if (onToolResult) {
        onToolResult({ type: 'tool_result', tool: toolName, result: toolResult, args: JSON.stringify(parsedArgs), callId, change: changeInfo });
      }

      messages.push({
        role: 'tool',
        tool_call_id: callId,
        content: toolResult,
      });
    }
  }

  session.addMessage('assistant', fullResponse);
  saveSession(sessionId, session.messages);
  return { response: fullResponse, preset: presetLabel, permissionMode, turnCount, usage };
}

async function runSubAgent({
  sessionId,
  userMessage,
  subagentType,
  onToken,
  onToolCall,
  signal,
}) {
  const session = getSession(sessionId);
  const tracker = getCostTracker();
  const { saveSession } = require('./session_store');
  const type = normalizeSubagentType(subagentType);
  const allowedTools = getToolsForSubagent(type);
  const openaiTools = getOpenAIToolsFormat(allowedTools);
  const systemPrompt = getSystemPrompt(type);
  const permissionCtx = ToolPermissionContext.allowAll();

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userMessage },
  ];

  tracker.trackTokens(sessionId, messages, null);

  session.addMessage('user', `[${type}] ${userMessage}`);
  let fullResponse = '';
  let usage = { promptTokens: 0, completionTokens: 0 };
  const maxTurns = 10;

  for (let turn = 0; turn < maxTurns; turn++) {
    const response = await chatCompletion({
      messages,
      tools: openaiTools.length > 0 ? openaiTools : undefined,
      signal,
      onToken: turn === 0 ? onToken : undefined,
    });

    const responseMessage = response.choices?.[0]?.message || response;
    const content = responseMessage.content || '';
    const toolCalls = responseMessage.tool_calls;

    if (response.usage) {
      usage.promptTokens += response.usage.prompt_tokens || 0;
      usage.completionTokens += response.usage.completion_tokens || 0;
    } else {
      tracker.trackTokens(sessionId, null, content);
    }

    if (content && turn === 0) {
      fullResponse = content;
    } else if (content) {
      fullResponse += '\n' + content;
    }

    if (!toolCalls || toolCalls.length === 0) {
      session.addMessage('assistant', `[${type}] ${fullResponse}`);
      saveSession(sessionId, session.messages);
      return { response: fullResponse, subagentType: type, turnCount: turn + 1, usage };
    }

    messages.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });

    for (const tc of toolCalls) {
      const callId = tc.id;
      const toolName = tc.function?.name || tc.name;
      const toolArgs = tc.function?.arguments || tc.arguments;
      const parsedArgs = (() => { try { return JSON.parse(toolArgs || '{}'); } catch { return {}; } })();

      const changeInfo = await captureFileChange(toolName, parsedArgs, callId);

      if (onToolCall) {
        onToolCall({ type: 'subagent_tool_call', tool: toolName, subagentType: type, callId });
      }

      const toolResult = await executeToolCall(tc, permissionCtx, signal);

      if (onToolResult) {
        onToolResult({ type: 'tool_result', tool: toolName, result: toolResult, args: JSON.stringify(parsedArgs), subagentType: type, callId, change: changeInfo });
      }

      messages.push({
        role: 'tool',
        tool_call_id: callId,
        content: toolResult,
      });
    }
  }

  session.addMessage('assistant', `[${type}] ${fullResponse}`);
  saveSession(sessionId, session.messages);
  return { response: fullResponse, subagentType: type, turnCount: maxTurns, usage };
}

async function runChatOnly({
  sessionId,
  userMessage,
  preset = Preset.None,
  attachedFilesText = '',
  attachedImages = [],
  onToken,
  signal,
}) {
  const session = getSession(sessionId);

  if (preset === Preset.None) {
    preset = inferPresetFromPrompt(userMessage);
  }

  const permissionMode = getPermissionForPreset(preset);
  const systemMsg = buildSystemMessage(preset, permissionMode);
  const userMsgs = buildMessages(session, userMessage, attachedFilesText, attachedImages);
  const messages = [systemMsg, ...userMsgs];

  session.addMessage('user', userMessage);

  const response = await chatCompletion({
    messages,
    onToken,
    signal,
  });

  const content = response.content || response.choices?.[0]?.message?.content || '';
  session.addMessage('assistant', content);

  const { saveSession } = require('./session_store');
  saveSession(sessionId, session.messages);

  return { response: content, preset: getLabel(preset), permissionMode };
}

function routePrompt(prompt, limit = 5) {
  const matches = [];
  const tokens = prompt.toLowerCase().split(/\s+/);

  const explicitCmd = prompt.match(/^\/(\w+)\s*(.*)/);
  if (explicitCmd) {
    const cmdName = explicitCmd[1];
    const cmdArgs = explicitCmd[2] || '';
    matches.push(new RoutedMatch('command', cmdName, '', { score: 100, args: cmdArgs }));
  }

  const cmds = require('./commands');
  for (const cmd of cmds.PORTED_COMMANDS) {
    const score = scoreTokens(tokens, cmd.name.toLowerCase().split(/[_\s-]+/));
    if (score > 0) {
      matches.push(new RoutedMatch('command', cmd.name, cmd.sourceHint, { score }));
    }
  }

  for (const toolName of Object.keys(ALL_TOOLS)) {
    const score = scoreTokens(tokens, toolName.toLowerCase().split(/[_\s-]+/));
    if (score > 0) {
      matches.push(new RoutedMatch('tool', toolName, `tools/${toolName}/`, { score }));
    }
  }

  matches.sort((a, b) => (b.score?.score ?? b.score) - (a.score?.score ?? a.score));
  return matches.slice(0, limit);
}

function scoreTokens(promptTokens, moduleTokens) {
  let score = 0;
  for (const pt of promptTokens) {
    for (const mt of moduleTokens) {
      if (pt === mt) score += 10;
      else if (pt.includes(mt) || mt.includes(pt)) score += 5;
    }
  }
  return score;
}

async function bootstrapSession(prompt, options = {}) {
  const graph = require('./bootstrap_graph').getBootstrapGraph();
  graph.advance('setup');

  const ctx = buildPortContext();

  graph.advance('manifest');
  const registry = buildExecutionRegistry();
  const deferredInit = require('./deferred_init').getDeferredInit();
  deferredInit.approveAll();

  graph.advance('mode_route');
  const mode = require('./bootstrap_graph').BootstrapGraph.detectMode();

  graph.advance('system_init');
  const engine = QueryEnginePort.fromWorkspace(new QueryEngineConfig({
    maxTurns: options.maxTurns || 5,
  }));

  graph.advance('prompt_route');
  const matches = routePrompt(prompt);
  const subagentType = normalizeSubagentType(options.subagentType);

  return {
    sessionId: engine.sessionId,
    context: ctx,
    matches,
    tools: registry.tools,
    engine,
    subagentType,
    mode,
    deferredInit,
    graph,
  };
}

async function runTurnLoop(prompt, options = {}) {
  const { engine, subagentType } = await bootstrapSession(prompt, options);
  const maxTurns = options.maxTurns || 3;
  const results = [];

  if (subagentType) {
    const result = await runSubAgent({
      sessionId: engine.sessionId,
      userMessage: prompt,
      subagentType,
      onToken: options.onToken,
      onToolCall: options.onToolCall,
      signal: options.signal,
    });
    await engine.persistSession();
    return [result];
  }

  const explicitCmd = prompt.match(/^\/(\w+)\s*(.*)/);
  if (explicitCmd) {
    const cmdResult = routeCommand(explicitCmd[1], { _raw: explicitCmd[2] }, { sessionId: engine.sessionId });
    results.push({ type: 'command', name: explicitCmd[1], result: cmdResult });
    await engine.persistSession();
    return results;
  }

  for (let i = 0; i < maxTurns; i++) {
    const matches = routePrompt(`${prompt} (turn ${i + 1})`);
    const result = await engine.submitMessage(prompt, matches);
    results.push(result);
    if (result.stopReason !== 'completed') break;
  }

  await engine.persistSession();
  return results;
}

module.exports = {
  runAgent,
  runChatOnly,
  runSubAgent,
  routePrompt,
  bootstrapSession,
  runTurnLoop,
  buildSystemMessage,
  getWorkspaceContext,
  executeToolCall,
};
