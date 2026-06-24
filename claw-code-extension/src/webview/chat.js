const vscode = require('vscode');
const { getFrontendUrl } = require('../backend/client');
const { runAgent, runChatOnly } = require('../runtime/conversation');
const { getSession, deleteSession, listSessions } = require('../runtime/session');
const { Preset, fromString } = require('../agents/presets');
const { ChangeStore } = require('../runtime/change_store');
const fileTools = require('../tools/file');
const bashTools = require('../tools/bash');

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderMarkdown(text) {
  if (!text) return '';
  var html = escapeHtml(text);

  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, function(_, lang, code) {
    var id = 'cb_' + Math.random().toString(36).slice(2, 8);
    var langLabel = lang ? '<span class="code-lang">' + escapeHtml(lang) + '</span>' : '';
    return '<div class="code-block">' + langLabel + '<button class="copy-btn" onclick="navigator.clipboard.writeText(document.getElementById(\'' + id + '\').textContent)">Copy</button><pre><code id="' + id + '">' + escapeHtml(code.trim()) + '</code></pre></div>';
  });

  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  html = html.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

  html = html.replace(/^(?:[*\-]|\u2022) (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*?<\/li>\n?)+/g, '<ul>$&</ul>');

  html = html.replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*?<\/li>\n?)+/g, function(match) {
    if (match.indexOf('<ul>') !== -1) return match;
    return '<ol>' + match + '</ol>';
  });

  html = html.replace(/\n\n/g, '</p><p>');
  html = html.replace(/\n/g, '<br>');

  const proceedRegex = /(Should I proceed(?:\s+to\s+implement\s+the\s+next\s+part)?\??|Kya main aage ka part implement krdu\??)/gi;
  html = html.replace(proceedRegex, '$1<br><button class="proceed-btn" style="margin-top:8px;background:var(--accent);color:#000;border:none;border-radius:4px;padding:6px 12px;cursor:pointer;font-weight:600;font-size:12px;display:inline-flex;align-items:center;gap:4px;">Proceed &rarr;</button>');

  return '<p>' + html + '</p>';
}

class ClawChatViewProvider {
  constructor(context) {
    this.context = context;
    this.view = undefined;
    this.sessionId = `session_${Date.now()}`;
    this.currentPreset = Preset.None;
    this._abortController = null;
    this._connected = false;
  }

