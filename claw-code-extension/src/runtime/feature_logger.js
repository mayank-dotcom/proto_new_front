const vscode = require('vscode');

let _channel = null;

function getChannel() {
  if (!_channel) {
    _channel = vscode.window.createOutputChannel('Rudra Feature Extraction', { log: true });
  }
  return _channel;
}

function logPrompt(label, messages) {
  try {
    const channel = getChannel();
    channel.clear();
    const msg = typeof messages === 'string' ? messages : JSON.stringify(messages, null, 2);
    channel.info(`[${label}] Full prompt sent to Gemini:\n${msg.slice(0, 10000)}`);
    channel.show(true);
    console.log(`[${label}] Prompt logged to Output channel (${msg.length} chars)`);
  } catch (e) {
    console.log(`[${label}] ${JSON.stringify(messages, null, 2).slice(0, 5000)}`);
  }
}

module.exports = { logPrompt, getChannel };
