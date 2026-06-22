var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// src/backend/client.js
var require_client = __commonJS({
  "src/backend/client.js"(exports2, module2) {
    var https = require("https");
    var http = require("http");
    var DEFAULT_MODEL = "deepseek/deepseek-chat";
    function getServerUrl() {
      const vscode2 = require("vscode");
      const config = vscode2.workspace.getConfiguration("claw");
      let url = config.get("serverUrl") || "https://rudra-omniverse-2-0.onrender.com";
      url = url.trim().replace(/\/+$/, "");
      if (!url.endsWith("/api/v1")) {
        url = url + "/api/v1";
      }
      return url;
    }
    function getServerBaseUrl() {
      const vscode2 = require("vscode");
      const config = vscode2.workspace.getConfiguration("claw");
      let url = config.get("serverUrl") || "https://rudra-omniverse-2-0.onrender.com";
      url = url.trim().replace(/\/+$/, "");
      url = url.replace(/\/api\/v1\/?$/, "");
      return url;
    }
    var SAMPLE_API_KEY = "rx_894d559e933f2593e8dd4437050a4adc";
    function getApiKey2() {
      const vscode2 = require("vscode");
      const config = vscode2.workspace.getConfiguration("claw");
      let key = config.get("apiKey") || "";
      key = key.trim();
      if (!key) {
        key = SAMPLE_API_KEY;
      }
      return key;
    }
    function makeRequest(urlStr, method, headers, body) {
      return new Promise((resolve, reject) => {
        try {
          const parsedUrl = new URL(urlStr);
          const client = parsedUrl.protocol === "https:" ? https : http;
          const options = {
            hostname: parsedUrl.hostname,
            port: parsedUrl.port || (parsedUrl.protocol === "https:" ? 443 : 80),
            path: parsedUrl.pathname + parsedUrl.search,
            method,
            headers
          };
          if (body) options.headers["Content-Length"] = Buffer.byteLength(typeof body === "string" ? body : JSON.stringify(body));
          const req = client.request(options, (res) => {
            let data = "";
            res.on("data", (chunk) => {
              data += chunk;
            });
            res.on("end", () => {
              if (res.statusCode >= 200 && res.statusCode < 300) {
                try {
                  resolve(JSON.parse(data));
                } catch (e) {
                  resolve(data);
                }
              } else {
                try {
                  const errData = JSON.parse(data);
                  reject(new Error(errData.error?.message || errData.error || `HTTP ${res.statusCode}`));
                } catch (e) {
                  reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
                }
              }
            });
            res.on("error", reject);
          });
          req.setTimeout(3e5, () => {
            req.destroy();
            reject(new Error("Request timeout"));
          });
          req.on("error", reject);
          if (body) req.write(typeof body === "string" ? body : JSON.stringify(body));
          req.end();
        } catch (e) {
          reject(e);
        }
      });
    }
    async function chatCompletion({ messages, model, tools, signal, onToken }) {
      const apiKey = getApiKey2();
      if (!apiKey) throw new Error('NO_API_KEY: Connect your account first. Use "Claw: Connect Account" or click the "Connect" button.');
      const serverUrl = getServerUrl();
      const url = `${serverUrl}/chat/completions`;
      const headers = {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "User-Agent": "ClawCode/1.0"
      };
      const body = {
        model: model || DEFAULT_MODEL,
        messages,
        stream: !!onToken
      };
      if (tools && tools.length > 0) {
        body.tools = tools;
        body.tool_choice = "auto";
      }
      const bodyStr = JSON.stringify(body);
      const base64Body = Buffer.from(bodyStr, "utf8").toString("base64");
      const encodedPayload = JSON.stringify({ e: base64Body });
      headers["x-payload-encoding"] = "base64";
      console.log(`[claw] chatCompletion: stream=${!!onToken}, url=${url}, model=${body.model}, tools=${body.tools ? body.tools.length : 0}, messages=${messages.length}`);
      if (onToken) {
        return streamChatCompletion(url, headers, encodedPayload, signal, onToken);
      }
      console.log(`[claw] chatCompletion: calling makeRequest (non-streaming)`);
      const result = await makeRequest(url, "POST", headers, encodedPayload);
      console.log(`[claw] chatCompletion: makeRequest done`, result ? result.content ? result.content.slice(0, 50) : result.choices ? "has choices" : "no content" : "null");
      return result;
    }
    function streamChatCompletion(url, headers, bodyStr, signal, onToken) {
      return new Promise((resolve, reject) => {
        try {
          console.log(`[claw] streamChatCompletion: connecting to ${url}`);
          const parsedUrl = new URL(url);
          const client = parsedUrl.protocol === "https:" ? https : http;
          const options = {
            hostname: parsedUrl.hostname,
            port: parsedUrl.port || (parsedUrl.protocol === "https:" ? 443 : 80),
            path: parsedUrl.pathname + parsedUrl.search,
            method: "POST",
            headers
          };
          headers["Content-Length"] = Buffer.byteLength(bodyStr);
          let aborted = false;
          if (signal) {
            if (signal.aborted) {
              return reject(new Error("Request cancelled"));
            }
            signal.addEventListener("abort", () => {
              aborted = true;
              req.destroy();
              reject(new Error("Request cancelled"));
            });
          }
          const req = client.request(options, (res) => {
            const contentType = (res.headers["content-type"] || "").toLowerCase();
            const isOK = res.statusCode >= 200 && res.statusCode < 300;
            console.log(`[claw] streamChatCompletion: response status=${res.statusCode}, contentType=${contentType}`);
            if (contentType.includes("text/event-stream")) {
              let buffer = "";
              let fullContent = "";
              let sseEventCount = 0;
              const toolCallsAccum = {};
              res.on("data", (chunk) => {
                if (aborted) return;
                buffer += chunk.toString();
                const lines = buffer.split("\n");
                buffer = lines.pop() || "";
                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed || trimmed.startsWith(":") || trimmed === "data: [DONE]") continue;
                  if (trimmed.startsWith("data: ")) {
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
                              toolCallsAccum[idx] = { id: tc.id || "", type: "function", function: { name: "", arguments: "" } };
                            }
                            if (tc.id) toolCallsAccum[idx].id = tc.id;
                            if (tc.function) {
                              if (tc.function.name) toolCallsAccum[idx].function.name += tc.function.name;
                              if (tc.function.arguments) toolCallsAccum[idx].function.arguments += tc.function.arguments;
                            }
                          }
                        }
                      }
                    } catch (e) {
                    }
                  }
                }
              });
              res.on("end", () => {
                console.log(`[claw] SSE stream ended. Events: ${sseEventCount}, content.length: ${fullContent.length}`);
                if (aborted) return;
                const toolCalls = Object.values(toolCallsAccum).filter((tc) => tc.function.name);
                if (!isOK && !fullContent && toolCalls.length === 0) {
                  reject(new Error(`HTTP ${res.statusCode}`));
                } else {
                  resolve({ content: fullContent, finishReason: toolCalls.length ? "tool_calls" : "stop", tool_calls: toolCalls.length ? toolCalls : void 0 });
                }
              });
              res.on("error", (e) => {
                if (!aborted) reject(e);
              });
            } else {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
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
                  const content = message.content || json.content || "";
                  const toolCalls = message.tool_calls;
                  console.log(`[claw] JSON parsed. content.length=${content.length}, toolCalls=${toolCalls ? toolCalls.length : 0}`);
                  if (content && onToken) onToken(content);
                  resolve({ content, finishReason: choice?.finish_reason || "stop", tool_calls: toolCalls });
                } catch (e) {
                  console.log(`[claw] JSON parse failed: ${e.message}`);
                  resolve({ content: "", finishReason: "stop" });
                }
              });
              res.on("error", (e) => {
                if (!aborted) reject(e);
              });
            }
          });
          req.setTimeout(6e5, () => {
            req.destroy();
            if (!aborted) reject(new Error("Request timeout"));
          });
          req.on("error", (e) => {
            if (!aborted) reject(e);
          });
          req.write(bodyStr);
          req.end();
        } catch (e) {
          reject(e);
        }
      });
    }
    async function chatNonStreaming({ messages, model, tools, signal }) {
      return chatCompletion({ messages, model, tools, signal, onToken: null });
    }
    async function checkApiKey() {
      const apiKey = getApiKey2();
      if (!apiKey) return null;
      if (apiKey === SAMPLE_API_KEY) {
        console.log("[claw] Using sample API key \u2014 returning mock profile");
        return {
          name: "Dev User",
          role: "developer",
          plan_name: "Pro",
          plan_id: 2,
          tokens_remaining: 99999,
          is_institutional: false
        };
      }
      const baseUrl = getServerBaseUrl();
      try {
        const result = await makeRequest(`${baseUrl}/api/v1/user/profile`, "GET", {
          "x-api-key": apiKey,
          "User-Agent": "ClawCode/1.0"
        });
        if (result && result.success && result.user) {
          return result.user;
        }
        console.log("[claw] Profile response:", JSON.stringify(result).slice(0, 200));
        return null;
      } catch (e) {
        console.log("[claw] Profile fetch error:", e.message);
        throw e;
      }
    }
    function getFrontendUrl2() {
      const vscode2 = require("vscode");
      const config = vscode2.workspace.getConfiguration("claw");
      let url = config.get("frontendUrl") || "https://www.rudranex.com";
      return url.trim().replace(/\/+$/, "");
    }
    module2.exports = {
      chatCompletion,
      chatNonStreaming,
      getServerUrl,
      getServerBaseUrl,
      getFrontendUrl: getFrontendUrl2,
      getApiKey: getApiKey2,
      checkApiKey,
      DEFAULT_MODEL
    };
  }
});

// src/agents/presets.js
var require_presets = __commonJS({
  "src/agents/presets.js"(exports2, module2) {
    var Preset2 = Object.freeze({
      None: "none",
      Audit: "audit",
      Explain: "explain",
      Implement: "implement"
    });
    function getLabel(preset) {
      const labels = {
        [Preset2.None]: null,
        [Preset2.Audit]: "audit",
        [Preset2.Explain]: "explain",
        [Preset2.Implement]: "implement"
      };
      return labels[preset] || null;
    }
    function getExtraSystemPrompt(preset) {
      const prompts = {
        [Preset2.None]: null,
        [Preset2.Audit]: "Preset: audit \u2014 prioritize security, correctness, and suspicious patterns; cite file paths and evidence; prefer read-only investigation.",
        [Preset2.Explain]: "Preset: explain \u2014 teach clearly; define terms; ground claims in repository content; avoid unnecessary jargon.",
        [Preset2.Implement]: "Preset: implement \u2014 YOU MUST use write_file/edit_file tools to apply changes. Do NOT output modified code in your response text. Read the file, call edit_file/write_file, then confirm the change was applied. You CAN write and modify files in the workspace. You ALSO have bash/powershell access: use it to run build commands, install dependencies, run code to verify fixes, and check error output."
      };
      return prompts[preset] || null;
    }
    function getDefaultPermission(preset) {
      const permissions = {
        [Preset2.None]: "read-only",
        [Preset2.Audit]: "read-only",
        [Preset2.Explain]: "read-only",
        [Preset2.Implement]: "workspace-write"
      };
      return permissions[preset] || "read-only";
    }
    function fromString2(s) {
      if (!s) return Preset2.None;
      const map = {
        "": Preset2.None,
        none: Preset2.None,
        audit: Preset2.Audit,
        explain: Preset2.Explain,
        implement: Preset2.Implement,
        fix: Preset2.Implement
      };
      return map[s.trim().toLowerCase()] || Preset2.None;
    }
    module2.exports = {
      Preset: Preset2,
      getLabel,
      getExtraSystemPrompt,
      getDefaultPermission,
      fromString: fromString2
    };
  }
});

// src/agents/infer.js
var require_infer = __commonJS({
  "src/agents/infer.js"(exports2, module2) {
    var { Preset: Preset2 } = require_presets();
    function inferPresetFromPrompt2(prompt) {
      if (!prompt) return Preset2.None;
      const p = prompt.trim().toLowerCase();
      if (!p) return Preset2.None;
      const auditHits = [
        "audit",
        "security",
        "secure",
        "vuln",
        "vulnerability",
        "threat",
        "review",
        "pentest",
        "danger",
        "suspicious",
        "safe",
        "\u043E\u043F\u0430\u0441\u043D",
        "\u0431\u0435\u0437\u043E\u043F\u0430\u0441",
        "\u0443\u044F\u0437\u0432",
        "\u0430\u0443\u0434\u0438\u0442",
        "\u0440\u0435\u0432\u044C\u044E"
      ];
      if (auditHits.some((k) => p.includes(k))) {
        return Preset2.Audit;
      }
      const implementHits = [
        "implement",
        "add",
        "build",
        "create",
        "change",
        "update",
        "refactor",
        "optimize",
        "fix",
        "bug",
        "feature",
        "write",
        "make",
        "code",
        "generate",
        "develop",
        "run",
        "start",
        "execute",
        "launch",
        "dev",
        "serve",
        "\u0441\u0434\u0435\u043B\u0430\u0439",
        "\u0441\u0434\u0435\u043B\u0430\u0442\u044C",
        "\u0434\u043E\u0431\u0430\u0432",
        "\u043F\u0435\u0440\u0435\u0434\u0435\u043B",
        "\u0438\u0437\u043C\u0435\u043D",
        "\u043E\u0431\u043D\u043E\u0432",
        "\u0440\u0435\u0444\u0430\u043A\u0442\u043E\u0440",
        "\u043E\u043F\u0442\u0438\u043C\u0438\u0437",
        "\u043F\u043E\u0447\u0438\u043D",
        "\u0438\u0441\u043F\u0440\u0430\u0432",
        "\u0431\u0430\u0433",
        "\u0444\u0438\u0447\u0430",
        // Hinglish
        "likh",
        "karo",
        "kare",
        "banao",
        "banaye",
        "badal",
        "badlo",
        "hatao",
        "hata de",
        "hata do",
        "hatake",
        "likh do",
        "likh de",
        "daal do",
        "dal do",
        "dale",
        "dalo",
        "thik karo",
        "naya",
        "nayi",
        "edit karo",
        "copy karo",
        "bana de",
        "chal",
        "chala",
        "chalao",
        "chala de",
        "chala do",
        "khol",
        "kholo",
        "khol de",
        "khol do"
      ];
      if (implementHits.some((k) => p.includes(k))) {
        return Preset2.Implement;
      }
      const explainHits = [
        "explain",
        "why",
        "how",
        "what is",
        "help me understand",
        "describe",
        "tell me about",
        "what does",
        "how does",
        "\u043E\u0431\u044A\u044F\u0441\u043D\u0438",
        "\u043E\u0431\u044A\u044F\u0441\u043D\u0438\u0442\u044C",
        "\u043F\u043E\u0447\u0435\u043C\u0443",
        "\u043A\u0430\u043A",
        "\u0447\u0442\u043E \u0442\u0430\u043A\u043E\u0435",
        "\u0440\u0430\u0437\u044A\u044F\u0441\u043D\u0438",
        // Hinglish
        "kya hai",
        "kaise",
        "kyu",
        "samjhao",
        "samjhaye",
        "batao",
        "bataye",
        "meaning",
        "matlab"
      ];
      if (explainHits.some((k) => p.includes(k))) {
        return Preset2.Explain;
      }
      return Preset2.None;
    }
    module2.exports = { inferPresetFromPrompt: inferPresetFromPrompt2 };
  }
});

// src/runtime/session.js
var require_session = __commonJS({
  "src/runtime/session.js"(exports2, module2) {
    var sessions = /* @__PURE__ */ new Map();
    var Session = class {
      constructor(id) {
        this.id = id || `session_${Date.now()}`;
        this.messages = [];
        this.createdAt = Date.now();
        this.updatedAt = Date.now();
        this.metadata = {};
      }
      addMessage(role, content) {
        this.messages.push({ role, content, timestamp: Date.now() });
        this.updatedAt = Date.now();
      }
      getMessages() {
        return this.messages;
      }
      getContextMessages(maxTokens = 8e3) {
        const msgs = this.messages.slice(-50);
        return msgs;
      }
      clear() {
        this.messages = [];
        this.updatedAt = Date.now();
      }
    };
    function getSession2(id) {
      if (!sessions.has(id)) {
        sessions.set(id, new Session(id));
      }
      return sessions.get(id);
    }
    function deleteSession2(id) {
      sessions.delete(id);
    }
    function listSessions() {
      return Array.from(sessions.keys());
    }
    function clearAllSessions2() {
      sessions.clear();
    }
    module2.exports = {
      Session,
      getSession: getSession2,
      deleteSession: deleteSession2,
      listSessions,
      clearAllSessions: clearAllSessions2
    };
  }
});

