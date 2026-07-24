const vscode = require('vscode');
const { ClawChatViewProvider } = require('./webview/chat');
const { ClawProfileViewProvider } = require('./webview/profile');
const { Preset, fromString } = require('./agents/presets');
const { inferPresetFromPrompt } = require('./agents/infer');
const { runAgent, runChatOnly } = require('./runtime/conversation');
const { getSession, deleteSession, clearAllSessions } = require('./runtime/session');
const { getPermissionForPreset } = require('./runtime/permissions');
const { getFrontendUrl, getApiKey } = require('./backend/client');
const { setOcrContext } = require('./tools/ocr_helper');

let chatProvider = null;
let profileProvider = null;
let statusBarItem = null;

let EXTENSION_ID = 'rudraomniverse.rudranex-ai';

function getEditorScheme() {
  const appName = (vscode.env.appName || '').toLowerCase();
  if (appName.includes('insiders')) return 'vscode-insiders';
  if (appName.includes('cursor')) return 'cursor';
  if (appName.includes('windsurf')) return 'windsurf';
  if (appName.includes('vscodium')) return 'vscodium';
  if (appName.includes('codium')) return 'vscodium';
  if (appName.includes('antigravity')) return 'antigravity-ide';
  return 'vscode';
}

let _cachedUser = null;

