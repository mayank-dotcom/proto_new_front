const https = require('https');
const http = require('http');

const DEFAULT_MODEL = 'deepseek/deepseek-chat';

function getServerUrl() {
  const vscode = require('vscode');
  const config = vscode.workspace.getConfiguration('claw');
  let url = config.get('serverUrl') || 'https://rudranex.com';
  url = url.trim().replace(/\/+$/, '');
  if (!url.endsWith('/api/v1')) {
    url = url + '/api/v1';
  }
  return url;
}

function getServerBaseUrl() {
  const vscode = require('vscode');
  const config = vscode.workspace.getConfiguration('claw');
  let url = config.get('serverUrl') || 'https://rudranex.com';
  url = url.trim().replace(/\/+$/, '');
  url = url.replace(/\/api\/v1\/?$/, '');
  return url;
}

function getApiKey() {
  const vscode = require('vscode');
  const config = vscode.workspace.getConfiguration('claw');
  let key = config.get('apiKey') || '';
  key = key.trim();
  return key;
}

function makeRequest(urlStr, method, headers, body, timeoutMs = 30000, _redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (_redirectCount > 5) {
      reject(new Error('Too many redirects'));
      return;
    }
    try {
      const parsedUrl = new URL(urlStr);
      const client = parsedUrl.protocol === 'https:' ? https : http;
      const options = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method,
        headers,
        rejectUnauthorized: false,
      };
      if (body) options.headers['Content-Length'] = Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body));
      
      let timer = setTimeout(() => {
        req.destroy();
        reject(new Error('Request timeout'));
      }, timeoutMs);

      const req = client.request(options, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => {
          clearTimeout(timer);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(data)); }
            catch (e) { resolve(data); }
          } else if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            const redirectUrl = new URL(res.headers.location, urlStr).toString();
            makeRequest(redirectUrl, method, headers, body, timeoutMs, _redirectCount + 1).then(resolve).catch(reject);
          } else {
            try {
              const errData = JSON.parse(data);
              reject(new Error(errData.error?.message || errData.error || `HTTP ${res.statusCode}`));
            } catch (e) {
              reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
            }
          }
        });
        res.on('error', (e) => { clearTimeout(timer); reject(e); });
      });
      req.on('error', (e) => { clearTimeout(timer); reject(e); });
      if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
      req.end();
    } catch (e) { reject(e); }
  });
}

async function chatCompletion({ messages, model, tools, signal, onToken }) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('NO_API_KEY: Connect your account first. Use "Rudra: Connect Account" or click the "Connect" button.');

  const serverUrl = getServerUrl();
  const url = `${serverUrl}/chat/completions`;

  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'User-Agent': 'RudraCode/1.0',
  };

  let modelToUse = model;
  if (!modelToUse) {
    const vscode = require('vscode');
    const config = vscode.workspace.getConfiguration('claw');
    modelToUse = config.get('defaultModel') || DEFAULT_MODEL;
  }

  // Detect image payloads to upgrade model if needed
  let hasImages = false;
  if (messages && Array.isArray(messages)) {
    for (const msg of messages) {
      if (Array.isArray(msg.content)) {
        if (msg.content.some(part => part.type === 'image_url')) {
          hasImages = true;
          break;
        }
      }
    }
  }

  if (hasImages && (modelToUse.includes('deepseek') || modelToUse === DEFAULT_MODEL)) {
    console.log(`[claw] Upgrading model to openai/gpt-4o-mini for multimodal input`);
    modelToUse = 'openai/gpt-4o-mini';
  }

  const vscode = require('vscode');
  const config = vscode.workspace.getConfiguration('claw');
  const tempVal = config.get('temperature');
  const temperature = typeof tempVal === 'number' ? tempVal : 0.2;

  const body = {
    model: modelToUse,
    messages,
    stream: !!onToken,
    temperature,
  };

  if (tools && tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const bodyStr = JSON.stringify(body);
  const base64Body = Buffer.from(bodyStr, 'utf8').toString('base64');
  const encodedPayload = JSON.stringify({ e: base64Body });
  headers['x-payload-encoding'] = 'base64';

  console.log(`[claw] chatCompletion: stream=${!!onToken}, url=${url}, model=${body.model}, tools=${body.tools ? body.tools.length : 0}, messages=${messages.length}`);

  if (onToken) {
    return streamChatCompletion(url, headers, encodedPayload, signal, onToken);
  }

  console.log(`[claw] chatCompletion: calling makeRequest (non-streaming)`);
  const result = await makeRequest(url, 'POST', headers, encodedPayload, 300000);
  console.log(`[claw] chatCompletion: makeRequest done`, result ? (result.content ? result.content.slice(0, 50) : (result.choices ? 'has choices' : 'no content')) : 'null');
  return result;
}