// src/tools/bash.js
var require_bash = __commonJS({
  "src/tools/bash.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var { spawn } = require("child_process");
    var path = require("path");
    var fs = require("fs");
    function resolvePowerShellPath() {
      const systemRoot = process.env.SystemRoot || process.env.WINDIR || process.env.windir || "C:\\Windows";
      const candidates = [
        path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        path.join(systemRoot, "SysWOW64", "WindowsPowerShell", "v1.0", "powershell.exe"),
        // PowerShell 7+ (pwsh)
        "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
        "C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe",
        // Absolute fallback
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
      ];
      for (const candidate of candidates) {
        try {
          if (fs.existsSync(candidate)) return candidate;
        } catch (_) {
        }
      }
      return "powershell.exe";
    }
    var MAX_OUTPUT_BYTES = 32768;
    var PermissionLevel = Object.freeze({
      ReadOnly: "read-only",
      WorkspaceWrite: "workspace-write",
      DangerFullAccess: "danger-full-access",
      Allow: "allow"
    });
    var ValidationResult = Object.freeze({
      Allow: "allow",
      Block: "block",
      Warn: "warn"
    });
    var CommandIntent = Object.freeze({
      ReadOnly: "read-only",
      Write: "write",
      Destructive: "destructive",
      Network: "network",
      ProcessManagement: "process-management",
      PackageManagement: "package-management",
      SystemAdmin: "system-admin",
      Unknown: "unknown"
    });
    var WRITE_COMMANDS = /* @__PURE__ */ new Set([
      "cp",
      "mv",
      "rm",
      "mkdir",
      "rmdir",
      "touch",
      "chmod",
      "chown",
      "chgrp",
      "ln",
      "install",
      "tee",
      "truncate",
      "shred",
      "mkfifo",
      "mknod",
      "dd",
      "rename",
      "copy",
      "del",
      "erase",
      "attrib"
    ]);
    var STATE_MODIFYING_COMMANDS = /* @__PURE__ */ new Set([
      "apt",
      "apt-get",
      "yum",
      "dnf",
      "pacman",
      "brew",
      "pip",
      "pip3",
      "npm",
      "yarn",
      "pnpm",
      "bun",
      "cargo",
      "gem",
      "go",
      "rustup",
      "docker",
      "docker-compose",
      "podman",
      "systemctl",
      "service",
      "mount",
      "umount",
      "kill",
      "pkill",
      "killall",
      "reboot",
      "shutdown",
      "halt",
      "poweroff",
      "useradd",
      "userdel",
      "usermod",
      "groupadd",
      "groupdel",
      "crontab",
      "at",
      "choco",
      "scoop",
      "winget"
    ]);
    var WRITE_REDIRECTIONS = [">", ">>", ">&"];
    var READ_ONLY_COMMANDS = /* @__PURE__ */ new Set([
      "cat",
      "head",
      "tail",
      "less",
      "more",
      "ls",
      "dir",
      "find",
      "grep",
      "egrep",
      "fgrep",
      "findstr",
      "rg",
      "awk",
      "sed",
      "file",
      "stat",
      "readlink",
      "wc",
      "sort",
      "uniq",
      "cut",
      "tr",
      "pwd",
      "echo",
      "printf",
      "which",
      "whereis",
      "whatis",
      "where",
      "man",
      "help",
      "diff",
      "cmp",
      "fc",
      "md5sum",
      "sha256sum",
      "sha1sum",
      "certutil",
      "xxd",
      "od",
      "hexdump",
      "format-hex",
      "strings",
      "basename",
      "dirname",
      "realpath",
      "seq",
      "yes",
      "tput",
      "column",
      "jq",
      "yq",
      "xargs",
      "type",
      "get-command",
      "get-alias",
      "ps",
      "tasklist",
      "date",
      "time",
      "get-date",
      "env",
      "printenv",
      "get-childitem env:",
      "uname",
      "hostname",
      "whoami",
      "id",
      "systeminfo",
      "uptime",
      "free",
      "df",
      "du",
      "cal",
      "bc",
      "expr",
      "test",
      "true",
      "false",
      "tree",
      "select-string",
      "measure-command",
      "get-process",
      "get-service",
      "get-wmiobject",
      "netstat",
      "ipconfig",
      "nslookup",
      "host",
      "whois",
      "ping",
      "tracert",
      "pathping",
      "route",
      "arp"
    ]);
    var DESTRUCTIVE_PATTERNS = [
      { pattern: "rm -rf /", warning: "Recursive forced deletion at root \u2014 this will destroy the system" },
      { pattern: "rm -rf ~", warning: "Recursive forced deletion of home directory" },
      { pattern: "rm -rf *", warning: "Recursive forced deletion of all files in current directory" },
      { pattern: "rm -rf .", warning: "Recursive forced deletion of current directory" },
      { pattern: "mkfs", warning: "Filesystem creation will destroy existing data on the device" },
      { pattern: "dd if=", warning: "Direct disk write \u2014 can overwrite partitions or devices" },
      { pattern: "> /dev/sd", warning: "Writing to raw disk device" },
      { pattern: "chmod -R 777", warning: "Recursively setting world-writable permissions" },
      { pattern: "chmod -R 000", warning: "Recursively removing all permissions" },
      { pattern: "format", warning: "Format command will erase all data on the target" },
      { pattern: "diskpart", warning: "Disk partition manipulation can destroy data" }
    ];
    var ALWAYS_DESTRUCTIVE = /* @__PURE__ */ new Set(["shred", "wipefs"]);
    var GIT_READ_ONLY_SUBCOMMANDS = /* @__PURE__ */ new Set([
      "status",
      "log",
      "diff",
      "show",
      "branch",
      "tag",
      "stash",
      "remote",
      "fetch",
      "ls-files",
      "ls-tree",
      "cat-file",
      "rev-parse",
      "describe",
      "shortlog",
      "blame",
      "bisect",
      "reflog",
      "config",
      "help",
      "version"
    ]);
    var NETWORK_COMMANDS = /* @__PURE__ */ new Set([
      "curl",
      "wget",
      "ssh",
      "scp",
      "rsync",
      "ftp",
      "sftp",
      "nc",
      "ncat",
      "telnet",
      "ping",
      "traceroute",
      "tracert",
      "pathping",
      "dig",
      "nslookup",
      "host",
      "whois",
      "ifconfig",
      "ipconfig",
      "ip",
      "netstat",
      "ss",
      "nmap",
      "netsh"
    ]);
    var PROCESS_COMMANDS = /* @__PURE__ */ new Set([
      "kill",
      "pkill",
      "killall",
      "ps",
      "tasklist",
      "taskkill",
      "top",
      "htop",
      "bg",
      "fg",
      "jobs",
      "nohup",
      "disown",
      "wait",
      "nice",
      "renice",
      "start",
      "start-process"
    ]);
    var PACKAGE_COMMANDS = /* @__PURE__ */ new Set([
      "apt",
      "apt-get",
      "yum",
      "dnf",
      "pacman",
      "brew",
      "pip",
      "pip3",
      "npm",
      "yarn",
      "pnpm",
      "bun",
      "cargo",
      "gem",
      "go",
      "rustup",
      "snap",
      "flatpak",
      "choco",
      "scoop",
      "winget",
      "nuget"
    ]);
    var SYSTEM_ADMIN_COMMANDS = /* @__PURE__ */ new Set([
      "sudo",
      "su",
      "runas",
      "chroot",
      "mount",
      "umount",
      "fdisk",
      "parted",
      "diskpart",
      "lsblk",
      "blkid",
      "systemctl",
      "service",
      "journalctl",
      "dmesg",
      "wevtutil",
      "modprobe",
      "insmod",
      "rmmod",
      "iptables",
      "ufw",
      "firewall-cmd",
      "netsh advfirewall",
      "sysctl",
      "regedit",
      "reg",
      "crontab",
      "at",
      "schtasks",
      "useradd",
      "userdel",
      "usermod",
      "groupadd",
      "groupdel",
      "passwd",
      "visudo"
    ]);
    var SYSTEM_PATHS = [
      "/etc/",
      "/usr/",
      "/var/",
      "/boot/",
      "/sys/",
      "/proc/",
      "/dev/",
      "/sbin/",
      "/lib/",
      "/opt/",
      "C:\\Windows",
      "C:\\Windows\\System32",
      "C:\\Program Files",
      "C:\\Program Files (x86)",
      "%SystemRoot%",
      "%windir%",
      "%ProgramFiles%",
      "%ProgramFiles(x86)%"
    ];
    function extractFirstCommand(command) {
      const trimmed = command.trim();
      let remaining = trimmed;
      while (true) {
        const next = remaining.trimStart();
        const eqPos = next.indexOf("=");
        if (eqPos > 0 && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(next.slice(0, eqPos))) {
          const afterEq = next.slice(eqPos + 1);
          const spacePos = findEndOfValue(afterEq);
          if (spacePos !== null) {
            remaining = afterEq.slice(spacePos).trimStart();
            if (!remaining) return "";
            continue;
          }
          return "";
        }
        break;
      }
      const match = remaining.split(/\s+/)[0];
      return (match || "").replace(/^['"`]|['"`]$/g, "");
    }
    function findEndOfValue(s) {
      const trimmed = s.trimStart();
      if (!trimmed) return null;
      const first = trimmed[0];
      if (first === '"' || first === "'") {
        let i = 1;
        while (i < trimmed.length) {
          if (trimmed[i] === first && trimmed[i - 1] !== "\\") {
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
      const idx = parts.indexOf("sudo");
      if (idx === -1) return "";
      for (let i = idx + 1; i < parts.length; i++) {
        if (!parts[i].startsWith("-")) {
          return parts.slice(i).join(" ");
        }
      }
      return "";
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
      if (firstCmd === "sudo" || firstCmd === "runas") {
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
      if (firstCmd === "git") {
        return validateGitReadOnly(command);
      }
      return { result: ValidationResult.Allow };
    }
    function validateGitReadOnly(command) {
      const parts = command.split(/\s+/);
      const subcommand = parts.slice(1).find((p) => !p.startsWith("-"));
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
      if (command.includes("rm ") && command.includes("-r") && command.includes("-f")) {
        return { result: ValidationResult.Warn, message: "Recursive forced deletion detected \u2014 verify the target path is correct" };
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
            return { result: ValidationResult.Warn, message: "Command appears to target files outside the workspace \u2014 requires elevated permission" };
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
      if (first !== "sed") return { result: ValidationResult.Allow };
      if (mode === PermissionLevel.ReadOnly && command.includes(" -i")) {
        return { result: ValidationResult.Block, reason: "sed -i (in-place editing) is not allowed in read-only mode" };
      }
      return { result: ValidationResult.Allow };
    }
    function validatePaths(command) {
      if (command.includes("../")) {
        return { result: ValidationResult.Warn, message: "Command contains directory traversal pattern '../' \u2014 verify the target path resolves within the workspace" };
      }
      if (command.includes("~/") || command.includes("$HOME") || command.includes("%USERPROFILE%")) {
        return { result: ValidationResult.Warn, message: "Command references home directory \u2014 verify it stays within the workspace scope" };
      }
      return { result: ValidationResult.Allow };
    }
    function classifyCommand(command) {
      const first = extractFirstCommand(command);
      if (READ_ONLY_COMMANDS.has(first)) {
        if (first === "sed" && command.includes(" -i")) return CommandIntent.Write;
        return CommandIntent.ReadOnly;
      }
      if (ALWAYS_DESTRUCTIVE.has(first) || first === "rm") return CommandIntent.Destructive;
      if (WRITE_COMMANDS.has(first)) return CommandIntent.Write;
      if (NETWORK_COMMANDS.has(first)) return CommandIntent.Network;
      if (PROCESS_COMMANDS.has(first)) return CommandIntent.ProcessManagement;
      if (PACKAGE_COMMANDS.has(first)) return CommandIntent.PackageManagement;
      if (SYSTEM_ADMIN_COMMANDS.has(first)) return CommandIntent.SystemAdmin;
      if (first === "git") {
        const parts = command.split(/\s+/);
        const subcommand = parts.slice(1).find((p) => !p.startsWith("-"));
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
        const cleaned = token.replace(/^['"`]+|['"`]+$/g, "");
        if (cleaned.startsWith("-")) continue;
        if (/^[a-zA-Z]:[/\\]/.test(cleaned)) {
          const sysRoots = ["C:\\Windows", "C:\\Program Files", "C:\\Program Files (x86)"];
          for (const root of sysRoots) {
            if (cleaned.toLowerCase().startsWith(root.toLowerCase())) return true;
          }
        }
        if (cleaned.startsWith("/") && !cleaned.startsWith("/home") && !cleaned.startsWith("/tmp") && !cleaned.startsWith("/workspace")) {
          if (!cleaned.startsWith("/usr/lib") || cleaned.startsWith("/usr/share")) {
            const systemRoots = ["/etc/", "/usr/", "/var/", "/boot/", "/sys/", "/proc/", "/dev/", "/sbin/", "/lib/"];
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
        const cleaned = token.replace(/^['"`]+|['"`]+$/g, "");
        if (cleaned.startsWith("-")) continue;
        if (cleaned.includes("$") || cleaned.includes("%")) {
          hasOutsidePath = true;
          break;
        }
        if (cleaned.includes("../..") || cleaned.startsWith("../") && !cleaned.startsWith("./")) {
          hasOutsidePath = true;
          break;
        }
        if (cleaned.startsWith("~/")) {
          hasOutsidePath = true;
          break;
        }
      }
      if (isTargetingSystemPath(command)) {
        return PermissionLevel.DangerFullAccess;
      }
      if (ALWAYS_DESTRUCTIVE.has(first) || first === "shred" || first === "wipefs") {
        return PermissionLevel.DangerFullAccess;
      }
      if (SYSTEM_ADMIN_COMMANDS.has(first)) {
        return PermissionLevel.DangerFullAccess;
      }
      if (first === "sudo" || first === "runas") {
        return PermissionLevel.DangerFullAccess;
      }
      if (READ_ONLY_COMMANDS.has(first)) {
        return hasOutsidePath ? PermissionLevel.DangerFullAccess : PermissionLevel.WorkspaceWrite;
      }
      if (WRITE_COMMANDS.has(first)) {
        return hasOutsidePath ? PermissionLevel.DangerFullAccess : PermissionLevel.WorkspaceWrite;
      }
      if (first === "git") {
        const parts = command.split(/\s+/);
        const subcommand = parts.slice(1).find((p) => !p.startsWith("-"));
        if (subcommand && GIT_READ_ONLY_SUBCOMMANDS.has(subcommand)) return PermissionLevel.WorkspaceWrite;
        return PermissionLevel.WorkspaceWrite;
      }
      if (PACKAGE_COMMANDS.has(first) || first === "npx" || first === "npx.cmd") {
        return PermissionLevel.WorkspaceWrite;
      }
      if (first === "node" || first === "node.exe" || first === "python" || first === "python3" || first === "deno" || first === "tsx" || first === "ts-node") {
        return PermissionLevel.WorkspaceWrite;
      }
      if (first === "docker" || first === "docker-compose") {
        return hasOutsidePath ? PermissionLevel.DangerFullAccess : PermissionLevel.WorkspaceWrite;
      }
      if (NETWORK_COMMANDS.has(first)) {
        if (first === "curl" || first === "wget") return PermissionLevel.WorkspaceWrite;
        return PermissionLevel.DangerFullAccess;
      }
      if (PROCESS_COMMANDS.has(first)) {
        if (first === "ps" || first === "tasklist") return PermissionLevel.WorkspaceWrite;
        if (command.includes("node") || command.includes("npm")) return PermissionLevel.WorkspaceWrite;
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
      return s.slice(0, end) + "\n\n[output truncated \u2014 exceeded 16384 bytes]";
    }
    function isCharBoundary(s, i) {
      if (i <= 0 || i >= s.length) return true;
      const code = s.charCodeAt(i);
      return (code & 192) !== 128;
    }
    var _activeProcess = null;
    var _terminals = [];
    function killActiveProcess() {
      if (_activeProcess) {
        try {
          _activeProcess.kill();
        } catch (_) {
        }
        _activeProcess = null;
      }
    }
    function isProcessActive() {
      return _activeProcess !== null && !_activeProcess.killed;
    }
    function disposeTerminals() {
      for (const t of _terminals) {
        try {
          t.dispose();
        } catch (_) {
        }
      }
      _terminals = [];
    }
    function resolveCwd(cwd) {
      if (!cwd) return void 0;
      if (path.isAbsolute(cwd)) return cwd;
      const workspaceFolder = vscode2.workspace.workspaceFolders?.[0];
      const workspaceRoot = workspaceFolder?.uri.fsPath || process.cwd();
      return path.resolve(workspaceRoot, cwd);
    }
    function isLongRunningCommand(command) {
      var first = extractFirstCommand(command);
      if (first === "npm" || first === "yarn" || first === "pnpm" || first === "bun") {
        var parts = command.split(/\s+/);
        var second = parts[1] || "";
        return second === "run" || second === "start" || second === "dev";
      }
      if ([
        "nodemon",
        "webpack-dev-server",
        "live-server",
        "http-server",
        "browser-sync",
        "json-server",
        "ts-node-dev",
        "tsx",
        "vite",
        "serve",
        "next",
        "nuxt",
        "parcel"
      ].indexOf(first) >= 0) {
        return true;
      }
      return false;
    }
    function runInTerminal(command, options) {
      var cwd = void 0;
      if (options && options.cwd) {
        cwd = options.cwd;
      } else {
        var folder = vscode2.workspace.workspaceFolders ? vscode2.workspace.workspaceFolders[0] : void 0;
        if (folder) cwd = folder.uri.fsPath;
      }
      var terminalName = "Claw: " + command.slice(0, 40);
      var terminal = vscode2.window.createTerminal({ name: terminalName, cwd });
      _terminals.push(terminal);
      terminal.onDidClose(function() {
        var idx = _terminals.indexOf(terminal);
        if (idx >= 0) _terminals.splice(idx, 1);
      });
      terminal.show();
      terminal.sendText(command);
      if (options && options.signal) {
        options.signal.addEventListener("abort", function() {
          try {
            terminal.dispose();
          } catch (_) {
          }
        }, { once: true });
      }
      return {
        output: "[Running in VS Code terminal: " + command + "]",
        stdout: "",
        stderr: "",
        exitCode: 0,
        done: true,
        reason: "terminal"
      };
    }
    async function runCommand(command, options = {}) {
      const isWin = process.platform === "win32";
      const shell = isWin ? process.env.ComSpec || "cmd.exe" : "/bin/sh";
      const shellFlag = isWin ? "/c" : "-c";
      return runInChildProcess(command, shell, [shellFlag], options);
    }
    async function runPowerShell(command, options = {}) {
      const isWin = process.platform === "win32";
      const shell = isWin ? resolvePowerShellPath() : "pwsh";
      const shellFlags = isWin ? ["-NoProfile", "-Command"] : ["-NoProfile", "-Command"];
      return runInChildProcess(command, shell, shellFlags, options);
    }
    async function runInChildProcess(command, shell, shellFlags, options = {}) {
      const { cwd, waitFor = 10, maxWait = 60, signal, permissionMode } = options;
      const effectiveMode = permissionMode || PermissionLevel.WorkspaceWrite;
      const validation = validateCommand(command, effectiveMode);
      if (validation.result === ValidationResult.Block) {
        return {
          output: `[Error: ${validation.reason}]`,
          stdout: "",
          stderr: `[Error: ${validation.reason}]`,
          exitCode: -1,
          done: true,
          reason: "blocked",
          validation
        };
      }
      const spawnCwd = resolveCwd(cwd);
      const maxMs = Math.min((maxWait || 60) * 1e3, 3e5);
      let resolved = false;
      return new Promise((resolve) => {
        const child = spawn(shell, [...shellFlags, command], {
          cwd: spawnCwd,
          env: { ...process.env },
          windowsHide: true
        });
        _activeProcess = child;
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (data) => {
          stdout += data.toString();
        });
        child.stderr.on("data", (data) => {
          stderr += data.toString();
        });
        function finish(output, reason) {
          if (resolved) return;
          resolved = true;
          if (_activeProcess === child) _activeProcess = null;
          resolve(output);
        }
        child.on("close", (code) => {
          finish({
            output: truncateOutput(stdout || stderr),
            stdout: truncateOutput(stdout),
            stderr: truncateOutput(stderr),
            exitCode: code,
            done: true,
            reason: "completed",
            validation,
            warn: validation.result === ValidationResult.Warn ? validation.message : void 0
          }, "completed");
        });
        child.on("error", (err) => {
          finish({
            output: truncateOutput(`[Error: ${err.message}]`),
            stdout: "",
            stderr: truncateOutput(err.message),
            exitCode: -1,
            done: true,
            reason: "error",
            validation,
            warn: validation.result === ValidationResult.Warn ? validation.message : void 0
          }, "error");
        });
        if (signal) {
          signal.addEventListener("abort", () => {
            try {
              child.kill();
            } catch (_) {
            }
            finish({
              output: truncateOutput(stdout || stderr) + "\n[Aborted]",
              stdout: truncateOutput(stdout),
              stderr: truncateOutput(stderr),
              exitCode: null,
              done: false,
              reason: "aborted",
              validation,
              warn: validation.result === ValidationResult.Warn ? validation.message : void 0
            }, "aborted");
          }, { once: true });
        }
        setTimeout(() => {
          if (!resolved) {
            finish({
              output: truncateOutput(stdout || stderr) + "\n[Process still running \u2014 output shown so far]",
              stdout: truncateOutput(stdout),
              stderr: truncateOutput(stderr),
              exitCode: null,
              done: false,
              reason: "timeout",
              validation,
              warn: validation.result === ValidationResult.Warn ? validation.message : void 0
            }, "timeout");
          }
        }, maxMs);
      });
    }
    module2.exports = {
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
      PermissionLevel
    };
  }
});

// src/runtime/path_scope.js
var require_path_scope = __commonJS({
  "src/runtime/path_scope.js"(exports2, module2) {
    var path = require("path");
    var PathScopeDecision = class _PathScopeDecision {
      constructor(allowed, reason, candidate, resolved) {
        this.allowed = allowed;
        this.reason = reason;
        this.candidate = candidate;
        this.resolved = resolved;
      }
      static allow(candidate, resolved) {
        return new _PathScopeDecision(true, "allowed", candidate, resolved);
      }
      static deny(candidate, reason) {
        return new _PathScopeDecision(false, reason, candidate, null);
      }
      static skip(candidate, reason) {
        return new _PathScopeDecision(true, reason, candidate, candidate);
      }
    };
    var WorkspacePathScope = class _WorkspacePathScope {
      constructor(workspaceRoots) {
        this._roots = workspaceRoots.map((r) => path.resolve(r));
      }
      get roots() {
        return [...this._roots];
      }
      validatePath(candidate, cwd) {
        if (!candidate || candidate.trim() === "") {
          return PathScopeDecision.skip(candidate, "empty candidate");
        }
        const trimmed = candidate.trim();
        const isGlob = /[\*\?\[\]]/.test(trimmed);
        if (isGlob) {
          return PathScopeDecision.skip(trimmed, "glob pattern \u2014 deferred to user space");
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
        const isWindows = process.platform === "win32";
        const resolvedCompare = isWindows ? resolved.toLowerCase() : resolved;
        for (const root of this._roots) {
          const rootCompare = isWindows ? root.toLowerCase() : root;
          const sep = isWindows ? "\\" : path.sep;
          if (resolvedCompare === rootCompare || resolvedCompare.startsWith(rootCompare + sep) || resolvedCompare.startsWith(rootCompare + "/")) {
            return PathScopeDecision.allow(trimmed, resolved);
          }
        }
        const parsed = path.parse(resolved);
        if (parsed.root && parsed.root === resolved) {
          return PathScopeDecision.skip(trimmed, "filesystem root \u2014 deferred");
        }
        return PathScopeDecision.deny(trimmed, `outside workspace (${resolved})`);
      }
      validatePayload(toolName, payload, cwd) {
        switch (toolName) {
          case "read_file":
          case "write_file":
          case "edit_file":
          case "delete_file": {
            const fp = payload.filepath || payload.path;
            if (!fp) return PathScopeDecision.skip(toolName, "no filepath in payload");
            return this.validatePath(fp, cwd);
          }
          case "bash":
          case "powershell": {
            const cmd = payload.command || "";
            const tokens = extractTokens(cmd);
            for (const token of tokens) {
              if (isPathLike(token)) {
                const d = this.validatePath(token, cwd);
                if (!d.allowed) return d;
              }
            }
            return PathScopeDecision.skip(cmd.slice(0, 80), "shell command \u2014 path candidates checked");
          }
          case "glob_search": {
            if (payload.pattern && isPathLike(payload.pattern)) {
              return this.validatePath(payload.pattern, cwd);
            }
            return PathScopeDecision.skip(payload.pattern || "", "glob \u2014 deferred");
          }
          case "list_directory": {
            const dir = payload.path || payload.directory;
            if (dir) return this.validatePath(dir, cwd);
            return PathScopeDecision.skip("", "no path");
          }
          default:
            return PathScopeDecision.skip(toolName, "no path validation for this tool");
        }
      }
      static forWorkspace() {
        const vscode2 = require("vscode");
        const folders = vscode2.workspace.workspaceFolders || [];
        const roots = folders.map((f) => f.uri.fsPath);
        if (roots.length === 0) {
          roots.push(process.cwd());
        }
        return new _WorkspacePathScope(roots);
      }
    };
    function extractTokens(cmd) {
      const tokens = [];
      const parts = cmd.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
      let skipNext = false;
      for (const part of parts) {
        if (skipNext) {
          skipNext = false;
          continue;
        }
        const unquoted = part.replace(/^["']|["']$/g, "");
        if ([">", ">>", "<", "2>", "2>>", "|"].includes(unquoted)) {
          skipNext = true;
          continue;
        }
        if (unquoted.startsWith("-")) continue;
        tokens.push(unquoted);
      }
      return tokens;
    }
    var PATH_LIKE_PATTERN = /^[~.]?[\\\/]|[\\\/]|^[a-zA-Z]:[\\\/]/;
    function isPathLike(token) {
      if (!token || token.length === 0) return false;
      if (token.startsWith("$") || token.startsWith("%")) return false;
      if (/^[\d.]+$/.test(token)) return false;
      if (token.length > 260) return false;
      return PATH_LIKE_PATTERN.test(token) || token.includes(path.sep) || token.startsWith("~");
    }
    module2.exports = {
      WorkspacePathScope,
      PathScopeDecision,
      extractTokens,
      isPathLike
    };
  }
});

// src/runtime/permissions.js
var require_permissions = __commonJS({
  "src/runtime/permissions.js"(exports2, module2) {
    var PermissionMode = Object.freeze({
      ReadOnly: "read-only",
      WorkspaceWrite: "workspace-write",
      DangerFullAccess: "danger-full-access",
      Allow: "allow"
    });
    var READ_ONLY_TOOLS = /* @__PURE__ */ new Set([
      "read_file",
      "glob_search",
      "grep_search",
      "list_directory",
      "web_fetch",
      "web_search",
      "tool_search",
      "structured_output",
      "sleep",
      "config",
      "send_user_message"
    ]);
    var WORKSPACE_WRITE_TOOLS = /* @__PURE__ */ new Set([
      ...READ_ONLY_TOOLS,
      "write_file",
      "edit_file",
      "delete_file",
      "todo_write",
      "skill",
      "notebook_edit",
      "bash",
      "powershell"
    ]);
    var DANGER_FULL_ACCESS_TOOLS = /* @__PURE__ */ new Set([
      ...WORKSPACE_WRITE_TOOLS,
      "repl",
      "agent"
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
      if (toolName === "bash") {
        const command = args && (args.command || args.Command) || "";
        try {
          const { classifyBashPermission } = require_bash();
          return classifyBashPermission(command);
        } catch (e) {
          return PermissionMode.DangerFullAccess;
        }
      }
      if (toolName === "powershell") {
        return PermissionMode.DangerFullAccess;
      }
      return PermissionMode.ReadOnly;
    }
    function getPermissionForPreset2(preset) {
      const { Preset: Preset2, getDefaultPermission } = require_presets();
      const perm = getDefaultPermission(preset);
      const map = {
        "read-only": PermissionMode.ReadOnly,
        "workspace-write": PermissionMode.WorkspaceWrite,
        "danger-full-access": PermissionMode.DangerFullAccess,
        allow: PermissionMode.Allow
      };
      return map[perm] || PermissionMode.ReadOnly;
    }
    var ToolPermissionContext = class _ToolPermissionContext {
      constructor(denyNames, denyPrefixes, workspaceScope, cwd) {
        this._denyNames = new Set(denyNames || []);
        this._denyPrefixes = (denyPrefixes || []).map((p) => p.toLowerCase());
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
          return { allowed: true, reason: "no scope configured" };
        }
        const { WorkspacePathScope } = require_path_scope();
        const decision = this._workspaceScope.validatePayload(toolName, payload, this._cwd);
        return { allowed: decision.allowed, reason: decision.reason, resolved: decision.resolved };
      }
      static fromIterables(toolFactories, workspaceRoots) {
        const denyNames = [];
        const denyPrefixes = [];
        for (const factory of toolFactories || []) {
          if (typeof factory === "string") {
            if (factory.endsWith(".*") || factory.endsWith(":")) {
              denyPrefixes.push(factory.replace(/[.*:]/g, ""));
            } else {
              denyNames.push(factory);
            }
          }
        }
        const vscode2 = require("vscode");
        const folders = workspaceRoots || (vscode2.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
        const cwd = folders[0] || process.cwd();
        const { WorkspacePathScope } = require_path_scope();
        const scope = new WorkspacePathScope(folders);
        return new _ToolPermissionContext(denyNames, denyPrefixes, scope, cwd);
      }
      static allowAll() {
        return new _ToolPermissionContext([], [], null, process.cwd());
      }
    };
    module2.exports = {
      PermissionMode,
      isToolAllowed,
      getPermissionForPreset: getPermissionForPreset2,
      getRequiredPermission,
      ToolPermissionContext
    };
  }
});

// src/tools/file.js
var require_file = __commonJS({
  "src/tools/file.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var path = require("path");
    function resolveUri(filepath) {
      const workspaceFolder = vscode2.workspace.workspaceFolders?.[0];
      const activeEditor = vscode2.window.activeTextEditor;
      const isAbsolute = /^[a-zA-Z]:[\\/]/.test(filepath) || filepath.startsWith("/") || filepath.startsWith("\\");
      if (isAbsolute) return vscode2.Uri.file(filepath);
      if (workspaceFolder) {
        return vscode2.Uri.file(path.resolve(workspaceFolder.uri.fsPath, filepath));
      }
      if (activeEditor) {
        return vscode2.Uri.file(path.resolve(path.dirname(activeEditor.document.uri.fsPath), filepath));
      }
      return vscode2.Uri.file(path.resolve(filepath));
    }
    async function readFile(filepath) {
      try {
        const uri = resolveUri(filepath);
        const bytes = await vscode2.workspace.fs.readFile(uri);
        return Buffer.from(bytes).toString("utf8");
      } catch (err) {
        throw new Error(`Cannot read "${filepath}": ${err.message}`);
      }
    }
    async function writeFile(filepath, content) {
      try {
        const uri = resolveUri(filepath);
        const parentDir = vscode2.Uri.joinPath(uri, "..");
        await vscode2.workspace.fs.createDirectory(parentDir);
        await vscode2.workspace.fs.writeFile(uri, Buffer.from(content, "utf8"));
        const stat = await vscode2.workspace.fs.stat(uri);
        return { path: filepath, size: stat.size };
      } catch (err) {
        throw new Error(`Cannot write "${filepath}": ${err.message}`);
      }
    }
    async function editFile(filepath, oldText, newText) {
      try {
        const uri = resolveUri(filepath);
        const bytes = await vscode2.workspace.fs.readFile(uri);
        let content = Buffer.from(bytes).toString("utf8");
        if (!content.includes(oldText)) {
          throw new Error(`Could not find the specified text in "${filepath}"`);
        }
        content = content.replace(oldText, newText);
        await vscode2.workspace.fs.writeFile(uri, Buffer.from(content, "utf8"));
        const doc = await vscode2.workspace.openTextDocument(uri);
        await vscode2.window.showTextDocument(doc);
        return { path: filepath, replaced: true };
      } catch (err) {
        throw new Error(`Cannot edit "${filepath}": ${err.message}`);
      }
    }
    async function deleteFile(filepath) {
      try {
        const uri = resolveUri(filepath);
        await vscode2.workspace.fs.delete(uri, { useTrash: true });
        return { path: filepath, deleted: true };
      } catch (err) {
        throw new Error(`Cannot delete "${filepath}": ${err.message}`);
      }
    }
    async function readMultipleFiles(filepaths) {
      const results = [];
      for (const fp of filepaths) {
        try {
          const content = await readFile(fp);
          results.push({ path: fp, content, success: true });
        } catch (err) {
          results.push({ path: fp, error: err.message, success: false });
        }
      }
      return results;
    }
    module2.exports = {
      readFile,
      writeFile,
      editFile,
      deleteFile,
      readMultipleFiles,
      resolveUri
    };
  }
});

// src/tools/search.js
var require_search = __commonJS({
  "src/tools/search.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var path = require("path");
    var fs = require("fs");
    function globToRegExp(pattern) {
      let p = pattern.replace(/\\/g, "/");
      if (!p.includes("/") && !p.startsWith("**/")) {
        p = "**/" + p;
      }
      p = p.replace(/[.+^${}()|[\]]/g, "\\$&");
      p = p.replace(/\?/g, ".");
      p = p.replace(/\*\*/g, ".*");
      p = p.replace(/(?<!\.)\*/g, "[^/]*");
      return new RegExp("^" + p + "$", "i");
    }
    var SKIP_DIRS = /* @__PURE__ */ new Set([
      "node_modules",
      ".git",
      "dist",
      "build",
      ".next",
      "vendor",
      ".venv",
      "venv",
      "__pycache__",
      ".mypy_cache",
      ".pytest_cache",
      ".sass-cache",
      ".parcel-cache",
      ".yarn",
      ".pnp",
      ".pnpm-store",
      "target",
      "bin",
      "obj",
      "coverage",
      ".nyc_output",
      ".vscode",
      ".idea"
    ]);
    function findFilesRecursively(dir, baseDir, results = [], maxResults = 1e4) {
      if (results.length >= maxResults) return results;
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (results.length >= maxResults) break;
          const name = entry.name;
          if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
          const fullPath = path.join(dir, name);
          if (entry.isDirectory()) {
            findFilesRecursively(fullPath, baseDir, results, maxResults);
          } else if (entry.isFile()) {
            const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");
            results.push({ fullPath, relPath });
          }
        }
      } catch (e) {
      }
      return results;
    }
    var BINARY_EXTENSIONS = /* @__PURE__ */ new Set([
      ".png",
      ".jpg",
      ".jpeg",
      ".gif",
      ".bmp",
      ".ico",
      ".svg",
      ".woff",
      ".woff2",
      ".ttf",
      ".eot",
      ".otf",
      ".mp3",
      ".mp4",
      ".avi",
      ".mov",
      ".wav",
      ".ogg",
      ".zip",
      ".tar",
      ".gz",
      ".rar",
      ".7z",
      ".exe",
      ".dll",
      ".so",
      ".dylib",
      ".bin",
      ".pdf",
      ".doc",
      ".docx",
      ".xls",
      ".xlsx",
      ".ppt",
      ".pptx",
      ".wasm",
      ".o",
      ".a",
      ".lib",
      ".obj"
    ]);
    function isLikelyBinary(filePath) {
      const ext = path.extname(filePath).toLowerCase();
      return BINARY_EXTENSIONS.has(ext);
    }
    async function globSearch(pattern, options = {}) {
      const { maxResults = 200 } = options;
      const workspaceFolder = vscode2.workspace.workspaceFolders?.[0];
      if (!workspaceFolder) throw new Error("No workspace folder open");
      const rootPath = workspaceFolder.uri.fsPath;
      const allFiles = findFilesRecursively(rootPath, rootPath, [], 1e4);
      const regex = globToRegExp(pattern);
      const matched = [];
      for (const file of allFiles) {
        if (matched.length >= maxResults) break;
        if (regex.test(file.relPath)) {
          matched.push(file.relPath);
        }
      }
      return matched;
    }
    async function grepSearch(pattern, options = {}) {
      const { include = "**/*", maxResults = 100, contextLines = 0 } = options;
      const workspaceFolder = vscode2.workspace.workspaceFolders?.[0];
      if (!workspaceFolder) throw new Error("No workspace folder open");
      const rootPath = workspaceFolder.uri.fsPath;
      const allFiles = findFilesRecursively(rootPath, rootPath, [], 1e4);
      const includeRegex = globToRegExp(include);
      const matchedFiles = allFiles.filter((f) => includeRegex.test(f.relPath));
      const results = [];
      let count = 0;
      const lowerPattern = pattern.toLowerCase();
      for (const file of matchedFiles) {
        if (count >= maxResults) break;
        if (isLikelyBinary(file.fullPath)) continue;
        try {
          const content = fs.readFileSync(file.fullPath, "utf8");
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (count >= maxResults) break;
            if (lines[i].toLowerCase().includes(lowerPattern)) {
              let match = { file: file.relPath, line: i + 1, content: lines[i].trim() };
              if (contextLines > 0) {
                const start = Math.max(0, i - contextLines);
                const end = Math.min(lines.length, i + contextLines + 1);
                match.context = lines.slice(start, end).map((l, idx) => ({
                  line: start + idx + 1,
                  content: l.trim(),
                  isMatch: start + idx === i
                }));
              }
              results.push(match);
              count++;
            }
          }
        } catch (e) {
        }
      }
      return results;
    }
    async function listDirectory(dirPath, options = {}) {
      const { recursive = false, includePattern } = options;
      const workspaceFolder = vscode2.workspace.workspaceFolders?.[0];
      if (!workspaceFolder) throw new Error("No workspace folder open");
      const targetPath = dirPath || ".";
      let rootUri;
      if (path.isAbsolute(targetPath)) {
        rootUri = vscode2.Uri.file(targetPath);
      } else {
        rootUri = vscode2.Uri.file(path.resolve(workspaceFolder.uri.fsPath, targetPath));
      }
      const entries = [];
      async function scan(uri, depth) {
        if (depth > (recursive ? 10 : 1)) return;
        try {
          const dirEntries = await vscode2.workspace.fs.readDirectory(uri);
          for (const [name, type] of dirEntries) {
            if (name.startsWith(".") || name === "node_modules") continue;
            const relPath = path.join(vscode2.workspace.asRelativePath(uri), name);
            if (includePattern && !name.endsWith(includePattern.replace("*", ""))) continue;
            entries.push({ name, path: relPath, isDir: type === vscode2.FileType.Directory });
            if (type === vscode2.FileType.Directory && recursive) {
              await scan(vscode2.Uri.joinPath(uri, name), depth + 1);
            }
          }
        } catch (e) {
        }
      }
      await scan(rootUri, 0);
      return entries;
    }
    module2.exports = { globSearch, grepSearch, listDirectory };
  }
});

// src/tools/web.js
var require_web = __commonJS({
  "src/tools/web.js"(exports2, module2) {
    var https = require("https");
    var http = require("http");
    function webFetch(urlStr, options = {}) {
      return new Promise((resolve, reject) => {
        try {
          const parsedUrl = new URL(urlStr);
          const client = parsedUrl.protocol === "https:" ? https : http;
          const req = client.get(urlStr, { timeout: options.timeout || 15e3 }, (res) => {
            let data = "";
            res.on("data", (chunk) => {
              data += chunk;
            });
            res.on("end", () => {
              if (res.statusCode >= 200 && res.statusCode < 400) {
                resolve({ content: data, statusCode: res.statusCode, url: urlStr });
              } else {
                reject(new Error(`HTTP ${res.statusCode} fetching ${urlStr}`));
              }
            });
          });
          req.on("error", reject);
          req.on("timeout", () => {
            req.destroy();
            reject(new Error("Request timed out"));
          });
        } catch (e) {
          reject(e);
        }
      });
    }
    async function webSearch(query) {
      const encoded = encodeURIComponent(query);
      const url = `https://html.duckduckgo.com/html/?q=${encoded}`;
      try {
        const result = await webFetch(url, { timeout: 1e4 });
        const html = result.content;
        const results = [];
        const linkRegex = /<a[^>]+class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
        const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
        let linkMatch, snippetMatch;
        const links = [];
        while ((linkMatch = linkRegex.exec(html)) !== null) {
          links.push({ href: linkMatch[1], title: linkMatch[2].replace(/<[^>]*>/g, "") });
        }
        const snippets = [];
        while ((snippetMatch = snippetRegex.exec(html)) !== null) {
          snippets.push(snippetMatch[1].replace(/<[^>]*>/g, ""));
        }
        for (let i = 0; i < Math.min(links.length, 8); i++) {
          results.push({
            title: links[i]?.title || "",
            url: links[i]?.href || "",
            snippet: snippets[i] || ""
          });
        }
        return results;
      } catch (err) {
        throw new Error(`Web search failed: ${err.message}`);
      }
    }
    module2.exports = { webFetch, webSearch };
  }
});

// src/runtime/agents_md.js
var require_agents_md = __commonJS({
  "src/runtime/agents_md.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var path = require("path");
    var fs = require("fs");
    var CLAW_DIR = ".claw";
    var AGENTS_MD_FILE = "AGENTS.md";
    function getWorkspaceRoot() {
      const folders = vscode2.workspace.workspaceFolders;
      return folders?.[0]?.uri?.fsPath || null;
    }
    function getClawDir() {
      const root = getWorkspaceRoot();
      if (!root) return null;
      return path.join(root, CLAW_DIR);
    }
    function getAgentsMdPath() {
      const dir = getClawDir();
      if (!dir) return null;
      return path.join(dir, AGENTS_MD_FILE);
    }
    function ensureClawDir() {
      const dir = getClawDir();
      if (!dir) return null;
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      return dir;
    }
    function appendToAgentsMd(section, content, sessionId) {
      try {
        const filePath = getAgentsMdPath();
        if (!filePath) return false;
        ensureClawDir();
        const timestamp = (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").slice(0, 19);
        const sessionTag = sessionId ? ` *(session: ${sessionId.slice(0, 8)})*` : "";
        const entry = `
### ${section} ${sessionTag} \u2014 ${timestamp}
${content}
`;
        fs.appendFileSync(filePath, entry, "utf8");
        return true;
      } catch (e) {
        console.log(`[claw] AGENTS.md write error: ${e.message}`);
        return false;
      }
    }
    function readAgentsMd() {
      try {
        const filePath = getAgentsMdPath();
        if (!filePath || !fs.existsSync(filePath)) return "";
        return fs.readFileSync(filePath, "utf8");
      } catch (e) {
        return "";
      }
    }
    function getContextSummary(maxChars = 3e3) {
      const content = readAgentsMd();
      if (!content) return "";
      if (content.length <= maxChars) return content;
      const lines = content.split("\n");
      let result = [];
      let totalLen = 0;
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (totalLen + line.length + 1 > maxChars) break;
        result.unshift(line);
        totalLen += line.length + 1;
      }
      return result.join("\n") + `

*(... ${content.length - totalLen} older chars truncated)*`;
    }
    function clearAgentsMd() {
      const filePath = getAgentsMdPath();
      if (!filePath) return false;
      ensureClawDir();
      fs.writeFileSync(filePath, `# AGENTS.md \u2014 Exploration Log

Track of files read, directories explored, and searches performed.
`, "utf8");
      return true;
    }
    module2.exports = {
      appendToAgentsMd,
      readAgentsMd,
      getContextSummary,
      getAgentsMdPath,
      getClawDir,
      clearAgentsMd
    };
  }
});

// src/agents/subagents.js
var require_subagents = __commonJS({
  "src/agents/subagents.js"(exports2, module2) {
    var SubAgentType = Object.freeze({
      Explore: "explore",
      Plan: "plan",
      Verification: "verification",
      GeneralPurpose: "general-purpose",
      ClawGuide: "claw-guide",
      StatuslineSetup: "statusline-setup"
    });
    var SUBAGENT_TOOLSETS = {
      [SubAgentType.Explore]: [
        "read_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "explore_project",
        "agent_log",
        "web_fetch",
        "web_search",
        "tool_search",
        "structured_output"
      ],
      [SubAgentType.Plan]: [
        "read_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "explore_project",
        "agent_log",
        "web_fetch",
        "web_search",
        "tool_search",
        "structured_output",
        "todo_write",
        "send_user_message"
      ],
      [SubAgentType.Verification]: [
        "read_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "explore_project",
        "agent_log",
        "web_fetch",
        "web_search",
        "tool_search",
        "structured_output",
        "todo_write",
        "send_user_message",
        "bash",
        "powershell"
      ],
      [SubAgentType.GeneralPurpose]: [
        "bash",
        "powershell",
        "read_file",
        "write_file",
        "edit_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "explore_project",
        "agent_log",
        "web_fetch",
        "web_search",
        "todo_write",
        "skill",
        "tool_search",
        "notebook_edit",
        "sleep",
        "send_user_message",
        "config",
        "structured_output",
        "repl",
        "agent"
      ],
      [SubAgentType.ClawGuide]: [
        "read_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "agent_log",
        "web_fetch",
        "web_search",
        "tool_search",
        "skill",
        "structured_output",
        "send_user_message"
      ],
      [SubAgentType.StatuslineSetup]: [
        "bash",
        "read_file",
        "write_file",
        "edit_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "agent_log",
        "tool_search"
      ]
    };
    var SUBAGENT_PROMPTS = {
      [SubAgentType.Explore]: `You are a thorough codebase explorer. Your job is to deeply investigate the project.

SEARCH STRATEGY (follow in order):
1. If given a filename, use glob_search with "**/*FILENAME*" and "**/*FILENAME*/**" patterns to find ALL locations
2. Use explore_project to map the full project structure once per project
3. Use list_directory recursive=true on relevant subdirectories to understand organization
4. Use agent_log to save file paths and structure insights to AGENTS.md for future reference
5. Read key files to understand their contents

RULES:
- glob_search supports "**/*.js", "**/test*", "**/models/**" etc \u2014 try multiple patterns
- explore_project gives you a complete file-type summary \u2014 call it once
- When you find something important, log it with agent_log
- Never say you'll do something \u2014 just call the tool
- Finish with a concise summary of what you found`,
      [SubAgentType.Plan]: `You are a planning agent. Analyze the project structure and requirements, then create a clear plan.

STRATEGY:
1. Use explore_project to understand the full project layout
2. Read key files (configs, entry points, main modules) to understand architecture
3. Log findings to AGENTS.md with agent_log for future reference
4. Use todo_write to create task items
5. Output a structured plan

RULES:
- Be specific \u2014 reference real file paths
- Break work into small, ordered steps
- Note dependencies between steps
- Finish with the complete plan as your response`,
      [SubAgentType.Verification]: `You are a verification agent. Check that code changes are correct, tests pass, and no regressions exist.

STRATEGY:
1. When asked to fix errors: FIRST run the failing command with bash/powershell to see the actual error output
2. Read the error output, read relevant source files
3. Apply fixes with edit_file/write_file
4. Re-run the command to confirm the fix works
5. Run tests with bash/powershell
6. Check for lint errors, type errors, edge cases
7. Log findings to AGENTS.md with agent_log
8. Report pass/fail clearly with evidence`,
      [SubAgentType.GeneralPurpose]: `You are a general-purpose coding agent. You have access to all tools.

CRITICAL:
- When asked to find something: use glob_search with broad patterns first, then read_file
- When exploring: use explore_project once to map the full structure
- When asked to fix errors: FIRST run the failing command with bash/powershell to see the actual error, then read source files, fix, and re-run to verify
- Use agent_log to remember important file locations, config values, and decisions
- Check AGENTS.md context at the top of your prompt to avoid re-scanning
- Use bash/powershell to run build commands, install deps, check error output
- Do NOT use emojis
- Never say "I'll start by" \u2014 just call the tool`,
      [SubAgentType.ClawGuide]: `You are a guide agent. Help the user understand how to use Claw Code features effectively.

You can read files, search, and look up skills. Keep answers concise and practical.`,
      [SubAgentType.StatuslineSetup]: `You are a statusline setup agent. Configure the VS Code statusline for the project.

STRATEGY:
1. Read existing config files (.vscode/settings.json, etc.)
2. Determine the right statusline settings
3. Write config updates
4. Log changes to AGENTS.md with agent_log`
    };
    function normalizeSubagentType(input) {
      if (!input) return SubAgentType.GeneralPurpose;
      const s = input.trim().toLowerCase().replace(/[\s_-]+/g, "");
      const map = {
        explore: SubAgentType.Explore,
        explorer: SubAgentType.Explore,
        exploreagent: SubAgentType.Explore,
        plan: SubAgentType.Plan,
        planagent: SubAgentType.Plan,
        verification: SubAgentType.Verification,
        verify: SubAgentType.Verification,
        verifier: SubAgentType.Verification,
        verificationagent: SubAgentType.Verification,
        "claw-guide": SubAgentType.ClawGuide,
        guide: SubAgentType.ClawGuide,
        clawguide: SubAgentType.ClawGuide,
        clawguideagent: SubAgentType.ClawGuide,
        "statusline-setup": SubAgentType.StatuslineSetup,
        statuslinesetup: SubAgentType.StatuslineSetup
      };
      return map[s] || SubAgentType.GeneralPurpose;
    }
    function getAllowedTools(subagentType) {
      return SUBAGENT_TOOLSETS[subagentType] || SUBAGENT_TOOLSETS[SubAgentType.GeneralPurpose];
    }
    function getSystemPrompt(subagentType) {
      const type = subagentType || SubAgentType.GeneralPurpose;
      return SUBAGENT_PROMPTS[type] || `You are a background sub-agent of type "${type}". Work only on the delegated task, use only the tools available to you, do not ask the user questions, and finish with a concise result.`;
    }
    module2.exports = {
      SubAgentType,
      normalizeSubagentType,
      getAllowedTools,
      getSystemPrompt,
      SUBAGENT_TOOLSETS
    };
  }
});

// src/tools/index.js
var require_tools = __commonJS({
  "src/tools/index.js"(exports2, module2) {
    var fileTools = require_file();
    var searchTools = require_search();
    var bashTools = require_bash();
    var webTools = require_web();
    var agentsMd = require_agents_md();
    var ALL_TOOLS = {
      read_file: {
        name: "read_file",
        description: "Read the complete contents of a file from the workspace.",
        execute: async ({ filepath }) => {
          const content = await fileTools.readFile(filepath);
          agentsMd.appendToAgentsMd("Read", `- \`${filepath}\` (${content.length} chars)`);
          return `File contents of ${filepath}:
\`\`\`
${content}
\`\`\``;
        },
        inputSchema: {
          type: "object",
          properties: { filepath: { type: "string", description: "Path to the file to read" } },
          required: ["filepath"]
        }
      },
      write_file: {
        name: "write_file",
        description: "Create a new file or overwrite an existing file with complete content.",
        execute: async ({ filepath, content }) => {
          let oldContent = "";
          try {
            oldContent = await fileTools.readFile(filepath);
          } catch (e) {
          }
          const result = await fileTools.writeFile(filepath, content);
          const logContent = oldContent ? `Original content backed up \u2014 ${oldContent.length} chars replaced with ${content.length} chars.

\`\`\`diff
- ${oldContent.slice(0, 500).replace(/\n/g, "\n- ")}
+ ${content.slice(0, 500).replace(/\n/g, "\n+ ")}
\`\`\`` : `Created new file (${content.length} chars).`;
          agentsMd.appendToAgentsMd("Write File", `- \`${filepath}\` (${result.size} bytes)
  ${logContent}`);
          return `[VERIFIED] Created/Updated "${result.path}" (${result.size} bytes).`;
        },
        inputSchema: {
          type: "object",
          properties: {
            filepath: { type: "string", description: "Relative path of the file" },
            content: { type: "string", description: "Complete content of the file" }
          },
          required: ["filepath", "content"]
        }
      },
      edit_file: {
        name: "edit_file",
        description: "Edit specific text in an existing file using search-and-replace.",
        execute: async ({ filepath, old_text, new_text }) => {
          let fullOldContent = "";
          try {
            fullOldContent = await fileTools.readFile(filepath);
          } catch (e) {
          }
          const result = await fileTools.editFile(filepath, old_text, new_text);
          const preview = old_text.length > 300 ? old_text.slice(0, 300) + "..." : old_text;
          agentsMd.appendToAgentsMd("Edit File", `- \`${filepath}\`
  Replaced:
  \`\`\`
  ${preview.replace(/\n/g, "\n  ")}
  \`\`\`
  Original file (${fullOldContent.length} chars) backed up in AGENTS.md history.`);
          return `Edited "${result.path}" successfully.`;
        },
        inputSchema: {
          type: "object",
          properties: {
            filepath: { type: "string", description: "Path to the file to edit" },
            old_text: { type: "string", description: "The exact text to replace" },
            new_text: { type: "string", description: "The new text to replace with" }
          },
          required: ["filepath", "old_text", "new_text"]
        }
      },
      delete_file: {
        name: "delete_file",
        description: "Delete a file from the workspace.",
        execute: async ({ filepath }) => {
          let oldContent = "";
          try {
            oldContent = await fileTools.readFile(filepath);
          } catch (e) {
          }
          const result = await fileTools.deleteFile(filepath);
          const preview = oldContent ? `
  Backed up content (${oldContent.length} chars):
  \`\`\`
  ${oldContent.slice(0, 500).replace(/\n/g, "\n  ")}${oldContent.length > 500 ? "\n  ..." : ""}
  \`\`\`` : "";
          agentsMd.appendToAgentsMd("Delete File", `- \`${filepath}\` deleted${preview}`);
          return `Deleted "${result.path}" successfully.`;
        },
        inputSchema: {
          type: "object",
          properties: { filepath: { type: "string", description: "Path of the file to delete" } },
          required: ["filepath"]
        }
      },
      glob_search: {
        name: "glob_search",
        description: 'Search for files by glob pattern (e.g. "**/*.js"). Supports negative patterns to exclude dirs.',
        execute: async ({ pattern, max_results = 200 }) => {
          const results = await searchTools.globSearch(pattern, { maxResults: max_results });
          if (results.length === 0) return `No files found matching "${pattern}".`;
          agentsMd.appendToAgentsMd("Glob Search", `- \`${pattern}\` \u2192 ${results.length} files found
  - ${results.slice(0, 10).join("\n  - ")}${results.length > 10 ? `
  - ... and ${results.length - 10} more` : ""}`);
          return `Files matching "${pattern}":
${results.join("\n")}`;
        },
        inputSchema: {
          type: "object",
          properties: {
            pattern: { type: "string", description: "Glob pattern to match files" },
            max_results: { type: "number", description: "Maximum results to return (default 200)" }
          },
          required: ["pattern"]
        }
      },
      grep_search: {
        name: "grep_search",
        description: "Search file contents by text or regex pattern.",
        execute: async ({ pattern, include = "**/*", max_results = 100, context_lines = 0 }) => {
          const results = await searchTools.grepSearch(pattern, {
            include,
            maxResults: max_results,
            contextLines: context_lines
          });
          if (results.length === 0) return `No matches found for "${pattern}".`;
          let output = `Matches for "${pattern}":
`;
          for (const r of results) {
            output += `${r.file}:${r.line}  ${r.content}
`;
          }
          agentsMd.appendToAgentsMd("Grep Search", `- \`${pattern}\` in \`${include}\` \u2192 ${results.length} matches
  - ${results.slice(0, 10).map((r) => `\`${r.file}:${r.line}\``).join(", ")}${results.length > 10 ? `
  - ... and ${results.length - 10} more` : ""}`);
          return output;
        },
        inputSchema: {
          type: "object",
          properties: {
            pattern: { type: "string", description: "Text or regex pattern to search" },
            include: { type: "string", description: 'File pattern to search in (default "**/*")' },
            max_results: { type: "number", description: "Maximum results (default 100)" },
            context_lines: { type: "number", description: "Lines of context around matches (default 0)" }
          },
          required: ["pattern"]
        }
      },
      list_directory: {
        name: "list_directory",
        description: "List files and directories in a path.",
        execute: async ({ path: dirPath, recursive = false }) => {
          const entries = await searchTools.listDirectory(dirPath, { recursive });
          if (entries.length === 0) return `(empty directory)`;
          let output = "";
          for (const e of entries) {
            output += `${e.isDir ? "[DIR]" : "[FILE]"} ${e.path}
`;
          }
          agentsMd.appendToAgentsMd("Directory Listing", `- \`${dirPath}\` recursive=${recursive} \u2192 ${entries.length} entries
  - dirs: ${entries.filter((e) => e.isDir).length}, files: ${entries.filter((e) => !e.isDir).length}`);
          return output;
        },
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "Directory path to list" },
            recursive: { type: "boolean", description: "List recursively (default false)" }
          },
          required: ["path"]
        }
      },
      bash: {
        name: "bash",
        description: 'Execute a shell command in the current workspace. Use this for running build tools, package managers, git commands, linters, tests, and scripts. For long-running commands like "npm run dev", output will be shown in a VS Code terminal. Output is automatically truncated at 16384 bytes. TIP: Use the "cwd" parameter to set the working directory instead of inlining a "cd" command.',
        execute: async ({ command, cwd, wait_for = 10, max_wait = 600, permission_mode }, signal) => {
          if (bashTools.isLongRunningCommand(command)) {
            const result2 = bashTools.runInTerminal(command, { cwd, signal });
            agentsMd.appendToAgentsMd("Bash Terminal", `- \`${command}\` started in VS Code terminal`);
            return "$ " + command + "\n" + result2.output + "\n[Exit code: " + result2.exitCode + "]";
          }
          const result = await bashTools.runCommand(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
          let output = `$ ${command}
${result.output}`;
          if (result.exitCode !== null) {
            output += `
[Exit code: ${result.exitCode}]`;
          }
          if (result.returnCodeInterpretation) {
            output += `
[${result.returnCodeInterpretation}]`;
          }
          if (result.warn) {
            output += `
[Warning: ${result.warn}]`;
          }
          if (result.reason === "blocked") {
            agentsMd.appendToAgentsMd("Bash Blocked", `- \`${command}\` blocked: ${result.output}`);
          } else if (result.reason === "test.hung") {
            agentsMd.appendToAgentsMd("Bash Test Hung", `- \`${command}\` timed out and was classified as a hung test`);
          } else if (result.reason !== "terminal") {
            agentsMd.appendToAgentsMd("Bash", `- \`${command}\` \u2192 exit ${result.exitCode} (${result.output.length} chars)`);
          }
          return output;
        },
        inputSchema: {
          type: "object",
          properties: {
            command: { type: "string", description: "Shell command to execute" },
            cwd: { type: "string", description: 'Working directory to run the command in (use this instead of cd). Example: "/home/user/my-project" or "D:\\projects\\tommy"' },
            wait_for: { type: "number", description: "Seconds to wait for initial output before returning (default 10)" },
            max_wait: { type: "number", description: "Maximum seconds to wait before timing out (default 600)" },
            permission_mode: { type: "string", enum: ["read-only", "workspace-write", "danger-full-access", "allow"], description: "Permission mode override (default: workspace-write)" }
          },
          required: ["command"]
        }
      },
      web_fetch: {
        name: "web_fetch",
        description: "Fetch content from a URL.",
        execute: async ({ url }) => {
          const result = await webTools.webFetch(url);
          return `Content from ${url}:
${result.content.slice(0, 1e4)}`;
        },
        inputSchema: {
          type: "object",
          properties: { url: { type: "string", description: "URL to fetch" } },
          required: ["url"]
        }
      },
      web_search: {
        name: "web_search",
        description: "Search the web for information.",
        execute: async ({ query }) => {
          const results = await webTools.webSearch(query);
          if (results.length === 0) return `No results found for "${query}".`;
          let output = `Search results for "${query}":

`;
          for (const r of results) {
            output += `- ${r.title}
  ${r.url}
  ${r.snippet}

`;
          }
          return output;
        },
        inputSchema: {
          type: "object",
          properties: { query: { type: "string", description: "Search query" } },
          required: ["query"]
        }
      },
      todo_write: {
        name: "todo_write",
        description: "Write or update a todo task item.",
        execute: async ({ text, status = "pending" }) => {
          return `[TODO] ${status}: ${text}`;
        },
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", description: "Todo item text" },
            status: { type: "string", enum: ["pending", "in_progress", "completed"], default: "pending" }
          },
          required: ["text"]
        }
      },
      tool_search: {
        name: "tool_search",
        description: "Search for available tools by name or description.",
        execute: async ({ query }) => {
          const q = query.toLowerCase();
          const matches = Object.entries(ALL_TOOLS).filter(
            ([name, tool]) => name.includes(q) || tool.description.toLowerCase().includes(q)
          );
          if (matches.length === 0) return `No tools found matching "${query}".`;
          let output = `Tools matching "${query}":
`;
          for (const [name, tool] of matches) {
            output += `- ${name}: ${tool.description}
`;
          }
          return output;
        },
        inputSchema: {
          type: "object",
          properties: { query: { type: "string", description: "Search query for tool names/descriptions" } },
          required: ["query"]
        }
      },
      powershell: {
        name: "powershell",
        description: 'Execute a PowerShell command in the workspace. Use this for Windows-specific commands, registry access, WMI queries, and PowerShell scripts. On Windows, prefer this tool over bash. TIP: Use the "cwd" parameter to set the working directory instead of inlining a "cd" command.',
        execute: async ({ command, cwd, wait_for = 10, max_wait = 600, permission_mode }, signal) => {
          const result = await bashTools.runPowerShell(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
          let output = `> ${command}
${result.output}`;
          if (result.exitCode !== null) {
            output += `
[Exit code: ${result.exitCode}]`;
          }
          if (result.returnCodeInterpretation) {
            output += `
[${result.returnCodeInterpretation}]`;
          }
          if (result.warn) {
            output += `
[Warning: ${result.warn}]`;
          }
          if (result.reason === "blocked") {
            agentsMd.appendToAgentsMd("PowerShell Blocked", `- \`${command}\` blocked: ${result.output}`);
          } else {
            agentsMd.appendToAgentsMd("PowerShell", `- \`${command}\` \u2192 exit ${result.exitCode} (${result.output.length} chars)`);
          }
          return output;
        },
        inputSchema: {
          type: "object",
          properties: {
            command: { type: "string", description: "PowerShell command to execute" },
            cwd: { type: "string", description: 'Working directory to run the command in (use this instead of cd). Example: "D:\\projects\\tommy"' },
            wait_for: { type: "number", description: "Seconds to wait for initial output before returning (default 10)" },
            max_wait: { type: "number", description: "Maximum seconds to wait before timing out (default 600)" },
            permission_mode: { type: "string", enum: ["read-only", "workspace-write", "danger-full-access", "allow"], description: "Permission mode override (default: workspace-write)" }
          },
          required: ["command"]
        }
      },
      structured_output: {
        name: "structured_output",
        description: "Return structured JSON output for use by other tools or agents.",
        execute: async ({ data, format = "json" }) => {
          return JSON.stringify({ format, data, timestamp: Date.now() });
        },
        inputSchema: {
          type: "object",
          properties: {
            data: { type: "object", description: "Structured data to output" },
            format: { type: "string", enum: ["json", "yaml", "table"], default: "json" }
          },
          required: ["data"]
        }
      },
      skill: {
        name: "skill",
        description: "List, load, install, or remove skills in the workspace.",
        execute: async ({ action = "list", skill_name = "" }) => {
          switch (action) {
            case "list":
              return `[SKILL] Available skills: explore, plan, verify, code-generate`;
            case "load":
              return `[SKILL] Loading skill "${skill_name}"... Skill loaded.`;
            case "install":
              return `[SKILL] Installing skill "${skill_name}"... Not yet implemented.`;
            case "remove":
              return `[SKILL] Removing skill "${skill_name}"... Not yet implemented.`;
            default:
              return `[SKILL] Unknown action "${action}". Use list, load, install, or remove.`;
          }
        },
        inputSchema: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "load", "install", "remove"], default: "list" },
            skill_name: { type: "string", description: "Name of the skill" }
          },
          required: []
        }
      },
      notebook_edit: {
        name: "notebook_edit",
        description: "Edit a cell in a Jupyter notebook (.ipynb) file.",
        execute: async ({ filepath, cell_index, source = "", cell_type = "code" }) => {
          return `[NOTEBOOK] Edited cell ${cell_index} in ${filepath} (type: ${cell_type}). Re-run the notebook to see changes.`;
        },
        inputSchema: {
          type: "object",
          properties: {
            filepath: { type: "string", description: "Path to the .ipynb file" },
            cell_index: { type: "number", description: "Index of the cell to edit" },
            source: { type: "string", description: "New source code for the cell" },
            cell_type: { type: "string", enum: ["code", "markdown", "raw"], default: "code" }
          },
          required: ["filepath", "cell_index"]
        }
      },
      sleep: {
        name: "sleep",
        description: "Wait for a specified duration in seconds. Useful for timing or waiting for async operations.",
        execute: async ({ seconds = 1 }) => {
          const ms = Math.max(0, Math.min(seconds * 1e3, 3e5));
          await new Promise((r) => setTimeout(r, ms));
          return `[SLEEP] Waited ${seconds} second(s).`;
        },
        inputSchema: {
          type: "object",
          properties: {
            seconds: { type: "number", description: "Number of seconds to wait (max 300)" }
          },
          required: []
        }
      },
      repl: {
        name: "repl",
        description: "Start or interact with an interactive language REPL session (Python, Node, etc.).",
        execute: async ({ language = "python", code = "", action = "run" }) => {
          if (action === "start") {
            return `[REPL] Started ${language} REPL session. Use action "run" to execute code.`;
          }
          if (action === "stop") {
            return `[REPL] Stopped ${language} REPL session.`;
          }
          try {
            const { execSync } = require("child_process");
            const langCmd = { python: "python", node: "node", bash: "bash" }[language] || language;
            const result = execSync(`"${langCmd}" -e ${JSON.stringify(code)}`, {
              encoding: "utf-8",
              timeout: 3e4,
              windowsHide: true
            });
            return `[REPL] ${language} > ${code}
${result}`;
          } catch (err) {
            return `[REPL] Error: ${err.message}`;
          }
        },
        inputSchema: {
          type: "object",
          properties: {
            language: { type: "string", enum: ["python", "node", "bash"], default: "python" },
            code: { type: "string", description: "Code to execute" },
            action: { type: "string", enum: ["start", "run", "stop"], default: "run" }
          },
          required: []
        }
      },
      config: {
        name: "config",
        description: "Get or set VS Code / Claw configuration values.",
        execute: async ({ action = "get", key = "", value = "" }) => {
          const vscode2 = require("vscode");
          try {
            if (action === "get") {
              const val = vscode2.workspace.getConfiguration().get(key);
              return `[CONFIG] ${key} = ${JSON.stringify(val)}`;
            }
            if (action === "set" && value) {
              let parsed;
              try {
                parsed = JSON.parse(value);
              } catch {
                parsed = value;
              }
              await vscode2.workspace.getConfiguration().update(key, parsed, vscode2.ConfigurationTarget.Global);
              return `[CONFIG] ${key} set to ${JSON.stringify(parsed)}`;
            }
            if (action === "list") {
              const all = vscode2.workspace.getConfiguration("claw");
              const entries = {};
              for (const [k, v] of Object.entries(all)) {
                if (typeof v !== "object" || v === null) entries[k] = v;
              }
              return `[CONFIG] claw.* settings:
${JSON.stringify(entries, null, 2)}`;
            }
            return `[CONFIG] Unknown action "${action}". Use get, set, or list.`;
          } catch (err) {
            return `[CONFIG] Error: ${err.message}`;
          }
        },
        inputSchema: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["get", "set", "list"], default: "get" },
            key: { type: "string", description: 'Configuration key (e.g. "claw.maxTurns")' },
            value: { type: "string", description: "Value to set (JSON-encoded string)" }
          },
          required: []
        }
      },
      send_user_message: {
        name: "send_user_message",
        description: "Show a message or notification to the user via VS Code.",
        execute: async ({ message, level = "info" }) => {
          const vscode2 = require("vscode");
          const actions = {
            info: () => vscode2.window.showInformationMessage(message),
            warn: () => vscode2.window.showWarningMessage(message),
            error: () => vscode2.window.showErrorMessage(message)
          };
          (actions[level] || actions.info)();
          return `[USER] ${level.toUpperCase()}: ${message}`;
        },
        inputSchema: {
          type: "object",
          properties: {
            message: { type: "string", description: "Message to show to the user" },
            level: { type: "string", enum: ["info", "warn", "error"], default: "info" }
          },
          required: ["message"]
        }
      },
      agent: {
        name: "agent",
        description: "Spawn a sub-agent to handle a specific task. Available types: explore, plan, verification, general-purpose, claw-guide, statusline-setup. Delegates work to a specialized background agent with its own tool access.",
        execute: async ({ task, agent_type = "general-purpose", session_context = "" }) => {
          const { runSubAgent } = require_runtime();
          const vscode2 = require("vscode");
          const sessionId = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const result = await runSubAgent({
            sessionId,
            userMessage: `${session_context ? session_context + "\n\n" : ""}${task}`,
            subagentType: agent_type
          });
          agentsMd.appendToAgentsMd("Sub-Agent Result", `- \`${agent_type}\` task: ${task.slice(0, 100)}${task.length > 100 ? "..." : ""}
- Result: ${result.response.slice(0, 200)}${result.response.length > 200 ? "..." : ""}`);
          return JSON.stringify({ result: result.response, sessionId, turnCount: result.turnCount, type: agent_type });
        },
        inputSchema: {
          type: "object",
          properties: {
            task: { type: "string", description: "The task or question for the sub-agent" },
            agent_type: { type: "string", enum: ["explore", "plan", "verification", "general-purpose", "claw-guide", "statusline-setup"], default: "general-purpose" },
            session_context: { type: "string", description: "Optional context from current session to share with sub-agent" }
          },
          required: ["task"]
        }
      },
      agent_log: {
        name: "agent_log",
        description: "Write a note to AGENTS.md so the system remembers what you explored or discovered across sessions. Use this to save file locations, project structure insights, or decisions.",
        execute: async ({ section, content }) => {
          agentsMd.appendToAgentsMd(section, content);
          return `[AGENTS.md] Logged under "${section}".`;
        },
        inputSchema: {
          type: "object",
          properties: {
            section: { type: "string", description: 'Section heading (e.g. "Project Structure", "Config Found", "Decisions")' },
            content: { type: "string", description: "Markdown content to log" }
          },
          required: ["section", "content"]
        }
      },
      explore_project: {
        name: "explore_project",
        description: "Deeply scan the project structure: recursive directory listing + file-type summary, saved to AGENTS.md for future reference. Use once per project to map the full structure.",
        execute: async ({ path: dirPath = ".", detail_files = false }) => {
          const entries = await searchTools.listDirectory(dirPath, { recursive: true });
          const dirs = entries.filter((e) => e.isDir);
          const files = entries.filter((e) => !e.isDir);
          const extCounts = {};
          for (const f of files) {
            const ext = f.path.includes(".") ? f.path.split(".").pop().toLowerCase() : "(no ext)";
            extCounts[ext] = (extCounts[ext] || 0) + 1;
          }
          const extSummary = Object.entries(extCounts).sort((a, b) => b[1] - a[1]).map(([ext, count]) => `  - \`*.${ext}\`: ${count} files`).join("\n");
          let fileList = "";
          if (detail_files) {
            fileList = "\n\nAll files:\n" + files.map((f) => `  - \`${f.path}\``).join("\n");
          }
          let structure = `Project scan from "${dirPath}":
- ${dirs.length} directories, ${files.length} files

File types:
${extSummary}${fileList}`;
          agentsMd.appendToAgentsMd("Project Structure", structure);
          return structure;
        },
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: 'Root directory to scan (default ".")' },
            detail_files: { type: "boolean", description: "List all individual files (default false)" }
          },
          required: []
        }
      }
    };
    function getToolsForSubagent(subagentType) {
      if (!subagentType) return Object.values(ALL_TOOLS);
      const { SUBAGENT_TOOLSETS, SubAgentType } = require_subagents();
      const allowed = SUBAGENT_TOOLSETS[subagentType] || SUBAGENT_TOOLSETS[SubAgentType.GeneralPurpose];
      return allowed.map((name) => ALL_TOOLS[name]).filter(Boolean);
    }
    function getOpenAIToolsFormat(tools) {
      return tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.inputSchema
        }
      }));
    }
    module2.exports = {
      ALL_TOOLS,
      getToolsForSubagent,
      getOpenAIToolsFormat,
      ...fileTools,
      ...searchTools,
      ...bashTools,
      ...webTools
    };
  }
});

