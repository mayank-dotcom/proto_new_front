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
  // Prefer the env-var-driven path so it works on non-C: installs
  const systemRoot =
    process.env.SystemRoot ||
    process.env.WINDIR ||
    process.env.windir ||
    'C:\\Windows';
  const candidates = [
    path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    path.join(systemRoot, 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    // PowerShell 7+ (pwsh)
    'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    'C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe',
    // Absolute fallback
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch (_) {}
  }
  // Last resort — hope it is on PATH somehow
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
  'pip', 'pip3', 'npm', 'yarn', 'pnpm', 'bun', 'cargo', 'gem', 'go', 'rustup',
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
  'pip', 'pip3', 'npm', 'yarn', 'pnpm', 'bun', 'cargo', 'gem', 'go', 'rustup',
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
  const cwd = process.cwd();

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

function killActiveProcess() {
  if (_activeProcess) {
    try { _activeProcess.kill(); } catch (_) {}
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
  if (!cwd) return undefined;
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
  var first = extractFirstCommand(command);
  // npm run <script> (like npm run dev, npm run start)
  if (first === 'npm' || first === 'yarn' || first === 'pnpm' || first === 'bun') {
    var parts = command.split(/\s+/);
    var second = parts[1] || '';
    return second === 'run' || second === 'start' || second === 'dev';
  }
  // Direct long-running server/watcher commands
  if (['nodemon', 'webpack-dev-server', 'live-server', 'http-server',
       'browser-sync', 'json-server', 'ts-node-dev', 'tsx',
       'vite', 'serve', 'next', 'nuxt', 'parcel'].indexOf(first) >= 0) {
    return true;
  }
  return false;
}

/**
 * Run a long-running command in a VS Code terminal instead of capturing output.
 * Creates a new terminal, shows it, and sends the command.
 */
function runInTerminal(command, options) {
  var cwd = undefined;
  if (options && options.cwd) {
    cwd = options.cwd;
  } else {
    var folder = vscode.workspace.workspaceFolders ? vscode.workspace.workspaceFolders[0] : undefined;
    if (folder) cwd = folder.uri.fsPath;
  }
  var terminalName = 'Claw: ' + command.slice(0, 40);
  var terminal = vscode.window.createTerminal({ name: terminalName, cwd: cwd });
  _terminals.push(terminal);
  terminal.onDidClose(function() {
    var idx = _terminals.indexOf(terminal);
    if (idx >= 0) _terminals.splice(idx, 1);
  });
  terminal.show();
  terminal.sendText(command);

  if (options && options.signal) {
    options.signal.addEventListener('abort', function() {
      try { terminal.dispose(); } catch (_) {}
    }, { once: true });
  }

  return {
    output: '[Running in VS Code terminal: ' + command + ']',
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
  const maxMs = Math.min((maxWait || 60) * 1000, 300_000);
  let resolved = false;

  return new Promise((resolve) => {
    const child = spawn(shell, [...shellFlags, command], {
      cwd: spawnCwd,
      env: { ...process.env },
      windowsHide: true,
    });

    _activeProcess = child;

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    function finish(output, reason) {
      if (resolved) return;
      resolved = true;
      if (_activeProcess === child) _activeProcess = null;
      resolve(output);
    }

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
        try { child.kill(); } catch (_) {}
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

    // Return early for long-running processes — don't kill, keep running
    setTimeout(() => {
      if (!resolved) {
        finish({
          output: truncateOutput(stdout || stderr) + '\n[Process still running — output shown so far]',
          stdout: truncateOutput(stdout),
          stderr: truncateOutput(stderr),
          exitCode: null,
          done: false,
          reason: 'timeout',
          validation,
          warn: validation.result === ValidationResult.Warn ? validation.message : undefined,
        }, 'timeout');
      }
    }, maxMs);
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