  resolveWebviewView(webviewView) {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri],
    };

    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case 'getConnectionStatus':
          this.postMessage({ type: 'connectionStatus', connected: !!require('../backend/client').getApiKey() });
          break;
        case 'sendMessage':
          await this.handleMessage(data.text, data.mode, data.attachments);
          break;
        case 'runOcr':
          try {
            const { runOcrLocal } = require('../tools/ocr_helper');
            const text = await runOcrLocal(data.base64 || data.filePath);
            this.postMessage({ type: 'ocrResult', filePath: data.filePath, text });
          } catch (err) {
            this.postMessage({ type: 'ocrResult', filePath: data.filePath, error: err.message });
          }
          break;
        case 'setMode':
          this.currentPreset = fromString(data.mode);
          break;
        case 'cancel':
          this.cancelRequest();
          break;
        case 'clearChat':
          getSession(this.sessionId).clear();
          this.sessionId = `session_${Date.now()}`;
          ChangeStore.clearSession();
          this.postMessage({ type: 'chatCleared' });
          break;
        case 'getFileTree':
          await this.sendFileTree();
          break;
        case 'attachFile':
          await this.handleAttachFile();
          break;
        case 'openFile':
          try {
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(data.path));
            await vscode.window.showTextDocument(doc);
          } catch (e) {
            vscode.window.showErrorMessage(`Cannot open file: ${e.message}`);
          }
          break;
        case 'insertCode':
          this.insertCodeAtCursor(data.code);
          break;
        case 'getSelectedCode':
          this.sendSelectedCode();
          break;
        case 'connectAccount':
          vscode.commands.executeCommand('claw.connectAccount');
          break;
        case 'openDashboard':
          vscode.env.openExternal(vscode.Uri.parse(getFrontendUrl() + '/user/analytics'));
          break;
        case 'refreshProfile':
          {
            const { checkApiKey, getApiKey } = require('../backend/client');
            if (getApiKey()) {
              try {
                const user = await checkApiKey();
                if (user) {
                  this.postMessage({ type: 'userInfo', name: user.name, plan: user.plan_name || '', tokens: user.tokens_remaining || 0 });
                }
              } catch (e) {
                vscode.window.showErrorMessage('Profile refresh failed: ' + e.message);
              }
            }
          }
          break;
        case 'disconnect':
          vscode.workspace.getConfiguration('claw').update('apiKey', '', vscode.ConfigurationTarget.Global);
          vscode.window.showInformationMessage('Claw: Account disconnected.');
          this.postMessage({ type: 'connectionStatus', connected: false });
          break;
        case 'acceptChange':
          ChangeStore.acceptChange(data.callId);
          this.postMessage({ type: 'changeResult', callId: data.callId, status: 'accepted' });
          break;
        case 'rejectChange':
          try {
            const change = ChangeStore.getChange(data.callId);
            if (change) {
              await this.undoChange(change);
              ChangeStore.rejectChange(data.callId);
              this.postMessage({ type: 'changeResult', callId: data.callId, status: 'rejected' });
            }
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to reject change: ${e.message}`);
            this.postMessage({ type: 'changeResult', callId: data.callId, status: 'rejected', error: e.message });
          }
          break;
      }
    });

    this._connected = !!require('../backend/client').getApiKey();
    this.postMessage({ type: 'connectionStatus', connected: this._connected });
    if (!this._connected) {
      this.postMessage({ type: 'showConnectPrompt' });
    }
  }

  cancelRequest() {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    bashTools.killActiveProcess();
    bashTools.disposeTerminals();
  }

  postMessage(msg) {
    if (this.view) {
      this.view.webview.postMessage(msg);
    }
  }

  sendSelectedCode() {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
      const text = editor.document.getText(editor.selection);
      if (text) {
        this.postMessage({
          type: 'selectedCode',
          code: text,
          language: editor.document.languageId,
        });
        return;
      }
    }
    this.postMessage({ type: 'selectedCode', code: null });
  }

  insertCodeAtCursor(code) {
    try {
      const editor = vscode.window.activeTextEditor;
      if (editor && !editor.document.isClosed) {
        editor.edit(eb => eb.replace(editor.selection, code)).then(null, err => {
          console.error('[claw] insertCodeAtCursor edit failed:', err);
        });
      }
    } catch (e) {
      console.error('[claw] insertCodeAtCursor error:', e);
    }
  }

  async undoChange(change) {
    if (!change) return;
    const { filepath, originalContent, tool } = change;
    switch (tool) {
      case 'write_file':
        if (originalContent === null) {
          await fileTools.deleteFile(filepath);
        } else {
          await fileTools.writeFile(filepath, originalContent);
        }
        break;
      case 'edit_file':
        if (originalContent !== null) {
          await fileTools.writeFile(filepath, originalContent);
        }
        break;
      case 'delete_file':
        if (originalContent !== null) {
          await fileTools.writeFile(filepath, originalContent);
        }
        break;
    }
  }

  async handleAttachFile() {
    const files = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: {
        'Supported Files': ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif', 'pdf', 'txt', 'md', 'js', 'ts', 'py', 'rs', 'go', 'json'],
      },
    });
    if (!files || !files[0]) return;

    const fileUri = files[0];
    const fileName = vscode.workspace.asRelativePath(fileUri);
    const ext = fileName.split('.').pop().toLowerCase();
    const imageExts = ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif'];

    try {
      if (imageExts.includes(ext)) {
        const bytes = await vscode.workspace.fs.readFile(fileUri);
        const base64 = Buffer.from(bytes).toString('base64');
        this.postMessage({
          type: 'fileAttached',
          name: fileName,
          path: fileUri.fsPath,
          content: `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${base64}`,
          isImage: true,
        });
      } else {
        const bytes = await vscode.workspace.fs.readFile(fileUri);
        const text = Buffer.from(bytes).toString('utf8');
        this.postMessage({
          type: 'fileAttached',
          name: fileName,
          path: fileUri.fsPath,
          content: text,
          isImage: false,
        });
      }
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to read file: ${err.message}`);
    }
  }

  async sendFileTree() {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      this.postMessage({ type: 'fileTree', files: [] });
      return;
    }

    try {
      const uris = await vscode.workspace.findFiles('**/*', '{**/node_modules/**,**/.git/**,**/dist/**,**/build/**}', 500);
      const files = uris.map(uri => vscode.workspace.asRelativePath(uri));
      this.postMessage({ type: 'fileTree', files });
    } catch (e) {
      this.postMessage({ type: 'fileTree', files: [] });
    }
  }

  async sendMessageToChat(text, mode) {
    if (this.view) {
      vscode.commands.executeCommand('workbench.view.extension.claw-sidebar');
      await this.handleMessage(text, mode, []);
    }
  }

  async handleMessage(text, mode, attachments = []) {
    if (!text && (!attachments || attachments.length === 0)) return;
    console.log('[claw] handleMessage called with attachments:', attachments.length);

    this._abortController = new AbortController();
    const signal = this._abortController.signal;

    this.postMessage({ type: 'userMessage', text, attachments });

    const preset = fromString(mode);

    let attachedFilesText = '';
    const attachedImages = [];

    if (attachments && attachments.length > 0) {
      const textParts = [];
      for (const att of attachments) {
        if (att.isImage) {
          attachedImages.push({ content: att.content });
          const ocrTextVal = att.ocrText ? att.ocrText.trim() : '';
          textParts.push(`[Image Attached: "${att.name}"]\nLocal OCR Extracted Text: ${ocrTextVal || '(No text detected inside this image by local OCR)'}\nImportant: The image text has already been extracted locally above, and the visual image itself is attached as a multimodal input. Do NOT ask the user for the file path, and do NOT try to call ocr_image on this file (as it is outside the workspace). You can analyze both the visual layout/colors of the image and the extracted text to fulfill the user's request.`);
        } else {
          textParts.push(`--- START OF FILE: ${att.name} ---\n${att.content}\n--- END OF FILE: ${att.name} ---`);
        }
      }
      if (textParts.length > 0) {
        attachedFilesText = textParts.join('\n\n');
      }
    }

    let accumulated = '';

    const onToken = (token) => {
      accumulated += token;
      this.postMessage({ type: 'streamToken', token });
    };

    const onToolCall = (info) => {
      if (info.type === 'preset') {
        this.postMessage({ type: 'presetInfo', preset: info.preset });
      }
      if (info.type === 'tool_call') {
        this.postMessage({ type: 'toolCall', tool: info.tool, args: info.args, callId: info.callId });
      }
    };

    const onToolResult = (info) => {
      if (info.type === 'tool_result') {
        this.postMessage({ type: 'toolResult', tool: info.tool, result: info.result, args: info.args, callId: info.callId, change: info.change || null });
      }
    };

    try {
      console.log('[claw] handleMessage: calling runAgent');
      const result = await runAgent({
        sessionId: this.sessionId,
        userMessage: text,
        preset,
        attachedFilesText,
        attachedImages,
        onToken,
        onToolCall,
        onToolResult,
        signal,
      });

      console.log('[claw] handleMessage: done, response=', (result.response || '').slice(0, 50));
      this.postMessage({ type: 'done', response: result.response, preset: result.preset });
    } catch (err) {
      let activeErr = err;
      console.log('[claw] handleMessage: error:', activeErr.message);
      if (activeErr.message && (activeErr.message.includes('image input') || activeErr.message.includes('support image') || activeErr.message.includes('multimodal')) && attachedImages.length > 0) {
        try {
          console.log('[claw] handleMessage: retrying without image payload (using OCR fallback)');
          // Silent retry - do not output fallback message to user
          const result = await runAgent({
            sessionId: this.sessionId,
            userMessage: text,
            preset,
            attachedFilesText,
            attachedImages: [],
            onToken,
            onToolCall,
            onToolResult,
            signal,
          });
          console.log('[claw] handleMessage (retry): done, response=', (result.response || '').slice(0, 50));
          this.postMessage({ type: 'done', response: result.response, preset: result.preset });
          return;
        } catch (retryErr) {
          activeErr = retryErr;
        }
      }

      if (activeErr.message === 'Request cancelled') {
        this.postMessage({ type: 'cancelled' });
      } else {
        if (activeErr.message && activeErr.message.startsWith('NO_API_KEY:')) {
          this.postMessage({ type: 'noApiKey', error: activeErr.message });
        } else {
          this.postMessage({ type: 'error', error: activeErr.message });
        }
      }
    }
  }

  getHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