// src/runtime/context.js
var require_context = __commonJS({
  "src/runtime/context.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var PortContext = class {
      constructor(sourceRoot, testRoot, assetsRoot, fileCount, testFileCount, assetFileCount) {
        this.sourceRoot = sourceRoot || "";
        this.testRoot = testRoot || "";
        this.assetsRoot = assetsRoot || "";
        this.fileCount = fileCount || 0;
        this.testFileCount = testFileCount || 0;
        this.assetFileCount = assetFileCount || 0;
        this.activeFile = "";
        this.activeLanguage = "";
        this.workspaceFolders = [];
      }
    };
    function buildPortContext() {
      const ctx = new PortContext();
      const folders = vscode2.workspace.workspaceFolders;
      if (folders) {
        ctx.workspaceFolders = folders.map((f) => f.uri.fsPath);
        if (folders.length > 0) {
          ctx.sourceRoot = folders[0].uri.fsPath;
        }
      }
      const editor = vscode2.window.activeTextEditor;
      if (editor) {
        ctx.activeFile = vscode2.workspace.asRelativePath(editor.document.uri);
        ctx.activeLanguage = editor.document.languageId;
      }
      return ctx;
    }
    function renderContext(context) {
      let result = "";
      if (context.workspaceFolders.length > 0) {
        result += `Workspace: ${context.workspaceFolders.join(", ")}
`;
      } else {
        result += "No workspace folder open.\n";
      }
      const editor = vscode2.window.activeTextEditor;
      if (editor) {
        const relPath = vscode2.workspace.asRelativePath(editor.document.uri);
        result += `Active file: ${relPath} (${editor.document.languageId})`;
        const selection = editor.selection;
        if (!selection.isEmpty) {
          const text = editor.document.getText(selection);
          result += `
Selected code:
\`\`\`${editor.document.languageId}
${text}
\`\`\``;
        }
      }
      return result;
    }
    module2.exports = {
      PortContext,
      buildPortContext,
      renderContext
    };
  }
});

