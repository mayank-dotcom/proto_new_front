const vscode = require('vscode');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

/**
 * Returns the full absolute path to powershell.exe.
 * We cannot rely on PATH in the VS Code extension-host process (it is often
 * stripped), so we probe well-known locations directly.
 */
function resolvePowerShellPath() {
  const { execSync } = require('child_process');

  // Try using 'where' command to find powershell on PATH (most reliable)
  try {
    const result = execSync('where powershell', { windowsHide: true, encoding: 'utf8', timeout: 5000 });
    const firstPath = result.split('\n')[0].trim();
    if (firstPath && firstPath.toLowerCase().includes('powershell')) {
      return firstPath;
    }
  } catch (_) {}

  // Try using 'where' for pwsh (PowerShell 7+)
  try {
    const result = execSync('where pwsh', { windowsHide: true, encoding: 'utf8', timeout: 5000 });
    const firstPath = result.split('\n')[0].trim();
    if (firstPath && firstPath.toLowerCase().includes('pwsh')) {
      return firstPath;
    }
  } catch (_) {}

  // Normalize Windows directory path (handle wrong casing from env vars)
  let systemRoot = process.env.SystemRoot || process.env.WINDIR || process.env.windir;
  if (systemRoot) {
    // Normalize to correct casing
    try {
      const normalized = fs.realpathSync(systemRoot);
      systemRoot = normalized;
    } catch (_) {
      // If realpath fails, use the env var as-is but normalize the path
      systemRoot = systemRoot.replace(/\\+/g, '\\\\').replace(/\//g, '\\');
    }
  } else {
    systemRoot = 'C:\\Windows';
  }

  const candidates = [
    // PowerShell 7+ (pwsh) - check first as it's more modern
    path.join(systemRoot, 'System32', 'PowerShell', '7', 'pwsh.exe'),
    path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    path.join(systemRoot, 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    'C:\\Program Files (x86)\\PowerShell\\7\\pwsh.exe',
    'C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe',
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch (_) {}
  }

  // Last resort — try cmd.exe as fallback on Windows
  if (process.platform === 'win32') {
    const cmdPath = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
    try {
      if (fs.existsSync(cmdPath)) {
        // Return cmd.exe as fallback - it can still run npm/npx commands
        return cmdPath;
      }
    } catch (_) {}
  }

  // Absolute last resort
  return 'powershell.exe';
}

/**
 * Build a minimal-but-sufficient environment for spawning Windows processes.
 * The extension-host environment is often stripped of PATH / SystemRoot.
 */
function buildWindowsEnv() {
  const systemRoot =
    process.env.SystemRoot ||
    process.env.WINDIR ||
    process.env.windir ||
    'C:\\Windows';
  return {
    ...process.env,
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    // Ensure critical Windows env vars are present
    SystemRoot: process.env.SystemRoot || systemRoot,
    WINDIR: process.env.WINDIR || systemRoot,
    PATH: process.env.PATH ||
      [
        path.join(systemRoot, 'System32'),
        path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0'),
        systemRoot,
      ].join(';'),
  };
}

const MAX_OUTPUT_BYTES = 32768;

const PermissionLevel = Object.freeze({
  ReadOnly: 'read-only',
  WorkspaceWrite: 'workspace-write',
  DangerFullAccess: 'danger-full-access',
  Allow: 'allow',
});

const ValidationResult = Object.freeze({
  Allow: 'allow',
  Block: 'block',
  Warn: 'warn',
});

const CommandIntent = Object.freeze({
  ReadOnly: 'read-only',
  Write: 'write',
  Destructive: 'destructive',
  Network: 'network',
  ProcessManagement: 'process-management',
  PackageManagement: 'package-management',
  SystemAdmin: 'system-admin',
  Unknown: 'unknown',
});

const WRITE_COMMANDS = new Set([
  'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'chmod', 'chown', 'chgrp', 'ln', 'install', 'tee',
  'truncate', 'shred', 'mkfifo', 'mknod', 'dd', 'rename', 'copy', 'del', 'erase', 'attrib',
]);

const STATE_MODIFYING_COMMANDS = new Set([
  'apt', 'apt-get', 'yum', 'dnf', 'pacman', 'brew',
  'pip', 'pip3', 'npm', 'npx', 'yarn', 'pnpm', 'bun', 'cargo', 'gem', 'go', 'rustup',
  'docker', 'docker-compose', 'podman',
  'systemctl', 'service', 'mount', 'umount',
  'kill', 'pkill', 'killall', 'reboot', 'shutdown', 'halt', 'poweroff',
  'useradd', 'userdel', 'usermod', 'groupadd', 'groupdel', 'crontab', 'at',
  'choco', 'scoop', 'winget',
]);

const WRITE_REDIRECTIONS = ['>', '>>', '>&'];

const READ_ONLY_COMMANDS = new Set([
  'cat', 'head', 'tail', 'less', 'more', 'ls', 'dir', 'find',
  'grep', 'egrep', 'fgrep', 'findstr', 'rg', 'awk', 'sed',
  'file', 'stat', 'readlink', 'wc', 'sort', 'uniq', 'cut', 'tr',
  'pwd', 'echo', 'printf',
  'which', 'whereis', 'whatis', 'where',
  'man', 'help',
  'diff', 'cmp', 'fc',
  'md5sum', 'sha256sum', 'sha1sum', 'certutil',
  'xxd', 'od', 'hexdump', 'format-hex',
  'strings',
  'basename', 'dirname', 'realpath',
  'seq', 'yes',
  'tput', 'column',
  'jq', 'yq',
  'xargs',
  'type', 'get-command', 'get-alias',
  'ps', 'tasklist',
  'date', 'time', 'get-date',
  'env', 'printenv', 'get-childitem env:',
  'uname', 'hostname', 'whoami', 'id', 'systeminfo',
  'uptime', 'free', 'df', 'du',
  'cal',
  'bc', 'expr', 'test',
  'true', 'false',
  'tree',
  'select-string',
  'measure-command',
  'get-process', 'get-service', 'get-wmiobject',
  'netstat', 'ipconfig', 'nslookup', 'host', 'whois',
  'ping', 'tracert', 'pathping', 'route', 'arp',
  'cd', 'pushd', 'popd',
]);

const DESTRUCTIVE_PATTERNS = [
  { pattern: 'rm -rf /', warning: 'Recursive forced deletion at root — this will destroy the system' },
  { pattern: 'rm -rf ~', warning: 'Recursive forced deletion of home directory' },
  { pattern: 'rm -rf *', warning: 'Recursive forced deletion of all files in current directory' },
  { pattern: 'rm -rf .', warning: 'Recursive forced deletion of current directory' },
  { pattern: 'mkfs', warning: 'Filesystem creation will destroy existing data on the device' },
  { pattern: 'dd if=', warning: 'Direct disk write — can overwrite partitions or devices' },
  { pattern: '> /dev/sd', warning: 'Writing to raw disk device' },
  { pattern: 'chmod -R 777', warning: 'Recursively setting world-writable permissions' },
  { pattern: 'chmod -R 000', warning: 'Recursively removing all permissions' },
  { pattern: 'format', warning: 'Format command will erase all data on the target' },
  { pattern: 'diskpart', warning: 'Disk partition manipulation can destroy data' },
];

const ALWAYS_DESTRUCTIVE = new Set(['shred', 'wipefs']);

const GIT_READ_ONLY_SUBCOMMANDS = new Set([
  'status', 'log', 'diff', 'show', 'branch', 'tag', 'stash', 'remote',
  'fetch', 'ls-files', 'ls-tree', 'cat-file', 'rev-parse', 'describe',
  'shortlog', 'blame', 'bisect', 'reflog', 'config', 'help', 'version',
]);

const NETWORK_COMMANDS = new Set([
  'curl', 'wget', 'ssh', 'scp', 'rsync', 'ftp', 'sftp',
  'nc', 'ncat', 'telnet',
  'ping', 'traceroute', 'tracert', 'pathping',
  'dig', 'nslookup', 'host', 'whois',
  'ifconfig', 'ipconfig', 'ip', 'netstat', 'ss', 'nmap',
  'netsh',
]);

const PROCESS_COMMANDS = new Set([
  'kill', 'pkill', 'killall', 'ps', 'tasklist', 'taskkill',
  'top', 'htop', 'bg', 'fg', 'jobs', 'nohup', 'disown', 'wait',
  'nice', 'renice', 'start', 'start-process',
]);

const PACKAGE_COMMANDS = new Set([
  'apt', 'apt-get', 'yum', 'dnf', 'pacman', 'brew',
  'pip', 'pip3', 'npm', 'npx', 'yarn', 'pnpm', 'bun', 'cargo', 'gem', 'go', 'rustup',
  'snap', 'flatpak', 'choco', 'scoop', 'winget', 'nuget',
]);

const SYSTEM_ADMIN_COMMANDS = new Set([
  'sudo', 'su', 'runas',
  'chroot',
  'mount', 'umount',
  'fdisk', 'parted', 'diskpart',
  'lsblk', 'blkid',
  'systemctl', 'service',
  'journalctl', 'dmesg', 'wevtutil',
  'modprobe', 'insmod', 'rmmod',
  'iptables', 'ufw', 'firewall-cmd', 'netsh advfirewall',
  'sysctl', 'regedit', 'reg',
  'crontab', 'at', 'schtasks',
  'useradd', 'userdel', 'usermod', 'groupadd', 'groupdel',
  'passwd', 'visudo',
]);

const SYSTEM_PATHS = [
  '/etc/', '/usr/', '/var/', '/boot/', '/sys/', '/proc/', '/dev/', '/sbin/', '/lib/', '/opt/',
  'C:\\Windows', 'C:\\Windows\\System32', 'C:\\Program Files', 'C:\\Program Files (x86)',
  '%SystemRoot%', '%windir%', '%ProgramFiles%', '%ProgramFiles(x86)%',
];

function extractFirstCommand(command) {
  if (!command || typeof command !== 'string') return '';
  const trimmed = command.trim();
  let remaining = trimmed;

  while (true) {
    const next = remaining.trimStart();
    const eqPos = next.indexOf('=');
    if (eqPos > 0 && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(next.slice(0, eqPos))) {
      const afterEq = next.slice(eqPos + 1);
      const spacePos = findEndOfValue(afterEq);
      if (spacePos !== null) {
        remaining = afterEq.slice(spacePos).trimStart();
        if (!remaining) return '';
        continue;
      }
      return '';
    }
    break;
  }

  const match = remaining.split(/\s+/)[0];
  return (match || '').replace(/^['"`]|['"`]$/g, '');
}

function findEndOfValue(s) {
  const trimmed = s.trimStart();
  if (!trimmed) return null;
  const first = trimmed[0];
  if (first === '"' || first === "'") {
    let i = 1;
    while (i < trimmed.length) {
      if (trimmed[i] === first && trimmed[i - 1] !== '\\') {
        i++;
        while (i < trimmed.length && !/\s/.test(trimmed[i])) i++;
        return i < trimmed.length ? i : null;
      }
      i++;
    }
    return null;
  }
  const ws = trimmed.search(/\s/);
  return ws >= 0 ? ws : null;
}

function extractSudoInner(command) {
  const parts = command.split(/\s+/);
  const idx = parts.indexOf('sudo');
  if (idx === -1) return '';
  for (let i = idx + 1; i < parts.length; i++) {
    if (!parts[i].startsWith('-')) {
      return parts.slice(i).join(' ');
    }
  }
  return '';
}

function validateReadOnly(command, mode) {
  if (mode !== PermissionLevel.ReadOnly) return { result: ValidationResult.Allow };

  const firstCmd = extractFirstCommand(command);

  for (const writeCmd of WRITE_COMMANDS) {
    if (firstCmd === writeCmd) {
      return { result: ValidationResult.Block, reason: `Command '${writeCmd}' modifies the filesystem and is not allowed in read-only mode` };
    }
  }

  for (const stateCmd of STATE_MODIFYING_COMMANDS) {
    if (firstCmd === stateCmd) {
      return { result: ValidationResult.Block, reason: `Command '${stateCmd}' modifies system state and is not allowed in read-only mode` };
    }
  }

  if (firstCmd === 'sudo' || firstCmd === 'runas') {
    const inner = extractSudoInner(command);
    if (inner) {
      const innerResult = validateReadOnly(inner, mode);
      if (innerResult.result !== ValidationResult.Allow) return innerResult;
    }
  }

  for (const redir of WRITE_REDIRECTIONS) {
    if (command.includes(redir)) {
      return { result: ValidationResult.Block, reason: `Command contains write redirection '${redir}' which is not allowed in read-only mode` };
    }
  }

  if (firstCmd === 'git') {
    return validateGitReadOnly(command);
  }

  return { result: ValidationResult.Allow };
}

function validateGitReadOnly(command) {
  const parts = command.split(/\s+/);
  const subcommand = parts.slice(1).find(p => !p.startsWith('-'));
  if (!subcommand) return { result: ValidationResult.Allow };
  if (GIT_READ_ONLY_SUBCOMMANDS.has(subcommand)) {
    return { result: ValidationResult.Allow };
  }
  return { result: ValidationResult.Block, reason: `Git subcommand '${subcommand}' modifies repository state and is not allowed in read-only mode` };
}

function checkDestructive(command) {
  for (const { pattern, warning } of DESTRUCTIVE_PATTERNS) {
    if (command.includes(pattern)) {
      return { result: ValidationResult.Warn, message: `Destructive command detected: ${warning}` };
    }
  }

  const first = extractFirstCommand(command);
  if (ALWAYS_DESTRUCTIVE.has(first)) {
    return { result: ValidationResult.Warn, message: `Command '${first}' is inherently destructive and may cause data loss` };
  }

  if (command.includes('rm ') && command.includes('-r') && command.includes('-f')) {
    return { result: ValidationResult.Warn, message: 'Recursive forced deletion detected — verify the target path is correct' };
  }

  return { result: ValidationResult.Allow };
}

function isOutsideWorkspace(command) {
  const first = extractFirstCommand(command);
  const isWrite = WRITE_COMMANDS.has(first) || STATE_MODIFYING_COMMANDS.has(first);
  if (!isWrite) return false;

  for (const sysPath of SYSTEM_PATHS) {
    if (command.toLowerCase().includes(sysPath.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function validateMode(command, mode) {
  switch (mode) {
    case PermissionLevel.ReadOnly:
      return validateReadOnly(command, mode);
    case PermissionLevel.WorkspaceWrite:
      if (isOutsideWorkspace(command)) {
        return { result: ValidationResult.Warn, message: 'Command appears to target files outside the workspace — requires elevated permission' };
      }
      return { result: ValidationResult.Allow };
    case PermissionLevel.DangerFullAccess:
    case PermissionLevel.Allow:
      return { result: ValidationResult.Allow };
    default:
      return { result: ValidationResult.Allow };
  }
}

function validateSed(command, mode) {
  const first = extractFirstCommand(command);
  if (first !== 'sed') return { result: ValidationResult.Allow };
  if (mode === PermissionLevel.ReadOnly && command.includes(' -i')) {
    return { result: ValidationResult.Block, reason: 'sed -i (in-place editing) is not allowed in read-only mode' };
  }
  return { result: ValidationResult.Allow };
}

function validatePaths(command) {
  if (command.includes('../')) {
    return { result: ValidationResult.Warn, message: "Command contains directory traversal pattern '../' — verify the target path resolves within the workspace" };
  }
  if (command.includes('~/') || command.includes('$HOME') || command.includes('%USERPROFILE%')) {
    return { result: ValidationResult.Warn, message: 'Command references home directory — verify it stays within the workspace scope' };
  }
  return { result: ValidationResult.Allow };
}

function classifyCommand(command) {
  const first = extractFirstCommand(command);

  if (READ_ONLY_COMMANDS.has(first)) {
    if (first === 'sed' && command.includes(' -i')) return CommandIntent.Write;
    return CommandIntent.ReadOnly;
  }

  if (ALWAYS_DESTRUCTIVE.has(first) || first === 'rm') return CommandIntent.Destructive;
  if (WRITE_COMMANDS.has(first)) return CommandIntent.Write;
  if (NETWORK_COMMANDS.has(first)) return CommandIntent.Network;
  if (PROCESS_COMMANDS.has(first)) return CommandIntent.ProcessManagement;
  if (PACKAGE_COMMANDS.has(first)) return CommandIntent.PackageManagement;
  if (SYSTEM_ADMIN_COMMANDS.has(first)) return CommandIntent.SystemAdmin;

  if (first === 'git') {
    const parts = command.split(/\s+/);
    const subcommand = parts.slice(1).find(p => !p.startsWith('-'));
    if (subcommand && GIT_READ_ONLY_SUBCOMMANDS.has(subcommand)) return CommandIntent.ReadOnly;
    return CommandIntent.Write;
  }

  return CommandIntent.Unknown;
}

function isTargetingSystemPath(command) {
  for (const sysPath of SYSTEM_PATHS) {
    if (command.toLowerCase().includes(sysPath.toLowerCase())) {
      return true;
    }
  }
  const tokens = command.split(/\s+/);
  for (const token of tokens) {
    const cleaned = token.replace(/^['"`]+|['"`]+$/g, '');
    if (cleaned.startsWith('-')) continue;
    if (/^[a-zA-Z]:[/\\]/.test(cleaned)) {
      const sysRoots = ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)'];
      for (const root of sysRoots) {
        if (cleaned.toLowerCase().startsWith(root.toLowerCase())) return true;
      }
    }
    if (cleaned.startsWith('/') && !cleaned.startsWith('/home') && !cleaned.startsWith('/tmp') && !cleaned.startsWith('/workspace')) {
      if (!cleaned.startsWith('/usr/lib') || cleaned.startsWith('/usr/share')) {
        const systemRoots = ['/etc/', '/usr/', '/var/', '/boot/', '/sys/', '/proc/', '/dev/', '/sbin/', '/lib/'];
        for (const root of systemRoots) {
          if (cleaned.startsWith(root)) return true;
        }
      }
    }
  }
  return false;
}

function classifyBashPermission(command) {
  const first = extractFirstCommand(command);
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  const cwd = workspaceFolder?.uri.fsPath || process.cwd();

  const tokens = command.split(/\s+/);
  let hasOutsidePath = false;
  for (const token of tokens) {
    const cleaned = token.replace(/^['"`]+|['"`]+$/g, '');
    if (cleaned.startsWith('-')) continue;
    if (cleaned.includes('$') || cleaned.includes('%')) { hasOutsidePath = true; break; }
    if (cleaned.includes('../..') || (cleaned.startsWith('../') && !cleaned.startsWith('./'))) { hasOutsidePath = true; break; }
    if (cleaned.startsWith('~/')) { hasOutsidePath = true; break; }
  }

  if (isTargetingSystemPath(command)) {
    return PermissionLevel.DangerFullAccess;
  }

  if (ALWAYS_DESTRUCTIVE.has(first) || first === 'shred' || first === 'wipefs') {
    return PermissionLevel.DangerFullAccess;
  }

  if (SYSTEM_ADMIN_COMMANDS.has(first)) {
    return PermissionLevel.DangerFullAccess;
  }

  if (first === 'sudo' || first === 'runas') {
    return PermissionLevel.DangerFullAccess;
  }

  if (READ_ONLY_COMMANDS.has(first)) {
    return hasOutsidePath ? PermissionLevel.DangerFullAccess : PermissionLevel.WorkspaceWrite;
  }

  if (WRITE_COMMANDS.has(first)) {
    return hasOutsidePath ? PermissionLevel.DangerFullAccess : PermissionLevel.WorkspaceWrite;
  }

  if (first === 'git') {
    const parts = command.split(/\s+/);
    const subcommand = parts.slice(1).find(p => !p.startsWith('-'));
    if (subcommand && GIT_READ_ONLY_SUBCOMMANDS.has(subcommand)) return PermissionLevel.WorkspaceWrite;
    return PermissionLevel.WorkspaceWrite;
  }

  if (PACKAGE_COMMANDS.has(first) || first === 'npx' || first === 'npx.cmd') {
    return PermissionLevel.WorkspaceWrite;
  }

  if (first === 'node' || first === 'node.exe' || first === 'python' || first === 'python3' || first === 'deno' || first === 'tsx' || first === 'ts-node') {
    return PermissionLevel.WorkspaceWrite;
  }

  if (first === 'docker' || first === 'docker-compose') {
    return hasOutsidePath ? PermissionLevel.DangerFullAccess : PermissionLevel.WorkspaceWrite;
  }

  if (NETWORK_COMMANDS.has(first)) {
    if (first === 'curl' || first === 'wget') return PermissionLevel.WorkspaceWrite;
    return PermissionLevel.DangerFullAccess;
  }

  if (PROCESS_COMMANDS.has(first)) {
    if (first === 'ps' || first === 'tasklist') return PermissionLevel.WorkspaceWrite;
    if (command.includes('node') || command.includes('npm')) return PermissionLevel.WorkspaceWrite;
    return PermissionLevel.DangerFullAccess;
  }

  return PermissionLevel.WorkspaceWrite;
}

function validateCommand(command, mode) {
  const modeResult = validateMode(command, mode);
  if (modeResult.result !== ValidationResult.Allow) return modeResult;

  const sedResult = validateSed(command, mode);
  if (sedResult.result !== ValidationResult.Allow) return sedResult;

  const destructiveResult = checkDestructive(command);
  if (destructiveResult.result !== ValidationResult.Allow) return destructiveResult;

  return validatePaths(command);
}

function truncateOutput(s) {
  if (s.length <= MAX_OUTPUT_BYTES) return s;
  let end = MAX_OUTPUT_BYTES;
  while (end > 0 && !isCharBoundary(s, end)) end--;
  return s.slice(0, end) + '\n\n[output truncated — exceeded 16384 bytes]';
}

function isCharBoundary(s, i) {
  if (i <= 0 || i >= s.length) return true;
  const code = s.charCodeAt(i);
  return (code & 0xC0) !== 0x80;
}

let _activeProcess = null;
let _terminals = [];

function killProcessTree(child) {
  if (!child) return;
  if (process.platform === 'win32') {
    try {
      const { exec } = require('child_process');
      exec(`taskkill /F /T /PID ${child.pid}`, (err) => {
        if (err) {
          try { child.kill(); } catch (_) {}
        }
      });
    } catch (_) {
      try { child.kill(); } catch (_) {}
    }
  } else {
    try { child.kill(); } catch (_) {}
  }
}

function killActiveProcess() {
  if (_activeProcess) {
    killProcessTree(_activeProcess);
    _activeProcess = null;
  }
}

function isProcessActive() {
  return _activeProcess !== null && !_activeProcess.killed;
}

function disposeTerminals() {
  for (const t of _terminals) {
    try { t.dispose(); } catch (_) {}
  }
  _terminals = [];
}

/**
 * Resolve a potentially relative cwd to an absolute path using the workspace root.
 */
function resolveCwd(cwd) {
  if (!cwd) {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    return workspaceFolder?.uri.fsPath || process.cwd();
  }
  if (path.isAbsolute(cwd)) return cwd;
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  const workspaceRoot = workspaceFolder?.uri.fsPath || process.cwd();
  return path.resolve(workspaceRoot, cwd);
}

/**
 * Check if a command is long-running (dev server, watcher, etc.).
 * These should be shown in a VS Code terminal instead of captured via spawn.
 */
function isLongRunningCommand(command) {
  if (!command) return false;
  const cmdLower = command.toLowerCase().trim();
  
  // Check common long-running servers and background services
  if (cmdLower.includes('redis-server') || 
      cmdLower.includes('celery') || 
      cmdLower.includes('uvicorn') || 
      cmdLower.includes('gunicorn') || 
      cmdLower.includes('fastapi run') ||
      cmdLower.includes('fastapi dev') ||
      cmdLower.includes('flask run') ||
      cmdLower.includes('python -m uvicorn') ||
      cmdLower.includes('python3 -m uvicorn') ||
      cmdLower.includes('python -m celery') ||
      cmdLower.includes('python3 -m celery') ||
      cmdLower.includes('django-admin runserver') ||
      cmdLower.includes('manage.py runserver') ||
      cmdLower.includes('http.server') ||
      cmdLower.includes('http-server') ||
      cmdLower.includes('live-server') ||
      cmdLower.includes('browser-sync') ||
      cmdLower.includes('nodemon')) {
    return true;
  }

  // If it runs a known server filename in python or node, and contains server keywords
  const isServerFile = cmdLower.includes('main.py') || 
                       cmdLower.includes('app.py') || 
                       cmdLower.includes('server.py') || 
                       cmdLower.includes('server.js') || 
                       cmdLower.includes('app.js');
  const hasServerKeyword = cmdLower.includes('run') || 
                           cmdLower.includes('start') || 
                           cmdLower.includes('dev') || 
                           cmdLower.includes('serve') || 
                           cmdLower.includes('server') ||
                           cmdLower.includes('python') ||
                           cmdLower.includes('node');
  
  if (isServerFile && hasServerKeyword) {
    if (!cmdLower.includes('install') && !cmdLower.includes('build') && !cmdLower.includes('test') && !cmdLower.includes('lint')) {
      return true;
    }
  }

  const first = extractFirstCommand(command);
  
  // For package managers (npm, yarn, pnpm, bun)
  if (first === 'npm' || first === 'yarn' || first === 'pnpm' || first === 'bun') {
    const parts = command.split(/\s+/);
    let scriptName = '';
    
    // Find the script name (skip "run" and flags)
    for (let i = 1; i < parts.length; i++) {
      const part = parts[i].toLowerCase();
      if (part === 'run') continue;
      if (part.startsWith('-')) continue;
      scriptName = part;
      break;
    }
    
    // If we have a script name, check if it matches typical short/long running scripts
    if (scriptName) {
      const shortRunningScripts = ['build', 'test', 'lint', 'format', 'typecheck', 'compile', 'check'];
      if (shortRunningScripts.includes(scriptName)) {
        return false;
      }
      
      const longRunningScripts = ['dev', 'start', 'watch', 'serve', 'server', 'debug'];
      if (longRunningScripts.includes(scriptName)) {
        return true;
      }
    }
    
    // Fallback behavior if scriptName is empty or unrecognized
    const second = parts[1] || '';
    return second === 'run' || second === 'start' || second === 'dev';
  }
  
  // Direct long-running server/watcher commands
  if (['nodemon', 'webpack-dev-server', 'live-server', 'http-server',
       'browser-sync', 'json-server', 'ts-node-dev', 'tsx',
       'vite', 'serve', 'next', 'nuxt', 'parcel', 'fastapi', 'uvicorn', 'celery'].indexOf(first) >= 0) {
    // Exception: next build is not long-running
    const parts = command.split(/\s+/);
    if (first === 'next' && parts[1] === 'build') {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * Probe TCP listening ports using netstat.
 */
function getListeningPorts() {
  return new Promise((resolve) => {
    const { exec } = require('child_process');
    exec('netstat -an', { windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve(new Set());
        return;
      }
      const ports = new Set();
      const lines = stdout.split(/\r?\n/);
      for (const line of lines) {
        if (line.toUpperCase().includes('LISTEN')) {
          const match = line.match(/(?:[:.])(\d+)\s+\S+\s+LISTEN/i);
          if (match) {
            ports.add(parseInt(match[1], 10));
          } else {
            const match2 = line.match(/[:.](\d+)\s+/);
            if (match2) {
              ports.add(parseInt(match2[1], 10));
            }
          }
        }
      }
      resolve(ports);
    });
  });
}

/**
 * Run a long-running command in a VS Code terminal instead of capturing output.
 * Creates a new terminal, shows it, and sends the command.
 */
async function runInTerminal(command, options) {
  var cwd = undefined;
  if (options && options.cwd) {
    cwd = options.cwd;
  } else {
    var folder = vscode.workspace.workspaceFolders ? vscode.workspace.workspaceFolders[0] : undefined;
    if (folder) cwd = folder.uri.fsPath;
  }

  // Capture active ports before running the command
  const portsBefore = await getListeningPorts();

  var terminalName = 'Rudra: ' + command.slice(0, 40);
  var terminal = vscode.window.createTerminal({ name: terminalName, cwd: cwd });
  _terminals.push(terminal);
  const disposable = vscode.window.onDidCloseTerminal(function(closedTerminal) {
    if (closedTerminal === terminal) {
      const idx = _terminals.indexOf(terminal);
      if (idx >= 0) _terminals.splice(idx, 1);
      disposable.dispose();
    }
  });
  terminal.show();
  terminal.sendText(command);

  if (options && options.signal) {
    options.signal.addEventListener('abort', function() {
      try { terminal.dispose(); } catch (_) {}
    }, { once: true });
  }

  // Monitor for new ports for up to 5 seconds
  let newPorts = [];
  const startTime = Date.now();
  while (Date.now() - startTime < 5000) {
    const portsAfter = await getListeningPorts();
    newPorts = [...portsAfter].filter(p => !portsBefore.has(p));
    if (newPorts.length > 0) {
      break;
    }
    await new Promise(r => setTimeout(r, 1000));
  }

  let statusMsg = '';
  if (newPorts.length > 0) {
    statusMsg = `\n[VERIFIED] Server started and is listening on port(s): ${newPorts.join(', ')}`;
  } else {
    const commonPorts = [3000, 3001, 5000, 5173, 8000, 8001, 8080, 8082, 8501, 9000];
    const portsAfter = await getListeningPorts();
    const activeCommon = commonPorts.filter(p => portsAfter.has(p));
    if (activeCommon.length > 0) {
      statusMsg = `\n[INFO] No *new* ports detected, but common server port(s) are currently listening: ${activeCommon.join(', ')}. The server may be running on one of these, or the port was already occupied.`;
    } else {
      statusMsg = `\n[WARNING] No active port bindings detected for this server command after 5 seconds. The server might have failed to start or crashed. Please inspect the VS Code Terminal named "${terminalName}" to check for compilation or runtime errors.`;
    }
  }

  return {
    output: '[Running in VS Code terminal: ' + command + ']' + statusMsg,
    stdout: '',
    stderr: '',
    exitCode: 0,
    done: true,
    reason: 'terminal',
  };
}

/**
 * Run a command via child_process.spawn — no visible terminal needed.
 * Like claw-code (Rust CLI) which uses tokio::process::Command directly.
 */
async function runCommand(command, options = {}) {
  const isWin = process.platform === 'win32';
  const shell = isWin ? process.env.ComSpec || 'cmd.exe' : '/bin/sh';
  const shellFlag = isWin ? '/c' : '-c';
  return runInChildProcess(command, shell, [shellFlag], options);
}

/**
 * Run a PowerShell command via child_process.spawn.
 */
async function runPowerShell(command, options = {}) {
  const isWin = process.platform === 'win32';
  const shell = isWin
    ? resolvePowerShellPath()
    : 'pwsh';
  const shellFlags = isWin ? ['-NoProfile', '-Command'] : ['-NoProfile', '-Command'];
  return runInChildProcess(command, shell, shellFlags, options);
}

/**
 * Core implementation: spawn a child process, capture output, return result.
 * No user-visible terminal, no wrapper garbage, no temp files.
 *
 * For long-running servers (npm run dev, etc.) we return after `maxWait`
 * seconds with whatever output has been captured so far, keeping the
 * process running in the background.
 */
async function runInChildProcess(command, shell, shellFlags, options = {}) {
  if (!command || typeof command !== 'string') {
    return {
      output: `[Error: command must be a non-empty string]`,
      stdout: '', stderr: `[Error: command must be a non-empty string]`,
      exitCode: -1, done: true, reason: 'error',
    };
  }

  // Verify shell exists before attempting spawn
  if (shell && typeof shell === 'string') {
    try {
      if (!fs.existsSync(shell)) {
        return {
          output: `[Error: Shell '${shell}' not found. Please ensure PowerShell or cmd.exe is installed and accessible.]`,
          stdout: '',
          stderr: `[Error: Shell not found: ${shell}]`,
          exitCode: -1,
          done: true,
          reason: 'shell-not-found',
        };
      }
    } catch (_) {}
  }

  const { cwd, waitFor = 10, maxWait = 60, signal, permissionMode } = options;

  const effectiveMode = permissionMode || PermissionLevel.WorkspaceWrite;
  const validation = validateCommand(command, effectiveMode);
  if (validation.result === ValidationResult.Block) {
    return {
      output: `[Error: ${validation.reason}]`,
      stdout: '', stderr: `[Error: ${validation.reason}]`,
      exitCode: -1, done: true, reason: 'blocked', validation,
    };
  }

  const spawnCwd = resolveCwd(cwd);
  const waitMs = Math.min((maxWait || 600) * 1000, 600_000);
  const portsBefore = await getListeningPorts();
  const startTime = Date.now();
  let resolved = false;

  // Use proper Windows env with correct PATH
  const spawnEnv = process.platform === 'win32' ? buildWindowsEnv() : { ...process.env };

  return new Promise((resolve) => {
    const child = spawn(shell, [...shellFlags, command], {
      cwd: spawnCwd,
      env: spawnEnv,
      windowsHide: true,
    });

    _activeProcess = child;

    let stdout = '';
    let stderr = '';
    let checkInterval;

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    function finish(output, reason) {
      if (resolved) return;
      resolved = true;
      if (checkInterval) clearInterval(checkInterval);
      if (_activeProcess === child) _activeProcess = null;
      resolve(output);
    }

    checkInterval = setInterval(async () => {
      if (resolved) {
        clearInterval(checkInterval);
        return;
      }
      
      const outputText = (stdout + stderr).toLowerCase();
      const isServerLog = 
        outputText.includes('http://localhost:') ||
        outputText.includes('http://127.0.0.1:') ||
        outputText.includes('listening on') ||
        outputText.includes('server running') ||
        outputText.includes('server started') ||
        outputText.includes('started server') ||
        outputText.includes('running at') ||
        outputText.includes('local:') ||
        outputText.includes('network:') ||
        outputText.includes('ready in') ||
        outputText.includes('press ctrl+c to');

      if (isServerLog) {
        finish({
          output: truncateOutput(stdout || stderr) + '\n\n[VERIFIED] Server started successfully and is running in the background.',
          stdout: truncateOutput(stdout),
          stderr: truncateOutput(stderr),
          exitCode: 0,
          done: true,
          reason: 'background-server',
          validation,
          warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
        }, 'completed');
        return;
      }
      
      if (Date.now() - startTime > 1500) {
        const currentPorts = await getListeningPorts();
        const newPorts = [...currentPorts].filter(p => !portsBefore.has(p));
        if (newPorts.length > 0) {
          finish({
            output: truncateOutput(stdout || stderr) + `\n\n[VERIFIED] Server started and is listening on port(s): ${newPorts.join(', ')} (running in background).`,
            stdout: truncateOutput(stdout),
            stderr: truncateOutput(stderr),
            exitCode: 0,
            done: true,
            reason: 'background-server',
            validation,
            warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
          }, 'completed');
        }
      }
    }, 500);

    child.on('close', (code) => {
      finish({
        output: truncateOutput(stdout || stderr),
        stdout: truncateOutput(stdout),
        stderr: truncateOutput(stderr),
        exitCode: code,
        done: true,
        reason: 'completed',
        validation,
        warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
      }, 'completed');
    });

    child.on('error', (err) => {
      finish({
        output: truncateOutput(`[Error: ${err.message}]`),
        stdout: '',
        stderr: truncateOutput(err.message),
        exitCode: -1,
        done: true,
        reason: 'error',
        validation,
        warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
      }, 'error');
    });

    // Abort signal handling
    if (signal) {
      signal.addEventListener('abort', () => {
        killProcessTree(child);
        finish({
          output: truncateOutput(stdout || stderr) + '\n[Aborted]',
          stdout: truncateOutput(stdout),
          stderr: truncateOutput(stderr),
          exitCode: null,
          done: false,
          reason: 'aborted',
          validation,
          warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
        }, 'aborted');
      }, { once: true });
    }

    // Terminate command execution if it times out
    setTimeout(() => {
      if (!resolved) {
        killProcessTree(child);
        finish({
          output: truncateOutput(stdout || stderr) + '\n[Process timed out after ' + (maxWait || 600) + ' seconds and was terminated]',
          stdout: truncateOutput(stdout),
          stderr: truncateOutput(stderr),
          exitCode: -1,
          done: true,
          reason: 'timeout',
          validation,
          warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
        }, 'timeout');
      }
    }, waitMs);
  });
}

module.exports = {
  runCommand,
  runPowerShell,
  runInTerminal,
  isLongRunningCommand,
  killActiveProcess,
  isProcessActive,
  disposeTerminals,
  classifyCommand,
  classifyBashPermission,
  validateCommand,
  ValidationResult,
  CommandIntent,
  PermissionLevel,
};