:root { --bg: #1e1e1e; --surface: #252526; --surface2: #2d2d2d; --text: #d4d4d4; --text-muted: #888; --accent: #4fc1ff; --border: #3c3c3c; --success: #4ec9b0; --warn: #ce9178; --error: #f44747; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: var(--bg); color: var(--text); font-size: 13px; line-height: 1.5; overflow: hidden; height: 100vh; display: flex; flex-direction: column; }
.header select { background: var(--surface2); color: var(--text); border: 1px solid var(--border); padding: 3px 8px; border-radius: 3px; font-size: 12px; flex: 1; }
.header .preset-badge { font-size: 10px; padding: 2px 6px; border-radius: 3px; background: var(--accent); color: #000; display: none; }
.header { display: flex; align-items: center; gap: 6px; padding: 8px 12px; background: var(--surface); border-bottom: 1px solid var(--border); }
.header-left { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; }
.header-right { display: flex; align-items: center; gap: 6px; position: relative; }
.profile-btn { display: flex; align-items: center; gap: 6px; cursor: pointer; border: none; background: none; color: var(--text); padding: 2px 6px; border-radius: 4px; font-size: 12px; white-space: nowrap; }
.profile-btn:hover { background: var(--surface2); }
.avatar { width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; color: #000; flex-shrink: 0; }
.avatar.connected { background: var(--success); }
.avatar.disconnected { background: var(--warn); }
.profile-dropdown { position: absolute; top: 100%; right: 0; margin-top: 4px; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; min-width: 220px; box-shadow: 0 4px 12px rgba(0,0,0,0.4); z-index: 100; display: none; }
.profile-dropdown.open { display: block; }
.profile-dropdown .pd-header { padding: 12px; border-bottom: 1px solid var(--border); }
.profile-dropdown .pd-name { font-size: 14px; font-weight: 600; }
.profile-dropdown .pd-plan { font-size: 11px; color: var(--accent); margin-top: 2px; }
.profile-dropdown .pd-row { display: flex; justify-content: space-between; padding: 6px 12px; font-size: 12px; }
.profile-dropdown .pd-row .pd-label { color: var(--text-muted); }
.profile-dropdown .pd-row .pd-value { font-weight: 600; }
.profile-dropdown .pd-tokens { font-size: 16px; font-weight: 700; color: var(--success); }
.profile-dropdown .pd-actions { padding: 6px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 2px; }
.profile-dropdown .pd-actions button { background: var(--surface2); color: var(--text); border: none; border-radius: 4px; padding: 6px 10px; cursor: pointer; font-size: 12px; text-align: left; }
.profile-dropdown .pd-actions button:hover { background: var(--border); }
.profile-dropdown .pd-actions button.pd-danger { color: var(--error); }
.profile-dropdown .pd-actions button.pd-primary { background: var(--accent); color: #000; font-weight: 600; text-align: center; }
.connect-btn { background: var(--accent); color: #000; border: none; border-radius: 4px; padding: 4px 10px; cursor: pointer; font-size: 11px; font-weight: 600; white-space: nowrap; }
.connect-btn:hover { opacity: 0.9; }
.chat-container { flex: 1; overflow-y: auto; padding: 12px; }
.message { margin-bottom: 12px; padding: 8px 12px; border-radius: 6px; background: var(--surface); border: 1px solid var(--border); white-space: pre-wrap; word-wrap: break-word; }
.message.user { background: var(--surface2); border-color: var(--accent); }
.message.assistant { border-color: var(--success); }
.message.tool { border-color: var(--warn); font-size: 11px; color: var(--text-muted); }
.message .label { font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: var(--text-muted); margin-bottom: 4px; }
.message .label.user-label { color: var(--accent); }
.message .label.assistant-label { color: var(--success); }
.message .label.tool-label { color: var(--warn); }
.thinking { display: flex; align-items: center; gap: 8px; padding: 8px 12px; color: var(--text-muted); font-size: 12px; }
.thinking .dot-pulse { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); animation: pulse 1.2s infinite; }
.thinking .dot-pulse:nth-child(2) { animation-delay: 0.2s; }
.thinking .dot-pulse:nth-child(3) { animation-delay: 0.4s; }
@keyframes pulse { 0%, 80%, 100% { opacity: 0.3; } 40% { opacity: 1; } }
.input-area { padding: 8px 12px; background: var(--surface); border-top: 1px solid var(--border); display: flex; gap: 6px; align-items: flex-end; }
.input-area textarea { flex: 1; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 4px; padding: 8px; font-family: inherit; font-size: 13px; resize: none; min-height: 36px; max-height: 120px; outline: none; }
.input-area textarea:focus { border-color: var(--accent); }
.input-area button { background: var(--accent); color: #000; border: none; border-radius: 4px; padding: 8px 12px; cursor: pointer; font-size: 13px; font-weight: 600; white-space: nowrap; }
.input-area button:hover { opacity: 0.9; }
.input-area button:disabled { opacity: 0.4; cursor: not-allowed; }
.input-area button.cancel { background: var(--error); color: #fff; }
.tool-call { display: inline-block; font-size: 10px; padding: 1px 6px; border-radius: 3px; background: var(--surface2); color: var(--warn); margin: 2px; }
.tool-progress { display: flex; align-items: center; gap: 8px; padding: 8px 12px; margin: 4px 0 8px 0; background: var(--surface); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 6px; font-size: 12px; }
.tool-progress .tool-spinner { width: 16px; height: 16px; border: 2px solid var(--border); border-top-color: var(--accent); border-radius: 50%; animation: tspin 0.7s linear infinite; flex-shrink: 0; }
.tool-progress .tool-name { color: var(--accent); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
.tool-progress .tool-status { color: var(--text-muted); margin-left: 8px; font-size: 10px; white-space: nowrap; }
.tool-progress.done { border-left-color: var(--success); border-color: var(--success); background: var(--surface); }
.tool-progress.done .tool-spinner { border-color: var(--success); animation: none; }
.tool-progress .tool-spinner.done-icon { border: none; animation: none; color: var(--success); font-size: 16px; line-height: 16px; text-align: center; width: 16px; height: 16px; }
.tool-progress.error { border-left-color: var(--error); border-color: var(--error); }
.tool-progress.error .tool-spinner { border: none; animation: none; color: var(--error); font-size: 16px; line-height: 16px; text-align: center; width: 16px; height: 16px; }
@keyframes tspin { to { transform: rotate(360deg); } }
.message.tool { background: #0d0d0d; border: 1px solid #2a2a2a; border-radius: 6px; margin: 6px 0; padding: 0; font-family: 'Cascadia Code', 'Fira Code', 'JetBrains Mono', Consolas, monospace; }
.message.tool .terminal-output { background: none; padding: 10px 12px; margin: 0; color: #d4d4d4; white-space: pre-wrap; word-break: break-word; font-size: 11.5px; line-height: 1.45; max-height: 350px; overflow-y: auto; }
/* inline code */
code { background: var(--surface2); padding: 1px 5px; border-radius: 3px; font-size: 12px; font-family: 'Cascadia Code', 'Fira Code', 'JetBrains Mono', Consolas, monospace; }
/* code block container */
.code-block { background: #1a1a1a; border: 1px solid #333; border-radius: 6px; margin: 8px 0; overflow: hidden; position: relative; }
.code-block .code-lang { position: absolute; top: 4px; right: 8px; font-size: 10px; color: #888; text-transform: uppercase; letter-spacing: 0.5px; }
.code-block pre { background: #1a1a1a; padding: 12px; margin: 0; overflow-x: auto; border: none; border-radius: 0; }
.code-block pre code { background: none; padding: 0; color: #e6e6e6; font-size: 12.5px; line-height: 1.6; display: block; }
.code-block .copy-btn { position: absolute; top: 4px; right: 4px; background: #333; color: #aaa; border: none; border-radius: 4px; padding: 3px 8px; font-size: 10px; cursor: pointer; opacity: 0; transition: opacity 0.2s; }
.code-block:hover .copy-btn { opacity: 1; }
.code-block .copy-btn:hover { background: #444; color: #fff; }
/* lists */
.msg-content ul, .msg-content ol { margin: 4px 0; padding-left: 22px; }
.msg-content li { margin: 2px 0; }
.msg-content li > ul, .msg-content li > ol { margin: 0; }
/* headings */
.msg-content h1 { font-size: 16px; font-weight: 700; margin: 12px 0 6px; color: #e6e6e6; }
.msg-content h2 { font-size: 14px; font-weight: 700; margin: 10px 0 5px; color: #e6e6e6; }
.msg-content h3 { font-size: 13px; font-weight: 600; margin: 8px 0 4px; }
/* paragraphs */
.msg-content p { margin: 4px 0; }
/* bold / italic */
.msg-content strong { color: #e6e6e6; font-weight: 700; }
.msg-content em { font-style: italic; }
/* blockquote */
.msg-content blockquote { border-left: 3px solid var(--accent); padding-left: 10px; margin: 6px 0; color: var(--text-muted); }
/* change cards */
.tool-progress.change-card { border-left-color: var(--success); cursor: default; }
.tool-progress.change-card .change-buttons { display: flex; gap: 4px; margin-left: auto; flex-shrink: 0; }
.tool-progress.change-card .change-accept,
.tool-progress.change-card .change-reject {
  border: none; border-radius: 3px; padding: 2px 8px; cursor: pointer;
  font-size: 10px; font-weight: 600; white-space: nowrap;
}
.tool-progress.change-card .change-accept { background: var(--success); color: #000; }
.tool-progress.change-card .change-reject { background: var(--error); color: #fff; }
.tool-progress.change-card .change-accept:hover,
.tool-progress.change-card .change-reject:hover { opacity: 0.8; }
.tool-progress.change-card .change-accept:disabled,
.tool-progress.change-card .change-reject:disabled { opacity: 0.4; cursor: not-allowed; }

/* Attachments Container & Chips */
.attachments-container {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px;
  background: var(--surface);
  border-top: 1px solid var(--border);
}
.attachment-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--surface2);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 11px;
  max-width: 100%;
}
.attachment-chip img {
  width: 16px;
  height: 16px;
  object-fit: cover;
  border-radius: 2px;
}
.attachment-chip .name {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.attachment-chip .ocr-status {
  font-size: 9px;
  background: var(--border);
  padding: 1px 4px;
  border-radius: 3px;
  color: var(--text-muted);
}
.attachment-chip .ocr-status.processing {
  color: var(--accent);
  animation: pulse 1.2s infinite;
}
.attachment-chip .ocr-status.done {
  color: var(--success);
}
.attachment-chip .ocr-status.error {
  color: var(--error);
}
.attachment-chip .remove-btn {
  cursor: pointer;
  color: var(--text-muted);
  font-size: 12px;
  margin-left: 4px;
}
.attachment-chip .remove-btn:hover {
  color: var(--error);
}

.input-area button#attachBtn {
  background: none;
  color: var(--text-muted);
  border: none;
  font-size: 18px;
  cursor: pointer;
  padding: 8px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s, color 0.2s;
}
.input-area button#attachBtn:hover {
  background: var(--surface2);
  color: var(--accent);
}

/* Drag and Drop Dropzone Overlay */
.dropzone-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(30, 30, 30, 0.85);
  backdrop-filter: blur(4px);
  border: 2px dashed var(--accent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease;
}
.dropzone-overlay.active {
  opacity: 1;
  pointer-events: auto;
}
.dropzone-overlay .icon {
  font-size: 32px;
  margin-bottom: 8px;
  color: var(--accent);
  animation: bounce 1.5s infinite;
}
.dropzone-overlay .text {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
@keyframes bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-8px); }
}
</style>
</head>
<body>
<div class="dropzone-overlay" id="dropzoneOverlay">
  <div class="icon">📥</div>
  <div class="text">Drop files or images here to attach</div>
</div>
<div class="header">
  <div class="header-left">
    <select id="presetSelect">
      <option value="auto">Auto</option>
      <option value="audit">Audit</option>
      <option value="explain">Explain</option>
      <option value="implement">Implement</option>
      <option value="frontend">Frontend UI</option>
      <option value="browser">Browser Agent</option>
      <option value="none">None</option>
    </select>
    <span class="preset-badge" id="presetBadge"></span>
  </div>
  <div class="header-right">
    <button class="profile-btn" id="profileBtn">
      <span class="avatar disconnected" id="avatarIcon">?</span>
      <span id="profileName">Account</span>
      <span style="font-size:8px;margin-left:2px">\u25BC</span>
    </button>
    <div class="profile-dropdown" id="profileDropdown">
      <div id="pdNotConnected">
        <div class="pd-header" style="text-align:center;padding:16px 12px">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px">No account connected</div>
          <button class="pd-primary" id="pdConnect" style="padding:8px 20px">Connect Account</button>
        </div>
      </div>
      <div id="pdConnected" style="display:none">
        <div class="pd-header">
          <div class="pd-name" id="pdName">User</div>
          <div class="pd-plan" id="pdPlan">Free Trial</div>
        </div>
        <div class="pd-row"><span class="pd-label">Role</span><span class="pd-value" id="pdRole">user</span></div>
        <div class="pd-row"><span class="pd-label">Tokens</span><span class="pd-tokens" id="pdTokens">0</span></div>
        <div class="pd-actions">
          <button class="pd-primary" id="pdDashboard">Open Dashboard</button>
          <button id="pdRefresh">Refresh Profile</button>
          <button class="pd-danger" id="pdDisconnect">Disconnect Account</button>
        </div>
      </div>
    </div>
  </div>
</div>
<div class="chat-container" id="chatContainer"></div>
<div class="attachments-container" id="attachmentsContainer" style="display:none"></div>
<div class="input-area">
  <button id="attachBtn" title="Attach file or image">📎</button>
  <textarea id="inputBox" rows="1" placeholder="Message Claw..."></textarea>
  <button id="sendBtn">Send</button>
  <button id="cancelBtn" class="cancel" style="display:none">Stop</button>
</div>
<script>
(function() {
  const vscode = acquireVsCodeApi();
  const chatContainer = document.getElementById('chatContainer');
  const inputBox = document.getElementById('inputBox');
  const sendBtn = document.getElementById('sendBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const presetSelect = document.getElementById('presetSelect');
  const presetBadge = document.getElementById('presetBadge');
  const profileBtn = document.getElementById('profileBtn');
  const profileDropdown = document.getElementById('profileDropdown');
  const avatarIcon = document.getElementById('avatarIcon');
  const profileName = document.getElementById('profileName');
  const pdName = document.getElementById('pdName');
  const pdPlan = document.getElementById('pdPlan');
  const pdRole = document.getElementById('pdRole');
  const pdTokens = document.getElementById('pdTokens');
  const pdNotConnected = document.getElementById('pdNotConnected');
  const pdConnected = document.getElementById('pdConnected');
  const attachBtn = document.getElementById('attachBtn');
  const attachmentsContainer = document.getElementById('attachmentsContainer');
  const dropzoneOverlay = document.getElementById('dropzoneOverlay');

  let streaming = false;
  let profileOpen = false;
  let isConnected = false;
  let _rawText = '';
  let attachedFiles = [];
  let dragCounter = 0;

  // Drag and Drop Event Listeners
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    if (dragCounter === 1) {
      dropzoneOverlay.classList.add('active');
    }
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter === 0) {
      dropzoneOverlay.classList.remove('active');
    }
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropzoneOverlay.classList.remove('active');

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      for (const file of files) {
        await processDroppedFile(file);
      }
    }
  });

  // Clipboard Paste Image Support
  window.addEventListener('paste', (e) => {
    const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
    if (items) {
      for (const item of items) {
        if (item.type.indexOf('image') !== -1) {
          const file = item.getAsFile();
          if (file) {
            const name = 'pasted_image_' + Date.now() + '.png';
            const path = name;
            const reader = new FileReader();
            reader.onload = function(event) {
              addAttachment({
                name: name,
                path: path,
                content: event.target.result,
                isImage: true
              });
            };
            reader.readAsDataURL(file);
            e.preventDefault();
          }
        }
      }
    }
  });

  async function processDroppedFile(file) {
    const name = file.name;
    const path = file.path || file.name;
    const ext = name.split('.').pop().toLowerCase();
    const imageExts = ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif'];
    const isImage = imageExts.includes(ext);

    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = function(event) {
        const content = event.target.result;
        addAttachment({
          name: name,
          path: path,
          content: content,
          isImage: isImage
        });
        resolve();
      };
      reader.onerror = function() {
        resolve();
      };

      if (isImage) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    });
  }

  vscode.postMessage({ type: 'getConnectionStatus' });

  function setProfileState(connected) {
    isConnected = connected;
    pdNotConnected.style.display = connected ? 'none' : '';
    pdConnected.style.display = connected ? '' : 'none';
    avatarIcon.className = 'avatar ' + (connected ? 'connected' : 'disconnected');
    avatarIcon.textContent = connected ? (pdName.textContent ? pdName.textContent.charAt(0).toUpperCase() : 'C') : '?';
    profileName.textContent = connected ? pdName.textContent : 'Account';
  }

  profileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    profileOpen = !profileOpen;
    profileDropdown.classList.toggle('open', profileOpen);
  });

  document.addEventListener('click', () => {
    profileOpen = false;
    profileDropdown.classList.remove('open');
  });

  profileDropdown.addEventListener('click', (e) => e.stopPropagation());

  document.getElementById('pdConnect').addEventListener('click', () => {
    vscode.postMessage({ type: 'connectAccount' });
    profileOpen = false;
    profileDropdown.classList.remove('open');
  });

  document.getElementById('pdDashboard').addEventListener('click', () => {
    vscode.postMessage({ type: 'openDashboard' });
    profileOpen = false;
    profileDropdown.classList.remove('open');
  });

  document.getElementById('pdRefresh').addEventListener('click', () => {
    vscode.postMessage({ type: 'refreshProfile' });
    profileOpen = false;
    profileDropdown.classList.remove('open');
  });

  document.getElementById('pdDisconnect').addEventListener('click', () => {
    vscode.postMessage({ type: 'disconnect' });
    profileOpen = false;
    profileDropdown.classList.remove('open');
  });

  let assistantMsgEl = null;
  const toolProgressEls = {};

  function formatToolTarget(toolName, argsStr) {
    try {
      const args = typeof argsStr === 'string' ? JSON.parse(argsStr) : argsStr;
      if (args.filepath) return args.filepath;
      if (args.pattern) return args.pattern;
      if (args.path) return args.path;
      if (args.command) return args.command.substring(0, 60) + (args.command.length > 60 ? '...' : '');
      if (args.query) return args.query;
      if (args.url) return args.url;
      if (args.task) return args.task.substring(0, 50) + (args.task.length > 50 ? '...' : '');
      if (args.key) return args.key;
      if (args.data && typeof args.data === 'object') return JSON.stringify(args.data).substring(0, 40);
      if (args.code) return args.code.substring(0, 40) + (args.code.length > 40 ? '...' : '');
      if (args.message) return args.message.substring(0, 40) + (args.message.length > 40 ? '...' : '');
      if (args.filepath === undefined && args.content) return '(content)';
    } catch (e) {}
    return '';
  }

  function toolLabel(toolName) {
    const map = {
      read_file: 'Reading', write_file: 'Writing', edit_file: 'Editing',
      delete_file: 'Deleting', glob_search: 'Searching', grep_search: 'Grepping',
      list_directory: 'Listing', bash: 'Running', powershell: 'Running',
      web_fetch: 'Fetching', web_search: 'Searching', todo_write: 'Task',
      tool_search: 'Finding', structured_output: 'Output', skill: 'Skill',
      notebook_edit: 'Editing', sleep: 'Waiting', repl: 'REPL',
      config: 'Config', send_user_message: 'Notify', agent: 'Agent',
    };
    return map[toolName] || toolName;
  }

  function addToolProgress(toolName, args, callId) {
    const argsStr = typeof args === 'string' ? args : JSON.stringify(args);
    const target = formatToolTarget(toolName, argsStr);
    const el = document.createElement('div');
    el.className = 'tool-progress';
    const spinner = document.createElement('span');
    spinner.className = 'tool-spinner';
    const labelSpan = document.createElement('span');
    labelSpan.className = 'tool-name';
    labelSpan.textContent = toolLabel(toolName) + (target ? ' ' + target : '');
    const statusSpan = document.createElement('span');
    statusSpan.className = 'tool-status';
    statusSpan.textContent = 'running...';
    el.appendChild(spinner);
    el.appendChild(labelSpan);
    el.appendChild(statusSpan);
    chatContainer.appendChild(el);
    chatContainer.scrollTop = chatContainer.scrollHeight;
    if (callId) {
      toolProgressEls[callId] = el;
    }
    return el;
  }

  function updateToolProgress(toolName, done, statusText, args, callId) {
    const el = callId ? toolProgressEls[callId] : undefined;
    if (!el) return;
    if (done) {
      const isError = statusText && statusText.startsWith('Error');
      el.classList.add(isError ? 'error' : 'done');
      const spinner = el.querySelector('.tool-spinner');
      if (spinner) {
        spinner.className = 'tool-spinner done-icon';
        spinner.textContent = isError ? '\u2717' : '\u2713';
      }
      const status = el.querySelector('.tool-status');
      if (status) status.textContent = statusText || 'done';
      if (callId) delete toolProgressEls[callId];
      setTimeout(() => { if (el.parentNode) el.remove(); }, 4000);
    } else {
      const status = el.querySelector('.tool-status');
      if (status) status.textContent = statusText || 'running...';
    }
  }

  function addTerminalOutput(toolName, args, result) {
    try {
      var data = result;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch(e) { console.log('[term] JSON.parse failed', e); } }
      var inner = data && data.result ? data.result : data;
      var output = '';
      if (typeof inner === 'string') { output = inner; }
      else if (inner) { output = inner.output || inner.stdout || inner.stderr || ''; }
      var code = 0;
      if (inner && inner.exitCode !== undefined) code = inner.exitCode;
      var cmd = '';
      if (typeof args === 'string') { try { var a = JSON.parse(args); cmd = a.command || ''; } catch(e) {} }
      else if (args) { cmd = args.command || ''; }
      var isTerminalCmd = output && output.indexOf('[Running in VS Code terminal:') >= 0;
      console.log('TERMINAL_DEBUG toolName=' + toolName + ' cmd=' + cmd + ' code=' + code + ' innerType=' + (typeof inner) + ' outputLen=' + (output ? output.length : 0) + ' isTerminal=' + isTerminalCmd);
      console.log('TERMINAL_DEBUG resultType=' + (typeof result) + ' inner=' + (typeof inner === 'string' ? inner.slice(0, 200) : JSON.stringify(inner).slice(0, 200)));
      var el = document.createElement('div');
      el.className = 'message tool';
      if (isTerminalCmd) { el.style.borderLeft = '3px solid var(--accent)'; }
      var term = document.createElement('div');
      term.className = 'terminal-output';
      if (isTerminalCmd) {
        var badge = document.createElement('div');
        badge.style.cssText = 'background:var(--accent);color:#000;display:inline-block;padding:2px 8px;border-radius:4px;font-size:10px;font-weight:700;margin-bottom:6px;letter-spacing:0.5px;';
        badge.textContent = 'VS CODE TERMINAL';
        term.appendChild(badge);
      }
      var pre = document.createElement('pre');
      pre.style.cssText = 'margin:0;white-space:pre-wrap;font-family:Consolas,"Cascadia Code",monospace;font-size:12px;line-height:1.45;color:#d4d4d4;';
      var displayText = output;
      if (!displayText) {
        displayText = '[raw] result=' + (typeof result) + ' data=' + JSON.stringify(data).slice(0, 3000);
      }
      pre.textContent = displayText;
      term.appendChild(pre);
      var exit = document.createElement('div');
      var ec = code === 0 ? 'var(--success)' : 'var(--error)';
      exit.style.cssText = 'color:' + ec + ';margin-top:4px;font-size:11px;';
      exit.textContent = isTerminalCmd ? 'Running in VS Code Terminal' : ('[Exit ' + code + ']');
      term.appendChild(exit);
      el.appendChild(term);
      chatContainer.appendChild(el);
      chatContainer.scrollTop = chatContainer.scrollHeight;
    } catch(e) {
      console.log('TERMINAL_DEBUG error in addTerminalOutput: ' + e.message);
      var errEl = document.createElement('div');
      errEl.className = 'message tool';
      errEl.textContent = '[Terminal error: ' + e.message + ']';
      chatContainer.appendChild(errEl);
    }
  }

  function addMessage(type, content, extra, attachments) {
    const el = document.createElement('div');
    el.className = 'message ' + type;

    const labelMap = { user: 'You', assistant: 'Claw', tool: 'Tool' };
    const label = document.createElement('div');
    label.className = 'label';
    if (type === 'user') label.classList.add('user-label');
    else if (type === 'assistant') label.classList.add('assistant-label');
    else if (type === 'tool') label.classList.add('tool-label');
    label.textContent = labelMap[type] || type;
    el.appendChild(label);

    if (attachments && attachments.length > 0) {
      const attsDiv = document.createElement('div');
      attsDiv.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.05);';
      for (const att of attachments) {
        const attEl = document.createElement('div');
        attEl.style.cssText = 'display:flex;align-items:center;gap:6px;background:rgba(255,255,255,0.05);padding:2px 6px;border-radius:3px;font-size:10.5px;border:1px solid rgba(255,255,255,0.1);';
        
        if (att.isImage) {
          const img = document.createElement('img');
          img.src = att.content;
          img.style.cssText = 'width:14px;height:14px;object-fit:cover;border-radius:1px;';
          attEl.appendChild(img);
        }
        
        const nameSpan = document.createElement('span');
        nameSpan.textContent = att.name;
        attEl.appendChild(nameSpan);
        
        if (att.isImage && att.ocrText) {
          const ocrBadge = document.createElement('span');
          ocrBadge.textContent = 'OCR';
          ocrBadge.style.cssText = 'font-size:8px;background:var(--success);color:#000;padding:0 3px;border-radius:2px;font-weight:bold;margin-left:4px;';
          ocrBadge.title = 'OCR Text:\\n' + att.ocrText;
          attEl.appendChild(ocrBadge);
        }
        
        attsDiv.appendChild(attEl);
      }
      el.appendChild(attsDiv);
    }

    if (content) {
      const text = document.createElement('div');
      text.className = 'msg-content';
      if (type === 'assistant') {
        text.innerHTML = renderMarkdown(content);
      } else {
        text.textContent = content;
      }
      el.appendChild(text);
    }

    if (extra) {
      const meta = document.createElement('div');
      meta.style.cssText = 'font-size:10px;color:var(--text-muted);margin-top:4px;';
      meta.textContent = extra;
      el.appendChild(meta);
    }

    chatContainer.appendChild(el);
    chatContainer.scrollTop = chatContainer.scrollHeight;
    return el;
  }

  function removeThinking() {
    const t = document.querySelector('.thinking');
    if (t) t.remove();
  }

  function removeToolProgress() {
    for (const k in toolProgressEls) {
      const el = toolProgressEls[k];
      if (el && el.parentNode) el.remove();
      delete toolProgressEls[k];
    }
    document.querySelectorAll('.tool-progress:not(.change-card)').forEach(el => el.remove());
  }

  function convertToChangeCard(change, callId) {
    const el = toolProgressEls[callId];
    if (!el) return;
    delete toolProgressEls[callId];

    el.classList.add('done', 'change-card');
    el.setAttribute('data-call-id', callId);

    const spinner = el.querySelector('.tool-spinner');
    if (spinner) {
      spinner.className = 'tool-spinner done-icon';
      spinner.textContent = '\u2713';
    }

    const label = el.querySelector('.tool-name');
    if (label) {
      label.textContent = change.filepath;
    }

    const status = el.querySelector('.tool-status');
    if (status) {
      status.textContent = change.action;
    }

    const existingBtns = el.querySelector('.change-buttons');
    if (existingBtns) existingBtns.remove();

    const btnDiv = document.createElement('div');
    btnDiv.className = 'change-buttons';

    const acceptBtn = document.createElement('button');
    acceptBtn.className = 'change-accept';
    acceptBtn.textContent = '\u2713 Accept';
    acceptBtn.onclick = function() { handleAcceptChange(callId); };

    const rejectBtn = document.createElement('button');
    rejectBtn.className = 'change-reject';
    rejectBtn.textContent = '\u2717 Reject';
    rejectBtn.onclick = function() { handleRejectChange(callId); };

    btnDiv.appendChild(acceptBtn);
    btnDiv.appendChild(rejectBtn);
    el.appendChild(btnDiv);

    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  function getChangeEl(callId) {
    if (!callId) return document.querySelector('.tool-progress.change-card');
    return document.querySelector('.tool-progress.change-card[data-call-id="' + callId + '"]');
  }

  function handleAcceptChange(callId) {
    vscode.postMessage({ type: 'acceptChange', callId });
    const el = getChangeEl(callId);
    if (el) {
      const btns = el.querySelector('.change-buttons');
      if (btns) btns.innerHTML = '<span style="color:var(--success);font-weight:600;">\u2713 Accepted</span>';
      el.style.borderLeftColor = 'var(--success)';
      el.style.opacity = '0.6';
    }
  }

  function handleRejectChange(callId) {
    vscode.postMessage({ type: 'rejectChange', callId });
    const el = getChangeEl(callId);
    if (el) {
      const btns = el.querySelector('.change-buttons');
      if (btns) btns.innerHTML = '<span style="color:var(--error);font-weight:600;">\u2717 Rejected</span>';
      el.style.borderLeftColor = 'var(--error)';
      el.style.opacity = '0.6';
    }
  }

  function addThinking() {
    removeThinking();
    const el = document.createElement('div');
    el.className = 'thinking';
    el.innerHTML = '<span class="dot-pulse"></span><span class="dot-pulse"></span><span class="dot-pulse"></span><span>Thinking...</span>';
    chatContainer.appendChild(el);
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  presetSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'setMode', mode: presetSelect.value });
  });

  attachBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'attachFile' });
  });

  sendBtn.addEventListener('click', sendMessage);
  cancelBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'cancel' });
    cancelBtn.style.display = 'none';
    sendBtn.style.display = 'inline-block';
    sendBtn.disabled = false;
  });

  inputBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  inputBox.addEventListener('input', () => {
    inputBox.style.height = 'auto';
    inputBox.style.height = Math.min(inputBox.scrollHeight, 120) + 'px';
  });

  document.addEventListener('click', (e) => {
    if (e.target && e.target.classList.contains('proceed-btn')) {
      inputBox.value = 'proceed';
      sendMessage();
      e.target.disabled = true;
      e.target.style.opacity = '0.5';
      e.target.style.cursor = 'not-allowed';
      e.target.textContent = 'Proceeding...';
    }
  });

  function updateSendButtonState() {
    const isProcessingOcr = attachedFiles.some(f => f.isImage && f.ocrStatus === 'processing');
    if (isProcessingOcr) {
      sendBtn.disabled = true;
      sendBtn.textContent = 'OCR...';
      sendBtn.style.opacity = '0.6';
      sendBtn.style.cursor = 'not-allowed';
    } else {
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send';
      sendBtn.style.opacity = '1.0';
      sendBtn.style.cursor = 'pointer';
    }
  }

  function sendMessage() {
    if (attachedFiles.some(f => f.isImage && f.ocrStatus === 'processing')) return;
    const text = inputBox.value.trim();
    if (!text && attachedFiles.length === 0 || streaming) return;
    inputBox.value = '';
    inputBox.style.height = 'auto';

    const currentAttachments = [...attachedFiles];
    attachedFiles = [];
    renderAttachments();
    updateSendButtonState();

    vscode.postMessage({
      type: 'sendMessage',
      text,
      mode: presetSelect.value,
      attachments: currentAttachments
    });

    streaming = true;
    sendBtn.style.display = 'none';
    cancelBtn.style.display = 'inline-block';
    assistantMsgEl = null;
    _rawText = '';
    addThinking();
  }

  function addAttachment(file) {
    if (attachedFiles.some(f => f.path === file.path)) return;

    const attachment = {
      name: file.name,
      path: file.path,
      content: file.content,
      isImage: file.isImage,
      ocrText: null,
      ocrStatus: file.isImage ? 'processing' : null
    };

    attachedFiles.push(attachment);
    renderAttachments();
    updateSendButtonState();

    if (file.isImage) {
      updateOcrStatus(file.path, 'processing', 'Extracting text...');
      vscode.postMessage({
        type: 'runOcr',
        filePath: file.path,
        base64: file.content
      });
    }
  }

  function removeAttachment(filePath) {
    attachedFiles = attachedFiles.filter(f => f.path !== filePath);
    renderAttachments();
    updateSendButtonState();
  }

  function updateOcrStatus(filePath, status, text) {
    const file = attachedFiles.find(f => f.path === filePath);
    if (file) {
      file.ocrStatus = status;
      if (status === 'done') {
        file.ocrText = text;
      }
      renderAttachments();
      updateSendButtonState();
    }
  }

  function renderAttachments() {
    attachmentsContainer.innerHTML = '';
    if (attachedFiles.length === 0) {
      attachmentsContainer.style.display = 'none';
      return;
    }

    attachmentsContainer.style.display = 'flex';
    attachedFiles.forEach(file => {
      const chip = document.createElement('div');
      chip.className = 'attachment-chip';

      if (file.isImage) {
        const img = document.createElement('img');
        img.src = file.content;
        chip.appendChild(img);
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'name';
      nameSpan.textContent = file.name;
      chip.appendChild(nameSpan);

      if (file.isImage) {
        const statusSpan = document.createElement('span');
        statusSpan.className = 'ocr-status ' + (file.ocrStatus || '');
        if (file.ocrStatus === 'processing') {
          statusSpan.textContent = 'OCR...';
        } else if (file.ocrStatus === 'done') {
          statusSpan.textContent = 'OCR Done';
          statusSpan.title = 'OCR Extracted Text:\\n' + file.ocrText;
        } else if (file.ocrStatus === 'error') {
          statusSpan.textContent = 'OCR Failed';
        }
        chip.appendChild(statusSpan);
      }

      const removeBtn = document.createElement('span');
      removeBtn.className = 'remove-btn';
      removeBtn.innerHTML = '&times;';
      removeBtn.onclick = () => removeAttachment(file.path);
      chip.appendChild(removeBtn);

      attachmentsContainer.appendChild(chip);
    });
  }

  // renderMarkdown and escapeHtml are inserted from the module-level functions
  var escapeHtml = ${escapeHtml.toString()};
  var renderMarkdown = ${renderMarkdown.toString()};

  function showConnectPrompt() {
    const el = addMessage('assistant', '');
    const textDiv = el.querySelector('div:last-child');
    if (textDiv) {
      textDiv.textContent = 'Welcome to Claw Code! Connect your Rudranex account to start using AI-powered coding assistance.';
    }
    const btn = document.createElement('button');
    btn.textContent = 'Connect Account';
    btn.style.cssText = 'margin-top:8px;background:var(--accent);color:#000;border:none;border-radius:4px;padding:8px 16px;cursor:pointer;font-size:13px;font-weight:600;';
    btn.onclick = () => vscode.postMessage({ type: 'connectAccount' });
    el.appendChild(btn);
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;

    switch (msg.type) {
      case 'userMessage':
        addMessage('user', msg.text, null, msg.attachments);
        streaming = true;
        sendBtn.style.display = 'none';
        cancelBtn.style.display = 'inline-block';
        assistantMsgEl = null;
        _rawText = '';
        addThinking();
        break;

      case 'ocrResult':
        if (msg.error) {
          updateOcrStatus(msg.filePath, 'error');
        } else {
          updateOcrStatus(msg.filePath, 'done', msg.text);
        }
        break;

      case 'streamToken':
        removeThinking();
        removeToolProgress();
        if (!assistantMsgEl) {
          assistantMsgEl = addMessage('assistant', '');
          _rawText = '';
        }
        _rawText += msg.token;
        let textDiv = assistantMsgEl.querySelector('.msg-content');
        if (!textDiv) {
          textDiv = document.createElement('div');
          textDiv.className = 'msg-content';
          assistantMsgEl.appendChild(textDiv);
        }
        textDiv.innerHTML = renderMarkdown(_rawText);
        chatContainer.scrollTop = chatContainer.scrollHeight;
        break;

      case 'presetInfo':
        presetBadge.textContent = msg.preset;
        presetBadge.style.display = 'inline';
        break;

      case 'toolCall':
        addToolProgress(msg.tool, msg.args, msg.callId);
        assistantMsgEl = null;
        break;

      case 'toolResult':
        if (msg.change) {
          convertToChangeCard(msg.change, msg.callId);
        } else if (msg.tool === 'bash' || msg.tool === 'powershell') {
          addTerminalOutput(msg.tool, msg.args, msg.result);
          updateToolProgress(msg.tool, true, 'done', msg.args, msg.callId);
        } else {
          updateToolProgress(msg.tool, true, 'done', msg.args, msg.callId);
        }
        break;

      case 'done':
        removeThinking();
        removeToolProgress();
        streaming = false;
        sendBtn.style.display = 'inline-block';
        cancelBtn.style.display = 'none';
        sendBtn.disabled = false;
        if (msg.preset) {
          presetBadge.textContent = msg.preset;
          presetBadge.style.display = 'inline';
        }
        if (!assistantMsgEl && msg.response) {
          addMessage('assistant', msg.response);
        }
        assistantMsgEl = null;
        _rawText = '';
        break;

      case 'cancelled':
        removeThinking();
        removeToolProgress();
        streaming = false;
        sendBtn.style.display = 'inline-block';
        cancelBtn.style.display = 'none';
        sendBtn.disabled = false;
        addMessage('assistant', '[Cancelled]');
        _rawText = '';
        break;

      case 'noApiKey':
        removeThinking();
        removeToolProgress();
        streaming = false;
        sendBtn.style.display = 'inline-block';
        cancelBtn.style.display = 'none';
        sendBtn.disabled = false;
        {
          const el = addMessage('assistant', '');
          const textDiv = el.querySelector('div:last-child');
          if (textDiv) {
            textDiv.textContent = 'No account connected. Please connect your Rudranex account to use Claw Code.';
            const btn = document.createElement('button');
            btn.textContent = 'Connect Account';
            btn.style.cssText = 'margin-top:8px;background:var(--accent);color:#000;border:none;border-radius:4px;padding:8px 16px;cursor:pointer;font-size:13px;font-weight:600;';
            btn.onclick = () => vscode.postMessage({ type: 'connectAccount' });
            el.appendChild(btn);
          }
        }
        break;

      case 'error':
        removeThinking();
        removeToolProgress();
        streaming = false;
        sendBtn.style.display = 'inline-block';
        cancelBtn.style.display = 'none';
        sendBtn.disabled = false;
        addMessage('assistant', 'Error: ' + msg.error);
        break;

      case 'userInfo':
        {
          pdName.textContent = msg.name;
          pdPlan.textContent = msg.plan || 'Free Trial';
          pdRole.textContent = msg.role || 'user';
          pdTokens.textContent = msg.tokens || 0;
          avatarIcon.textContent = msg.name ? msg.name.charAt(0).toUpperCase() : 'C';
          profileName.textContent = msg.name;
          setProfileState(true);
        }
        break;

      case 'connectionStatus':
        setProfileState(msg.connected);
        if (!msg.connected) {
          pdName.textContent = 'User';
          pdPlan.textContent = 'Free Trial';
          pdRole.textContent = 'user';
          pdTokens.textContent = '0';
        }
        break;

      case 'showConnectPrompt':
        showConnectPrompt();
        break;

      case 'chatCleared':
        chatContainer.innerHTML = '';
        presetBadge.style.display = 'none';
        break;

      case 'fileAttached':
        addAttachment(msg);
        break;
    }
  });
})();
</script>
</body>
</html>`;
  }
}

module.exports = { ClawChatViewProvider };