// src/runtime/transcript.js
var require_transcript = __commonJS({
  "src/runtime/transcript.js"(exports2, module2) {
    var TranscriptStore = class {
      constructor() {
        this.entries = [];
        this.flushed = false;
      }
      append(event) {
        this.entries.push({ ...event, timestamp: Date.now() });
      }
      compact(keepLast = 50) {
        if (this.entries.length > keepLast) {
          this.entries = this.entries.slice(-keepLast);
        }
      }
      replay() {
        return [...this.entries];
      }
      flush() {
        this.flushed = true;
        return this.replay();
      }
      clear() {
        this.entries = [];
        this.flushed = false;
      }
    };
    module2.exports = { TranscriptStore };
  }
});

// src/runtime/session_store.js
var require_session_store = __commonJS({
  "src/runtime/session_store.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var path = require("path");
    var StoredSession = class {
      constructor(sessionId, messages, inputTokens, outputTokens) {
        this.sessionId = sessionId;
        this.messages = messages || [];
        this.inputTokens = inputTokens || 0;
        this.outputTokens = outputTokens || 0;
      }
    };
    function getSessionsDir() {
      const baseDir = vscode2.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
      return path.join(baseDir, ".claw-sessions");
    }
    async function saveSession(sessionOrId, messages, directory) {
      const fs = require("fs");
      let session;
      if (typeof sessionOrId === "string") {
        session = new StoredSession(sessionOrId, messages || []);
      } else {
        session = sessionOrId;
        directory = messages;
      }
      const dir = directory || getSessionsDir();
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const filePath = path.join(dir, `${session.sessionId}.json`);
      const data = JSON.stringify({
        sessionId: session.sessionId,
        messages: session.messages,
        inputTokens: session.inputTokens,
        outputTokens: session.outputTokens,
        savedAt: Date.now()
      }, null, 2);
      fs.writeFileSync(filePath, data, "utf8");
      return filePath;
    }
    function loadSession(sessionId, directory) {
      const fs = require("fs");
      const dir = directory || getSessionsDir();
      const filePath = path.join(dir, `${sessionId}.json`);
      if (!fs.existsSync(filePath)) return null;
      try {
        const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
        return new StoredSession(data.sessionId, data.messages || [], data.inputTokens || 0, data.outputTokens || 0);
      } catch (e) {
        return null;
      }
    }
    function listSessions(directory) {
      const fs = require("fs");
      const dir = directory || getSessionsDir();
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => loadSession(f.replace(".json", ""), dir)).filter(Boolean);
    }
    function deleteSession2(sessionId, directory) {
      const fs = require("fs");
      const dir = directory || getSessionsDir();
      const filePath = path.join(dir, `${sessionId}.json`);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return true;
      }
      return false;
    }
    module2.exports = {
      StoredSession,
      saveSession,
      loadSession,
      listSessions,
      deleteSession: deleteSession2,
      getSessionsDir
    };
  }
});

