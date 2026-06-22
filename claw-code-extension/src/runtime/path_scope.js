const path = require('path');

class PathScopeDecision {
  constructor(allowed, reason, candidate, resolved) {
    this.allowed = allowed;
    this.reason = reason;
    this.candidate = candidate;
    this.resolved = resolved;
  }

  static allow(candidate, resolved) {
    return new PathScopeDecision(true, 'allowed', candidate, resolved);
  }

  static deny(candidate, reason) {
    return new PathScopeDecision(false, reason, candidate, null);
  }

  static skip(candidate, reason) {
    return new PathScopeDecision(true, reason, candidate, candidate);
  }
}

class WorkspacePathScope {
  constructor(workspaceRoots) {
    this._roots = workspaceRoots.map(r => path.resolve(r));
  }

  get roots() {
    return [...this._roots];
  }

  validatePath(candidate, cwd) {
    if (!candidate || candidate.trim() === '') {
      return PathScopeDecision.skip(candidate, 'empty candidate');
    }

    const trimmed = candidate.trim();
    const isGlob = /[\*\?\[\]]/.test(trimmed);

    if (isGlob) {
      return PathScopeDecision.skip(trimmed, 'glob pattern — deferred to user space');
    }

    let resolved;
    try {
      if (path.isAbsolute(trimmed)) {
        resolved = path.resolve(trimmed);
      } else {
        const base = cwd || this._roots[0] || process.cwd();
        resolved = path.resolve(base, trimmed);
      }
    } catch (e) {
      return PathScopeDecision.deny(trimmed, `cannot resolve: ${e.message}`);
    }

    const isWindows = process.platform === 'win32';
    const resolvedCompare = isWindows ? resolved.toLowerCase() : resolved;

    for (const root of this._roots) {
      const rootCompare = isWindows ? root.toLowerCase() : root;
      const sep = isWindows ? '\\' : path.sep;
      if (resolvedCompare === rootCompare || resolvedCompare.startsWith(rootCompare + sep) || resolvedCompare.startsWith(rootCompare + '/')) {
        return PathScopeDecision.allow(trimmed, resolved);
      }
    }

    const parsed = path.parse(resolved);
    if (parsed.root && parsed.root === resolved) {
      return PathScopeDecision.skip(trimmed, 'filesystem root — deferred');
    }

    return PathScopeDecision.deny(trimmed, `outside workspace (${resolved})`);
  }

  validatePayload(toolName, payload, cwd) {
    switch (toolName) {
      case 'read_file':
      case 'write_file':
      case 'edit_file':
      case 'delete_file': {
        const fp = payload.filepath || payload.path;
        if (!fp) return PathScopeDecision.skip(toolName, 'no filepath in payload');
        return this.validatePath(fp, cwd);
      }

      case 'bash':
      case 'powershell': {
        const cmd = payload.command || '';
        const tokens = extractTokens(cmd);
        for (const token of tokens) {
          if (isPathLike(token)) {
            const d = this.validatePath(token, cwd);
            if (!d.allowed) return d;
          }
        }
        return PathScopeDecision.skip(cmd.slice(0, 80), 'shell command — path candidates checked');
      }

      case 'glob_search': {
        if (payload.pattern && isPathLike(payload.pattern)) {
          return this.validatePath(payload.pattern, cwd);
        }
        return PathScopeDecision.skip(payload.pattern || '', 'glob — deferred');
      }

      case 'list_directory': {
        const dir = payload.path || payload.directory;
        if (dir) return this.validatePath(dir, cwd);
        return PathScopeDecision.skip('', 'no path');
      }

      default:
        return PathScopeDecision.skip(toolName, 'no path validation for this tool');
    }
  }

  static forWorkspace() {
    const vscode = require('vscode');
    const folders = vscode.workspace.workspaceFolders || [];
    const roots = folders.map(f => f.uri.fsPath);
    if (roots.length === 0) {
      roots.push(process.cwd());
    }
    return new WorkspacePathScope(roots);
  }
}

function extractTokens(cmd) {
  const tokens = [];
  const parts = cmd.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];

  let skipNext = false;
  for (const part of parts) {
    if (skipNext) { skipNext = false; continue; }
    const unquoted = part.replace(/^["']|["']$/g, '');

    if (['>', '>>', '<', '2>', '2>>', '|'].includes(unquoted)) {
      skipNext = true;
      continue;
    }

    if (unquoted.startsWith('-')) continue;

    tokens.push(unquoted);
  }

  return tokens;
}

const PATH_LIKE_PATTERN = /^[~.]?[\\\/]|[\\\/]|^[a-zA-Z]:[\\\/]/;

function isPathLike(token) {
  if (!token || token.length === 0) return false;
  if (token.startsWith('$') || token.startsWith('%')) return false;
  if (/^[\d.]+$/.test(token)) return false;
  if (token.length > 260) return false;
  return PATH_LIKE_PATTERN.test(token) || token.includes(path.sep) || token.startsWith('~');
}

module.exports = {
  WorkspacePathScope,
  PathScopeDecision,
  extractTokens,
  isPathLike,
};