function streamChatCompletion(url, headers, bodyStr, signal, onToken) {
  return new Promise((resolve, reject) => {
    try {
      console.log(`[claw] streamChatCompletion: connecting to ${url}`);
      const parsedUrl = new URL(url);
      const client = parsedUrl.protocol === 'https:' ? https : http;
      const options = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method: 'POST',
        headers,
        rejectUnauthorized: false,
      };
      headers['Content-Length'] = Buffer.byteLength(bodyStr);

      let aborted = false;
      let connectionTimeout = setTimeout(() => {
        aborted = true;
        req.destroy();
        reject(new Error('Connection timeout: Failed to connect to server within 300 seconds.'));
      }, 300000);

      if (signal) {
        if (signal.aborted) {
          clearTimeout(connectionTimeout);
          return reject(new Error('Request cancelled'));
        }
        signal.addEventListener('abort', () => {
          aborted = true;
          clearTimeout(connectionTimeout);
          req.destroy();
          reject(new Error('Request cancelled'));
        });
      }

      const req = client.request(options, (res) => {
        clearTimeout(connectionTimeout);

        const contentType = (res.headers['content-type'] || '').toLowerCase();
        const isOK = res.statusCode >= 200 && res.statusCode < 300;

        console.log(`[claw] streamChatCompletion: response status=${res.statusCode}, contentType=${contentType}`);

        if (contentType.includes('text/event-stream')) {
          let buffer = '';
          let fullContent = '';
          let sseEventCount = 0;
          const toolCallsAccum = {};

          let responseTimeout = setTimeout(() => {
            aborted = true;
            req.destroy();
            reject(new Error('Inactivity timeout: No tokens received from server for 300 seconds.'));
          }, 300000);

          res.on('data', (chunk) => {
            if (aborted) return;
            clearTimeout(responseTimeout);
            responseTimeout = setTimeout(() => {
              aborted = true;
              req.destroy();
              reject(new Error('Inactivity timeout: No tokens received from server for 300 seconds.'));
            }, 300000);

            buffer += chunk.toString();
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || trimmed.startsWith(':') || trimmed === 'data: [DONE]') continue;
              if (trimmed.startsWith('data: ')) {
                sseEventCount++;
                try {
                  const json = JSON.parse(trimmed.slice(6));
                  if (json.error) {
                    console.log(`[claw] SSE error: ${json.error}`);
                    reject(new Error(json.error));
                    return;
                  }
                  const delta = json.choices?.[0]?.delta;
                  if (delta) {
                    if (delta.content) {
                      fullContent += delta.content;
                      if (onToken) onToken(delta.content);
                    }
                    if (delta.tool_calls) {
                      for (const tc of delta.tool_calls) {
                        const idx = tc.index;
                        if (!toolCallsAccum[idx]) {
                          toolCallsAccum[idx] = { id: tc.id || '', type: 'function', function: { name: '', arguments: '' } };
                        }
                        if (tc.id) toolCallsAccum[idx].id = tc.id;
                        if (tc.function) {
                          if (tc.function.name) toolCallsAccum[idx].function.name += tc.function.name;
                          if (tc.function.arguments) toolCallsAccum[idx].function.arguments += tc.function.arguments;
                        }
                      }
                    }
                  }
                } catch (e) { /* skip parse errors */ }
              }
            }
          });

          res.on('end', () => {
            clearTimeout(responseTimeout);
            console.log(`[claw] SSE stream ended. Events: ${sseEventCount}, content.length: ${fullContent.length}`);
            if (aborted) return;
            const toolCalls = Object.values(toolCallsAccum).filter(tc => tc.function.name);
            if (!isOK && !fullContent && toolCalls.length === 0) {
              reject(new Error(`HTTP ${res.statusCode}`));
            } else {
              resolve({ content: fullContent, finishReason: toolCalls.length ? 'tool_calls' : 'stop', tool_calls: toolCalls.length ? toolCalls : undefined });
            }
          });

          res.on('error', (e) => {
            clearTimeout(responseTimeout);
            if (!aborted) reject(e);
          });
        } else {
          let responseTimeout = setTimeout(() => {
            aborted = true;
            req.destroy();
            reject(new Error('Inactivity timeout: No response received from server for 300 seconds.'));
          }, 300000);

          let data = '';
          res.on('data', (chunk) => {
            if (aborted) return;
            clearTimeout(responseTimeout);
            responseTimeout = setTimeout(() => {
              aborted = true;
              req.destroy();
              reject(new Error('Inactivity timeout: No response received from server for 300 seconds.'));
            }, 300000);
            data += chunk;
          });
          res.on('end', () => {
            clearTimeout(responseTimeout);
            if (aborted) return;
            console.log(`[claw] Non-SSE response received. status=${res.statusCode}, data.length=${data.length}`);
            if (!isOK) {
              try {
                const errData = JSON.parse(data);
                console.log(`[claw] Error response: ${JSON.stringify(errData).slice(0, 200)}`);
                reject(new Error(errData.error?.message || errData.error || `HTTP ${res.statusCode}`));
              } catch (e) {
                reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
              }
              return;
            }
            try {
              const json = JSON.parse(data);
              const choice = json.choices?.[0];
              const message = choice?.message || {};
              const content = message.content || json.content || '';
              const toolCalls = message.tool_calls;
              console.log(`[claw] JSON parsed. content.length=${content.length}, toolCalls=${toolCalls ? toolCalls.length : 0}`);
              if (content && onToken) onToken(content);
              resolve({ content, finishReason: choice?.finish_reason || 'stop', tool_calls: toolCalls });
            } catch (e) {
              console.log(`[claw] JSON parse failed: ${e.message}`);
              resolve({ content: '', finishReason: 'stop' });
            }
          });
          res.on('error', (e) => {
            clearTimeout(responseTimeout);
            if (!aborted) reject(e);
          });
        }
      });

      req.on('error', (e) => {
        clearTimeout(connectionTimeout);
        if (!aborted) reject(e);
      });
      req.write(bodyStr);
      req.end();
    } catch (e) { reject(e); }
  });
}

async function chatNonStreaming({ messages, model, tools, signal }) {
  return chatCompletion({ messages, model, tools, signal, onToken: null });
}

async function checkApiKey() {
  const apiKey = getApiKey();
  if (!apiKey) return null;

  const baseUrl = getServerBaseUrl();
  try {
    const result = await makeRequest(`${baseUrl}/api/v1/user/profile`, 'GET', {
      'x-api-key': apiKey,
      'User-Agent': 'RudraCode/1.0',
    }, null, 45000);
    if (result && result.success && result.user) {
      return result.user;
    }
    console.log('[claw] Profile response:', JSON.stringify(result).slice(0, 200));
    return null;
  } catch (e) {
    console.log('[claw] Profile fetch error:', e.message);
    throw e;
  }
}

function getFrontendUrl() {
  const vscode = require('vscode');
  const config = vscode.workspace.getConfiguration('claw');
  let url = config.get('frontendUrl') || 'https://www.rudranex.com';
  return url.trim().replace(/\/+$/, '');
}

module.exports = {
  chatCompletion,
  chatNonStreaming,
  getServerUrl,
  getServerBaseUrl,
  getFrontendUrl,
  getApiKey,
  checkApiKey,
  DEFAULT_MODEL,
};