class ClawUriHandler {
  async handleUri(uri) {
    if (uri.path === '/auth' && uri.query) {
      const params = new URLSearchParams(uri.query);
      const key = params.get('key');
      const error = params.get('error');
      if (key) {
        await vscode.workspace.getConfiguration('claw').update('apiKey', key, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage('Rudra Code: Account connected! Fetching details...');
        await fetchAndUpdateUser();
        return;
      }
      if (error) {
        vscode.window.showErrorMessage(`Rudra Code: Account connection failed: ${error}`);
        return;
      }
    }
    vscode.window.showErrorMessage('Rudra Code: Failed to connect account - no API key received.');
  }
}

function setCachedUser(user) {
  _cachedUser = user;
  updateConnectionStatus();
}

async function fetchAndUpdateUser() {
  try {
    const { checkApiKey } = require('./backend/client');
    const user = await checkApiKey();
    if (user) {
      setCachedUser(user);
      vscode.window.showInformationMessage('Rudra: Connected as ' + user.name);
      if (chatProvider) {
        chatProvider.postMessage({
          type: 'userInfo',
          name: user.name,
          plan: user.plan_name || '',
          tokens: user.tokens_remaining || 0,
        });
      }

    } else {
      console.log('[claw] fetchAndUpdateUser: checkApiKey returned null');
    }
  } catch (e) {
    console.log('[claw] fetchAndUpdateUser error:', e.message);
    vscode.window.showErrorMessage('Rudra: Profile fetch failed - ' + e.message);
  }
  updateConnectionStatus();
}

function updateConnectionStatus() {
  const key = getApiKey();
  if (statusBarItem) {
    if (key) {
      if (_cachedUser && _cachedUser.name) {
        statusBarItem.text = `$(link) Rudra: ${_cachedUser.name}`;
        statusBarItem.tooltip = `Connected as ${_cachedUser.name} (${_cachedUser.plan_name || 'No plan'})`;
      } else {
        const masked = key.length > 12 ? key.substring(0, 6) + '...' + key.slice(-4) : 'Connected';
        statusBarItem.text = `$(link) Rudra: ${masked}`;
        statusBarItem.tooltip = 'Rudra Code account connected. Click to manage.';
      }
      statusBarItem.backgroundColor = undefined;
    } else {
      _cachedUser = null;
      statusBarItem.text = '$(link-external) Rudra: Connect Account';
      statusBarItem.tooltip = 'Click to connect your Rudranex account';
      statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    }
  }
}

function activate(context) {
  if (context.extension && context.extension.id) {
    EXTENSION_ID = context.extension.id;
  }
  setOcrContext(context);
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = 'workbench.view.extension.claw-sidebar';
  context.subscriptions.push(statusBarItem);
  updateConnectionStatus();

  chatProvider = new ClawChatViewProvider(context);
  profileProvider = new ClawProfileViewProvider(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('claw.chatView', chatProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('claw.profileView', profileProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.window.registerUriHandler(new ClawUriHandler())
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.openChat', () => {
      vscode.commands.executeCommand('workbench.view.extension.claw-sidebar');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.connectAccount', async () => {
      const key = getApiKey();
      if (key) {
        const action = await vscode.window.showQuickPick(
          [
            { label: 'Reconnect', description: 'Reconnect with a different account' },
            { label: 'Disconnect', description: 'Remove the current API key' },
          ],
          { placeHolder: `Currently connected: ${key.substring(0, 6)}...${key.slice(-4)}` }
        );
        if (!action) return;
        if (action.label === 'Disconnect') {
          vscode.workspace.getConfiguration('claw').update('apiKey', '', vscode.ConfigurationTarget.Global);
          vscode.window.showInformationMessage('Rudra Code: Account disconnected.');
          updateConnectionStatus();
          return;
        }
      }
      const frontendUrl = getFrontendUrl();
      const editor = getEditorScheme();
      const loginUrl = `${frontendUrl}/auth/ide-login?extension_id=${EXTENSION_ID}&editor=${editor}`;
      vscode.env.openExternal(vscode.Uri.parse(loginUrl));
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.checkConnection', async () => {
      const key = getApiKey();
      if (!key) {
        vscode.window.showWarningMessage('Rudra Code: No account connected. Use "Rudra: Connect Account" to connect.');
        return;
      }
      try {
        const { checkApiKey } = require('./backend/client');
        const user = await checkApiKey();
        if (user) {
          _cachedUser = user;
          updateConnectionStatus();
          vscode.window.showInformationMessage(`Rudra Code: Connected as ${user.name} | Plan: ${user.plan_name || 'N/A'}`);
        } else {
          const action = await vscode.window.showErrorMessage(
            'Rudra Code: API key is invalid or expired. Reconnect?',
            'Reconnect'
          );
          if (action === 'Reconnect') {
            vscode.commands.executeCommand('claw.connectAccount');
          }
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Rudra Code: Connection check failed: ${err.message}`);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.fixCode', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('Open a file and select code first.');
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);
      if (!selectedText || !selectedText.trim()) {
        vscode.window.showWarningMessage('Select a block of code to fix.');
        return;
      }

      const instruction = await vscode.window.showInputBox({
        prompt: 'Fix instruction (e.g. "fix bugs", "refactor", "optimize")',
        placeHolder: 'Fix bugs and improve code quality',
      });

      if (!instruction) return;

      const language = editor.document.languageId;
      const fileName = editor.document.fileName.split(/[\/\\]/).pop();
      const sessionId = `fix_${Date.now()}`;

      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: 'Rudra: Fixing code...',
        cancellable: false,
      }, async () => {
        try {
          const userMessage = `Fix the following ${language} code in file ${fileName}:\n\`\`\`${language}\n${selectedText}\n\`\`\`\n\nInstruction: ${instruction}`;

          const result = await runAgent({
            sessionId,
            userMessage,
            preset: Preset.Implement,
            onToken: null,
            onToolCall: null,
          });

          const fixedCode = extractCodeFromResponse(result.response);
          if (fixedCode) {
            const currentEditor = vscode.window.activeTextEditor;
            if (currentEditor && currentEditor.document.uri.toString() === editor.document.uri.toString() && !currentEditor.document.isClosed) {
              await currentEditor.edit(eb => eb.replace(selection, fixedCode));
              vscode.window.showInformationMessage('Code fixed by Rudra!');
            } else {
              vscode.window.showWarningMessage('The original file was closed. The fix could not be applied automatically.');
            }
          } else {
            vscode.window.showInformationMessage('Rudra response received. Check the chat panel for details.');
            vscode.commands.executeCommand('workbench.view.extension.claw-sidebar');
          }
        } catch (err) {
          if (err.message && err.message.startsWith('NO_API_KEY:')) {
            const action = await vscode.window.showErrorMessage(
              'Rudra Code: Connect your Rudranex account first.',
              'Connect Account'
            );
            if (action === 'Connect Account') {
              vscode.commands.executeCommand('claw.connectAccount');
            }
          } else {
            vscode.window.showErrorMessage(`Rudra fix failed: ${err.message}`);
          }
        }
      });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.debugCode', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('Open a file and select code first.');
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);
      if (!selectedText || !selectedText.trim()) {
        vscode.window.showWarningMessage('Select code to debug.');
        return;
      }

      const language = editor.document.languageId;
      const fileName = editor.document.fileName.split(/[\/\\]/).pop();
      const sessionId = `debug_${Date.now()}`;

      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: 'Rudra: Debugging code...',
        cancellable: false,
      }, async () => {
        try {
          const userMessage = `Debug this ${language} code from file ${fileName}:\n\`\`\`${language}\n${selectedText}\n\`\`\`\n\nIdentify bugs, issues, and suggest fixes.`;

          const result = await runAgent({
            sessionId,
            userMessage,
            preset: Preset.Audit,
            onToken: null,
            onToolCall: null,
          });

          vscode.window.showInformationMessage('Debug analysis ready!');
          vscode.commands.executeCommand('workbench.view.extension.claw-sidebar');
        } catch (err) {
          if (err.message && err.message.startsWith('NO_API_KEY:')) {
            const action = await vscode.window.showErrorMessage(
              'Rudra Code: Connect your Rudranex account first.',
              'Connect Account'
            );
            if (action === 'Connect Account') {
              vscode.commands.executeCommand('claw.connectAccount');
            }
          } else {
            vscode.window.showErrorMessage(`Rudra debug failed: ${err.message}`);
          }
        }
      });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.showProfile', () => {
      vscode.commands.executeCommand('workbench.view.extension.claw-sidebar');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.sendProblemsToRudra', async (...args) => {
      if (args.length > 0 && args[0] && (args[0].uri || args[0].diagnostic)) {
        const item = args[0];
        let uri, diagnostic;
        if (typeof item.uri === 'string') {
          uri = vscode.Uri.parse(item.uri);
        } else if (item.uri instanceof vscode.Uri) {
          uri = item.uri;
        } else {
          uri = item.uri;
        }
        if (item.diagnostic) {
          diagnostic = item.diagnostic;
        } else if (uri) {
          const line = item.line != null ? item.line - 1 : 0;
          const allDiags = vscode.languages.getDiagnostics(uri);
          diagnostic = allDiags.length > 0 ? (allDiags.find(d => d.range.start.line === line) || allDiags[0]) : null;
        }
        if (!diagnostic) {
          vscode.window.showWarningMessage('Could not identify the problem.');
          return;
        }
        const filePath = vscode.workspace.asRelativePath(uri);
        const sev = diagnostic.severity === vscode.DiagnosticSeverity.Error ? '🔴 Error' :
                    diagnostic.severity === vscode.DiagnosticSeverity.Warning ? '🟡 Warning' :
                    diagnostic.severity === vscode.DiagnosticSeverity.Information ? '🔵 Info' : '⚪ Hint';
        const line = diagnostic.range.start.line + 1;
        const message = `## Problem in ${filePath}\n\n- **${sev}** (line ${line}): ${diagnostic.message}\n\nPlease analyze this problem and suggest a fix.`;
        if (chatProvider) {
          chatProvider.sendMessageToChat(message, 'audit');
        }
        return;
      }