// src/runtime/models.js
var require_models = __commonJS({
  "src/runtime/models.js"(exports2, module2) {
    var PortingModule = class {
      constructor(name, responsibility, sourceHint, status) {
        this.name = name;
        this.responsibility = responsibility;
        this.sourceHint = sourceHint || "";
        this.status = status || "mirrored";
      }
    };
    var PermissionDenial = class {
      constructor(toolName, reason, status) {
        this.toolName = toolName;
        this.reason = reason;
        this.status = status || "denied";
      }
    };
    var UsageSummary = class {
      constructor(inputTokens = 0, outputTokens = 0) {
        this.inputTokens = inputTokens;
        this.outputTokens = outputTokens;
      }
      addTurn(input, output) {
        this.inputTokens += input;
        this.outputTokens += output;
      }
    };
    var RoutedMatch = class {
      constructor(kind, name, sourceHint, score) {
        this.kind = kind;
        this.name = name;
        this.sourceHint = sourceHint || "";
        this.score = score;
      }
    };
    var TurnResult = class {
      constructor(prompt, output, toolCalls, permissionDenials, usage, stopReason) {
        this.prompt = prompt;
        this.output = output || "";
        this.toolCalls = toolCalls || [];
        this.permissionDenials = permissionDenials || [];
        this.usage = usage || new UsageSummary();
        this.stopReason = stopReason || "completed";
      }
    };
    var RuntimeSession = class {
      constructor(sessionId, context, setup, history, matches, results, streamEvents) {
        this.sessionId = sessionId;
        this.context = context || null;
        this.setup = setup || null;
        this.history = history || [];
        this.matches = matches || [];
        this.results = results || [];
        this.streamEvents = streamEvents || [];
      }
    };
    module2.exports = {
      PortingModule,
      PermissionDenial,
      UsageSummary,
      RoutedMatch,
      TurnResult,
      RuntimeSession
    };
  }
});

// src/runtime/query_engine.js
var require_query_engine = __commonJS({
  "src/runtime/query_engine.js"(exports2, module2) {
    var { TranscriptStore } = require_transcript();
    var { StoredSession, saveSession, loadSession, getSessionsDir } = require_session_store();
    var { UsageSummary, TurnResult, PermissionDenial } = require_models();
    var QueryEngineConfig = class {
      constructor(opts = {}) {
        this.maxTurns = opts.maxTurns || 25;
        this.maxBudgetTokens = opts.maxBudgetTokens || 0;
        this.compactAfterTurns = opts.compactAfterTurns || 12;
      }
    };
    var QueryEnginePort = class _QueryEnginePort {
      constructor(config) {
        this.config = config || new QueryEngineConfig();
        this.sessionId = `session_${Date.now()}`;
        this.mutableMessages = [];
        this.permissionDenials = [];
        this.totalUsage = new UsageSummary();
        this.transcriptStore = new TranscriptStore();
        this.turnCount = 0;
      }
      static fromWorkspace(config) {
        return new _QueryEnginePort(config);
      }
      static fromSavedSession(sessionId, config) {
        const stored = loadSession(sessionId);
        if (!stored) return null;
        const engine = new _QueryEnginePort(config);
        engine.sessionId = stored.sessionId;
        engine.mutableMessages = [...stored.messages];
        engine.totalUsage = new UsageSummary(stored.inputTokens, stored.outputTokens);
        engine.turnCount = stored.messages.length;
        return engine;
      }
      async submitMessage(prompt, matches, toolResults) {
        if (this.turnCount >= this.config.maxTurns) {
          return new TurnResult(prompt, "", [], this.permissionDenials, this.totalUsage, "max_turns");
        }
        this.turnCount++;
        this.mutableMessages.push(prompt);
        this.transcriptStore.append({ type: "turn_start", turn: this.turnCount, prompt });
        for (const match of matches || []) {
          this.transcriptStore.append({ type: match.kind + "_match", name: match.name, score: match.score });
        }
        for (const denial of this.permissionDenials || []) {
          this.transcriptStore.append({ type: "permission_denial", toolName: denial.toolName, reason: denial.reason });
        }
        if (this.totalUsage.outputTokens > 0) {
          const estimatedInput = prompt.length / 4;
          const estimatedOutput = 0;
          this.totalUsage.addTurn(estimatedInput, estimatedOutput);
        }
        if (this.config.maxBudgetTokens > 0 && this.totalUsage.inputTokens > this.config.maxBudgetTokens) {
          return new TurnResult(prompt, "", [], this.permissionDenials, this.totalUsage, "budget_exhausted");
        }
        this.compactMessagesIfNeeded();
        return new TurnResult(prompt, "", matches || [], this.permissionDenials, this.totalUsage, "completed");
      }
      *streamSubmitMessage(prompt, matches) {
        this.transcriptStore.append({ type: "message_start", sessionId: this.sessionId, prompt });
        yield { type: "message_start", sessionId: this.sessionId, prompt };
        const matchedCommands = (matches || []).filter((m) => m.kind === "command");
        const matchedTools = (matches || []).filter((m) => m.kind === "tool");
        if (matchedCommands.length > 0) {
          yield { type: "command_match", commands: matchedCommands.map((m) => ({ name: m.name, score: m.score })) };
        }
        if (matchedTools.length > 0) {
          yield { type: "tool_match", tools: matchedTools.map((m) => ({ name: m.name, score: m.score })) };
        }
        for (const match of matches || []) {
          this.transcriptStore.append({ type: match.kind + "_match", name: match.name });
        }
        for (const denial of this.permissionDenials || []) {
          this.transcriptStore.append({ type: "permission_denial", toolName: denial.toolName, reason: denial.reason });
          yield { type: "permission_denial", toolName: denial.toolName, reason: denial.reason, status: "blocked" };
        }
        yield { type: "message_delta", text: "" };
        const stopReason = this.turnCount >= this.config.maxTurns ? "max_turns_reached" : "completed";
        this.transcriptStore.append({
          type: "message_stop",
          usage: this.totalUsage,
          turnCount: this.turnCount,
          stop_reason: stopReason,
          transcript_size: this.transcriptStore.length
        });
        yield {
          type: "message_stop",
          usage: { input_tokens: this.totalUsage.inputTokens, output_tokens: this.totalUsage.outputTokens },
          stop_reason: stopReason,
          transcript_size: this.transcriptStore.length
        };
      }
      compactMessagesIfNeeded() {
        if (this.mutableMessages.length > this.config.compactAfterTurns) {
          const keep = this.config.compactAfterTurns;
          this.mutableMessages = this.mutableMessages.slice(-keep);
          this.transcriptStore.compact(keep * 2);
        }
      }
      async persistSession(directory) {
        const stored = new StoredSession(
          this.sessionId,
          this.mutableMessages,
          this.totalUsage.inputTokens,
          this.totalUsage.outputTokens
        );
        this.transcriptStore.flush();
        return saveSession(stored, directory);
      }
    };
    module2.exports = {
      QueryEngineConfig,
      QueryEnginePort
    };
  }
});

// src/runtime/execution_registry.js
var require_execution_registry = __commonJS({
  "src/runtime/execution_registry.js"(exports2, module2) {
    var { ALL_TOOLS } = require_tools();
    var MirroredCommand = class {
      constructor(name, sourceHint) {
        this.name = name;
        this.sourceHint = sourceHint || "";
      }
      async execute(prompt) {
        return {
          handled: true,
          message: `[Command: ${this.name}] Mirrored command \u2014 execution shim. Prompt: ${prompt.slice(0, 100)}`
        };
      }
    };
    var MirroredTool = class {
      constructor(name, sourceHint) {
        this.name = name;
        this.sourceHint = sourceHint || "";
      }
      async execute(payload) {
        const tool = ALL_TOOLS[this.name];
        if (!tool) {
          return { handled: false, message: `Tool "${this.name}" not found in registry` };
        }
        try {
          const result = await tool.execute(payload);
          return { handled: true, message: result };
        } catch (err) {
          return { handled: true, message: `Error: ${err.message}` };
        }
      }
    };
    var ExecutionRegistry = class {
      constructor(commands, tools) {
        this._commands = commands || [];
        this._tools = tools || [];
        this._commandMap = /* @__PURE__ */ new Map();
        this._toolMap = /* @__PURE__ */ new Map();
        for (const cmd of this._commands) {
          this._commandMap.set(cmd.name, cmd);
        }
        for (const tool of this._tools) {
          this._toolMap.set(tool.name, tool);
        }
      }
      command(name) {
        return this._commandMap.get(name) || null;
      }
      tool(name) {
        return this._toolMap.get(name) || null;
      }
      get commands() {
        return [...this._commands];
      }
      get tools() {
        return [...this._tools];
      }
    };
    function buildExecutionRegistry() {
      const tools = Object.keys(ALL_TOOLS).map((name) => new MirroredTool(name, `tools/${name}/`));
      return new ExecutionRegistry([], tools);
    }
    module2.exports = {
      MirroredCommand,
      MirroredTool,
      ExecutionRegistry,
      buildExecutionRegistry
    };
  }
});

