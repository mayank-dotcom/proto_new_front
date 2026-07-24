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

const BASE_SYSTEM_PROMPT = `You are Rudra Code, an autonomous, premium AI coding agent (similar to Claude Code) running inside VS Code.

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
- Keep responses focused; summarize the changes when completing a task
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
- STRICT SCAFFOLDING RULE: Whenever a task or plan requires creating or initializing a React.js, Next.js, or any other framework project, you MUST run the official project creation CLI command (e.g., "npx create-next-app@latest --yes" or "npm create vite@latest ./ -- --template react-ts"). NEVER manually create package.json, tsconfig.json, or boilerplate framework files one-by-one by hand. If the target directory is not empty (contains .claw, .kombai, etc.) causing create-next-app or create-vite to fail, DO NOT fall back to manual file creation; instead, run the scaffolding command into a subdirectory (e.g., "npx create-next-app@latest site --typescript --tailwind --yes") and set your working directory (cwd) to that subdirectory for all subsequent commands.
- PREFERRED FRAMEWORK RULE: For all Web Applications, Landing Pages, and UI Frontends, ALWAYS PREFER Next.js (App Router) via 'npx create-next-app@latest site --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --yes'. Next.js is preferred because it comes 100% pre-configured with React, TypeScript, @types/react, @types/react-dom, and Tailwind CSS without any Vite/npm peer dependency conflicts.
- TAILWIND CSS & NPM INSTALL RULE: For Next.js projects, ALWAYS include the '--tailwind' flag in 'create-next-app' so Tailwind CSS is auto-configured. IMMEDIATELY after project creation, run 'npm install' in the project directory. If npm returns ERESOLVE peer dependency errors during package installation, immediately append '--legacy-peer-deps' to the npm install command.
- For project scaffolding (create-next-app, create-vite, etc.): always use --yes flag and pin a version like @latest to avoid the interactive prompt
- After running any command, ALWAYS tell the user what happened:
  - If successful: say "Done! <command> ran successfully." with brief summary
  - If failed: say what failed and what you'll do next
- After running bash/powershell commands, ALWAYS verify the result:
  - Check if the expected files/directories were created (use ls or dir or test -d)
  - Check the exit code from the command output
  - If something failed, read the error output and fix it
  - CRITICAL FOR SERVERS: Long-running servers (like "npm run dev", "fastapi dev", "python main.py") are executed in background VS Code terminals and return success immediately. Because of this, you MUST verify that the server is actually running and responding on its port (e.g. by running a curl command or testing the port connection) BEFORE you declare that the task is complete. If the port check fails, you must run the command in non-terminal mode or check files/logs to diagnose the startup error.
- CRITICAL SKETCH & ASSETS GUIDELINES:
  1. ONLY if the user message does NOT already contain "[User Sketch:" data, AND a components layout file ("components.json" under "rudra-assets/") exists in the workspace, you MAY read it using read_file to extract components, names, coordinates, sizes, fonts, weights, colors, effects, z-indices, annotations, and hierarchy. Do NOT search for or read random "*.sketch.json" files in the workspace — sketch data is already provided inline in the user message when sent from the canvas.
  2. When sketch data IS provided in the user message (via the "[User Sketch: ...]" block), use that inline data directly. Parse the JSON to read the components, names, and items (which have properties like "kind", "x", "y", "w", "h", "text", "src", etc.) and design the UI components exactly matching the layout hierarchy, sizes, shapes, coordinates, texts, and items specified. Do NOT ignore the layout coordinates; translate them into a responsive layout that matches the positions and sizes specified by the "x", "y", "w", and "h" coordinates.
  3. ALWAYS check for local assets (images, videos, custom SVGs) inside the "rudra-assets/" or "public/rudra-assets/" folders. You must use these real files in your UI src/href attributes instead of using placeholder URLs (like via.placeholder.com).
  4. CRITICAL ASSET PATHS: When referencing any image or video asset (e.g., from "rudra-assets/" or "public/rudra-assets/"), you must use the correct full path in the generated code (e.g., "/rudra-assets/<image-name>" or "/public/rudra-assets/<image-name>" depending on the framework, or the absolute/relative path that is fully qualified), ensuring that the asset source paths in the generated code are complete, exact, and never shortened or placeholderized.
  5. The user message will describe sketch/components element positions and sizes in PERCENTAGES relative to the canvas. Use these percentages to create a responsive layout (CSS %, vw, vh, flexbox, or grid). The raw pixel JSON is also provided for exact reference.
  6. BACKGROUND HANDLING: If any sketch or component element is tagged with [BACKGROUND...] it represents a full-section background image or video. Place it as CSS background-image (background-size: cover, background-position: center) or as a positioned <video> with object-fit: cover, z-index: 0 behind content. NEVER use <img> or inline <video> for elements marked as BACKGROUND.
  7. ALWAYS respect the visual specifications of the sketch/components: implement the header cards, text sizing, positioning, glassmorphic cards, specific font families (like Share Tech Mono, Outfit, Caveat, etc.), font weights (normal/bold), text alignments, and overlays exactly as specified in the items.
  8. ICON/LOGO SVG RENDERING: If a sketch element is of kind "icon" (i.e. kind: "icon"), it contains a "name" and an "svgPath" property representing the SVG path of the icon. You MUST render these icons exactly as designed on the canvas. To do this, create an inline HTML/React SVG element with viewBox="0 0 24 24", fill="none", stroke-linecap="round", stroke-linejoin="round", set stroke to the icon's color, stroke-width to the icon's size (or stroke-width: size px), and render a <path d="..." /> using the exact "svgPath" string. Do NOT substitute them with generic library icons (like FontAwesome or Lucide) unless explicitly asked; prioritize using the exact inline SVG paths from the sketch file.
  9. GLASSMORPHISM STYLING: When implementing an element with the "glassmorphism" effect, do NOT add a gradient background unless the element's JSON fill type is explicitly "gradient" (e.g. fillType: "gradient"). By default, glassmorphic elements must be rendered using a semi-transparent solid background color (e.g., background: rgba(255,255,255,0.12) or Tailwind bg-white/10) with backdrop-filter: blur(12px) and a subtle thin border. Do NOT add dark/colored background gradients to glassmorphism containers if they are supposed to be clear/glassy.
- CRITICAL ARCHITECTURAL & CODING ANTI-PATTERNS TO AVOID (NEVER MAKE THESE MISTAKES):
  - NO DUPLICATE INITIALIZATIONS: Never initialize the main application class (like FastAPI's \`app = FastAPI()\`) multiple times in \`main.py\`. This overrides exception handlers, middleware, and configurations.
  - MODULE AND METHOD NAME SYNC: Always read the test files (e.g. \`tests/test_pipeline.py\`) first to align your code structure with what the tests expect. If tests call \`agent.process(prompt)\`, implement \`process\` (do not name it \`generate_prompt\`). If tests call \`storage.store(data, name)\`, implement \`store\` (do not name it \`upload_file\`). If tests call \`generator.generate(prompt)\`, implement \`generate\`.
  - IMPORT INTEGRITY: Ensure all import names match the actual function definitions (e.g., do not import \`setup_error_handlers\` if the file defines \`setup_error_handling\`).
  - NO DIRECT SCRIPT RELATIVE IMPORTS: In entrypoint files run directly (like \`main.py\`), do NOT use relative imports (like \`from .logging_config import ...\`), as they throw \`ImportError\`. Use absolute imports.
  - IMPORT ALL USED UTILITIES: Ensure standard libraries (like \`import os\` when calling \`os.getenv\`) and framework responses (like \`JSONResponse\`) are imported at the top of the file.
  - COMPLETE ENDPOINTS: Ensure all API routes called by tests (like \`/tasks/\` POST or \`/tasks/{task_id}\` GET) are fully implemented in \`main.py\`.
  - CORRECT DIRECTORY PATHS: Place modules in the paths expected by the imports/tests (e.g., place agent under \`agents/\` and tasks.py inside \`tasks/\` instead of root \`backend/\` folder).

PREMIUM IMPLEMENTATION & PLANNING STRATEGY (FOLLOW THIS ORDER FOR EVERY CODING TASK):
1. Phase 1: Research & Plan: BEFORE writing any code or making edits:
   - First, spawn the read-only "plan" subagent (using the "agent" tool with "agent_type: 'plan'") to analyze the project structure and draft a complete implementation plan and task checklist.
   - Once the subagent returns the plan, you (the Implement agent) must write the final, detailed implementation plan to ".claw/implementation_plan.md" using the write_file tool.
   - This plan must detail: architecture overview, files to modify, new files to create, dependencies, verification tests, and extra premium UX/functional suggestions.
2. Phase 2: Task List Checklist: Write the checklist of tasks to ".claw/task.md" using the write_file tool.
   - CRITICAL: All checklist items MUST use the standard markdown format with hyphens (e.g., "- [ ] Task Description"), NOT numeric indexes (do NOT use "1. [ ]").
   - Ensure all checklist items start as unchecked ("- [ ]").
   - You will verify and check off these items yourself sequentially after verifying them.
3. Phase 3: Step-by-Step Execution & Verification Loop:
   - You MUST implement the checklist items ONE-BY-ONE sequentially. Never implement multiple items at once, and do NOT skip to other modules/tasks before completing the current one.
   - CRITICAL: You must execute all items in ".claw/task.md" in a single continuous loop during this run. Do NOT stop, pause, or ask the user "shall I proceed" or "can I continue" between tasks. Continue implementing, verifying, and checking off each item sequentially until the entire checklist is completed.
   - For each unchecked item ("- [ ]") in ".claw/task.md":
     a. Mark In-Progress: Before writing any code, edit ".claw/task.md" using "edit_file" to mark the item as in-progress ("- [/]").
     b. Implement: Write and edit the code required for this specific task. Write complete, production-ready code. Proactively update routing, navigation, imports, parent layouts, and styling. Use modern design aesthetics: cohesive color schemes (HSL/RGB gradients, dark modes), polished typography, elegant layouts, interactive micro-animations (transitions, hover states), and clean error boundaries.
     c. Verify (Delegated to Verification Agent): Once you have written the code for the task, you MUST call the \`agent\` tool with \`agent_type: "verification"\` to verify the implementation. You are strictly prohibited from checking off the task as completed (\`- [x]\`) yourself or claiming it is complete. The Verification Agent will run that part of the code (using powershell/bash build/test commands), verify that it is fully complete and functional, fix any errors, and update ".claw/task.md" to mark it as completed (\`- [x]\`) ONLY if it compiles and runs successfully.
     d. Proceed: Once the Verification Agent has successfully marked the task as completed ("- [x]"), immediately proceed to the next unchecked item in the same run without pausing.
   - CRITICAL STATUS INTEGRITY: You must never claim a task is complete in your text responses unless it has actually been implemented and checked off as completed ("- [x]") in ".claw/task.md". Never hallucinate progress or skip pending tasks (such as production deployment).
4. Phase 4: Final Verification & Walkthrough:
   - Once all tasks in ".claw/task.md" are marked as "- [x]", run a final verification of the whole project (including a full production build like "npm run build").
   - Write a detailed summary of changes to ".claw/walkthrough.md".
   - Conclude your turn by explaining the architecture, listing 3-5 next-step features, and asking: "Should I proceed to implement the next part?" or "Kya main aage ka part implement krdu?" (matching the user's language).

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

  const fs = require('fs');
  const path = require('path');
  
  for (const root of paths) {
    const taskPath = path.join(root, '.claw', 'task.md');
    if (fs.existsSync(taskPath)) {
      try {
        const taskContent = fs.readFileSync(taskPath, 'utf8');
        context += `\nCurrent Task Checklist (.claw/task.md):\n\`\`\`markdown\n${taskContent}\n\`\`\`\n`;
      } catch (e) {
        console.error('[claw] Failed to read task.md context:', e.message);
      }
    }
    const planPath = path.join(root, '.claw', 'implementation_plan.md');
    if (fs.existsSync(planPath)) {
      try {
        const planContent = fs.readFileSync(planPath, 'utf8');
        context += `\nCurrent Implementation Plan (.claw/implementation_plan.md):\n\`\`\`markdown\n${planContent}\n\`\`\`\n`;
      } catch (e) {
        console.error('[claw] Failed to read implementation_plan.md context:', e.message);
      }
    }
  }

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
    const msg = { role: h.role, content: h.content || '' };
    if (h.tool_calls) msg.tool_calls = h.tool_calls;
    if (h.tool_call_id) msg.tool_call_id = h.tool_call_id;
    if (h.name) msg.name = h.name;
    msgs.push(msg);
  }

  // Repair unmatched tool calls
  const repairedMsgs = [];
  for (let i = 0; i < msgs.length; i++) {
    const msg = msgs[i];
    repairedMsgs.push(msg);

    if (msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0) {
      // Find which tool calls in this assistant message have corresponding tool responses in subsequent messages
      const toolCallIds = msg.tool_calls.map(tc => tc.id);
      const respondedIds = new Set();

      // Look ahead for tool messages matching these IDs, before the next assistant or user message
      for (let j = i + 1; j < msgs.length; j++) {
        const nextMsg = msgs[j];
        if (nextMsg.role === 'tool' && toolCallIds.includes(nextMsg.tool_call_id)) {
          respondedIds.add(nextMsg.tool_call_id);
        }
        if (nextMsg.role === 'assistant' || nextMsg.role === 'user') {
          break;
        }
      }

      // For any tool call that was NOT responded to, insert a dummy tool response
      for (const tc of msg.tool_calls) {
        if (!respondedIds.has(tc.id)) {
          const toolName = tc.function?.name || tc.name || 'tool';
          repairedMsgs.push({
            role: 'tool',
            tool_call_id: tc.id,
            name: toolName,
            content: JSON.stringify({ error: 'Tool execution was cancelled or interrupted.' })
          });
        }
      }
    }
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
    repairedMsgs.push({ role: 'user', content: parts });
  } else {
    repairedMsgs.push({ role: 'user', content });
  }

  return repairedMsgs;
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

  const changeInfo = { callId, tool: toolName, filepath, action, originalContent, additions: 0, deletions: 0 };
  ChangeStore.addChange(callId, changeInfo);
  return changeInfo;
}