      const diagnostics = vscode.languages.getDiagnostics();
      let totalErrors = 0, totalWarnings = 0, totalInfos = 0;
      const parts = [];

      for (const [uri, diags] of diagnostics) {
        if (!diags.length) continue;
        const filePath = vscode.workspace.asRelativePath(uri);
        for (const d of diags) {
          if (d.severity === vscode.DiagnosticSeverity.Error) totalErrors++;
          else if (d.severity === vscode.DiagnosticSeverity.Warning) totalWarnings++;
          else if (d.severity === vscode.DiagnosticSeverity.Information) totalInfos++;
        }
        parts.push(`## ${filePath}\n\n${diags.map(d => {
          const sev = d.severity === vscode.DiagnosticSeverity.Error ? '🔴 Error' :
                      d.severity === vscode.DiagnosticSeverity.Warning ? '🟡 Warning' :
                      d.severity === vscode.DiagnosticSeverity.Information ? '🔵 Info' : '⚪ Hint';
          const line = d.range.start.line + 1;
          return `- **${sev}** (line ${line}): ${d.message}`;
        }).join('\n')}`);
      }

      if (!parts.length) {
        vscode.window.showInformationMessage('No problems found in the workspace.');
        return;
      }

      const summary = `Found **${totalErrors}** error(s), **${totalWarnings}** warning(s), **${totalInfos}** info(s).`;
      const message = `# Workspace Problems\n\n${summary}\n\n---\n\n${parts.join('\n\n')}\n\n---\n\nPlease analyze these problems and suggest fixes.`;