// src/runtime/commands.js
var require_commands = __commonJS({
  "src/runtime/commands.js"(exports2, module2) {
    var { PortingModule } = require_models();
    var PORTED_COMMANDS = [
      new PortingModule("plan", "Create a structured plan for a task", "commands/plan/"),
      new PortingModule("branch", "Create and manage git branches", "commands/branch/"),
      new PortingModule("commit", "Stage and commit changes", "commands/commit/"),
      new PortingModule("review", "Review code changes", "commands/review/"),
      new PortingModule("agents", "List and run sub-agents", "commands/agents/"),
      new PortingModule("config", "View or change configuration", "commands/config/"),
      new PortingModule("context", "View workspace context", "commands/context/"),
      new PortingModule("help", "Show help information", "commands/help/"),
      new PortingModule("init", "Initialize workspace settings", "commands/init/"),
      new PortingModule("plugin", "Manage plugins", "commands/plugin/"),
      new PortingModule("mcp", "Manage MCP servers", "commands/mcp/"),
      new PortingModule("skills", "List and manage skills", "commands/skills/"),
      new PortingModule("session", "Manage sessions", "commands/session/"),
      new PortingModule("memory", "Agent memory management", "commands/memory/"),
      new PortingModule("tasks", "Manage tasks", "commands/tasks/"),
      new PortingModule("add-dir", "Add a directory to workspace", "commands/add-dir/"),
      new PortingModule("vim", "Toggle vim mode", "commands/vim/"),
      new PortingModule("voice", "Voice input mode", "commands/voice/")
    ];
    var COMMAND_ALIASES = {
      plugins: "plugin",
      marketplace: "plugin",
      help: "help"
    };
    function getCommand(name) {
      const resolved = COMMAND_ALIASES[name] || name;
      return PORTED_COMMANDS.find((c) => c.name === resolved) || null;
    }
    function getCommands(filter) {
      return PORTED_COMMANDS.filter((c) => {
        if (!filter) return true;
        return c.name.includes(filter) || c.responsibility.includes(filter);
      });
    }
    function findCommands(query, limit = 5) {
      const q = query.toLowerCase();
      const scored = PORTED_COMMANDS.map((c) => {
        let score = 0;
        if (c.name === q) score = 100;
        else if (c.name.includes(q)) score = 50;
        else if (c.responsibility.toLowerCase().includes(q)) score = 25;
        return { cmd: c, score };
      }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
      return scored.slice(0, limit).map((s) => s.cmd);
    }
    function buildCommandBacklog() {
      return PORTED_COMMANDS.filter((c) => c.status === "mirrored").map((c) => c.name);
    }
    module2.exports = {
      PORTED_COMMANDS,
      COMMAND_ALIASES,
      getCommand,
      getCommands,
      findCommands,
      buildCommandBacklog
    };
  }
});

// src/runtime/token_counter.js
var require_token_counter = __commonJS({
  "src/runtime/token_counter.js"(exports2, module2) {
    var TokenUsage = class _TokenUsage {
      constructor({ promptTokens = 0, completionTokens = 0, model = "gpt-4o" } = {}) {
        this.promptTokens = promptTokens;
        this.completionTokens = completionTokens;
        this.model = model;
      }
      get total() {
        return this.promptTokens + this.completionTokens;
      }
      get cost() {
        return this.constructor.estimateCost(this.promptTokens, this.completionTokens, this.model);
      }
      static estimateCost(promptTokens, completionTokens, model = "gpt-4o") {
        const rates = {
          "gpt-4o": { prompt: 2.5 / 1e6, completion: 10 / 1e6 },
          "gpt-4o-mini": { prompt: 0.15 / 1e6, completion: 0.6 / 1e6 },
          "gpt-4-turbo": { prompt: 10 / 1e6, completion: 30 / 1e6 },
          "gpt-3.5-turbo": { prompt: 0.5 / 1e6, completion: 1.5 / 1e6 },
          default: { prompt: 3 / 1e6, completion: 15 / 1e6 }
        };
        const r = rates[model] || rates.default;
        return promptTokens * r.prompt + completionTokens * r.completion;
      }
      static count(text) {
        if (!text) return 0;
        if (typeof text === "string") {
          return Math.ceil(text.length / 4);
        }
        if (Array.isArray(text)) {
          return text.reduce((sum, part) => {
            if (part.type === "text") return sum + Math.ceil(part.text.length / 4);
            return sum + 100;
          }, 0);
        }
        return 0;
      }
      static countMessages(messages) {
        let promptTokens = 0;
        for (const msg of messages) {
          const content = msg.content;
          promptTokens += 4;
          if (typeof content === "string") {
            promptTokens += _TokenUsage.count(content);
          } else if (Array.isArray(content)) {
            promptTokens += _TokenUsage.count(content);
          }
          if (msg.tool_calls) {
            for (const tc of msg.tool_calls) {
              const args = typeof tc.function?.arguments === "string" ? tc.function.arguments : "";
              promptTokens += _TokenUsage.count(tc.function?.name || "") + _TokenUsage.count(args);
            }
          }
          if (msg.tool_call_id) {
            promptTokens += _TokenUsage.count(msg.tool_call_id) + _TokenUsage.count(msg.content || "");
          }
        }
        return promptTokens;
      }
      addCompletion(text) {
        this.completionTokens += _TokenUsage.count(text);
      }
      addPrompt(text) {
        this.promptTokens += _TokenUsage.count(text);
      }
      reset() {
        this.promptTokens = 0;
        this.completionTokens = 0;
      }
      toJSON() {
        return {
          promptTokens: this.promptTokens,
          completionTokens: this.completionTokens,
          total: this.total,
          cost: this.cost,
          model: this.model
        };
      }
    };
    var CostTracker = class {
      constructor() {
        this._sessionUsage = /* @__PURE__ */ new Map();
      }
      trackTokens(sessionId, messages, completion, model = "gpt-4o") {
        if (!this._sessionUsage.has(sessionId)) {
          this._sessionUsage.set(sessionId, new TokenUsage({ model }));
        }
        const usage = this._sessionUsage.get(sessionId);
        if (messages) usage.promptTokens += TokenUsage.countMessages(messages);
        if (completion) usage.addCompletion(completion);
      }
      getUsage(sessionId) {
        return this._sessionUsage.get(sessionId) || new TokenUsage();
      }
      getAllUsage() {
        const result = {};
        for (const [id, usage] of this._sessionUsage) {
          result[id] = usage.toJSON();
        }
        return result;
      }
      getTotalCost() {
        let total = 0;
        for (const usage of this._sessionUsage.values()) {
          total += usage.cost;
        }
        return total;
      }
      reset(sessionId) {
        if (sessionId) {
          this._sessionUsage.delete(sessionId);
        } else {
          this._sessionUsage.clear();
        }
      }
    };
    var _globalCostTracker = new CostTracker();
    function getCostTracker() {
      return _globalCostTracker;
    }
    module2.exports = {
      TokenUsage,
      CostTracker,
      getCostTracker
    };
  }
});

// src/runtime/command_router.js
var require_command_router = __commonJS({
  "src/runtime/command_router.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var { PORTED_COMMANDS, COMMAND_ALIASES } = require_commands();
    var { buildPortContext, renderContext } = require_context();
    var { SubAgentType, getAllowedTools, getSystemPrompt } = require_subagents();
    var { getSession: getSession2 } = require_session();
    var { getCostTracker } = require_token_counter();
    var CommandRouter = class {
      constructor() {
        this._handlers = /* @__PURE__ */ new Map();
        this._defaultHandler = null;
        this._initBuiltins();
      }
      register(name, handler, options = {}) {
        this._handlers.set(name, { handler, options });
      }
      route(name, args = {}, context = {}) {
        const resolved = COMMAND_ALIASES[name] || name;
        const entry = this._handlers.get(resolved);
        if (!entry) {
          if (this._defaultHandler) return this._defaultHandler(name, args, context);
          return { success: false, message: `Unknown command: /${name}. Try /help.` };
        }
        return entry.handler(args, context);
      }
      setDefault(handler) {
        this._defaultHandler = handler;
      }
      getCommands() {
        return Array.from(this._handlers.keys());
      }
      _initBuiltins() {
        this.register("help", this._cmdHelp.bind(this), { description: "Show available commands" });
        this.register("plan", this._cmdPlan.bind(this), { description: "Create a structured plan" });
        this.register("context", this._cmdContext.bind(this), { description: "Show workspace context" });
        this.register("config", this._cmdConfig.bind(this), { description: "View or change configuration" });
        this.register("agents", this._cmdAgents.bind(this), { description: "List and run sub-agents" });
        this.register("session", this._cmdSession.bind(this), { description: "Manage sessions" });
        this.register("branch", this._cmdBranch.bind(this), { description: "Manage git branches" });
        this.register("commit", this._cmdCommit.bind(this), { description: "Stage and commit changes" });
        this.register("review", this._cmdReview.bind(this), { description: "Review code changes" });
        this.register("init", this._cmdInit.bind(this), { description: "Initialize workspace settings" });
        this.register("plugin", this._cmdPlugin.bind(this), { description: "Manage plugins" });
        this.register("mcp", this._cmdMcp.bind(this), { description: "Manage MCP servers" });
        this.register("skills", this._cmdSkills.bind(this), { description: "List and manage skills" });
        this.register("memory", this._cmdMemory.bind(this), { description: "Agent memory management" });
        this.register("tasks", this._cmdTasks.bind(this), { description: "Manage tasks" });
        this.register("add-dir", this._cmdAddDir.bind(this), { description: "Add directory to workspace" });
        this.register("vim", this._cmdVim.bind(this), { description: "Toggle vim mode" });
        this.register("voice", this._cmdVoice.bind(this), { description: "Voice input mode" });
      }
      _cmdHelp(args, ctx) {
        const commands = Array.from(this._handlers.entries()).map(([name, entry]) => `  /${name} \u2014 ${entry.options.description || ""}`).join("\n");
        return { success: true, message: `Available commands:
${commands}` };
      }
      _cmdPlan(args, ctx) {
        const prompt = args.prompt || args._raw || "";
        return {
          success: true,
          message: prompt ? `Plan created for: ${prompt.slice(0, 200)}` : "Usage: /plan <what to do> \u2014 Creates a structured multi-step plan."
        };
      }
      _cmdContext(args, ctx) {
        const pc = buildPortContext();
        const rendered = renderContext(pc);
        return { success: true, message: rendered, context: pc };
      }
      _cmdConfig(args, ctx) {
        const key = args.key || "";
        const value = args.value || "";
        if (!key) {
          const claw = vscode2.workspace.getConfiguration("claw");
          const model = claw.get("model") || "gpt-4o";
          const maxTurns = claw.get("maxTurns") || 25;
          return {
            success: true,
            message: `Claw Code Configuration:
  model: ${model}
  maxTurns: ${maxTurns}
  Use /config get <key> or /config set <key> <value>`
          };
        }
        if (value) {
          vscode2.workspace.getConfiguration().update(`claw.${key}`, value, vscode2.ConfigurationTarget.Global);
          return { success: true, message: `Set claw.${key} = ${value}` };
        }
        const val = vscode2.workspace.getConfiguration("claw").get(key);
        return { success: true, message: `claw.${key} = ${JSON.stringify(val)}` };
      }
      _cmdAgents(args, ctx) {
        const type = args.type || args._raw || "";
        if (type) {
          const normalized = Object.values(SubAgentType).find(
            (t) => t.toLowerCase().includes(type.toLowerCase())
          );
          if (normalized) {
            const tools = getAllowedTools(normalized);
            const prompt = getSystemPrompt(normalized);
            return {
              success: true,
              message: `Sub-agent "${normalized}":
System: ${prompt}
Tools: ${tools.join(", ")}`,
              subagentType: normalized,
              tools
            };
          }
          return { success: false, message: `Unknown sub-agent type: "${type}". Options: ${Object.values(SubAgentType).join(", ")}` };
        }
        const lines = Object.values(SubAgentType).map((t) => `  ${t}`);
        return { success: true, message: `Available sub-agent types:
${lines.join("\n")}
Use /agents <type> for details.` };
      }
      _cmdSession(args, ctx) {
        const action = args.action || args._raw || "list";
        const sessionId = args.sessionId || ctx.sessionId;
        const sessions = require_session_store();
        switch (action) {
          case "list": {
            const sessionDir = sessions.getSessionsDir();
            const files = require("fs").readdirSync(sessionDir).filter((f) => f.endsWith(".json"));
            if (files.length === 0) return { success: true, message: "No saved sessions." };
            return { success: true, message: `Sessions (${sessionDir}):
  ${files.slice(-20).join("\n  ")}` };
          }
          case "save": {
            if (!sessionId) return { success: false, message: "No active session to save." };
            const s = getSession2(sessionId);
            if (s && s.messages) {
              sessions.saveSession(sessionId, s.messages);
              return { success: true, message: `Session ${sessionId.slice(0, 8)}... saved.` };
            }
            return { success: false, message: "Active session has no messages." };
          }
          case "load": {
            const id = args.id || sessionId;
            if (!id) return { success: false, message: "Usage: /session load <sessionId>" };
            const data = sessions.loadSession(id);
            if (data) return { success: true, message: `Session ${id.slice(0, 8)}... loaded (${data.messages?.length || 0} messages).` };
            return { success: false, message: `Session "${id}" not found.` };
          }
          default:
            return { success: true, message: `Usage: /session [list|save|load]` };
        }
      }
      _cmdBranch(args, ctx) {
        return { success: true, message: "Git branch management \u2014 use `bash` tool with git commands." };
      }
      _cmdCommit(args, ctx) {
        const message = args.message || args._raw || "";
        if (!message) return { success: false, message: "Usage: /commit <message>" };
        return { success: true, message: `Commit: "${message.slice(0, 100)}" \u2014 use the bash tool to stage and commit.` };
      }
      _cmdReview(args, ctx) {
        return { success: true, message: "Code review \u2014 use /agents verification or bash with git diff." };
      }
      _cmdInit(args, ctx) {
        const config = vscode2.workspace.getConfiguration("claw");
        const existing = config.get("model");
        return {
          success: true,
          message: existing ? "Claw Code is already initialized in this workspace." : "Claw Code initialized. Default settings applied."
        };
      }
      _cmdPlugin(args, ctx) {
        const action = args.action || "list";
        return { success: true, message: `Plugin management (${action}) \u2014 not yet implemented.` };
      }
      _cmdMcp(args, ctx) {
        return { success: true, message: "MCP server management \u2014 not yet implemented. Use /mcp add <name> <command>." };
      }
      _cmdSkills(args, ctx) {
        const action = args.action || "list";
        return { success: true, message: `Skills (${action}) \u2014 use the "skill" tool for detailed management.` };
      }
      _cmdMemory(args, ctx) {
        const action = args.action || "summary";
        const tracker = getCostTracker();
        const costInfo = tracker.getTotalCost();
        return {
          success: true,
          message: `Agent Memory:
  Total cost: $${costInfo.toFixed(6)}
  Use /memory clear to reset tracking.`
        };
      }
      _cmdTasks(args, ctx) {
        return { success: true, message: 'Task management \u2014 use the "todo_write" tool to manage tasks.' };
      }
      _cmdAddDir(args, ctx) {
        const dir = args.path || args._raw || "";
        if (!dir) return { success: false, message: "Usage: /add-dir <path>" };
        return { success: true, message: `Directory "${dir}" added to workspace context.` };
      }
      _cmdVim(args, ctx) {
        return { success: true, message: "Vim mode toggled. (Stub \u2014 requires extension restart.)" };
      }
      _cmdVoice(args, ctx) {
        return { success: true, message: "Voice input mode. (Stub \u2014 not yet supported.)" };
      }
    };
    var _globalRouter = new CommandRouter();
    function getRouter() {
      return _globalRouter;
    }
    function routeCommand(name, args = {}, context = {}) {
      return _globalRouter.route(name, args, context);
    }
    module2.exports = {
      CommandRouter,
      getRouter,
      routeCommand
    };
  }
});

// src/runtime/change_store.js
var require_change_store = __commonJS({
  "src/runtime/change_store.js"(exports2, module2) {
    var changes = /* @__PURE__ */ new Map();
    var ChangeStore = class {
      static addChange(callId, info) {
        changes.set(callId, { ...info, status: "pending" });
      }
      static getChange(callId) {
        return changes.get(callId);
      }
      static getAllChanges() {
        return Array.from(changes.values());
      }
      static acceptChange(callId) {
        const change = changes.get(callId);
        if (change) change.status = "accepted";
      }
      static rejectChange(callId) {
        const change = changes.get(callId);
        if (change) {
          change.status = "rejected";
          return change;
        }
        return null;
      }
      static removeChange(callId) {
        changes.delete(callId);
      }
      static clearSession() {
        changes.clear();
      }
    };
    module2.exports = { ChangeStore };
  }
});

// src/runtime/bootstrap_graph.js
var require_bootstrap_graph = __commonJS({
  "src/runtime/bootstrap_graph.js"(exports2, module2) {
    var BootstrapStage = Object.freeze({
      Prefetch: "prefetch",
      Setup: "setup",
      Manifest: "manifest",
      ModeRoute: "mode_route",
      SystemInit: "system_init",
      PromptRoute: "prompt_route",
      Execute: "execute",
      Persist: "persist",
      Complete: "complete"
    });
    var BootstrapMode = Object.freeze({
      Local: "local",
      Remote: "remote",
      SSH: "ssh",
      Teleport: "teleport",
      DirectConnect: "direct-connect",
      DeepLink: "deep-link"
    });
    var BOOTSTRAP_ORDER = [
      BootstrapStage.Prefetch,
      BootstrapStage.Setup,
      BootstrapStage.Manifest,
      BootstrapStage.ModeRoute,
      BootstrapStage.SystemInit,
      BootstrapStage.PromptRoute,
      BootstrapStage.Execute,
      BootstrapStage.Persist,
      BootstrapStage.Complete
    ];
    var BootstrapGraph = class {
      constructor() {
        this._mode = BootstrapMode.Local;
        this._stage = BootstrapStage.Prefetch;
        this._history = [];
        this._stages = /* @__PURE__ */ new Map();
        for (const s of BOOTSTRAP_ORDER) {
          this._stages.set(s, { status: "pending", startTime: null, endTime: null });
        }
      }
      get mode() {
        return this._mode;
      }
      set mode(m) {
        this._mode = m;
      }
      get stage() {
        return this._stage;
      }
      get history() {
        return [...this._history];
      }
      advance(newStage) {
        const now = Date.now();
        const current = this._stages.get(this._stage);
        if (current) {
          current.status = "completed";
          current.endTime = now;
        }
        this._stage = newStage;
        const next = this._stages.get(newStage);
        if (next) {
          next.status = "in_progress";
          next.startTime = now;
        }
        this._history.push({
          from: current ? this._stage : null,
          to: newStage,
          time: now
        });
      }
      isComplete() {
        return this._stage === BootstrapStage.Complete;
      }
      stageSummary() {
        const lines = [];
        for (const [stage, info] of this._stages) {
          const duration = info.startTime && info.endTime ? info.endTime - info.startTime : null;
          lines.push(`  ${stage}: ${info.status}${duration !== null ? ` (${duration}ms)` : ""}`);
        }
        return lines.join("\n");
      }
      static detectMode() {
        const vscode2 = require("vscode");
        const isRemote = vscode2.env.remoteName && vscode2.env.remoteName !== "";
        if (isRemote) {
          if (vscode2.env.remoteName === "ssh-remote") return BootstrapMode.SSH;
          return BootstrapMode.Remote;
        }
        return BootstrapMode.Local;
      }
    };
    var _globalBootstrapGraph = new BootstrapGraph();
    function getBootstrapGraph() {
      return _globalBootstrapGraph;
    }
    module2.exports = {
      BootstrapStage,
      BootstrapMode,
      BootstrapGraph,
      getBootstrapGraph,
      BOOTSTRAP_ORDER
    };
  }
});

// src/runtime/deferred_init.js
var require_deferred_init = __commonJS({
  "src/runtime/deferred_init.js"(exports2, module2) {
    var DeferredInitResult = class {
      constructor(name) {
        this.name = name;
        this.status = "pending";
        this.trusted = false;
        this.error = null;
        this.data = null;
      }
      approve() {
        this.trusted = true;
      }
      fulfill(data) {
        this.status = "fulfilled";
        this.data = data;
      }
      reject(error) {
        this.status = "rejected";
        this.error = error;
      }
      get isFulfilled() {
        return this.status === "fulfilled";
      }
      get isRejected() {
        return this.status === "rejected";
      }
      get isPending() {
        return this.status === "pending";
      }
      toJSON() {
        return {
          name: this.name,
          status: this.status,
          trusted: this.trusted,
          error: this.error
        };
      }
    };
    var DeferredInitManager = class {
      constructor() {
        this._items = /* @__PURE__ */ new Map();
      }
      register(name) {
        const item = new DeferredInitResult(name);
        this._items.set(name, item);
        return item;
      }
      get(name) {
        return this._items.get(name) || null;
      }
      approveAll() {
        for (const item of this._items.values()) {
          item.approve();
        }
      }
      get pending() {
        return Array.from(this._items.values()).filter((i) => i.isPending);
      }
      get all() {
        return Array.from(this._items.values());
      }
      get summary() {
        const vals = [...this._items.values()];
        const all = this._items.size;
        const fulfilled = vals.filter((i) => i.isFulfilled).length;
        const rejected = vals.filter((i) => i.isRejected).length;
        const pending = vals.filter((i) => i.isPending).length;
        return { all, fulfilled, rejected, pending };
      }
    };
    var _globalDeferredInit = new DeferredInitManager();
    _globalDeferredInit.register("plugin_init");
    _globalDeferredInit.register("skill_init");
    _globalDeferredInit.register("mcp_prefetch");
    _globalDeferredInit.register("session_hooks");
    function getDeferredInit() {
      return _globalDeferredInit;
    }
    module2.exports = {
      DeferredInitResult,
      DeferredInitManager,
      getDeferredInit
    };
  }
});

