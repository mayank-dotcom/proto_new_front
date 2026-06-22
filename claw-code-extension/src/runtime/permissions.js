const PermissionMode = Object.freeze({
  ReadOnly: 'read-only',
  WorkspaceWrite: 'workspace-write',
  DangerFullAccess: 'danger-full-access',
  Allow: 'allow',
});

const READ_ONLY_TOOLS = new Set([
  'read_file', 'glob_search', 'grep_search', 'list_directory',
  'web_fetch', 'web_search', 'tool_search',
  'structured_output', 'sleep', 'config', 'send_user_message',
]);

const WORKSPACE_WRITE_TOOLS = new Set([
  ...READ_ONLY_TOOLS,
  'write_file', 'edit_file', 'delete_file',
  'todo_write', 'skill', 'notebook_edit',
  'bash', 'powershell',
]);

const DANGER_FULL_ACCESS_TOOLS = new Set([
  ...WORKSPACE_WRITE_TOOLS,
  'repl', 'agent',
]);

function isToolAllowed(toolName, permissionMode) {
  switch (permissionMode) {
    case PermissionMode.ReadOnly:
      return READ_ONLY_TOOLS.has(toolName);
    case PermissionMode.WorkspaceWrite:
      return WORKSPACE_WRITE_TOOLS.has(toolName);
    case PermissionMode.DangerFullAccess:
    case PermissionMode.Allow:
      return true;
    default:
      return READ_ONLY_TOOLS.has(toolName);
  }
}

function getRequiredPermission(toolName, args) {
  if (toolName === 'bash') {
    const command = (args && (args.command || args.Command)) || '';
    try {
      const { classifyBashPermission } = require('../tools/bash');
      return classifyBashPermission(command);
    } catch (e) {
      return PermissionMode.DangerFullAccess;
    }
  }
  if (toolName === 'powershell') {
    return PermissionMode.DangerFullAccess;
  }
  return PermissionMode.ReadOnly;
}

function getPermissionForPreset(preset) {
  const { Preset, getDefaultPermission } = require('../agents/presets');
  const perm = getDefaultPermission(preset);
  const map = {
    'read-only': PermissionMode.ReadOnly,
    'workspace-write': PermissionMode.WorkspaceWrite,
    'danger-full-access': PermissionMode.DangerFullAccess,
    allow: PermissionMode.Allow,
  };
  return map[perm] || PermissionMode.ReadOnly;
}

class ToolPermissionContext {
  constructor(denyNames, denyPrefixes, workspaceScope, cwd) {
    this._denyNames = new Set(denyNames || []);
    this._denyPrefixes = (denyPrefixes || []).map(p => p.toLowerCase());
    this._workspaceScope = workspaceScope || null;
    this._cwd = cwd || (workspaceScope ? workspaceScope.roots[0] : process.cwd());
  }

  blocks(toolName) {
    const lower = toolName.toLowerCase();
    if (this._denyNames.has(lower)) return true;
    for (const prefix of this._denyPrefixes) {
      if (lower.startsWith(prefix)) return true;
    }
    return false;
  }

  validatePayloadScope(toolName, payload) {
    if (!this._workspaceScope) {
      return { allowed: true, reason: 'no scope configured' };
    }
    const { WorkspacePathScope } = require('./path_scope');
    const decision = this._workspaceScope.validatePayload(toolName, payload, this._cwd);
    return { allowed: decision.allowed, reason: decision.reason, resolved: decision.resolved };
  }

  static fromIterables(toolFactories, workspaceRoots) {
    const denyNames = [];
    const denyPrefixes = [];

    for (const factory of (toolFactories || [])) {
      if (typeof factory === 'string') {
        if (factory.endsWith('.*') || factory.endsWith(':')) {
          denyPrefixes.push(factory.replace(/[.*:]/g, ''));
        } else {
          denyNames.push(factory);
        }
      }
    }

    const vscode = require('vscode');
    const folders = workspaceRoots || (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath);
    const cwd = folders[0] || process.cwd();

    const { WorkspacePathScope } = require('./path_scope');
    const scope = new WorkspacePathScope(folders);

    return new ToolPermissionContext(denyNames, denyPrefixes, scope, cwd);
  }

  static allowAll() {
    return new ToolPermissionContext([], [], null, process.cwd());
  }
}

module.exports = {
  PermissionMode,
  isToolAllowed,
  getPermissionForPreset,
  getRequiredPermission,
  ToolPermissionContext,
};