      if (chatProvider) {
        chatProvider.sendMessageToChat(message, 'audit');
      }
    })
  );

  const diagLensProvider = new (class {
    constructor() {
      this._onDidChangeCodeLenses = new vscode.EventEmitter();
      this.onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;
    }
    provideCodeLenses(document) {
      try {
        if (!document || document.isClosed) return [];
        
        // Ensure document is actively open in the workspace
        const isOpen = vscode.workspace.textDocuments.some(doc => doc.uri.toString() === document.uri.toString());
        if (!isOpen) return [];

        const diagnostics = vscode.languages.getDiagnostics(document.uri);
        if (!diagnostics.length) return [];
        return diagnostics.map(d => {
          const range = new vscode.Range(d.range.start, d.range.start);
          return new vscode.CodeLens(range, {
            title: '$(error) Send to Rudra',
            command: 'claw.sendProblemsToRudra',
            arguments: [{ uri: document.uri.toString(), diagnostic: d }]
          });
        });
      } catch (e) {
        return [];
      }
    }
  })();
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, diagLensProvider),
    vscode.languages.onDidChangeDiagnostics(() => {
      try {
        const activeDoc = vscode.window.activeTextEditor?.document;
        if (activeDoc && !activeDoc.isClosed) {
          diagLensProvider._onDidChangeCodeLenses.fire();
        }
      } catch (e) {}
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claw.switchAgent', async () => {
      const selection = await vscode.window.showQuickPick(
        [
          { label: 'Auto', description: 'Infer agent from your prompt' },
          { label: 'Audit', description: 'Security & code review (read-only)' },
          { label: 'Explain', description: 'Code explanation & teaching' },
          { label: 'Implement', description: 'Code writing & editing' },
          { label: 'Browser', description: 'Browser testing & feature extraction' },
          { label: 'None', description: 'Default assistant (no bias)' },
        ],
        { placeHolder: 'Select agent mode' }
      );

      if (selection && chatProvider) {
        const preset = fromString(selection.label.toLowerCase());
        chatProvider.currentPreset = preset;
        vscode.window.showInformationMessage(`Rudra switched to: ${selection.label} mode`);
      }
    })
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('claw.apiKey')) {
        updateConnectionStatus();
        if (chatProvider) {
          chatProvider.postMessage({ type: 'connectionStatus', connected: !!getApiKey() });
        }
      }
    })
  );

  statusBarItem.show();

  if (getApiKey()) {
    fetchAndUpdateUser();
  }

  console.log('[claw] Extension activated');
}

function deactivate() {}

function extractCodeFromResponse(response) {
  if (!response) return null;
  const codeBlockRegex = /```(?:\w+)?\n([\s\S]*?)```/;
  const match = response.match(codeBlockRegex);
  return match ? match[1].trim() : null;
}

module.exports = { activate, deactivate, setCachedUser };