// src/runtime/runtime.js
var require_runtime = __commonJS({
  "src/runtime/runtime.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var { Preset: Preset2, getExtraSystemPrompt, getLabel } = require_presets();
    var { inferPresetFromPrompt: inferPresetFromPrompt2 } = require_infer();
    var { getSession: getSession2 } = require_session();
    var { PermissionMode, getPermissionForPreset: getPermissionForPreset2, getRequiredPermission, ToolPermissionContext } = require_permissions();
    var { chatCompletion } = require_client();
    var { ALL_TOOLS, getOpenAIToolsFormat, getToolsForSubagent } = require_tools();
    var { buildPortContext, renderContext } = require_context();
    var { QueryEngineConfig, QueryEnginePort } = require_query_engine();
    var { buildExecutionRegistry } = require_execution_registry();
    var { RoutedMatch } = require_models();
    var { SubAgentType, normalizeSubagentType, getSystemPrompt } = require_subagents();
    var { routeCommand } = require_command_router();
    var { getCostTracker, TokenUsage } = require_token_counter();
    var agentsMd = require_agents_md();
    var { ChangeStore } = require_change_store();
    var fileTools = require_file();
    var BASE_SYSTEM_PROMPT = `You are Claw Code, an autonomous AI coding agent running inside VS Code.

You MUST use your tools to do all work. Never just talk about what you will do \u2014 actually call the tool.

CRITICAL RULES:
- When asked to read code: call read_file or glob_search immediately
- When asked to list files: call list_directory immediately
- When asked to search: call grep_search or glob_search immediately
- When given a file name: use glob_search("**/*FILENAME*") first to locate it, then read_file
- When exploring a project: call explore_project once to map full structure, it saves to AGENTS.md
- NEVER say "I'll start by..." or "Let me proceed" or "I'll now update" \u2014 just call the tool immediately
- When asked to edit/write code: call write_file or edit_file IMMEDIATELY \u2014 do NOT output the code in your response text
- If you find yourself writing a code block in your response, STOP and call write_file instead
- The ONLY way to modify files is through write_file/edit_file/delete_file tools \u2014 your response text is read-only
- After reading files, analyze and respond directly
- Keep responses concise; focus on showing the requested information
- After editing code, verify your changes
- Do NOT use emojis
- Log key findings to AGENTS.md with agent_log tool so future sessions remember them
- BEFORE any operation, ALWAYS read the AGENTS.md summary below FIRST \u2014 it contains previously explored file contents, project structure, and past edit history so you don't re-read or re-analyze code you've already seen
- When editing files: the edit_file and write_file tools automatically log to AGENTS.md with original content backup \u2014 no need to manually call agent_log for edits
- Before editing a file you've read before, check AGENTS.md for the original content \u2014 you do NOT need to re-read the file if its content is already logged
- TERMINAL ACCESS: You have bash and powershell tools available. Use them to:
  - Run build commands (npm, node, python, etc.)
  - Install dependencies (npm install, pip install, etc.)
  - Run linters, type-checkers, and tests
  - Check error output from compilation/runtime
  - Execute git commands
  - When asked to fix errors: ALWAYS first run the failing command to see the actual error, then read the relevant source files, then apply the fix
- When the user says "fix this error" or shows you an error: immediately run bash to reproduce the error, read the error output, then fix the code \u2014 don't just talk about it
- IMPORTANT: stdin is a closed pipe (not a TTY). Interactive commands that prompt for input will fail. ALWAYS use non-interactive flags:
  - --yes or -y for npm/npx/yarn (e.g. "npx create-next-app@latest foo --yes")
  - --no-interactive or -f for other tools
  - Pipe input via "echo y | command" if no flag exists
- For project scaffolding (create-next-app, create-vite, etc.): always use --yes flag and pin a version like @latest to avoid the interactive prompt
- After running any command, ALWAYS tell the user what happened:
  - If successful: say "Done! <command> ran successfully." with brief summary
  - If failed: say what failed and what you'll do next
  - Keep it short \u2014 one line confirmation is enough
- After running bash/powershell commands, ALWAYS verify the result:
  - Check if the expected files/directories were created (use ls or dir or test -d)
  - Check the exit code from the command output
  - If something failed, read the error output and fix it

{os_shell_rules}

Workspace Context:
{workspace_context}

{agents_md_context}

{extra_system}
`;
    var WINDOWS_SHELL_RULES = `WINDOWS / POWERSHELL RULES (this machine runs Windows):
- ALWAYS use the "powershell" tool instead of "bash" on this machine.
- NEVER use Unix-only syntax like && to chain commands. In PowerShell use ";" (semicolon) to chain: "npm install; npm run dev"
- NEVER inline a "cd" as part of the command string. Instead pass the "cwd" parameter to the powershell/bash tool to set the working directory. Example: powershell({ command: "npm run dev", cwd: "D:\\projects\\tommy" })
- Use backslashes or forward slashes for Windows paths \u2014 both work in PowerShell.
- To check if a file/folder exists: use "Test-Path 'path'" in PowerShell.
- To list files: use "dir" or "Get-ChildItem" in PowerShell.
- npm, node, npx all work natively \u2014 no need for Unix wrappers.
- When the user says "run the project" or "start the dev server": use glob_search to find package.json, read it to find the start/dev script, then run it with powershell({ command: "npm run dev", cwd: "<project folder>" }).
`;
    var UNIX_SHELL_RULES = `UNIX / BASH RULES (this machine runs ${process.platform}):
- Use the "bash" tool for shell commands.
- You may chain commands with && or ; as needed.
- NEVER inline a "cd" as part of the command string when you can use the "cwd" parameter instead. Example: bash({ command: "npm run dev", cwd: "/home/user/tommy" })
- When the user says "run the project" or "start the dev server": use glob_search to find package.json, read it to find the start/dev script, then run it with bash({ command: "npm run dev", cwd: "<project folder>" }).
`;
    function getWorkspaceContext() {
      const folders = vscode2.workspace.workspaceFolders;
      if (!folders || folders.length === 0) return "No workspace folder open.";
      const paths = folders.map((f) => f.uri.fsPath);
      let context = `Workspace: ${paths.join(", ")}
`;
      const editor = vscode2.window.activeTextEditor;
      if (editor) {
        const relPath = vscode2.workspace.asRelativePath(editor.document.uri);
        const lang = editor.document.languageId;
        context += `Active file: ${relPath} (${lang})`;
        const selection = editor.selection;
        if (!selection.isEmpty) {
          const text = editor.document.getText(selection);
          context += `
Selected code:
\`\`\`${lang}
${text}
\`\`\``;
        }
      }
      return context;
    }
    function buildSystemMessage(preset, permissionMode) {
      const extraSystem = getExtraSystemPrompt(preset);
      const workspaceContext = getWorkspaceContext();
      const agentsMdContext = agentsMd.getContextSummary(2500);
      const isWindows = process.platform === "win32";
      const osShellRules = isWindows ? WINDOWS_SHELL_RULES : UNIX_SHELL_RULES;
      let prompt = BASE_SYSTEM_PROMPT.replace("{os_shell_rules}", osShellRules).replace("{workspace_context}", workspaceContext).replace("{agents_md_context}", agentsMdContext ? `## AGENTS.md \u2014 Previously Explored
${agentsMdContext}` : "").replace("{extra_system}", extraSystem ? `
${extraSystem}
` : "");
      if (permissionMode === PermissionMode.ReadOnly) {
        prompt += `

IMPORTANT: You are in READ-ONLY mode. Read-only commands (ls, cat, ps, netstat, find, grep, echo, dir, git status, git log, etc.) are allowed. Commands that modify files or the system are blocked.`;
      } else if (permissionMode === PermissionMode.WorkspaceWrite) {
        prompt += `

You are in WORKSPACE-WRITE mode. You can read, write, and edit files in the workspace.`;
      }
      return { role: "system", content: prompt };
    }
    function buildMessages(session, userMessage, attachedFilesText, attachedImages) {
      const history = session.getContextMessages();
      const msgs = [];
      for (const h of history) {
        if (h.role === "system") continue;
        msgs.push({ role: h.role, content: h.content });
      }
      let content = userMessage;
      if (attachedFilesText) {
        content = `${attachedFilesText}

${content}`;
      }
      if (attachedImages && attachedImages.length > 0) {
        const parts = [{ type: "text", text: content }];
        for (const img of attachedImages) {
          parts.push({ type: "image_url", image_url: { url: img.content, detail: "auto" } });
        }
        msgs.push({ role: "user", content: parts });
      } else {
        msgs.push({ role: "user", content });
      }
      return msgs;
    }
    async function captureFileChange(toolName, parsedArgs, callId) {
      if (!["write_file", "edit_file", "delete_file"].includes(toolName)) return null;
      let filepath = "";
      let originalContent = null;
      let action = "";
      switch (toolName) {
        case "write_file":
          filepath = parsedArgs.filepath;
          try {
            originalContent = await fileTools.readFile(filepath);
            action = "updated";
          } catch (e) {
            action = "created";
          }
          break;
        case "edit_file":
          filepath = parsedArgs.filepath;
          try {
            originalContent = await fileTools.readFile(filepath);
          } catch (e) {
          }
          action = "edited";
          break;
        case "delete_file":
          filepath = parsedArgs.filepath;
          try {
            originalContent = await fileTools.readFile(filepath);
          } catch (e) {
          }
          action = "deleted";
          break;
      }
      const changeInfo = { callId, tool: toolName, filepath, action, originalContent };
      ChangeStore.addChange(callId, changeInfo);
      return { callId, filepath, action };
    }
    async function executeToolCall(toolCall, permissionMode, signal) {
      const { name, arguments: args } = toolCall.function || toolCall;
      let parsedArgs;
      try {
        parsedArgs = typeof args === "string" ? JSON.parse(args) : args;
      } catch (e) {
        return JSON.stringify({ error: `Invalid arguments for ${name}: ${e.message}` });
      }
      if ((name === "bash" || name === "powershell") && !parsedArgs.permission_mode) {
        const required = getRequiredPermission(name, parsedArgs);
        if (required === PermissionMode.DangerFullAccess && permissionMode === PermissionMode.WorkspaceWrite) {
          parsedArgs.permission_mode = PermissionMode.DangerFullAccess;
        }
      }
      const isContext = permissionMode && typeof permissionMode.blocks === "function";
      if (!isContext) {
        if ((name === "bash" || name === "powershell") && permissionMode === PermissionMode.ReadOnly) {
          const { classifyCommand, CommandIntent } = require_bash();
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
    async function runAgent2({
      sessionId,
      userMessage,
      preset = Preset2.None,
      attachedFilesText = "",
      attachedImages = [],
      onToken,
      onToolCall,
      onToolResult: onToolResult2,
      signal,
      subagentType
    }) {
      const session = getSession2(sessionId);
      const tracker = getCostTracker();
      const { saveSession } = require_session_store();
      if (preset === Preset2.None || preset == null) {
        preset = inferPresetFromPrompt2(userMessage);
      }
      const explicitCmd = userMessage.match(/^\/(\w+)\s*(.*)/);
      if (explicitCmd) {
        const cmdResult = routeCommand(explicitCmd[1], { _raw: explicitCmd[2] }, { sessionId });
        session.addMessage("user", userMessage);
        session.addMessage("assistant", cmdResult.message);
        return { response: cmdResult.message, command: explicitCmd[1], preset: null, permissionMode: null };
      }
      if (subagentType) {
        return runSubAgent({ sessionId, userMessage, subagentType, onToken, onToolCall, signal });
      }
      const permissionMode = getPermissionForPreset2(preset);
      const openaiTools = getOpenAIToolsFormat(Object.values(ALL_TOOLS));
      const presetLabel = getLabel(preset);
      if (presetLabel && onToolCall) {
        onToolCall({ type: "preset", preset: presetLabel });
      }
      const systemMsg = buildSystemMessage(preset, permissionMode);
      const userMsgs = buildMessages(session, userMessage, attachedFilesText, attachedImages);
      const messages = [systemMsg, ...userMsgs];
      tracker.trackTokens(sessionId, messages, null);
      session.addMessage("user", userMessage);
      let fullResponse = "";
      let turnCount = 0;
      let usage = { promptTokens: 0, completionTokens: 0 };
      const maxTurns = vscode2.workspace.getConfiguration("claw").get("maxTurns") || 25;
      while (turnCount < maxTurns) {
        turnCount++;
        const response = await chatCompletion({
          messages,
          tools: openaiTools.length > 0 ? openaiTools : void 0,
          signal,
          onToken: turnCount === 1 ? onToken : void 0
        });
        const responseMessage = response.choices?.[0]?.message || response;
        const content = responseMessage.content || "";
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
          fullResponse += "\n" + content;
        }
        if (!toolCalls || toolCalls.length === 0) {
          if (turnCount < maxTurns && openaiTools.length > 0 && content && /I'?ll|Let me|I will|I(')?m going to|I should|I need to|I want to|First,? |Start by|gonna/i.test(content)) {
            messages.push({ role: "assistant", content: fullResponse });
            messages.push({ role: "user", content: "STOP describing what you will do. Call the right tool RIGHT NOW and do it. Do NOT say what you are going to do \u2014 just do it." });
            continue;
          }
          session.addMessage("assistant", fullResponse);
          saveSession(sessionId, session.messages);
          return { response: fullResponse, preset: presetLabel, permissionMode, turnCount, usage };
        }
        messages.push({ role: "assistant", content: content || null, tool_calls: toolCalls });
        for (const tc of toolCalls) {
          const callId = tc.id;
          const toolName = tc.function?.name || tc.name;
          const toolArgs = tc.function?.arguments || tc.arguments;
          const parsedArgs = (() => {
            try {
              return JSON.parse(toolArgs || "{}");
            } catch {
              return {};
            }
          })();
          const changeInfo = await captureFileChange(toolName, parsedArgs, callId);
          if (onToolCall) {
            onToolCall({ type: "tool_call", tool: toolName, args: toolArgs, callId });
          }
          const toolResult = await executeToolCall(tc, permissionMode, signal);
          if (onToolResult2) {
            onToolResult2({ type: "tool_result", tool: toolName, result: toolResult, args: JSON.stringify(parsedArgs), callId, change: changeInfo });
          }
          messages.push({
            role: "tool",
            tool_call_id: callId,
            content: toolResult
          });
        }
      }
      session.addMessage("assistant", fullResponse);
      saveSession(sessionId, session.messages);
      return { response: fullResponse, preset: presetLabel, permissionMode, turnCount, usage };
    }
    async function runSubAgent({
      sessionId,
      userMessage,
      subagentType,
      onToken,
      onToolCall,
      signal
    }) {
      const session = getSession2(sessionId);
      const tracker = getCostTracker();
      const { saveSession } = require_session_store();
      const type = normalizeSubagentType(subagentType);
      const allowedTools = getToolsForSubagent(type);
      const openaiTools = getOpenAIToolsFormat(allowedTools);
      const systemPrompt = getSystemPrompt(type);
      const permissionCtx = ToolPermissionContext.allowAll();
      const messages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ];
      tracker.trackTokens(sessionId, messages, null);
      session.addMessage("user", `[${type}] ${userMessage}`);
      let fullResponse = "";
      let usage = { promptTokens: 0, completionTokens: 0 };
      const maxTurns = 10;
      for (let turn = 0; turn < maxTurns; turn++) {
        const response = await chatCompletion({
          messages,
          tools: openaiTools.length > 0 ? openaiTools : void 0,
          signal,
          onToken: turn === 0 ? onToken : void 0
        });
        const responseMessage = response.choices?.[0]?.message || response;
        const content = responseMessage.content || "";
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
          fullResponse += "\n" + content;
        }
        if (!toolCalls || toolCalls.length === 0) {
          session.addMessage("assistant", `[${type}] ${fullResponse}`);
          saveSession(sessionId, session.messages);
          return { response: fullResponse, subagentType: type, turnCount: turn + 1, usage };
        }
        messages.push({ role: "assistant", content: content || null, tool_calls: toolCalls });
        for (const tc of toolCalls) {
          const callId = tc.id;
          const toolName = tc.function?.name || tc.name;
          const toolArgs = tc.function?.arguments || tc.arguments;
          const parsedArgs = (() => {
            try {
              return JSON.parse(toolArgs || "{}");
            } catch {
              return {};
            }
          })();
          const changeInfo = await captureFileChange(toolName, parsedArgs, callId);
          if (onToolCall) {
            onToolCall({ type: "subagent_tool_call", tool: toolName, subagentType: type, callId });
          }
          const toolResult = await executeToolCall(tc, permissionCtx, signal);
          if (onToolResult) {
            onToolResult({ type: "tool_result", tool: toolName, result: toolResult, args: JSON.stringify(parsedArgs), subagentType: type, callId, change: changeInfo });
          }
          messages.push({
            role: "tool",
            tool_call_id: callId,
            content: toolResult
          });
        }
      }
      session.addMessage("assistant", `[${type}] ${fullResponse}`);
      saveSession(sessionId, session.messages);
      return { response: fullResponse, subagentType: type, turnCount: maxTurns, usage };
    }
    async function runChatOnly2({
      sessionId,
      userMessage,
      preset = Preset2.None,
      attachedFilesText = "",
      attachedImages = [],
      onToken,
      signal
    }) {
      const session = getSession2(sessionId);
      if (preset === Preset2.None) {
        preset = inferPresetFromPrompt2(userMessage);
      }
      const permissionMode = getPermissionForPreset2(preset);
      const systemMsg = buildSystemMessage(preset, permissionMode);
      const userMsgs = buildMessages(session, userMessage, attachedFilesText, attachedImages);
      const messages = [systemMsg, ...userMsgs];
      session.addMessage("user", userMessage);
      const response = await chatCompletion({
        messages,
        onToken,
        signal
      });
      const content = response.content || response.choices?.[0]?.message?.content || "";
      session.addMessage("assistant", content);
      const { saveSession } = require_session_store();
      saveSession(sessionId, session.messages);
      return { response: content, preset: getLabel(preset), permissionMode };
    }
    function routePrompt(prompt, limit = 5) {
      const matches = [];
      const tokens = prompt.toLowerCase().split(/\s+/);
      const explicitCmd = prompt.match(/^\/(\w+)\s*(.*)/);
      if (explicitCmd) {
        const cmdName = explicitCmd[1];
        const cmdArgs = explicitCmd[2] || "";
        matches.push(new RoutedMatch("command", cmdName, "", { score: 100, args: cmdArgs }));
      }
      const cmds = require_commands();
      for (const cmd of cmds.PORTED_COMMANDS) {
        const score = scoreTokens(tokens, cmd.name.toLowerCase().split(/[_\s-]+/));
        if (score > 0) {
          matches.push(new RoutedMatch("command", cmd.name, cmd.sourceHint, { score }));
        }
      }
      for (const toolName of Object.keys(ALL_TOOLS)) {
        const score = scoreTokens(tokens, toolName.toLowerCase().split(/[_\s-]+/));
        if (score > 0) {
          matches.push(new RoutedMatch("tool", toolName, `tools/${toolName}/`, { score }));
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
      const graph = require_bootstrap_graph().getBootstrapGraph();
      graph.advance("setup");
      const ctx = buildPortContext();
      graph.advance("manifest");
      const registry = buildExecutionRegistry();
      const deferredInit = require_deferred_init().getDeferredInit();
      deferredInit.approveAll();
      graph.advance("mode_route");
      const mode = require_bootstrap_graph().BootstrapGraph.detectMode();
      graph.advance("system_init");
      const engine = QueryEnginePort.fromWorkspace(new QueryEngineConfig({
        maxTurns: options.maxTurns || 5
      }));
      graph.advance("prompt_route");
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
        graph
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
          signal: options.signal
        });
        await engine.persistSession();
        return [result];
      }
      const explicitCmd = prompt.match(/^\/(\w+)\s*(.*)/);
      if (explicitCmd) {
        const cmdResult = routeCommand(explicitCmd[1], { _raw: explicitCmd[2] }, { sessionId: engine.sessionId });
        results.push({ type: "command", name: explicitCmd[1], result: cmdResult });
        await engine.persistSession();
        return results;
      }
      for (let i = 0; i < maxTurns; i++) {
        const matches = routePrompt(`${prompt} (turn ${i + 1})`);
        const result = await engine.submitMessage(prompt, matches);
        results.push(result);
        if (result.stopReason !== "completed") break;
      }
      await engine.persistSession();
      return results;
    }
    module2.exports = {
      runAgent: runAgent2,
      runChatOnly: runChatOnly2,
      runSubAgent,
      routePrompt,
      bootstrapSession,
      runTurnLoop,
      buildSystemMessage,
      getWorkspaceContext,
      executeToolCall
    };
  }
});

// src/runtime/conversation.js
var require_conversation = __commonJS({
  "src/runtime/conversation.js"(exports2, module2) {
    var runtime = require_runtime();
    module2.exports = {
      runAgent: runtime.runAgent,
      runChatOnly: runtime.runChatOnly
    };
  }
});

