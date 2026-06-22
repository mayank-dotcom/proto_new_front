const vscode = require('vscode');

class ClawProfileViewProvider {
  constructor(context) {
    this.context = context;
    this.view = undefined;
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
        case 'refresh':
          await this.refresh();
          break;
        case 'openDashboard':
          vscode.env.openExternal(vscode.Uri.parse(data.url));
          break;
        case 'disconnect':
          vscode.workspace.getConfiguration('claw').update('apiKey', '', vscode.ConfigurationTarget.Global);
          vscode.window.showInformationMessage('Claw Code: Account disconnected.');
          break;
        case 'reconnect':
          vscode.commands.executeCommand('claw.connectAccount');
          break;
      }
    });

    this.refresh();
  }

  async refresh() {
    const { checkApiKey, getApiKey, getFrontendUrl } = require('../backend/client');
    const key = getApiKey();

    if (!key) {
      this.postMessage({ type: 'noKey' });
      return;
    }

    try {
      const user = await checkApiKey();
      if (user) {
        this.postMessage({
          type: 'profile',
          name: user.name || 'User',
          plan: user.plan_name || 'Free Trial',
          tokens: user.tokens_remaining ?? 0,
          role: user.role || 'user',
          isInstitutional: user.is_institutional || false,
        });
      } else {
        this.postMessage({ type: 'invalid' });
      }
    } catch {
      this.postMessage({ type: 'error', error: 'Failed to fetch profile' });
    }
  }

  postMessage(msg) {
    if (this.view) {
      this.view.webview.postMessage(msg);
    }
  }

  getHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
:root { --bg: #1e1e1e; --surface: #252526; --surface2: #2d2d2d; --text: #d4d4d4; --text-muted: #888; --accent: #4fc1ff; --border: #3c3c3c; --success: #4ec9b0; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: var(--bg); color: var(--text); font-size: 13px; line-height: 1.5; padding: 16px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; margin-bottom: 12px; }
.card h3 { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: var(--text-muted); margin-bottom: 8px; }
.card .value { font-size: 14px; font-weight: 600; color: var(--text); }
.row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border); }
.row:last-child { border-bottom: none; }
.label { color: var(--text-muted); font-size: 12px; }
.plan-badge { font-size: 10px; padding: 2px 8px; border-radius: 4px; background: var(--accent); color: #000; font-weight: 600; }
.token-count { font-size: 18px; font-weight: 700; color: var(--success); }
.actions { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.actions button { background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 4px; padding: 8px 12px; cursor: pointer; font-size: 12px; text-align: left; }
.actions button:hover { border-color: var(--accent); }
.actions button.danger { color: var(--error); }
.actions button.primary { background: var(--accent); color: #000; font-weight: 600; text-align: center; border: none; }
.not-connected { text-align: center; padding: 32px 16px; }
.not-connected h2 { font-size: 16px; margin-bottom: 8px; color: var(--text); }
.not-connected p { font-size: 12px; color: var(--text-muted); margin-bottom: 16px; }
.not-connected button { background: var(--accent); color: #000; border: none; border-radius: 4px; padding: 8px 20px; cursor: pointer; font-weight: 600; font-size: 13px; }
.loading { text-align: center; padding: 32px; color: var(--text-muted); font-size: 12px; }
</style>
</head>
<body>
  <div id="app">
    <div class="loading" id="loading">Loading profile...</div>
  </div>
<script>
(function() {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  let profileData = null;

  window.addEventListener('message', (event) => {
    const msg = event.data;

    switch (msg.type) {
      case 'profile':
        profileData = msg;
        renderProfile(msg);
        break;
      case 'noKey':
        renderNoKey();
        break;
      case 'invalid':
        renderNoKey('API key is invalid or expired. Please reconnect.');
        break;
      case 'error':
        app.innerHTML = '<div class="not-connected"><p style="color:var(--error)">' + msg.error + '</p></div>';
        break;
    }
  });

  function renderProfile(data) {
    const frontendUrl = window._frontendUrl || 'https://www.rudranex.com';
    app.innerHTML =
      '<div class=\"card\">' +
        '<h3>Account</h3>' +
        '<div class=\"row\"><span class=\"label\">Name</span><span class=\"value\">' + escapeHtml(data.name) + '</span></div>' +
        '<div class=\"row\"><span class=\"label\">Plan</span><span class=\"plan-badge\">' + escapeHtml(data.plan) + '</span></div>' +
        '<div class=\"row\"><span class=\"label\">Role</span><span>' + escapeHtml(data.role) + '</span></div>' +
      '</div>' +
      '<div class=\"card\">' +
        '<h3>Tokens</h3>' +
        '<div class=\"row\"><span class=\"label\">Remaining</span><span class=\"token-count\">' + data.tokens + '</span></div>' +
      '</div>' +
      '<div class=\"actions\">' +
        '<button class=\"primary\" onclick=\"openDashboard()\">Open Dashboard</button>' +
        '<button onclick=\"vscode.postMessage({type:\'refresh\'})\">Refresh Profile</button>' +
        '<button class=\"danger\" onclick=\"vscode.postMessage({type:\'disconnect\'})\">Disconnect Account</button>' +
      '</div>';
    window._frontendUrl = frontendUrl;
  }

  function renderNoKey(msg) {
    app.innerHTML =
      '<div class="not-connected">' +
      '<h2>No Account Connected</h2>' +
      '<p>' + (msg || 'Connect your Rudranex account to use Claw Code.') + '</p>' +
      '<button onclick="vscode.postMessage({type:\'reconnect\'})">Connect Account</button>' +
      '</div>';
  }

  function openDashboard() {
    const url = window._frontendUrl || 'https://www.rudranex.com';
    vscode.postMessage({ type: 'openDashboard', url: url + '/user/analytics' });
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
})();
</script>
</body>
</html>`;
  }
}

module.exports = { ClawProfileViewProvider };