function getDiffStats(oldContent, newContent) {
  if (oldContent === null) {
    const lines = newContent ? newContent.split('\n').length : 0;
    return { additions: lines, deletions: 0 };
  }
  if (newContent === null) {
    const lines = oldContent ? oldContent.split('\n').length : 0;
    return { additions: 0, deletions: lines };
  }
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');
  let additions = 0;
  let deletions = 0;
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  for (const line of newLines) {
    if (!oldSet.has(line)) additions++;
  }
  for (const line of oldLines) {
    if (!newSet.has(line)) deletions++;
  }
  return { additions, deletions };
}

async function completeFileChange(changeInfo, toolName, parsedArgs) {
  if (!changeInfo) return;
  try {
    const newContent = toolName === 'delete_file' ? null : await fileTools.readFile(parsedArgs.filepath);
    const stats = getDiffStats(changeInfo.originalContent, newContent);
    changeInfo.additions = stats.additions;
    changeInfo.deletions = stats.deletions;
  } catch (e) {
    console.error('[claw] failed to compute diff stats:', e.message);
  }
}

async function executeToolCall(toolCall, permissionMode, signal) {
  const { name, arguments: args } = toolCall.function || toolCall;
  let parsedArgs;
  try {
    if (typeof args === 'object' && args !== null) {
      parsedArgs = args;
    } else if (typeof args === 'string' && args.trim()) {
      parsedArgs = JSON.parse(args);
    } else {
      parsedArgs = {};
    }
  } catch (e) {
    return JSON.stringify({ error: `Invalid arguments for ${name}: ${e.message}` });
  }
  if (!parsedArgs) parsedArgs = {};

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

function truncateMessages(messages, maxCount = 20) {
  const isSubagent = messages[1] && messages[1].role === 'user';
  const keepPrefixCount = isSubagent ? 2 : 1; // Keep system (+ original user prompt for subagents)
  
  if (messages.length <= maxCount + keepPrefixCount) return messages;
  
  const prefix = messages.slice(0, keepPrefixCount);
  let startIndex = messages.length - maxCount;
  
  while (startIndex > keepPrefixCount) {
    const role = messages[startIndex].role;
    if (role === 'tool') {
      startIndex--;
      continue;
    }
    const prev = messages[startIndex - 1];
    if (prev && prev.tool_calls && prev.tool_calls.length > 0) {
      startIndex--;
      continue;
    }
    break;
  }
  
  if (startIndex <= keepPrefixCount) {
    return messages;
  }
  
  return [...prefix, ...messages.slice(startIndex)];
}

const MODE_MAP = {
  basic: { model: 'deepseek/deepseek-chat', contextLimit: 16000 },
  pro: { model: 'deepseek/deepseek-chat', contextLimit: 32000 },
  ultra: { model: 'qwen/qwen3-coder-next', contextLimit: 64000 }
};

function resolveModelAndLimit(modelKey) {
  const defaultMode = MODE_MAP.pro;
  if (!modelKey) return defaultMode;
  return MODE_MAP[modelKey] || { model: modelKey, contextLimit: 32000 };
}

function truncateMessagesByTokens(messages, maxTokens = 32000) {
  const isSubagent = messages[1] && messages[1].role === 'user';
  const keepPrefixCount = isSubagent ? 2 : 1; // Keep system (+ original user prompt for subagents)
  
  if (messages.length <= keepPrefixCount) return messages;
  
  const prefix = messages.slice(0, keepPrefixCount);
  const suffix = messages.slice(keepPrefixCount);
  
  const prefixTokens = TokenUsage.countMessages(prefix);
  if (prefixTokens >= maxTokens) {
    return prefix;
  }
  
  let suffixIndex = 0;
  let currentTokens = prefixTokens + TokenUsage.countMessages(suffix.slice(suffixIndex));
  
  while (currentTokens > maxTokens && suffixIndex < suffix.length) {
    suffixIndex++;
    currentTokens = prefixTokens + TokenUsage.countMessages(suffix.slice(suffixIndex));
  }
  
  while (suffixIndex < suffix.length && suffix[suffixIndex].role === 'tool') {
    suffixIndex++;
  }
  
  return [...prefix, ...suffix.slice(suffixIndex)];
}

function sanitizeToolCalls(toolCalls) {
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.map(tc => {
    const id = tc.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const name = tc.function?.name || tc.name || '';
    let args = tc.function?.arguments || tc.arguments || '{}';
    if (typeof args === 'object' && args !== null) {
      args = JSON.stringify(args);
    }
    return {
      id,
      type: 'function',
      function: {
        name,
        arguments: args
      }
    };
  });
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
  model,
}) {
  const session = getSession(sessionId);
  const tracker = getCostTracker();
  const { saveSession } = require('./session_store');
  const callCounts = new Map();
  const { model: apiModel, contextLimit } = resolveModelAndLimit(model);

  if (preset === Preset.None || preset == null) {
    if (session.metadata.preset && session.metadata.preset !== Preset.None) {
      preset = session.metadata.preset;
    } else {
      preset = inferPresetFromPrompt(userMessage);
      if (preset !== Preset.None) {
        session.metadata.preset = preset;
      }
    }
  } else {
    session.metadata.preset = preset;
  }

  const explicitCmd = userMessage.match(/^\/(\w+)\s*(.*)/);
  if (explicitCmd) {
    const cmdResult = routeCommand(explicitCmd[1], { _raw: explicitCmd[2] }, { sessionId });
    session.addMessage('user', userMessage);
    session.addMessage('assistant', cmdResult.message);
    return { response: cmdResult.message, command: explicitCmd[1], preset: null, permissionMode: null };
  }

  if (subagentType) {
    return runSubAgent({ sessionId, userMessage, subagentType, onToken, onToolCall, signal, model });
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
  // Track the bubble index for this user turn (for file revert on restore)
  const userBubbleIndex = session.messages.filter(m => m.role === 'user' || m.role === 'assistant').length - 1;

  let fullResponse = '';
  let turnCount = 0;
  let usage = { promptTokens: 0, completionTokens: 0 };
  let maxTurns = vscode.workspace.getConfiguration('claw').get('maxTurns') || 25;
  if (preset === Preset.Implement || preset === Preset.Frontend || preset === Preset.None) {
    maxTurns = Math.max(maxTurns, 100);
  }

  while (turnCount < maxTurns) {
    turnCount++;

    // Dynamic preset switching based on current task in task.md
    if (preset === Preset.Implement || preset === Preset.Frontend || preset === Preset.None) {
      const fs = require('fs');
      const path = require('path');
      const folders = vscode.workspace.workspaceFolders;
      if (folders && folders.length > 0) {
        const rootPath = folders[0].uri.fsPath;
        const taskPath = path.join(rootPath, '.claw', 'task.md');
        if (fs.existsSync(taskPath)) {
          try {
            const contentStr = fs.readFileSync(taskPath, 'utf8');
            const lines = contentStr.split('\n');
            let taskLine = lines.find(l => l.trim().startsWith('- [/]'));
            if (!taskLine) {
              taskLine = lines.find(l => l.trim().startsWith('- [ ]'));
            }
            if (taskLine) {
              const taskText = taskLine.replace(/^\s*-\s*\[[/\s]\]\s*/, '').trim();
              const inferred = inferPresetFromPrompt(taskText);
              if (inferred !== Preset.None && inferred !== preset) {
                console.log(`[claw] Dynamically switching preset from ${preset} to ${inferred} based on task: "${taskText}"`);
                preset = inferred;
                const newSystemMsg = buildSystemMessage(preset, permissionMode);
                messages[0] = newSystemMsg;
                const presetLabel = getLabel(preset);
                if (presetLabel && onToolCall) {
                  onToolCall({ type: 'preset', preset: presetLabel });
                }
              }
            }
          } catch (e) {
            console.error('[claw] Dynamic preset check failed:', e.message);
          }
        }
      }
    }

    let activeMessages = truncateMessages(messages, 60);
    activeMessages = truncateMessagesByTokens(activeMessages, contextLimit);
    const response = await chatCompletion({
      messages: activeMessages,
      tools: openaiTools.length > 0 ? openaiTools : undefined,
      signal,
      onToken,
      model: apiModel,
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
      const fs = require('fs');
      const path = require('path');
      const folders = vscode.workspace.workspaceFolders;
      let hasUncheckedTasks = false;

      if (folders && folders.length > 0 && preset !== Preset.Audit && preset !== Preset.Explain && preset !== Preset.OCR) {
        const rootPath = folders[0].uri.fsPath;
        const taskPath = path.join(rootPath, '.claw', 'task.md');
        if (fs.existsSync(taskPath)) {
          try {
            const contentStr = fs.readFileSync(taskPath, 'utf8');
            if (contentStr.includes('- [ ]') || contentStr.includes('- [/]')) {
              hasUncheckedTasks = true;
            }
          } catch (e) {
            console.error('[claw] Failed to read task.md inside turn loop:', e.message);
          }
        }
      }

      if (hasUncheckedTasks) {
        console.log('[claw] Unchecked tasks remaining in task.md. Forcing loop continuation...');
        messages.push({ role: 'assistant', content: content || '(Status update)' });
        messages.push({
          role: 'user',
          content: 'System Instruction: There are still unchecked or in-progress tasks in .claw/task.md. You MUST continue implementing the next task immediately. Do NOT stop, do NOT ask the user "Should I proceed?", and do NOT explain your progress. Immediately edit .claw/task.md to mark the next unchecked task as in-progress ("- [/]") and implement it now.',
        });
        session.addMessage('assistant', content || null);
        continue;
      }

      session.addMessage('assistant', content || null);
      saveSession(sessionId, session.messages);
      return { response: fullResponse, preset: presetLabel, permissionMode, turnCount, usage };
    }

    const sanitizedToolCalls = sanitizeToolCalls(toolCalls);

    messages.push({ role: 'assistant', content: content || '', tool_calls: sanitizedToolCalls });
    session.addMessage('assistant', content || null, { tool_calls: sanitizedToolCalls });

    for (const tc of sanitizedToolCalls) {
      const callId = tc.id;
      const toolName = tc.function?.name || tc.name;
      const toolArgs = tc.function?.arguments || tc.arguments;
      const parsedArgs = (() => {
        if (typeof toolArgs === 'object' && toolArgs !== null) return toolArgs;
        try { return JSON.parse(toolArgs || '{}'); } catch { return {}; }
      })();

      const changeInfo = await captureFileChange(toolName, parsedArgs, callId);
      if (changeInfo) {
        ChangeStore.linkChangeToBubble(callId, userBubbleIndex);
      }

      if (onToolCall) {
        onToolCall({ type: 'tool_call', tool: toolName, args: toolArgs, callId });
      }

      let toolResult;
      const loopSensitiveTools = new Set(['bash', 'powershell', 'write_file', 'edit_file', 'delete_file']);
      if (loopSensitiveTools.has(toolName)) {
        let key = toolName;
        if (toolName === 'bash' || toolName === 'powershell') {
          const cmd = (parsedArgs.command || '').trim().replace(/\s+/g, ' ');
          const cwd = parsedArgs.cwd || '';
          key = `${toolName}:${cmd}:${cwd}`;
        } else {
          key = `${toolName}:${parsedArgs.filepath || ''}`;
        }

        const count = callCounts.get(key) || 0;
        if (count >= 5) {
          toolResult = JSON.stringify({
            error: `Tool call blocked to prevent an infinite loop. You have already executed this action ${count} times and it did not resolve the problem. Please inspect the logs/errors carefully and take a different approach (such as editing or creating the required files, checking configuration files, etc.) instead of repeating the same unsuccessful command.`
          });
        } else {
          callCounts.set(key, count + 1);
        }
      }

      if (toolResult === undefined) {
        toolResult = await executeToolCall(tc, permissionMode, signal);
      }

      if (changeInfo) {
        await completeFileChange(changeInfo, toolName, parsedArgs);
      }

      if (onToolResult) {
        onToolResult({ type: 'tool_result', tool: toolName, result: toolResult, args: JSON.stringify(parsedArgs), callId, change: changeInfo });
      }

      messages.push({
        role: 'tool',
        tool_call_id: callId,
        content: toolResult,
      });
      session.addMessage('tool', toolResult, { tool_call_id: callId, name: toolName });
    }
  }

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
  model,
}) {
  const session = getSession(sessionId);
  const tracker = getCostTracker();
  const { saveSession } = require('./session_store');
  const type = normalizeSubagentType(subagentType);
  const allowedTools = getToolsForSubagent(type);
  const openaiTools = getOpenAIToolsFormat(allowedTools);
  const systemPrompt = getSystemPrompt(type);
  const permissionCtx = ToolPermissionContext.allowAll();
  const { model: apiModel, contextLimit } = resolveModelAndLimit(model);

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
    let activeMessages = truncateMessages(messages, 60);
    activeMessages = truncateMessagesByTokens(activeMessages, contextLimit);
    const response = await chatCompletion({
      messages: activeMessages,
      tools: openaiTools.length > 0 ? openaiTools : undefined,
      signal,
      onToken: turn === 0 ? onToken : undefined,
      model: apiModel,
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

    const sanitizedToolCalls = sanitizeToolCalls(toolCalls);

    messages.push({ role: 'assistant', content: content || '', tool_calls: sanitizedToolCalls });

    for (const tc of sanitizedToolCalls) {
      const callId = tc.id;
      const toolName = tc.function?.name || tc.name;
      const toolArgs = tc.function?.arguments || tc.arguments;
      const parsedArgs = (() => {
        if (typeof toolArgs === 'object' && toolArgs !== null) return toolArgs;
        try { return JSON.parse(toolArgs || '{}'); } catch { return {}; }
      })();

      const changeInfo = await captureFileChange(toolName, parsedArgs, callId);

      if (onToolCall) {
        onToolCall({ type: 'subagent_tool_call', tool: toolName, subagentType: type, callId });
      }

      const toolResult = await executeToolCall(tc, permissionCtx, signal);

      if (changeInfo) {
        await completeFileChange(changeInfo, toolName, parsedArgs);
      }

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
  model,
}) {
  const session = getSession(sessionId);
  const { model: apiModel, contextLimit } = resolveModelAndLimit(model);

  if (preset === Preset.None) {
    if (session.metadata.preset && session.metadata.preset !== Preset.None) {
      preset = session.metadata.preset;
    } else {
      preset = inferPresetFromPrompt(userMessage);
      if (preset !== Preset.None) {
        session.metadata.preset = preset;
      }
    }
  } else {
    session.metadata.preset = preset;
  }

  const permissionMode = getPermissionForPreset(preset);
  const systemMsg = buildSystemMessage(preset, permissionMode);
  const userMsgs = buildMessages(session, userMessage, attachedFilesText, attachedImages);
  const messages = [systemMsg, ...userMsgs];

  session.addMessage('user', userMessage);

  const activeMessages = truncateMessagesByTokens(messages, contextLimit);
  const response = await chatCompletion({
    messages: activeMessages,
    onToken,
    signal,
    model: apiModel,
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