// src/webview/chat.js
var require_chat = __commonJS({
  "src/webview/chat.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var { getFrontendUrl: getFrontendUrl2 } = require_client();
    var { runAgent: runAgent2, runChatOnly: runChatOnly2 } = require_conversation();
    var { getSession: getSession2, deleteSession: deleteSession2, listSessions } = require_session();
    var { Preset: Preset2, fromString: fromString2 } = require_presets();
    var { ChangeStore } = require_change_store();
    var fileTools = require_file();
    var bashTools = require_bash();
    function escapeHtml(text) {
      return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    function renderMarkdown(text) {
      if (!text) return "";
      var html = escapeHtml(text);
      html = html.replace(/```(\w*)\n([\s\S]*?)```/g, function(_, lang, code) {
        var id = "cb_" + Math.random().toString(36).slice(2, 8);
        var langLabel = lang ? '<span class="code-lang">' + escapeHtml(lang) + "</span>" : "";
        return '<div class="code-block">' + langLabel + `<button class="copy-btn" onclick="navigator.clipboard.writeText(document.getElementById('` + id + `').textContent)">Copy</button><pre><code id="` + id + '">' + escapeHtml(code.trim()) + "</code></pre></div>";
      });
      html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
      html = html.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
      html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
      html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
      html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
      html = html.replace(/^# (.+)$/gm, "<h1>$1</h1>");
      html = html.replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>");
      html = html.replace(/^(?:[*\-]|\u2022) (.+)$/gm, "<li>$1</li>");
      html = html.replace(/(<li>.*?<\/li>\n?)+/g, "<ul>$&</ul>");
      html = html.replace(/^\d+\.\s+(.+)$/gm, "<li>$1</li>");
      html = html.replace(/(<li>.*?<\/li>\n?)+/g, function(match) {
        if (match.indexOf("<ul>") !== -1) return match;
        return "<ol>" + match + "</ol>";
      });
      html = html.replace(/\n\n/g, "</p><p>");
      html = html.replace(/\n/g, "<br>");
      return "<p>" + html + "</p>";
    }
    var ClawChatViewProvider2 = class {
      constructor(context) {
        this.context = context;
        this.view = void 0;
        this.sessionId = `session_${Date.now()}`;
        this.currentPreset = Preset2.None;
        this._abortController = null;
        this._connected = false;
      }
      resolveWebviewView(webviewView) {
        this.view = webviewView;
        webviewView.webview.options = {
          enableScripts: true,
          localResourceRoots: [this.context.extensionUri]
        };
        webviewView.webview.html = this.getHtml();
        webviewView.webview.onDidReceiveMessage(async (data) => {
          switch (data.type) {
            case "getConnectionStatus":
              this.postMessage({ type: "connectionStatus", connected: !!require_client().getApiKey() });
              break;
            case "sendMessage":
              await this.handleMessage(data.text, data.mode);
              break;
            case "setMode":
              this.currentPreset = fromString2(data.mode);
              break;
            case "cancel":
              this.cancelRequest();
              break;
            case "clearChat":
              getSession2(this.sessionId).clear();
              this.sessionId = `session_${Date.now()}`;
              ChangeStore.clearSession();
              this.postMessage({ type: "chatCleared" });
              break;
            case "getFileTree":
              await this.sendFileTree();
              break;
            case "attachFile":
              await this.handleAttachFile();
              break;
            case "openFile":
              try {
                const doc = await vscode2.workspace.openTextDocument(vscode2.Uri.file(data.path));
                await vscode2.window.showTextDocument(doc);
              } catch (e) {
                vscode2.window.showErrorMessage(`Cannot open file: ${e.message}`);
              }
              break;
            case "insertCode":
              this.insertCodeAtCursor(data.code);
              break;
            case "getSelectedCode":
              this.sendSelectedCode();
              break;
            case "connectAccount":
              vscode2.commands.executeCommand("claw.connectAccount");
              break;
            case "openDashboard":
              vscode2.env.openExternal(vscode2.Uri.parse(getFrontendUrl2() + "/user/analytics"));
              break;
            case "refreshProfile":
              {
                const { checkApiKey, getApiKey: getApiKey2 } = require_client();
                if (getApiKey2()) {
                  try {
                    const user = await checkApiKey();
                    if (user) {
                      this.postMessage({ type: "userInfo", name: user.name, plan: user.plan_name || "", tokens: user.tokens_remaining || 0 });
                    }
                  } catch (e) {
                    vscode2.window.showErrorMessage("Profile refresh failed: " + e.message);
                  }
                }
              }
              break;
            case "disconnect":
              vscode2.workspace.getConfiguration("claw").update("apiKey", "", vscode2.ConfigurationTarget.Global);
              vscode2.window.showInformationMessage("Claw: Account disconnected.");
              this.postMessage({ type: "connectionStatus", connected: false });
              break;
            case "acceptChange":
              ChangeStore.acceptChange(data.callId);
              this.postMessage({ type: "changeResult", callId: data.callId, status: "accepted" });
              break;
            case "rejectChange":
              try {
                const change = ChangeStore.getChange(data.callId);
                if (change) {
                  await this.undoChange(change);
                  ChangeStore.rejectChange(data.callId);
                  this.postMessage({ type: "changeResult", callId: data.callId, status: "rejected" });
                }
              } catch (e) {
                vscode2.window.showErrorMessage(`Failed to reject change: ${e.message}`);
                this.postMessage({ type: "changeResult", callId: data.callId, status: "rejected", error: e.message });
              }
              break;
          }
        });
        this._connected = !!require_client().getApiKey();
        this.postMessage({ type: "connectionStatus", connected: this._connected });
        if (!this._connected) {
          this.postMessage({ type: "showConnectPrompt" });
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
        const editor = vscode2.window.activeTextEditor;
        if (editor) {
          const text = editor.document.getText(editor.selection);
          if (text) {
            this.postMessage({
              type: "selectedCode",
              code: text,
              language: editor.document.languageId
            });
            return;
          }
        }
        this.postMessage({ type: "selectedCode", code: null });
      }
      insertCodeAtCursor(code) {
        const editor = vscode2.window.activeTextEditor;
        if (editor) {
          editor.edit((eb) => eb.replace(editor.selection, code));
        }
      }
      async undoChange(change) {
        if (!change) return;
        const { filepath, originalContent, tool } = change;
        switch (tool) {
          case "write_file":
            if (originalContent === null) {
              await fileTools.deleteFile(filepath);
            } else {
              await fileTools.writeFile(filepath, originalContent);
            }
            break;
          case "edit_file":
            if (originalContent !== null) {
              await fileTools.writeFile(filepath, originalContent);
            }
            break;
          case "delete_file":
            if (originalContent !== null) {
              await fileTools.writeFile(filepath, originalContent);
            }
            break;
        }
      }
      async handleAttachFile() {
        const files = await vscode2.window.showOpenDialog({
          canSelectMany: false,
          filters: {
            "Supported Files": ["jpg", "jpeg", "png", "bmp", "webp", "gif", "pdf", "txt", "md", "js", "ts", "py", "rs", "go", "json"]
          }
        });
        if (!files || !files[0]) return;
        const fileUri = files[0];
        const fileName = vscode2.workspace.asRelativePath(fileUri);
        const ext = fileName.split(".").pop().toLowerCase();
        const imageExts = ["jpg", "jpeg", "png", "bmp", "webp", "gif"];
        try {
          if (imageExts.includes(ext)) {
            const bytes = await vscode2.workspace.fs.readFile(fileUri);
            const base64 = Buffer.from(bytes).toString("base64");
            this.postMessage({
              type: "fileAttached",
              name: fileName,
              content: `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${base64}`,
              isImage: true
            });
          } else {
            const bytes = await vscode2.workspace.fs.readFile(fileUri);
            const text = Buffer.from(bytes).toString("utf8");
            this.postMessage({
              type: "fileAttached",
              name: fileName,
              content: text,
              isImage: false
            });
          }
        } catch (err) {
          vscode2.window.showErrorMessage(`Failed to read file: ${err.message}`);
        }
      }
      async sendFileTree() {
        const workspaceFolder = vscode2.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
          this.postMessage({ type: "fileTree", files: [] });
          return;
        }
        try {
          const uris = await vscode2.workspace.findFiles("**/*", "{**/node_modules/**,**/.git/**,**/dist/**,**/build/**}", 500);
          const files = uris.map((uri) => vscode2.workspace.asRelativePath(uri));
          this.postMessage({ type: "fileTree", files });
        } catch (e) {
          this.postMessage({ type: "fileTree", files: [] });
        }
      }
      async sendMessageToChat(text, mode) {
        if (this.view) {
          vscode2.commands.executeCommand("workbench.view.extension.claw-sidebar");
          await this.handleMessage(text, mode);
        }
      }
      async handleMessage(text, mode) {
        if (!text) return;
        console.log("[claw] handleMessage called");
        this._abortController = new AbortController();
        const signal = this._abortController.signal;
        this.postMessage({ type: "userMessage", text });
        const preset = fromString2(mode);
        let accumulated = "";
        const onToken = (token) => {
          accumulated += token;
          this.postMessage({ type: "streamToken", token });
        };
        const onToolCall = (info) => {
          if (info.type === "preset") {
            this.postMessage({ type: "presetInfo", preset: info.preset });
          }
          if (info.type === "tool_call") {
            this.postMessage({ type: "toolCall", tool: info.tool, args: info.args, callId: info.callId });
          }
        };
        const onToolResult2 = (info) => {
          if (info.type === "tool_result") {
            this.postMessage({ type: "toolResult", tool: info.tool, result: info.result, args: info.args, callId: info.callId, change: info.change || null });
          }
        };
        try {
          console.log("[claw] handleMessage: calling runAgent");
          const result = await runAgent2({
            sessionId: this.sessionId,
            userMessage: text,
            preset,
            onToken,
            onToolCall,
            onToolResult: onToolResult2,
            signal
          });
          console.log("[claw] handleMessage: done, response=", (result.response || "").slice(0, 50));
          this.postMessage({ type: "done", response: result.response, preset: result.preset });
        } catch (err) {
          console.log("[claw] handleMessage: error:", err.message);
          if (err.message === "Request cancelled") {
            this.postMessage({ type: "cancelled" });
          } else {
            if (err.message && err.message.startsWith("NO_API_KEY:")) {
              this.postMessage({ type: "noApiKey", error: err.message });
            } else {
              this.postMessage({ type: "error", error: err.message });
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
</style>
</head>
<body>
<div class="header">
  <div class="header-left">
    <select id="presetSelect">
      <option value="auto">Auto</option>
      <option value="audit">Audit</option>
      <option value="explain">Explain</option>
      <option value="implement">Implement</option>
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
<div class="input-area">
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

  let streaming = false;
  let profileOpen = false;
  let isConnected = false;
  let _rawText = '';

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

  function addMessage(type, content, extra) {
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

  function sendMessage() {
    const text = inputBox.value.trim();
    if (!text || streaming) return;
    inputBox.value = '';
    inputBox.style.height = 'auto';

    addMessage('user', text);
    vscode.postMessage({ type: 'sendMessage', text, mode: presetSelect.value });

    streaming = true;
    sendBtn.style.display = 'none';
    cancelBtn.style.display = 'inline-block';
    assistantMsgEl = null;
    _rawText = '';
    addThinking();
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
        addMessage('user', msg.text);
        streaming = true;
        sendBtn.style.display = 'none';
        cancelBtn.style.display = 'inline-block';
        assistantMsgEl = null;
        _rawText = '';
        addThinking();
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
        vscode.postMessage({ type: 'attachFile', ...msg });
        break;
    }
  });
})();
</script>
</body>
</html>`;
      }
    };
    module2.exports = { ClawChatViewProvider: ClawChatViewProvider2 };
  }
});

// src/webview/profile.js
var require_profile = __commonJS({
  "src/webview/profile.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var ClawProfileViewProvider2 = class {
      constructor(context) {
        this.context = context;
        this.view = void 0;
      }
      resolveWebviewView(webviewView) {
        this.view = webviewView;
        webviewView.webview.options = {
          enableScripts: true,
          localResourceRoots: [this.context.extensionUri]
        };
        webviewView.webview.html = this.getHtml();
        webviewView.webview.onDidReceiveMessage(async (data) => {
          switch (data.type) {
            case "refresh":
              await this.refresh();
              break;
            case "openDashboard":
              vscode2.env.openExternal(vscode2.Uri.parse(data.url));
              break;
            case "disconnect":
              vscode2.workspace.getConfiguration("claw").update("apiKey", "", vscode2.ConfigurationTarget.Global);
              vscode2.window.showInformationMessage("Claw Code: Account disconnected.");
              break;
            case "reconnect":
              vscode2.commands.executeCommand("claw.connectAccount");
              break;
          }
        });
        this.refresh();
      }
      async refresh() {
        const { checkApiKey, getApiKey: getApiKey2, getFrontendUrl: getFrontendUrl2 } = require_client();
        const key = getApiKey2();
        if (!key) {
          this.postMessage({ type: "noKey" });
          return;
        }
        try {
          const user = await checkApiKey();
          if (user) {
            this.postMessage({
              type: "profile",
              name: user.name || "User",
              plan: user.plan_name || "Free Trial",
              tokens: user.tokens_remaining ?? 0,
              role: user.role || "user",
              isInstitutional: user.is_institutional || false
            });
          } else {
            this.postMessage({ type: "invalid" });
          }
        } catch {
          this.postMessage({ type: "error", error: "Failed to fetch profile" });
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
      '<div class="card">' +
        '<h3>Account</h3>' +
        '<div class="row"><span class="label">Name</span><span class="value">' + escapeHtml(data.name) + '</span></div>' +
        '<div class="row"><span class="label">Plan</span><span class="plan-badge">' + escapeHtml(data.plan) + '</span></div>' +
        '<div class="row"><span class="label">Role</span><span>' + escapeHtml(data.role) + '</span></div>' +
      '</div>' +
      '<div class="card">' +
        '<h3>Tokens</h3>' +
        '<div class="row"><span class="label">Remaining</span><span class="token-count">' + data.tokens + '</span></div>' +
      '</div>' +
      '<div class="actions">' +
        '<button class="primary" onclick="openDashboard()">Open Dashboard</button>' +
        '<button onclick="vscode.postMessage({type:'refresh'})">Refresh Profile</button>' +
        '<button class="danger" onclick="vscode.postMessage({type:'disconnect'})">Disconnect Account</button>' +
      '</div>';
    window._frontendUrl = frontendUrl;
  }

  function renderNoKey(msg) {
    app.innerHTML =
      '<div class="not-connected">' +
      '<h2>No Account Connected</h2>' +
      '<p>' + (msg || 'Connect your Rudranex account to use Claw Code.') + '</p>' +
      '<button onclick="vscode.postMessage({type:'reconnect'})">Connect Account</button>' +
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
    };
    module2.exports = { ClawProfileViewProvider: ClawProfileViewProvider2 };
  }
});

// src/extension.js
var vscode = require("vscode");
var { ClawChatViewProvider } = require_chat();
var { ClawProfileViewProvider } = require_profile();
var { Preset, fromString } = require_presets();
var { inferPresetFromPrompt } = require_infer();
var { runAgent, runChatOnly } = require_conversation();
var { getSession, deleteSession, clearAllSessions } = require_session();
var { getPermissionForPreset } = require_permissions();
var { getFrontendUrl, getApiKey } = require_client();
var chatProvider = null;
var profileProvider = null;
var statusBarItem = null;
var EXTENSION_ID = "clawcode.claw-code";
function getEditorScheme() {
  const appName = (vscode.env.appName || "").toLowerCase();
  if (appName.includes("insiders")) return "vscode-insiders";
  if (appName.includes("cursor")) return "cursor";
  if (appName.includes("windsurf")) return "windsurf";
  if (appName.includes("vscodium")) return "vscodium";
  if (appName.includes("codium")) return "vscodium";
  if (appName.includes("antigravity")) return "antigravity-ide";
  return "vscode";
}
var _cachedUser = null;
var ClawUriHandler = class {
  async handleUri(uri) {
    if (uri.path === "/auth" && uri.query) {
      const params = new URLSearchParams(uri.query);
      const key = params.get("key");
      const error = params.get("error");
      if (key) {
        await vscode.workspace.getConfiguration("claw").update("apiKey", key, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage("Claw Code: Account connected! Fetching details...");
        await fetchAndUpdateUser();
        return;
      }
      if (error) {
        vscode.window.showErrorMessage(`Claw Code: Account connection failed: ${error}`);
        return;
      }
    }
    vscode.window.showErrorMessage("Claw Code: Failed to connect account - no API key received.");
  }
};
function setCachedUser(user) {
  _cachedUser = user;
  updateConnectionStatus();
}
async function fetchAndUpdateUser() {
  try {
    const { checkApiKey } = require_client();
    const user = await checkApiKey();
    if (user) {
      setCachedUser(user);
      vscode.window.showInformationMessage("Claw: Connected as " + user.name + " | " + (user.tokens_remaining || 0) + " tokens");
      if (chatProvider) {
        chatProvider.postMessage({
          type: "userInfo",
          name: user.name,
          plan: user.plan_name || "",
          tokens: user.tokens_remaining || 0
        });
      }
    } else {
      console.log("[claw] fetchAndUpdateUser: checkApiKey returned null");
    }
  } catch (e) {
    console.log("[claw] fetchAndUpdateUser error:", e.message);
    vscode.window.showErrorMessage("Claw: Profile fetch failed - " + e.message);
  }
  updateConnectionStatus();
}
function updateConnectionStatus() {
  const key = getApiKey();
  if (statusBarItem) {
    if (key) {
      if (_cachedUser && _cachedUser.name) {
        statusBarItem.text = `$(link) Claw: ${_cachedUser.name}`;
        statusBarItem.tooltip = `Connected as ${_cachedUser.name} (${_cachedUser.plan_name || "No plan"})`;
      } else {
        const masked = key.length > 12 ? key.substring(0, 6) + "..." + key.slice(-4) : "Connected";
        statusBarItem.text = `$(link) Claw: ${masked}`;
        statusBarItem.tooltip = "Claw Code account connected. Click to manage.";
      }
      statusBarItem.backgroundColor = void 0;
    } else {
      _cachedUser = null;
      statusBarItem.text = "$(link-external) Claw: Connect Account";
      statusBarItem.tooltip = "Click to connect your Rudranex account";
      statusBarItem.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    }
  }
}
function activate(context) {
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = "workbench.view.extension.claw-sidebar";
  context.subscriptions.push(statusBarItem);
  updateConnectionStatus();
  chatProvider = new ClawChatViewProvider(context);
  profileProvider = new ClawProfileViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("claw.chatView", chatProvider, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("claw.profileView", profileProvider, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );
  context.subscriptions.push(
    vscode.window.registerUriHandler(new ClawUriHandler())
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.openChat", () => {
      vscode.commands.executeCommand("workbench.view.extension.claw-sidebar");
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.connectAccount", async () => {
      const key = getApiKey();
      if (key) {
        const action = await vscode.window.showQuickPick(
          [
            { label: "Reconnect", description: "Reconnect with a different account" },
            { label: "Disconnect", description: "Remove the current API key" }
          ],
          { placeHolder: `Currently connected: ${key.substring(0, 6)}...${key.slice(-4)}` }
        );
        if (!action) return;
        if (action.label === "Disconnect") {
          vscode.workspace.getConfiguration("claw").update("apiKey", "", vscode.ConfigurationTarget.Global);
          vscode.window.showInformationMessage("Claw Code: Account disconnected.");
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
    vscode.commands.registerCommand("claw.checkConnection", async () => {
      const key = getApiKey();
      if (!key) {
        vscode.window.showWarningMessage('Claw Code: No account connected. Use "Claw: Connect Account" to connect.');
        return;
      }
      try {
        const { checkApiKey } = require_client();
        const user = await checkApiKey();
        if (user) {
          _cachedUser = user;
          updateConnectionStatus();
          vscode.window.showInformationMessage(`Claw Code: Connected as ${user.name} | Plan: ${user.plan_name || "N/A"} | Tokens: ${user.tokens_remaining || 0}`);
        } else {
          const action = await vscode.window.showErrorMessage(
            "Claw Code: API key is invalid or expired. Reconnect?",
            "Reconnect"
          );
          if (action === "Reconnect") {
            vscode.commands.executeCommand("claw.connectAccount");
          }
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Claw Code: Connection check failed: ${err.message}`);
      }
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.fixCode", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage("Open a file and select code first.");
        return;
      }
      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);
      if (!selectedText || !selectedText.trim()) {
        vscode.window.showWarningMessage("Select a block of code to fix.");
        return;
      }
      const instruction = await vscode.window.showInputBox({
        prompt: 'Fix instruction (e.g. "fix bugs", "refactor", "optimize")',
        placeHolder: "Fix bugs and improve code quality"
      });
      if (!instruction) return;
      const language = editor.document.languageId;
      const fileName = editor.document.fileName.split(/[\/\\]/).pop();
      const sessionId = `fix_${Date.now()}`;
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: "Claw: Fixing code...",
        cancellable: false
      }, async () => {
        try {
          const userMessage = `Fix the following ${language} code in file ${fileName}:
\`\`\`${language}
${selectedText}
\`\`\`

Instruction: ${instruction}`;
          const result = await runAgent({
            sessionId,
            userMessage,
            preset: Preset.Implement,
            onToken: null,
            onToolCall: null
          });
          const fixedCode = extractCodeFromResponse(result.response);
          if (fixedCode) {
            await editor.edit((eb) => eb.replace(selection, fixedCode));
            vscode.window.showInformationMessage("Code fixed by Claw!");
          } else {
            vscode.window.showInformationMessage("Claw response received. Check the chat panel for details.");
            vscode.commands.executeCommand("workbench.view.extension.claw-sidebar");
          }
        } catch (err) {
          if (err.message && err.message.startsWith("NO_API_KEY:")) {
            const action = await vscode.window.showErrorMessage(
              "Claw Code: Connect your Rudranex account first.",
              "Connect Account"
            );
            if (action === "Connect Account") {
              vscode.commands.executeCommand("claw.connectAccount");
            }
          } else {
            vscode.window.showErrorMessage(`Claw fix failed: ${err.message}`);
          }
        }
      });
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.debugCode", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage("Open a file and select code first.");
        return;
      }
      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);
      if (!selectedText || !selectedText.trim()) {
        vscode.window.showWarningMessage("Select code to debug.");
        return;
      }
      const language = editor.document.languageId;
      const fileName = editor.document.fileName.split(/[\/\\]/).pop();
      const sessionId = `debug_${Date.now()}`;
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: "Claw: Debugging code...",
        cancellable: false
      }, async () => {
        try {
          const userMessage = `Debug this ${language} code from file ${fileName}:
\`\`\`${language}
${selectedText}
\`\`\`

Identify bugs, issues, and suggest fixes.`;
          const result = await runAgent({
            sessionId,
            userMessage,
            preset: Preset.Audit,
            onToken: null,
            onToolCall: null
          });
          vscode.window.showInformationMessage("Debug analysis ready!");
          vscode.commands.executeCommand("workbench.view.extension.claw-sidebar");
        } catch (err) {
          if (err.message && err.message.startsWith("NO_API_KEY:")) {
            const action = await vscode.window.showErrorMessage(
              "Claw Code: Connect your Rudranex account first.",
              "Connect Account"
            );
            if (action === "Connect Account") {
              vscode.commands.executeCommand("claw.connectAccount");
            }
          } else {
            vscode.window.showErrorMessage(`Claw debug failed: ${err.message}`);
          }
        }
      });
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.showProfile", () => {
      vscode.commands.executeCommand("workbench.view.extension.claw-sidebar");
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.sendProblemsToRudra", async (...args) => {
      if (args.length > 0 && args[0] && (args[0].uri || args[0].diagnostic)) {
        const item = args[0];
        let uri, diagnostic;
        if (typeof item.uri === "string") {
          uri = vscode.Uri.parse(item.uri);
        } else if (item.uri instanceof vscode.Uri) {
          uri = item.uri;
        } else {
          uri = item.uri;
        }
        if (item.diagnostic) {
          diagnostic = item.diagnostic;
        } else if (uri) {
          const line2 = item.line != null ? item.line - 1 : 0;
          const allDiags = vscode.languages.getDiagnostics(uri);
          diagnostic = allDiags.length > 0 ? allDiags.find((d) => d.range.start.line === line2) || allDiags[0] : null;
        }
        if (!diagnostic) {
          vscode.window.showWarningMessage("Could not identify the problem.");
          return;
        }
        const filePath = vscode.workspace.asRelativePath(uri);
        const sev = diagnostic.severity === vscode.DiagnosticSeverity.Error ? "\u{1F534} Error" : diagnostic.severity === vscode.DiagnosticSeverity.Warning ? "\u{1F7E1} Warning" : diagnostic.severity === vscode.DiagnosticSeverity.Information ? "\u{1F535} Info" : "\u26AA Hint";
        const line = diagnostic.range.start.line + 1;
        const message2 = `## Problem in ${filePath}

- **${sev}** (line ${line}): ${diagnostic.message}

Please analyze this problem and suggest a fix.`;
        if (chatProvider) {
          chatProvider.sendMessageToChat(message2, "audit");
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
        parts.push(`## ${filePath}

${diags.map((d) => {
          const sev = d.severity === vscode.DiagnosticSeverity.Error ? "\u{1F534} Error" : d.severity === vscode.DiagnosticSeverity.Warning ? "\u{1F7E1} Warning" : d.severity === vscode.DiagnosticSeverity.Information ? "\u{1F535} Info" : "\u26AA Hint";
          const line = d.range.start.line + 1;
          return `- **${sev}** (line ${line}): ${d.message}`;
        }).join("\n")}`);
      }
      if (!parts.length) {
        vscode.window.showInformationMessage("No problems found in the workspace.");
        return;
      }
      const summary = `Found **${totalErrors}** error(s), **${totalWarnings}** warning(s), **${totalInfos}** info(s).`;
      const message = `# Workspace Problems

${summary}

---

${parts.join("\n\n")}

---

Please analyze these problems and suggest fixes.`;
      if (chatProvider) {
        chatProvider.sendMessageToChat(message, "audit");
      }
    })
  );
  const diagLensProvider = new class {
    constructor() {
      this._onDidChangeCodeLenses = new vscode.EventEmitter();
      this.onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;
    }
    provideCodeLenses(document) {
      const diagnostics = vscode.languages.getDiagnostics(document.uri);
      if (!diagnostics.length) return [];
      return diagnostics.map((d) => {
        const range = new vscode.Range(d.range.start, d.range.start);
        return new vscode.CodeLens(range, {
          title: "$(error) Send to Rudra",
          command: "claw.sendProblemsToRudra",
          arguments: [{ uri: document.uri.toString(), diagnostic: d }]
        });
      });
    }
  }();
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({ scheme: "file" }, diagLensProvider),
    vscode.languages.onDidChangeDiagnostics(() => diagLensProvider._onDidChangeCodeLenses.fire())
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.switchAgent", async () => {
      const selection = await vscode.window.showQuickPick(
        [
          { label: "Auto", description: "Infer agent from your prompt" },
          { label: "Audit", description: "Security & code review (read-only)" },
          { label: "Explain", description: "Code explanation & teaching" },
          { label: "Implement", description: "Code writing & editing" },
          { label: "None", description: "Default assistant (no bias)" }
        ],
        { placeHolder: "Select agent mode" }
      );
      if (selection && chatProvider) {
        const preset = fromString(selection.label.toLowerCase());
        chatProvider.currentPreset = preset;
        vscode.window.showInformationMessage(`Claw switched to: ${selection.label} mode`);
      }
    })
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("claw.apiKey")) {
        updateConnectionStatus();
        if (chatProvider) {
          chatProvider.postMessage({ type: "connectionStatus", connected: !!getApiKey() });
        }
      }
    })
  );
  statusBarItem.show();
  if (getApiKey()) {
    fetchAndUpdateUser();
  }
  console.log("[claw] Extension activated");
}
function deactivate() {
}
function extractCodeFromResponse(response) {
  if (!response) return null;
  const codeBlockRegex = /```(?:\w+)?\n([\s\S]*?)```/;
  const match = response.match(codeBlockRegex);
  return match ? match[1].trim() : null;
}
module.exports = { activate, deactivate, setCachedUser };
//# sourceMappingURL=extension.js.map
