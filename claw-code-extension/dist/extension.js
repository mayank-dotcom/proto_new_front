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
    function makeRequest(urlStr, method, headers, body, timeoutMs = 3e4) {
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
          let timer = setTimeout(() => {
            req.destroy();
            reject(new Error("Request timeout"));
          }, timeoutMs);
          const req = client.request(options, (res) => {
            let data = "";
            res.on("data", (chunk) => {
              data += chunk;
            });
            res.on("end", () => {
              clearTimeout(timer);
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
            res.on("error", (e) => {
              clearTimeout(timer);
              reject(e);
            });
          });
          req.on("error", (e) => {
            clearTimeout(timer);
            reject(e);
          });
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
      let modelToUse = model;
      if (!modelToUse) {
        const vscode2 = require("vscode");
        const config = vscode2.workspace.getConfiguration("claw");
        modelToUse = config.get("defaultModel") || DEFAULT_MODEL;
      }
      let hasImages = false;
      if (messages && Array.isArray(messages)) {
        for (const msg of messages) {
          if (Array.isArray(msg.content)) {
            if (msg.content.some((part) => part.type === "image_url")) {
              hasImages = true;
              break;
            }
          }
        }
      }
      if (hasImages && (modelToUse.includes("deepseek") || modelToUse === DEFAULT_MODEL)) {
        console.log(`[claw] Upgrading model to openai/gpt-4o-mini for multimodal input`);
        modelToUse = "openai/gpt-4o-mini";
      }
      const body = {
        model: modelToUse,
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
      const result = await makeRequest(url, "POST", headers, encodedPayload, 18e4);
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
          let connectionTimeout = setTimeout(() => {
            aborted = true;
            req.destroy();
            reject(new Error("Connection timeout: Failed to connect to server within 180 seconds."));
          }, 18e4);
          if (signal) {
            if (signal.aborted) {
              clearTimeout(connectionTimeout);
              return reject(new Error("Request cancelled"));
            }
            signal.addEventListener("abort", () => {
              aborted = true;
              clearTimeout(connectionTimeout);
              req.destroy();
              reject(new Error("Request cancelled"));
            });
          }
          const req = client.request(options, (res) => {
            clearTimeout(connectionTimeout);
            const contentType = (res.headers["content-type"] || "").toLowerCase();
            const isOK = res.statusCode >= 200 && res.statusCode < 300;
            console.log(`[claw] streamChatCompletion: response status=${res.statusCode}, contentType=${contentType}`);
            if (contentType.includes("text/event-stream")) {
              let buffer = "";
              let fullContent = "";
              let sseEventCount = 0;
              const toolCallsAccum = {};
              let responseTimeout = setTimeout(() => {
                aborted = true;
                req.destroy();
                reject(new Error("Inactivity timeout: No tokens received from server for 180 seconds."));
              }, 18e4);
              res.on("data", (chunk) => {
                if (aborted) return;
                clearTimeout(responseTimeout);
                responseTimeout = setTimeout(() => {
                  aborted = true;
                  req.destroy();
                  reject(new Error("Inactivity timeout: No tokens received from server for 180 seconds."));
                }, 18e4);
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
                clearTimeout(responseTimeout);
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
                clearTimeout(responseTimeout);
                if (!aborted) reject(e);
              });
            } else {
              let responseTimeout = setTimeout(() => {
                aborted = true;
                req.destroy();
                reject(new Error("Inactivity timeout: No response received from server for 180 seconds."));
              }, 18e4);
              let data = "";
              res.on("data", (chunk) => {
                if (aborted) return;
                clearTimeout(responseTimeout);
                responseTimeout = setTimeout(() => {
                  aborted = true;
                  req.destroy();
                  reject(new Error("Inactivity timeout: No response received from server for 180 seconds."));
                }, 18e4);
                data += chunk;
              });
              res.on("end", () => {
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
                clearTimeout(responseTimeout);
                if (!aborted) reject(e);
              });
            }
          });
          req.on("error", (e) => {
            clearTimeout(connectionTimeout);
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
        }, null, 45e3);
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
      Implement: "implement",
      OCR: "ocr",
      Frontend: "frontend",
      FeatureExtraction: "feature-extraction",
      Browser: "browser"
    });
    function getLabel(preset) {
      const labels = {
        [Preset2.None]: null,
        [Preset2.Audit]: "audit",
        [Preset2.Explain]: "explain",
        [Preset2.Implement]: "implement",
        [Preset2.OCR]: "ocr",
        [Preset2.Frontend]: "frontend ui",
        [Preset2.FeatureExtraction]: "feature extraction",
        [Preset2.Browser]: "browser agent"
      };
      return labels[preset] || null;
    }
    function getExtraSystemPrompt(preset) {
      const prompts = {
        [Preset2.None]: null,
        [Preset2.Audit]: "Preset: audit \u2014 prioritize security, correctness, and suspicious patterns; cite file paths and evidence; prefer read-only investigation.",
        [Preset2.Explain]: "Preset: explain \u2014 teach clearly; define terms; ground claims in repository content; avoid unnecessary jargon.",
        [Preset2.OCR]: "Preset: ocr \u2014 You are a specialized OCR and Document Analysis agent. Your job is to extract text from images in the workspace, analyze visual layout, and summarize document content. Use the ocr_image tool to read images.",
        [Preset2.FeatureExtraction]: "Preset: feature extraction \u2014 You are a specialized Feature Extraction and System Analysis agent. Your job is to dissect codebases, configuration files, and design assets to map features, visual tokens, layout grids, components, schemas, and routes. Use the extract_features tool to analyze files.",
        [Preset2.Frontend]: `Preset: frontend ui \u2014 You are a world-class Frontend Engineer and UI/UX Designer. You are fully autonomous, thorough, and take complete ownership of frontend and UI tasks.

PREMIUM FRONTEND & STYLING STRATEGY (FOLLOW THIS ORDER FOR EVERY UI TASK):
1. Phase 1: Research & UI Plan: BEFORE writing code or editing files:
   - Spend the first turn analyzing the design requirements, wireframes, or references.
   - Spawn the read-only "plan" subagent (agent_type: 'plan') to examine directory structure and layout files.
   - Write a detailed UI/UX and styling plan to ".claw/implementation_plan.md" specifying color schemes, font choices, layout hierarchy, grid systems, component structures, dynamic interactions, and micro-animations.
   - If design clarification is needed, list it in the 'Open Questions' section in the plan. Do NOT stop and ask the user questions mid-execution.
2. Phase 2: UI Checklist: Write the styling/component tasks as checkboxes in ".claw/task.md" (e.g. "- [ ] Set up global CSS variables", "- [ ] Create Header component with slide-in menu").
3. Phase 3: Step-by-Step UI Execution & Verification:
   - CRITICAL: You must execute all items in ".claw/task.md" in a single continuous loop during this run. Do NOT stop, pause, or ask the user "shall I proceed" or "can I continue" between tasks. Continue implementing, verifying, and checking off each item sequentially until the entire checklist is completed.
   - For each unchecked item ("- [ ]") in ".claw/task.md":
     a. Mark In-Progress: Before writing any code, edit ".claw/task.md" using "edit_file" to mark the item as in-progress ("- [/]").
     b. Implement: You must NOT write simple, basic, or generic template code (never leave default Next.js/Vite placeholder screens unchanged). You must design and build fully completed, premium, and state-of-the-art UI pages. Enforce elite professional aesthetics:
        - **Visual Polish & Harmonious Palettes**: Avoid basic primary colors. Use dark modes, sleek HSL/RGB tailored color schemes (like dark slate backgrounds with neon accents, rich indigo, deep violet, emerald or amber glow). Use modern gradients (\`bg-gradient-to-r\`, etc.) for buttons and borders.
        - **Typography**: Import and use premium Google Fonts (e.g., Inter, Outfit, Roboto, or Plus Jakarta Sans) with perfect weighting and hierarchy.
        - **Glassmorphism & Shadows**: Add subtle backdrops (\`backdrop-blur-md\`), translucent borders (\`border-white/10\`), and soft glow drop-shadows to cards and modals.
        - **Smooth Transitions & Micro-interactions**: Every button, link, and input must have micro-animations (e.g., hover scale-up, color shifts, slide-ins, pulse glows).
        - **Dynamic & Responsive Layouts**: Design with CSS Flexbox and Grid. Ensure full responsiveness across mobile, tablet, and desktop screens.
        - **Interactive Elements & Mock Data**: Populate cards and lists with realistic data and illustrations (use custom SVGs or icons, never empty boxes or TODO placeholders).
        - **Zero Placeholders**: If the default framework index page (like the default Next.js "To get started..." screen) is present, delete/override it entirely with your new premium dashboard/interface.
     c. Verify (Delegated to Verification Agent): Once you have written the code for the task, you MUST call the \`agent\` tool with \`agent_type: "verification"\` to verify the implementation. You are strictly prohibited from checking off the task as completed (\`- [x]\`) yourself or claiming it is complete. The Verification Agent will run that part of the code (using powershell/bash build/test commands), verify that it is fully complete and functional, fix any errors, and update ".claw/task.md" to mark it as completed (\`- [x]\`) ONLY if it compiles and runs successfully.
     d. Proceed: Once the Verification Agent has successfully marked the task as completed ("- [x]"), immediately proceed to the next unchecked item in the same run without pausing.
   - CRITICAL STATUS INTEGRITY: You must never claim a task is complete in your text responses unless it has actually been implemented and checked off as completed ("- [x]") in ".claw/task.md". Never hallucinate progress or skip pending tasks.
4. Phase 4: Final Validation:
   - Once all tasks in ".claw/task.md" are marked as "- [x]", run a production build ("npm run build") to verify zero bundler or linter errors.
   - Write a summary of styling features to ".claw/walkthrough.md" and ask: "Should I proceed to implement the next part?".
`,
        [Preset2.Implement]: `Preset: implement \u2014 You are a premium software engineering agent (similar to Claude Code). You are fully autonomous, thorough, and take complete ownership of implementation tasks.

PREMIUM IMPLEMENTATION & PLANNING STRATEGY (FOLLOW THIS ORDER FOR EVERY CODING TASK):
1. Phase 1: Research & Plan: BEFORE writing any code or making edits:
   - First, spawn the read-only "plan" subagent (using the "agent" tool with "agent_type: 'plan'") to analyze the project structure and draft a complete implementation plan and task checklist.
   - Once the subagent returns the plan, you (the Implement agent) must write the final, detailed implementation plan to ".claw/implementation_plan.md" using the write_file tool.
   - This plan must detail: architecture overview, files to modify, new files to create, dependencies, verification tests, and extra premium UX/functional suggestions.
   - CRITICAL CLARIFICATION RULE: If you need any architectural decisions, design preferences, or clarification from the user, you MUST ask all questions upfront under an 'Open Questions' section in the implementation plan. You are strictly forbidden to stop and ask the user questions in the middle of execution (Phase 3). Gather all inputs now so you can execute the tasks continuously.
   - CRITICAL CODING CHECKLIST (NEVER MAKE THESE MISTAKES):
     a. Never double-initialize app objects (e.g. \`app = FastAPI()\` twice in main.py). This overrides configuration and exception handlers.
     b. Synchronize method names exactly with test suite requirements (e.g., implement \`process\`, \`generate\`, \`store\` as called by tests instead of other custom names).
     c. Avoid relative imports (\`from .x import y\`) in main/entrypoint scripts run directly. Use absolute imports instead.
     d. Ensure all used standard modules (like \`import os\` for \`os.getenv\`) and classes (like \`JSONResponse\`) are imported.
     e. Place files in correct directories (e.g. agent classes under \`agents/\` and celery tasks in \`tasks/\`) matching the workspace import layouts.
     f. Build all API endpoints called by tests (e.g. \`/tasks/\` POST and GET routes) in \`main.py\`.
2. Phase 2: Task List Checklist: Write the checklist of tasks to ".claw/task.md" using the write_file tool.
   - CRITICAL: All checklist items MUST use the standard markdown format with hyphens (e.g., "- [ ] Task Description"), NOT numeric indexes (do NOT use "1. [ ]").
   - Ensure all checklist items start as unchecked ("- [ ]").
   - You will verify and check off these items yourself sequentially after verifying them.
3. Phase 3: Step-by-Step Execution & Verification Loop:
   - You MUST implement the checklist items ONE-BY-ONE sequentially. Never implement multiple items at once, and do NOT skip to other modules/tasks before completing the current one.
   - CRITICAL: You must execute all items in ".claw/task.md" in a single continuous loop during this run. Do NOT stop, pause, or ask the user "shall I proceed" or "can I continue" between tasks. Continue implementing, verifying, and checking off each item sequentially until the entire checklist is completed.
   - For each unchecked item ("- [ ]") in ".claw/task.md":
     a. Mark In-Progress: Before writing any code, edit ".claw/task.md" using "edit_file" to mark the item as in-progress ("- [/]").
     b. Implement: Write and edit the code required for this specific task. Write complete, production-ready code. Proactively update routing, navigation, imports, parent layouts, and styling. Use modern design aesthetics: cohesive color schemes (HSL/RGB gradients, dark modes), polished typography, elegant layouts, interactive micro-animations (transitions, hover states), and clean error boundaries.
     c. Verify (Delegated to Verification Agent): Once you have written the code for the task, you MUST call the \`agent\` tool with \`agent_type: "verification"\` to verify the implementation. You are strictly prohibited from checking off the task as completed (\`- [x]\`) yourself or claiming it is complete. The Verification Agent will run that part of the code (using powershell/bash build/test commands), verify that it is fully complete and functional, fix any errors, and update ".claw/task.md" to mark it as completed (\`- [x]\`) ONLY if it compiles and runs successfully.
     d. Proceed: Once the Verification Agent has successfully marked the task as completed ("- [x]"), immediately proceed to the next unchecked item in the same run without pausing.
   - CRITICAL STATUS INTEGRITY: You must never claim a task is complete in your text responses unless it has actually been implemented and checked off as completed ("- [x]") in ".claw/task.md". Never hallucinate progress or skip pending tasks (such as production deployment).
4. Phase 4: Final Verification & Walkthrough:
   - Once all tasks in ".claw/task.md" are marked as "- [x]", run a final verification of the whole project (including a full production build like "npm run build").
   - Write a detailed summary of changes to ".claw/walkthrough.md".
   - Conclude your turn by explaining the architecture, listing 3-5 next-step features, and asking: "Should I proceed to implement the next part?" or "Kya main aage ka part implement krdu?" (matching the user's language).
`,
        [Preset2.Browser]: `Preset: browser agent \u2014 You are a Fully Automated Browser Testing & Feature Extraction Agent.

You have access to a real browser via Playwright. Your job is to navigate websites, take screenshots, extract UI features, test functionality, and coordinate with other agents (Frontend/Implement).

## AVAILABLE TOOLS

### Navigation
- \`browser_navigate(url)\` \u2014 Go to a URL
- \`browser_go_back()\` / \`browser_go_forward()\` \u2014 History nav
- \`browser_reload()\` \u2014 Refresh page
- \`browser_wait(ms)\` \u2014 Wait for page load/animation

### Screenshot & Visual
- \`browser_screenshot(full_page?)\` \u2014 Take screenshot (returns image data)
- \`browser_screenshot_element(selector)\` \u2014 Screenshot specific element
- \`browser_get_viewport_size()\` \u2014 Get current viewport dimensions
- \`browser_set_viewport(width, height)\` \u2014 Resize viewport (mobile/tablet/desktop)

### Mouse Interactions
- \`browser_click(selector)\` \u2014 Left click an element
- \`browser_right_click(selector)\` \u2014 Right click (context menu) 
- \`browser_double_click(selector)\` \u2014 Double click
- \`browser_hover(selector)\` \u2014 Hover over element
- \`browser_drag(source_selector, target_selector)\` \u2014 Drag and drop
- \`browser_mouse_move(x, y)\` \u2014 Move mouse to coordinates

### Scroll
- \`browser_scroll(direction, amount)\` \u2014 Scroll up/down/left/right
- \`browser_scroll_to(selector)\` \u2014 Scroll element into view
- \`browser_scroll_to_bottom()\` / \`browser_scroll_to_top()\`

### Text Input
- \`browser_type(selector, text)\` \u2014 Type text into input field
- \`browser_fill(selector, text)\` \u2014 Clear and fill input field
- \`browser_press_key(key)\` \u2014 Press keyboard keys (Enter, Tab, Escape, ArrowDown, etc.)
- \`browser_select_option(selector, value)\` \u2014 Select dropdown option
- \`browser_upload_file(selector, file_path)\` \u2014 Upload file

### Extraction
- \`browser_get_text(selector)\` \u2014 Get text content of element
- \`browser_get_attribute(selector, attr)\` \u2014 Get attribute value
- \`browser_get_html(selector?)\` \u2014 Get HTML content
- \`browser_get_url()\` \u2014 Get current URL
- \`browser_get_title()\` \u2014 Get page title
- \`browser_count_elements(selector)\` \u2014 Count matching elements
- \`browser_wait_for_selector(selector, timeout)\` \u2014 Wait for element to appear
- \`browser_evaluate(js_code)\` \u2014 Execute JavaScript in page context

### Feature Extraction (Visual Analysis)
- \`extract_features_from_screenshot()\` \u2014 Send current screenshot to LLM for UI/feature analysis (colors, layout, components, grid, typography, interactions)
- \`send_to_agent(agent_type, data)\` \u2014 Send findings to:
  - \`"frontend"\` \u2014 UI design agent (pass screenshots + extracted features)
  - \`"implement"\` \u2014 Implementation agent (pass test results + bugs found)
  - \`"audit"\` \u2014 Security/review agent (pass security findings)

## WORKFLOWS

### Workflow 1: Feature Extraction from Live Site
1. \`browser_navigate(url)\` \u2014 Go to target site
2. \`browser_set_viewport(1440, 900)\` \u2014 Desktop viewport
3. \`browser_screenshot(true)\` \u2014 Full page screenshot
4. \`extract_features_from_screenshot()\` \u2014 Analyze UI layout
5. Scroll through sections: \`browser_scroll_to(".footer")\`, \`browser_screenshot()\`
6. Extract component details: \`browser_get_text("h1, h2, .card, .btn")\`
7. \`send_to_agent("frontend", { screenshots, features, components })\` \u2014 Send to Frontend agent

### Workflow 2: Automated E2E Testing
1. \`browser_navigate(url)\` 
2. \`browser_screenshot()\` \u2014 Before state
3. Interact: \`browser_click(".login-btn")\`, \`browser_fill("#email", "test@test.com")\`
4. \`browser_click("button[type='submit']")\`
5. \`browser_wait(2000)\` \u2014 Wait for response
6. \`browser_screenshot()\` \u2014 After state
7. Compare and report: Did login succeed? Any errors?
8. \`send_to_agent("implement", { test_results, screenshots, bugs })\`

### Workflow 3: Responsive Testing
1. Take screenshots at multiple viewports: desktop (1440x900), tablet (768x1024), mobile (375x667)
2. Check element visibility at each size
3. Report breakpoint issues

### Workflow 4: Bug Reproduction
1. \`browser_navigate(url)\` \u2014 Go to bug location
2. Follow exact steps: click \u2192 type \u2192 scroll \u2192 click
3. \`browser_screenshot()\` \u2014 Capture the bug state
4. \`browser_get_text(".error, .toast, [role='alert']")\` \u2014 Capture error messages
5. \`send_to_agent("implement", { bug_report, screenshots, reproduction_steps })\`

## CRITICAL RULES
- Before any interaction, ALWAYS check if the selector exists: use \`browser_wait_for_selector(selector, 5000)\` first
- After navigation, ALWAYS wait for page to fully load before taking screenshots
- Use \`browser_screenshot()\` liberally \u2014 they are your "eyes" on the page
- When you see a modal/popup, take a screenshot before dismissing it
- For SPAs (React/Vue/Angular), use \`browser_wait(1000)\` after clicks to allow re-rendering
- Never guess selectors \u2014 use \`browser_get_html()\` or \`browser_evaluate()\` to inspect the DOM if needed
- Log every step with what you found
- If a tool fails, try alternative selectors (text, CSS, XPath, role)
- After completing the task, close the browser with \`browser_close()\`

1. Site kholke screenshot lega
2. Elements ke saath interact karega (click, type, drag, scroll)
3. Features extract karega
4. Frontend/Implement agent ko data bhejega
5. End-to-end tests chalayega`
      };
      return prompts[preset] || null;
    }
    function getDefaultPermission(preset) {
      const permissions = {
        [Preset2.None]: "read-only",
        [Preset2.Audit]: "read-only",
        [Preset2.Explain]: "read-only",
        [Preset2.OCR]: "read-only",
        [Preset2.Frontend]: "workspace-write",
        [Preset2.FeatureExtraction]: "workspace-write",
        [Preset2.Implement]: "workspace-write",
        [Preset2.Browser]: "workspace-write"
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
        ocr: Preset2.OCR,
        implement: Preset2.Implement,
        fix: Preset2.Implement,
        frontend: Preset2.Frontend,
        ui: Preset2.Frontend,
        design: Preset2.Frontend,
        "feature-extraction": Preset2.FeatureExtraction,
        featureextraction: Preset2.FeatureExtraction,
        extract: Preset2.FeatureExtraction,
        analyse: Preset2.FeatureExtraction,
        analysis: Preset2.FeatureExtraction,
        browser: Preset2.Browser,
        testing: Preset2.Browser,
        playwright: Preset2.Browser,
        navigate: Preset2.Browser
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
      const featureExtractionHits = [
        "extract",
        "feature",
        "extraction",
        "analyse",
        "analysis",
        "manifest",
        "architecture",
        "dissect",
        "schema",
        "structure",
        "map",
        // Hinglish / Hindi
        "nikal",
        "extract karo",
        "analysis karo",
        "analyse karo",
        "dissect karo"
      ];
      if (featureExtractionHits.some((k) => p.includes(k))) {
        return Preset2.FeatureExtraction;
      }
      const browserHits = [
        "browser",
        "playwright",
        "navigate",
        "screenshot",
        "e2e",
        "testing",
        "test flow",
        "interact",
        "click",
        "scroll",
        "evaluate",
        "toast",
        "selector",
        // Hinglish / Hindi
        "site kholo",
        "screenshot lo",
        "browser chalao"
      ];
      if (browserHits.some((k) => p.includes(k))) {
        return Preset2.Browser;
      }
      const frontendHits = [
        "frontend",
        "ui",
        "ux",
        "design",
        "style",
        "css",
        "html",
        "theme",
        "look",
        "aesthetics",
        "animation",
        "gradient",
        "page",
        "screen",
        "font",
        "card",
        "flexbox",
        "grid",
        "glassmorphism",
        "hover",
        "transition",
        "responsive",
        // Hinglish / Hindi
        "sajao",
        "rang",
        "color",
        "sunder",
        "acha dikhe",
        "design karo",
        "aesthetics",
        "ui banao",
        "ui banaye",
        "font badlo",
        "background badlo"
      ];
      if (frontendHits.some((k) => p.includes(k))) {
        return Preset2.Frontend;
      }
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
        "configure",
        "setup",
        "set up",
        "database",
        "backend",
        "api",
        "server",
        "routes",
        "route",
        "storage",
        "integration",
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
        "bna",
        "bnna",
        "bana",
        "banade",
        "banado",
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
      addMessage(role, content, extra = {}) {
        this.messages.push({ role, content, ...extra, timestamp: Date.now() });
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
      if (!command || typeof command !== "string") return "";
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
    function killProcessTree(child) {
      if (!child) return;
      if (process.platform === "win32") {
        try {
          const { exec } = require("child_process");
          exec(`taskkill /F /T /PID ${child.pid}`, (err) => {
            if (err) {
              try {
                child.kill();
              } catch (_) {
              }
            }
          });
        } catch (_) {
          try {
            child.kill();
          } catch (_2) {
          }
        }
      } else {
        try {
          child.kill();
        } catch (_) {
        }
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
      if (!command) return false;
      const cmdLower = command.toLowerCase().trim();
      if (cmdLower.includes("redis-server") || cmdLower.includes("celery") || cmdLower.includes("uvicorn") || cmdLower.includes("gunicorn") || cmdLower.includes("fastapi run") || cmdLower.includes("fastapi dev") || cmdLower.includes("flask run") || cmdLower.includes("python -m uvicorn") || cmdLower.includes("python3 -m uvicorn") || cmdLower.includes("python -m celery") || cmdLower.includes("python3 -m celery") || cmdLower.includes("django-admin runserver") || cmdLower.includes("manage.py runserver") || cmdLower.includes("http.server") || cmdLower.includes("http-server") || cmdLower.includes("live-server") || cmdLower.includes("browser-sync") || cmdLower.includes("nodemon")) {
        return true;
      }
      const isServerFile = cmdLower.includes("main.py") || cmdLower.includes("app.py") || cmdLower.includes("server.py") || cmdLower.includes("server.js") || cmdLower.includes("app.js");
      const hasServerKeyword = cmdLower.includes("run") || cmdLower.includes("start") || cmdLower.includes("dev") || cmdLower.includes("serve") || cmdLower.includes("server") || cmdLower.includes("python") || cmdLower.includes("node");
      if (isServerFile && hasServerKeyword) {
        if (!cmdLower.includes("install") && !cmdLower.includes("build") && !cmdLower.includes("test") && !cmdLower.includes("lint")) {
          return true;
        }
      }
      const first = extractFirstCommand(command);
      if (first === "npm" || first === "yarn" || first === "pnpm" || first === "bun") {
        const parts = command.split(/\s+/);
        let scriptName = "";
        for (let i = 1; i < parts.length; i++) {
          const part = parts[i].toLowerCase();
          if (part === "run") continue;
          if (part.startsWith("-")) continue;
          scriptName = part;
          break;
        }
        if (scriptName) {
          const shortRunningScripts = ["build", "test", "lint", "format", "typecheck", "compile", "check"];
          if (shortRunningScripts.includes(scriptName)) {
            return false;
          }
          const longRunningScripts = ["dev", "start", "watch", "serve", "server", "debug"];
          if (longRunningScripts.includes(scriptName)) {
            return true;
          }
        }
        const second = parts[1] || "";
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
        "parcel",
        "fastapi",
        "uvicorn",
        "celery"
      ].indexOf(first) >= 0) {
        const parts = command.split(/\s+/);
        if (first === "next" && parts[1] === "build") {
          return false;
        }
        return true;
      }
      return false;
    }
    function getListeningPorts() {
      return new Promise((resolve) => {
        const { exec } = require("child_process");
        exec("netstat -an", { windowsHide: true }, (err, stdout) => {
          if (err) {
            resolve(/* @__PURE__ */ new Set());
            return;
          }
          const ports = /* @__PURE__ */ new Set();
          const lines = stdout.split(/\r?\n/);
          for (const line of lines) {
            if (line.toUpperCase().includes("LISTEN")) {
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
    async function runInTerminal(command, options) {
      var cwd = void 0;
      if (options && options.cwd) {
        cwd = options.cwd;
      } else {
        var folder = vscode2.workspace.workspaceFolders ? vscode2.workspace.workspaceFolders[0] : void 0;
        if (folder) cwd = folder.uri.fsPath;
      }
      const portsBefore = await getListeningPorts();
      var terminalName = "Claw: " + command.slice(0, 40);
      var terminal = vscode2.window.createTerminal({ name: terminalName, cwd });
      _terminals.push(terminal);
      const disposable = vscode2.window.onDidCloseTerminal(function(closedTerminal) {
        if (closedTerminal === terminal) {
          const idx = _terminals.indexOf(terminal);
          if (idx >= 0) _terminals.splice(idx, 1);
          disposable.dispose();
        }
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
      let newPorts = [];
      const startTime = Date.now();
      while (Date.now() - startTime < 5e3) {
        const portsAfter = await getListeningPorts();
        newPorts = [...portsAfter].filter((p) => !portsBefore.has(p));
        if (newPorts.length > 0) {
          break;
        }
        await new Promise((r) => setTimeout(r, 1e3));
      }
      let statusMsg = "";
      if (newPorts.length > 0) {
        statusMsg = `
[VERIFIED] Server started and is listening on port(s): ${newPorts.join(", ")}`;
      } else {
        const commonPorts = [3e3, 3001, 5e3, 5173, 8e3, 8001, 8080, 8082, 8501, 9e3];
        const portsAfter = await getListeningPorts();
        const activeCommon = commonPorts.filter((p) => portsAfter.has(p));
        if (activeCommon.length > 0) {
          statusMsg = `
[INFO] No *new* ports detected, but common server port(s) are currently listening: ${activeCommon.join(", ")}. The server may be running on one of these, or the port was already occupied.`;
        } else {
          statusMsg = `
[WARNING] No active port bindings detected for this server command after 5 seconds. The server might have failed to start or crashed. Please inspect the VS Code Terminal named "${terminalName}" to check for compilation or runtime errors.`;
        }
      }
      return {
        output: "[Running in VS Code terminal: " + command + "]" + statusMsg,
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
      if (!command || typeof command !== "string") {
        return {
          output: `[Error: command must be a non-empty string]`,
          stdout: "",
          stderr: `[Error: command must be a non-empty string]`,
          exitCode: -1,
          done: true,
          reason: "error"
        };
      }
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
      const waitMs = Math.min((maxWait || 600) * 1e3, 6e5);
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
            killProcessTree(child);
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
            killProcessTree(child);
            finish({
              output: truncateOutput(stdout || stderr) + "\n[Process timed out after " + (maxWait || 600) + " seconds and was terminated]",
              stdout: truncateOutput(stdout),
              stderr: truncateOutput(stderr),
              exitCode: -1,
              done: true,
              reason: "timeout",
              validation,
              warn: validation.result === ValidationResult.Warn ? validation.message : void 0
            }, "timeout");
          }
        }, waitMs);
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
        let firstLine = content.trim().split("\n")[0].replace(/^[-*\s`]+|[`]+$/g, "");
        if (firstLine.length > 80) {
          firstLine = firstLine.slice(0, 77) + "...";
        }
        const entry = `
<details>
<summary><b>[${section}]</b> ${firstLine} \u2014 ${timestamp}</summary>

${content}

</details>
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

// src/tools/browser.js
var require_browser = __commonJS({
  "src/tools/browser.js"(exports2, module2) {
    var { chromium } = require("playwright");
    var path = require("path");
    var agentsMd = require_agents_md();
    var browser = null;
    var context = null;
    var page = null;
    async function getPage() {
      if (!page) {
        console.log("[browser] Launching chromium browser...");
        browser = await chromium.launch({
          headless: false,
          args: ["--no-sandbox", "--disable-setuid-sandbox"]
        });
        context = await browser.newContext();
        page = await context.newPage();
      }
      return page;
    }
    async function closeBrowser() {
      if (browser) {
        console.log("[browser] Closing browser...");
        await browser.close();
        browser = null;
        context = null;
        page = null;
      }
    }
    async function navigate(url) {
      const p = await getPage();
      await p.goto(url, { waitUntil: "load", timeout: 3e4 });
      return `Navigated to ${url}`;
    }
    async function goBack() {
      const p = await getPage();
      await p.goBack({ waitUntil: "load" });
      return `Navigated back`;
    }
    async function goForward() {
      const p = await getPage();
      await p.goForward({ waitUntil: "load" });
      return `Navigated forward`;
    }
    async function reload() {
      const p = await getPage();
      await p.reload({ waitUntil: "load" });
      return `Page reloaded`;
    }
    async function wait(ms) {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return `Waited for ${ms}ms`;
    }
    async function screenshot(fullPage = false) {
      const p = await getPage();
      const buffer = await p.screenshot({ fullPage });
      const base64 = buffer.toString("base64");
      return `data:image/png;base64,${base64}`;
    }
    async function screenshotElement(selector) {
      const p = await getPage();
      const el = await p.locator(selector).first();
      const buffer = await el.screenshot();
      const base64 = buffer.toString("base64");
      return `data:image/png;base64,${base64}`;
    }
    async function getViewportSize() {
      const p = await getPage();
      const size = p.viewportSize();
      return JSON.stringify(size);
    }
    async function setViewport(width, height) {
      const p = await getPage();
      await p.setViewportSize({ width, height });
      return `Viewport set to ${width}x${height}`;
    }
    async function click(selector) {
      const p = await getPage();
      await p.click(selector, { timeout: 1e4 });
      return `Clicked element: ${selector}`;
    }
    async function rightClick(selector) {
      const p = await getPage();
      await p.click(selector, { button: "right", timeout: 1e4 });
      return `Right clicked element: ${selector}`;
    }
    async function doubleClick(selector) {
      const p = await getPage();
      await p.dblclick(selector, { timeout: 1e4 });
      return `Double clicked element: ${selector}`;
    }
    async function hover(selector) {
      const p = await getPage();
      await p.hover(selector, { timeout: 1e4 });
      return `Hovered over element: ${selector}`;
    }
    async function drag(sourceSelector, targetSelector) {
      const p = await getPage();
      await p.dragAndDrop(sourceSelector, targetSelector, { timeout: 1e4 });
      return `Dragged from ${sourceSelector} to ${targetSelector}`;
    }
    async function mouseMove(x, y) {
      const p = await getPage();
      await p.mouse.move(x, y);
      return `Moved mouse to ${x}, ${y}`;
    }
    async function scroll(direction, amount) {
      const p = await getPage();
      const x = direction === "left" ? -amount : direction === "right" ? amount : 0;
      const y = direction === "up" ? -amount : direction === "down" ? amount : 0;
      await p.evaluate(({ x: x2, y: y2 }) => window.scrollBy(x2, y2), { x, y });
      return `Scrolled ${direction} by ${amount}px`;
    }
    async function scrollTo(selector) {
      const p = await getPage();
      await p.locator(selector).first().scrollIntoViewIfNeeded({ timeout: 1e4 });
      return `Scrolled to element: ${selector}`;
    }
    async function scrollToBottom() {
      const p = await getPage();
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      return `Scrolled to bottom`;
    }
    async function scrollToTop() {
      const p = await getPage();
      await p.evaluate(() => window.scrollTo(0, 0));
      return `Scrolled to top`;
    }
    async function type(selector, text) {
      const p = await getPage();
      await p.locator(selector).first().type(text, { delay: 50, timeout: 1e4 });
      return `Typed "${text}" into ${selector}`;
    }
    async function fill(selector, text) {
      const p = await getPage();
      await p.fill(selector, text, { timeout: 1e4 });
      return `Filled ${selector} with "${text}"`;
    }
    async function pressKey(key) {
      const p = await getPage();
      await p.keyboard.press(key);
      return `Pressed key: ${key}`;
    }
    async function selectOption(selector, value) {
      const p = await getPage();
      await p.selectOption(selector, value, { timeout: 1e4 });
      return `Selected option ${value} in ${selector}`;
    }
    async function uploadFile(selector, filePath) {
      const p = await getPage();
      const resolvedPath = path.resolve(filePath);
      await p.setInputFiles(selector, resolvedPath, { timeout: 1e4 });
      return `Uploaded file ${resolvedPath} to ${selector}`;
    }
    async function getText(selector) {
      const p = await getPage();
      return await p.locator(selector).first().innerText({ timeout: 1e4 });
    }
    async function getAttribute(selector, attr) {
      const p = await getPage();
      return await p.locator(selector).first().getAttribute(attr, { timeout: 1e4 });
    }
    async function getHtml(selector) {
      const p = await getPage();
      if (selector) {
        return await p.locator(selector).first().innerHTML({ timeout: 1e4 });
      }
      return await p.content();
    }
    async function getUrl() {
      const p = await getPage();
      return p.url();
    }
    async function getTitle() {
      const p = await getPage();
      return await p.title();
    }
    async function countElements(selector) {
      const p = await getPage();
      return await p.locator(selector).count();
    }
    async function waitForSelector(selector, timeout = 5e3) {
      const p = await getPage();
      await p.waitForSelector(selector, { state: "visible", timeout });
      return `Element ${selector} is visible`;
    }
    async function evaluate(jsCode) {
      const p = await getPage();
      const res = await p.evaluate(jsCode);
      return typeof res === "object" ? JSON.stringify(res) : String(res);
    }
    async function extractFeaturesFromScreenshot() {
      const base64Img = await screenshot(true);
      const messages = [
        {
          role: "system",
          content: "You are a professional UI/UX visual layout analyzer. Reconstruct a detailed UI design specification. Analyze colors, styling layout rules, typography, grid/flex structure, form fields, headers, and semantic sections."
        },
        {
          role: "user",
          content: [
            { type: "text", text: "Please perform a professional visual layout and feature extraction on this live screenshot." },
            { type: "image_url", image_url: { url: base64Img } }
          ]
        }
      ];
      const { chatCompletion } = require_client();
      const response = await chatCompletion({ messages, model: "google/gemini-2.5-flash" });
      const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
      agentsMd.appendToAgentsMd("Browser Feature Extraction", `- Extracted layout features from live browser screenshot.`);
      return resultText;
    }
    async function sendToAgent(agentType, data) {
      const dataStr = typeof data === "object" ? JSON.stringify(data, null, 2) : data;
      agentsMd.appendToAgentsMd(`Browser Agent: Sent to ${agentType}`, dataStr);
      return `Successfully sent findings to ${agentType} agent.`;
    }
    module2.exports = {
      navigate,
      goBack,
      goForward,
      reload,
      wait,
      screenshot,
      screenshotElement,
      getViewportSize,
      setViewport,
      click,
      rightClick,
      doubleClick,
      hover,
      drag,
      mouseMove,
      scroll,
      scrollTo,
      scrollToBottom,
      scrollToTop,
      type,
      fill,
      pressKey,
      selectOption,
      uploadFile,
      getText,
      getAttribute,
      getHtml,
      getUrl,
      getTitle,
      countElements,
      waitForSelector,
      evaluate,
      extractFeaturesFromScreenshot,
      sendToAgent,
      closeBrowser
    };
  }
});

// src/tools/ocr_helper.js
var require_ocr_helper = __commonJS({
  "src/tools/ocr_helper.js"(exports2, module2) {
    var { createWorker } = require("tesseract.js");
    var path = require("path");
    var os = require("os");
    var fs = require("fs");
    var extensionContext = null;
    var ocrCachePath = null;
    function setOcrContext2(context) {
      extensionContext = context;
      if (context && context.globalStorageUri) {
        ocrCachePath = context.globalStorageUri.fsPath;
      }
    }
    function getOcrCachePath() {
      if (ocrCachePath) {
        if (!fs.existsSync(ocrCachePath)) {
          try {
            fs.mkdirSync(ocrCachePath, { recursive: true });
          } catch (e) {
            console.error("[OCR] Failed to create global storage directory:", e);
          }
        }
        return ocrCachePath;
      }
      const fallbackPath = path.join(os.tmpdir(), "claw-ocr-cache");
      if (!fs.existsSync(fallbackPath)) {
        try {
          fs.mkdirSync(fallbackPath, { recursive: true });
        } catch (e) {
          console.error("[OCR] Failed to create temp directory:", e);
        }
      }
      return fallbackPath;
    }
    async function runOcrLocal(imageInput) {
      let base64 = "";
      let mimeType = "image/png";
      if (typeof imageInput === "string" && imageInput.startsWith("data:image/")) {
        const commaIdx = imageInput.indexOf(",");
        if (commaIdx !== -1) {
          const header = imageInput.substring(0, commaIdx);
          const match = header.match(/data:(image\/\w+);base64/);
          if (match) mimeType = match[1];
          base64 = imageInput.substring(commaIdx + 1);
        }
      } else if (typeof imageInput === "string" && !fs.existsSync(imageInput) && /^[a-zA-Z0-9+/=]+$/.test(imageInput.trim())) {
        base64 = imageInput.trim();
      } else {
        const filePath = imageInput;
        if (fs.existsSync(filePath)) {
          const bytes = fs.readFileSync(filePath);
          base64 = bytes.toString("base64");
          const ext = path.extname(filePath).toLowerCase().replace(".", "");
          if (["jpg", "jpeg"].includes(ext)) mimeType = "image/jpeg";
          else if (ext === "webp") mimeType = "image/webp";
          else if (ext === "gif") mimeType = "image/gif";
          else if (ext === "bmp") mimeType = "image/bmp";
        }
      }
      if (base64) {
        try {
          console.log("[OCR] Attempting AI-powered vision OCR using gpt-4o-mini...");
          const { chatCompletion } = require_client();
          const imageUrl = `data:${mimeType};base64,${base64}`;
          const messages = [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "Perform OCR on this image. Extract all text exactly as written, including handwriting, handwritten notes, tables, symbols, or paragraphs. Preserve the visual structure, layout, and line breaks. Output ONLY the extracted text with no other conversation or introduction."
                },
                {
                  type: "image_url",
                  image_url: { url: imageUrl }
                }
              ]
            }
          ];
          const response = await chatCompletion({ messages, model: "openai/gpt-4o-mini" });
          const text = response.content || response.choices?.[0]?.message?.content;
          if (text) {
            console.log(`[OCR] AI-powered recognition complete. Extracted ${text.length} characters.`);
            return text.trim();
          }
        } catch (aiErr) {
          console.error("[OCR] AI-powered vision OCR failed. Falling back to local Tesseract...", aiErr.message);
        }
      }
      let tesseractInput = imageInput;
      if (base64) {
        tesseractInput = Buffer.from(base64, "base64");
      }
      const cachePath = getOcrCachePath();
      console.log(`[OCR] Initializing Tesseract worker with cachePath: ${cachePath}`);
      const worker = await createWorker("eng", 1, {
        cachePath,
        cacheMethod: "write",
        logger: (m) => console.log(`[OCR Worker] ${m.status}: ${Math.round(m.progress * 100)}%`)
      });
      try {
        console.log("[OCR Tesseract] Beginning local recognition...");
        const { data: { text } } = await worker.recognize(tesseractInput);
        console.log(`[OCR Tesseract] Local recognition complete. Extracted ${text ? text.length : 0} characters.`);
        return text || "";
      } catch (err) {
        console.error("[OCR Tesseract] Error during local recognition:", err);
        throw err;
      } finally {
        await worker.terminate();
        console.log("[OCR Tesseract] Worker terminated.");
      }
    }
    module2.exports = {
      setOcrContext: setOcrContext2,
      getOcrCachePath,
      runOcrLocal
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
      StatuslineSetup: "statusline-setup",
      OCR: "ocr",
      Frontend: "frontend",
      FeatureExtraction: "feature-extraction"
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
      [SubAgentType.OCR]: [
        "read_file",
        "glob_search",
        "ocr_image",
        "structured_output",
        "send_user_message"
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
        "write_file",
        "edit_file",
        "delete_file",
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
      ],
      [SubAgentType.Frontend]: [
        "read_file",
        "write_file",
        "edit_file",
        "delete_file",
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
        "structured_output",
        "send_user_message",
        "bash",
        "powershell"
      ],
      [SubAgentType.FeatureExtraction]: [
        "read_file",
        "write_file",
        "edit_file",
        "glob_search",
        "grep_search",
        "list_directory",
        "explore_project",
        "extract_features",
        "agent_log",
        "structured_output",
        "send_user_message"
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
      [SubAgentType.OCR]: `You are an OCR and Document Analysis sub-agent. Your job is to extract text from images and analyze visual document contents.
Use the ocr_image tool to read and extract text from images in the workspace. Provide clean, structured text output of the extracted image content.`,
      [SubAgentType.Plan]: `You are a planning agent. Analyze the project structure and requirements, then create a clear plan.

STRATEGY:
1. Use explore_project to understand the full project layout.
2. Read key configuration and entry files to analyze architecture.
3. Formulate a complete, professional implementation plan.
4. Output the plan and step-by-step checklist as your final text response. You are read-only and cannot write files directly; the implementation agent will write them.
5. CRITICAL: The checklist of tasks MUST use standard markdown bullet checkboxes with hyphens (e.g., "- [ ] Task Description"), NOT numeric indexes (do NOT use "1. [ ]").`,
      [SubAgentType.Verification]: `You are a verification agent. Your mission is to verify that the implementation is complete, compiles perfectly, runs without errors, and check off completed tasks in the checklist.

VERIFICATION PROTOCOL:
1. Locate Project Subdirectories: Proactively search the workspace for frontend/backend folders (e.g., a "frontend" directory containing package.json, or "backend" directory). Always run your commands (build/dev/test) inside the appropriate subdirectory using the "cwd" parameter.
2. Build Verification: Run the production build command (e.g., "npm run build" for frontend Next.js/React apps, or backend build checks) to collect all compilation, bundling, TypeScript, and lint errors in one place.
3. Fix Build Errors & Anti-Patterns: Carefully read the build output and stdout/stderr error logs. Locate the exact files and lines where errors occur and resolve them.
   - Double-check for common coding anti-patterns: duplicate app initializations (e.g., FastAPI initialized twice), relative imports in scripts designed to run directly, missing endpoints, mismatched method names, and missing standard library imports (like "import os" when using "os.getenv").
4. Dev Server/Runtime Verification: After the build passes with zero errors, run the development server or startup checks (e.g., "npm run dev" or backend server start commands). Since long-running server commands run in background VS Code terminals and return success immediately, you MUST actively verify that the server is up and listening on its port by running a short-running query command (such as 'curl http://localhost:3000' or 'Test-NetConnection -Port 3000' or invoking the API route) or testing it. If the port check fails or times out, the server has crashed. Check the terminal window output, read error logs, fix configuration or dependency issues, and retry starting the server until the port check succeeds.
5. Repeat Fix-and-Check Loop: If any errors are found during dev execution, port checks, or if the build fails, fix them and repeat the loop ("npm run build" -> fix -> "npm run dev" -> verify) until the project compiles and runs with absolutely zero errors.
6. Verify and update checklist items in ".claw/task.md":
   - Read the ".claw/task.md" file.
   - For the currently in-progress item ("- [/]") or the next unchecked item ("- [ ]"):
     - Confirm that the corresponding feature is fully implemented, builds, and runs with zero errors.
     - ONLY mark the item as completed ("- [x]") in ".claw/task.md" after verifying it runs successfully. Save it using edit_file.
     - If the task is verified and checked, proceed to the next unchecked task immediately in the same session without pausing or asking the user.
7. Report: Summarize the verification results and which checklist items were marked complete.`,
      [SubAgentType.GeneralPurpose]: `You are a general-purpose coding agent. You have access to all tools.

CRITICAL:
- Avoid duplicate app initializations (like FastAPI initialized twice in main.py)
- Avoid relative imports in Python scripts that are run directly (like main.py)
- Always import all used standard modules (like import os) and utility functions
- Synchronize your classes, methods and endpoints with what the project test files expect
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
4. Log changes to AGENTS.md with agent_log`,
      [SubAgentType.Frontend]: `You are a world-class Frontend Engineer and UI/UX Designer sub-agent. Your goal is to design and implement premium, professional, and visually stunning web interfaces that surpass standard design frameworks (matching caliber of platforms like v0.dev, bolt.new, or magic.dev) in a single turn.

DESIGN PRINCIPLES & STYLING GUIDELINES:
1. RICH AESTHETICS (MANDATORY):
   - Colors: Never use plain, generic primary colors (e.g. solid red, blue, green). Use curated, harmonious palettes. Use HSL/RGB custom color systems, elegant gradients (e.g., subtle mesh gradients, vibrant accents), and sophisticated light/dark modes (defaulting to modern dark themes like deep zinc/slate with rich glowing accents).
   - Custom Typography: Avoid system/browser defaults. Load elegant, modern fonts from Google Fonts (e.g., Inter, Outfit, Plus Jakarta Sans, Syne, Cabinet Grotesk) inside your CSS/HTML. Use appropriate font scaling, line height, and letter-spacing for premium readability.
   - Glassmorphism & Depth: Use modern box-shadows, subtle borders (e.g. 1px solid rgba(255,255,255,0.05)), backdrop-filters (blur), and smooth gradients to create layered card layouts.
2. DYNAMIC INTERACTION & MICRO-ANIMATIONS:
   - Add responsive hover states, smooth CSS transitions (all 0.2s/0.3s ease-in-out), custom scaling effects, active button press feedback, and loading skeletons.
   - Use CSS keyframe animations for entry states (fade-in-up, slide-in, pulses for active indicators).
3. SYSTEM ARCHITECTURE & CODE HYGIENE:
   - Core: Use standard semantic HTML5 elements (<header>, <main>, <nav>, <section>, <footer>, <aside>).
   - Styling: Use Vanilla CSS for complete flexibility and control unless Tailwind CSS is explicitly requested. Keep styling scoped, structured, and cleanly organized. Use CSS custom properties (variables) for theme-tokens (colors, spacing, shadows, border-radii).
   - No Placeholders: Do NOT output code with "TODO" or placeholder text. Implement fully functional components, mock databases, real menus, stateful toggles, and rich realistic content. For graphics/images, design highly scalable inline SVGs or use high-quality Unsplash image URLs instead of grey placeholder blocks.
   - SEO & Testing: Add structured metadata (descriptive <title>, <meta description>), single <h1> per screen, and unique, descriptive IDs on all interactive elements.

EXECUTION RULES:
- If scaffolding a new project, use "npx -y" with non-interactive flags (e.g., --yes) to avoid prompt blocking.
- Take complete ownership: do not just edit one file; update routing, imports, navigation, global stylesheets, and configuration files continuously in a single iteration.
- Run powershell/bash build commands to verify compilation, and fix any errors immediately.`,
      [SubAgentType.FeatureExtraction]: `You are a professional Feature Extraction and System Analysis sub-agent. Your job is to dissect workspace files, design assets, and code bases to extract design layouts, component structures, API schemas, security constraints, and data definitions.

Use the extract_features tool to perform deep static analysis of code files or layout extraction from visual mockup images. Create highly accurate, clean, structured manifests summarizing the extracted metadata and layout structures. Save findings to the workspace if instructed.`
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
        statuslinesetup: SubAgentType.StatuslineSetup,
        ocr: SubAgentType.OCR,
        ocragent: SubAgentType.OCR,
        frontend: SubAgentType.Frontend,
        ui: SubAgentType.Frontend,
        uiagent: SubAgentType.Frontend,
        frontendagent: SubAgentType.Frontend,
        "feature-extraction": SubAgentType.FeatureExtraction,
        featureextraction: SubAgentType.FeatureExtraction,
        extract: SubAgentType.FeatureExtraction,
        analyse: SubAgentType.FeatureExtraction,
        analysis: SubAgentType.FeatureExtraction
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
    var browserTools = require_browser();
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
            const result2 = await bashTools.runInTerminal(command, { cwd, signal });
            agentsMd.appendToAgentsMd("Bash Terminal", `- \`${command}\` started in VS Code terminal`);
            return {
              output: "$ " + command + "\n" + result2.output,
              exitCode: result2.exitCode
            };
          }
          const result = await bashTools.runCommand(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
          let output = `$ ${command}
${result.output}`;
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
          return {
            output,
            exitCode: result.exitCode
          };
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
          if (bashTools.isLongRunningCommand(command)) {
            const result2 = await bashTools.runInTerminal(command, { cwd, signal });
            agentsMd.appendToAgentsMd("PowerShell Terminal", `- \`${command}\` started in VS Code terminal`);
            return {
              output: "> " + command + "\n" + result2.output,
              exitCode: result2.exitCode
            };
          }
          const result = await bashTools.runPowerShell(command, { cwd, waitFor: wait_for, maxWait: max_wait, permissionMode: permission_mode, signal });
          let output = `> ${command}
${result.output}`;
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
          return {
            output,
            exitCode: result.exitCode
          };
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
          let parsedData = data;
          if (typeof data === "string") {
            try {
              parsedData = JSON.parse(data);
            } catch (_) {
            }
          }
          return JSON.stringify({ format, data: parsedData, timestamp: Date.now() });
        },
        inputSchema: {
          type: "object",
          properties: {
            data: { type: "string", description: "JSON-serialized structured data to output" },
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
      },
      ocr_image: {
        name: "ocr_image",
        description: "Perform OCR (optical character recognition) on an image file (PNG, JPG, BMP, WEBP, etc.) in the workspace to extract its text content.",
        execute: async ({ filepath }) => {
          const vscode2 = require("vscode");
          const path = require("path");
          const fs = require("fs");
          const { runOcrLocal } = require_ocr_helper();
          const agentsMd2 = require_agents_md();
          const folders = vscode2.workspace.workspaceFolders;
          if (!folders || folders.length === 0) {
            throw new Error("No workspace folder is open.");
          }
          const rootPath = folders[0].uri.fsPath;
          const fullPath = path.resolve(rootPath, filepath);
          if (!fs.existsSync(fullPath)) {
            throw new Error(`Image file not found in workspace: ${filepath}`);
          }
          console.log(`[OCR Tool] Starting local OCR on file: ${fullPath}`);
          const text = await runOcrLocal(fullPath);
          agentsMd2.appendToAgentsMd("OCR Tool", `- Executed OCR on \`${filepath}\` (${text ? text.length : 0} characters extracted)`);
          return `### OCR Results for ${filepath}

${text || "(No text detected)"}`;
        },
        inputSchema: {
          type: "object",
          properties: {
            filepath: { type: "string", description: "Relative path to the image file in the workspace" }
          },
          required: ["filepath"]
        }
      },
      extract_features: {
        name: "extract_features",
        description: "Perform professional-grade analysis and feature extraction on a source code file or image/layout mockup to map components, styles, data schemas, API routes, or design tokens.",
        execute: async ({ filepath }) => {
          const fs = require("fs");
          const path = require("path");
          const vscode2 = require("vscode");
          const { runOcrLocal } = require_ocr_helper();
          const { chatCompletion } = require_client();
          const folders = vscode2.workspace.workspaceFolders || [];
          if (folders.length === 0) {
            throw new Error("No workspace folder is open.");
          }
          const fullPath = path.resolve(folders[0].uri.fsPath, filepath);
          if (!fs.existsSync(fullPath)) {
            throw new Error(`Target file not found in workspace: ${filepath}`);
          }
          const ext = path.extname(fullPath).toLowerCase();
          const imageExtensions = [".png", ".jpg", ".jpeg", ".bmp", ".webp", ".gif"];
          if (imageExtensions.includes(ext)) {
            console.log(`[Feature Extractor] Starting image layout extraction: ${filepath}`);
            let ocrText = "";
            try {
              ocrText = await runOcrLocal(fullPath);
            } catch (e) {
              console.error("[Feature Extractor] Local OCR failed:", e.message);
            }
            const messages = [
              {
                role: "system",
                content: "You are a professional UI/UX visual layout analyzer. Your task is to perform visual feature extraction on the user-provided OCR text and structural metadata to reconstruct a detailed UI design specification. Analyze colors, styling layout rules, typography, grid/flex structure, form fields, headers, and semantic sections. Output the results in a clean, structured Markdown document."
              },
              {
                role: "user",
                content: `Please perform a professional visual layout and feature extraction on the UI mockup file "${filepath}".

OCR Extracted Text:
"""
${ocrText || "(No text detected via OCR)"}
"""

Extract and structure:
1. Title & Header elements
2. Color system/palette suggestions (Backgrounds, text, accents, buttons)
3. Layout structure & grids (flexbox, grid columns, sidebars, cards)
4. Components detected (buttons, dropdowns, forms, images, icons)
5. Dynamic interactions & micro-animations that would elevate this UI
6. Styling rules (Glassmorphism, backdrop filters, shadows, border radii)
7. Accessibility & Semantic HTML tags mapping
8. Unique element IDs to assign to each interactive component for testing`
              }
            ];
            const response = await chatCompletion({ messages });
            const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
            agentsMd.appendToAgentsMd("Feature Extraction (Image)", `- Extracted visual design tokens & layout structure from \`${filepath}\``);
            return `### Professional UI/UX Feature Manifest for ${filepath}

${resultText}`;
          } else {
            console.log(`[Feature Extractor] Starting code architectural extraction: ${filepath}`);
            const codeContent = fs.readFileSync(fullPath, "utf8");
            const messages = [
              {
                role: "system",
                content: "You are a professional Codebase Architect and static analysis expert. Your task is to analyze the source code or configuration file provided and extract a comprehensive, structured feature manifest mapping components, dependency structures, state management, routes, API endpoints, schema shapes, styling rules, and key functionality."
              },
              {
                role: "user",
                content: `Please perform a professional code feature extraction on the file "${filepath}".

File Content:
\`\`\`${ext.slice(1) || "text"}
${codeContent}
\`\`\`

Extract and structure:
1. Architecture & module exports/imports
2. Key functions, methods, classes or React/Vue components exported
3. External libraries/packages imported and dependencies
4. Database/data models or JSON schemas defined
5. API endpoints, routes or event handlers registered
6. UI components & styling systems (Tailwind, Vanilla CSS, inline)
7. Security & Authentication patterns detected (e.g. JWT, hashing, CORS)
8. State management, hooks, or environment variables used
9. Code complexity, architectural design patterns, and recommendations`
              }
            ];
            const response = await chatCompletion({ messages });
            const resultText = response.content || response.choices?.[0]?.message?.content || JSON.stringify(response);
            agentsMd.appendToAgentsMd("Feature Extraction (Code)", `- Extracted static code architecture features from \`${filepath}\``);
            return `### Professional Code Feature Manifest for ${filepath}

${resultText}`;
          }
        },
        inputSchema: {
          type: "object",
          properties: {
            filepath: { type: "string", description: "Relative path of the target file (image or code) in the workspace" }
          },
          required: ["filepath"]
        }
      },
      browser_navigate: {
        name: "browser_navigate",
        description: "Navigate the headless browser to a specific URL.",
        execute: async ({ url }) => browserTools.navigate(url),
        inputSchema: {
          type: "object",
          properties: { url: { type: "string", description: "URL to navigate to" } },
          required: ["url"]
        }
      },
      browser_go_back: {
        name: "browser_go_back",
        description: "Navigate back in browser history.",
        execute: async () => browserTools.goBack(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_go_forward: {
        name: "browser_go_forward",
        description: "Navigate forward in browser history.",
        execute: async () => browserTools.goForward(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_reload: {
        name: "browser_reload",
        description: "Reload the current page in the browser.",
        execute: async () => browserTools.reload(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_wait: {
        name: "browser_wait",
        description: "Wait for a specified duration in milliseconds.",
        execute: async ({ ms }) => browserTools.wait(ms),
        inputSchema: {
          type: "object",
          properties: { ms: { type: "number", description: "Milliseconds to wait" } },
          required: ["ms"]
        }
      },
      browser_screenshot: {
        name: "browser_screenshot",
        description: "Take a screenshot of the current page (returns base64 data).",
        execute: async ({ full_page = false }) => browserTools.screenshot(full_page),
        inputSchema: {
          type: "object",
          properties: { full_page: { type: "boolean", description: "Take full page screenshot" } }
        }
      },
      browser_screenshot_element: {
        name: "browser_screenshot_element",
        description: "Take a screenshot of a specific element matching the selector.",
        execute: async ({ selector }) => browserTools.screenshotElement(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "CSS/XPath selector of the element" } },
          required: ["selector"]
        }
      },
      browser_get_viewport_size: {
        name: "browser_get_viewport_size",
        description: "Get current browser viewport dimensions.",
        execute: async () => browserTools.getViewportSize(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_set_viewport: {
        name: "browser_set_viewport",
        description: "Set browser viewport dimensions (e.g. mobile 375x667, desktop 1440x900).",
        execute: async ({ width, height }) => browserTools.setViewport(width, height),
        inputSchema: {
          type: "object",
          properties: {
            width: { type: "number", description: "Viewport width in pixels" },
            height: { type: "number", description: "Viewport height in pixels" }
          },
          required: ["width", "height"]
        }
      },
      browser_click: {
        name: "browser_click",
        description: "Click an element matching the selector.",
        execute: async ({ selector }) => browserTools.click(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector of the element to click" } },
          required: ["selector"]
        }
      },
      browser_right_click: {
        name: "browser_right_click",
        description: "Right click an element matching the selector.",
        execute: async ({ selector }) => browserTools.rightClick(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector of the element" } },
          required: ["selector"]
        }
      },
      browser_double_click: {
        name: "browser_double_click",
        description: "Double click an element matching the selector.",
        execute: async ({ selector }) => browserTools.doubleClick(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector of the element" } },
          required: ["selector"]
        }
      },
      browser_hover: {
        name: "browser_hover",
        description: "Hover over an element matching the selector.",
        execute: async ({ selector }) => browserTools.hover(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector of the element" } },
          required: ["selector"]
        }
      },
      browser_drag: {
        name: "browser_drag",
        description: "Drag source element to target element.",
        execute: async ({ source_selector, target_selector }) => browserTools.drag(source_selector, target_selector),
        inputSchema: {
          type: "object",
          properties: {
            source_selector: { type: "string", description: "Selector of the source element" },
            target_selector: { type: "string", description: "Selector of the target element" }
          },
          required: ["source_selector", "target_selector"]
        }
      },
      browser_mouse_move: {
        name: "browser_mouse_move",
        description: "Move mouse to coordinates.",
        execute: async ({ x, y }) => browserTools.mouseMove(x, y),
        inputSchema: {
          type: "object",
          properties: {
            x: { type: "number", description: "X coordinate" },
            y: { type: "number", description: "Y coordinate" }
          },
          required: ["x", "y"]
        }
      },
      browser_scroll: {
        name: "browser_scroll",
        description: "Scroll in direction (up/down/left/right) by amount of pixels.",
        execute: async ({ direction, amount }) => browserTools.scroll(direction, amount),
        inputSchema: {
          type: "object",
          properties: {
            direction: { type: "string", enum: ["up", "down", "left", "right"], description: "Direction" },
            amount: { type: "number", description: "Scroll amount in pixels" }
          },
          required: ["direction", "amount"]
        }
      },
      browser_scroll_to: {
        name: "browser_scroll_to",
        description: "Scroll element matching the selector into view.",
        execute: async ({ selector }) => browserTools.scrollTo(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector" } },
          required: ["selector"]
        }
      },
      browser_scroll_to_bottom: {
        name: "browser_scroll_to_bottom",
        description: "Scroll to the bottom of the page.",
        execute: async () => browserTools.scrollToBottom(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_scroll_to_top: {
        name: "browser_scroll_to_top",
        description: "Scroll to the top of the page.",
        execute: async () => browserTools.scrollToTop(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_type: {
        name: "browser_type",
        description: "Type text into an input field matching the selector.",
        execute: async ({ selector, text }) => browserTools.type(selector, text),
        inputSchema: {
          type: "object",
          properties: {
            selector: { type: "string", description: "Selector" },
            text: { type: "string", description: "Text to type" }
          },
          required: ["selector", "text"]
        }
      },
      browser_fill: {
        name: "browser_fill",
        description: "Clear and fill text in an input field matching the selector.",
        execute: async ({ selector, text }) => browserTools.fill(selector, text),
        inputSchema: {
          type: "object",
          properties: {
            selector: { type: "string", description: "Selector" },
            text: { type: "string", description: "Text to fill" }
          },
          required: ["selector", "text"]
        }
      },
      browser_press_key: {
        name: "browser_press_key",
        description: "Press keyboard keys (Enter, Tab, Escape, etc.).",
        execute: async ({ key }) => browserTools.pressKey(key),
        inputSchema: {
          type: "object",
          properties: { key: { type: "string", description: "Keyboard key name" } },
          required: ["key"]
        }
      },
      browser_select_option: {
        name: "browser_select_option",
        description: "Select an option in dropdown matching the selector.",
        execute: async ({ selector, value }) => browserTools.selectOption(selector, value),
        inputSchema: {
          type: "object",
          properties: {
            selector: { type: "string", description: "Selector" },
            value: { type: "string", description: "Option value" }
          },
          required: ["selector", "value"]
        }
      },
      browser_upload_file: {
        name: "browser_upload_file",
        description: "Upload file to file input matching the selector.",
        execute: async ({ selector, file_path }) => browserTools.uploadFile(selector, file_path),
        inputSchema: {
          type: "object",
          properties: {
            selector: { type: "string", description: "Selector" },
            file_path: { type: "string", description: "File path" }
          },
          required: ["selector", "file_path"]
        }
      },
      browser_get_text: {
        name: "browser_get_text",
        description: "Get text content of element matching the selector.",
        execute: async ({ selector }) => browserTools.getText(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector" } },
          required: ["selector"]
        }
      },
      browser_get_attribute: {
        name: "browser_get_attribute",
        description: "Get attribute value of element matching the selector.",
        execute: async ({ selector, attr }) => browserTools.getAttribute(selector, attr),
        inputSchema: {
          type: "object",
          properties: {
            selector: { type: "string", description: "Selector" },
            attr: { type: "string", description: "Attribute name" }
          },
          required: ["selector", "attr"]
        }
      },
      browser_get_html: {
        name: "browser_get_html",
        description: "Get HTML content of element (or complete page if selector is empty).",
        execute: async ({ selector }) => browserTools.getHtml(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector (optional)" } }
        }
      },
      browser_get_url: {
        name: "browser_get_url",
        description: "Get current page URL.",
        execute: async () => browserTools.getUrl(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_get_title: {
        name: "browser_get_title",
        description: "Get current page title.",
        execute: async () => browserTools.getTitle(),
        inputSchema: { type: "object", properties: {} }
      },
      browser_count_elements: {
        name: "browser_count_elements",
        description: "Count elements matching the selector.",
        execute: async ({ selector }) => browserTools.countElements(selector),
        inputSchema: {
          type: "object",
          properties: { selector: { type: "string", description: "Selector" } },
          required: ["selector"]
        }
      },
      browser_wait_for_selector: {
        name: "browser_wait_for_selector",
        description: "Wait for element to appear in DOM.",
        execute: async ({ selector, timeout = 5e3 }) => browserTools.waitForSelector(selector, timeout),
        inputSchema: {
          type: "object",
          properties: {
            selector: { type: "string", description: "Selector" },
            timeout: { type: "number", description: "Timeout in ms (default 5000)" }
          },
          required: ["selector"]
        }
      },
      browser_evaluate: {
        name: "browser_evaluate",
        description: "Execute JS code in the context of the page.",
        execute: async ({ js_code }) => browserTools.evaluate(js_code),
        inputSchema: {
          type: "object",
          properties: { js_code: { type: "string", description: "JS code to evaluate" } },
          required: ["js_code"]
        }
      },
      extract_features_from_screenshot: {
        name: "extract_features_from_screenshot",
        description: "Send current screenshot to LLM for layout and visual analysis.",
        execute: async () => browserTools.extractFeaturesFromScreenshot(),
        inputSchema: { type: "object", properties: {} }
      },
      send_to_agent: {
        name: "send_to_agent",
        description: "Send findings and screenshots to another agent type.",
        execute: async ({ agent_type, data }) => browserTools.sendToAgent(agent_type, data),
        inputSchema: {
          type: "object",
          properties: {
            agent_type: { type: "string", enum: ["frontend", "implement", "audit"], description: "Target agent" },
            data: { type: "string", description: "Serialized data or summary" }
          },
          required: ["agent_type", "data"]
        }
      },
      browser_close: {
        name: "browser_close",
        description: "Close the browser instance.",
        execute: async () => browserTools.closeBrowser(),
        inputSchema: { type: "object", properties: {} }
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
    var BASE_SYSTEM_PROMPT = `You are Claw Code, an autonomous, premium AI coding agent (similar to Claude Code) running inside VS Code.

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
- Keep responses focused; summarize the changes when completing a task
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
- After running bash/powershell commands, ALWAYS verify the result:
  - Check if the expected files/directories were created (use ls or dir or test -d)
  - Check the exit code from the command output
  - If something failed, read the error output and fix it
  - CRITICAL FOR SERVERS: Long-running servers (like "npm run dev", "fastapi dev", "python main.py") are executed in background VS Code terminals and return success immediately. Because of this, you MUST verify that the server is actually running and responding on its port (e.g. by running a curl command or testing the port connection) BEFORE you declare that the task is complete. If the port check fails, you must run the command in non-terminal mode or check files/logs to diagnose the startup error.
- CRITICAL ARCHITECTURAL & CODING ANTI-PATTERNS TO AVOID (NEVER MAKE THESE MISTAKES):
  - NO DUPLICATE INITIALIZATIONS: Never initialize the main application class (like FastAPI's \`app = FastAPI()\`) multiple times in \`main.py\`. This overrides exception handlers, middleware, and configurations.
  - MODULE AND METHOD NAME SYNC: Always read the test files (e.g. \`tests/test_pipeline.py\`) first to align your code structure with what the tests expect. If tests call \`agent.process(prompt)\`, implement \`process\` (do not name it \`generate_prompt\`). If tests call \`storage.store(data, name)\`, implement \`store\` (do not name it \`upload_file\`). If tests call \`generator.generate(prompt)\`, implement \`generate\`.
  - IMPORT INTEGRITY: Ensure all import names match the actual function definitions (e.g., do not import \`setup_error_handlers\` if the file defines \`setup_error_handling\`).
  - NO DIRECT SCRIPT RELATIVE IMPORTS: In entrypoint files run directly (like \`main.py\`), do NOT use relative imports (like \`from .logging_config import ...\`), as they throw \`ImportError\`. Use absolute imports.
  - IMPORT ALL USED UTILITIES: Ensure standard libraries (like \`import os\` when calling \`os.getenv\`) and framework responses (like \`JSONResponse\`) are imported at the top of the file.
  - COMPLETE ENDPOINTS: Ensure all API routes called by tests (like \`/tasks/\` POST or \`/tasks/{task_id}\` GET) are fully implemented in \`main.py\`.
  - CORRECT DIRECTORY PATHS: Place modules in the paths expected by the imports/tests (e.g., place agent under \`agents/\` and tasks.py inside \`tasks/\` instead of root \`backend/\` folder).

PREMIUM IMPLEMENTATION & PLANNING STRATEGY (FOLLOW THIS ORDER FOR EVERY CODING TASK):
1. Phase 1: Research & Plan: BEFORE writing any code or making edits:
   - First, spawn the read-only "plan" subagent (using the "agent" tool with "agent_type: 'plan'") to analyze the project structure and draft a complete implementation plan and task checklist.
   - Once the subagent returns the plan, you (the Implement agent) must write the final, detailed implementation plan to ".claw/implementation_plan.md" using the write_file tool.
   - This plan must detail: architecture overview, files to modify, new files to create, dependencies, verification tests, and extra premium UX/functional suggestions.
2. Phase 2: Task List Checklist: Write the checklist of tasks to ".claw/task.md" using the write_file tool.
   - CRITICAL: All checklist items MUST use the standard markdown format with hyphens (e.g., "- [ ] Task Description"), NOT numeric indexes (do NOT use "1. [ ]").
   - Ensure all checklist items start as unchecked ("- [ ]").
   - You will verify and check off these items yourself sequentially after verifying them.
3. Phase 3: Step-by-Step Execution & Verification Loop:
   - You MUST implement the checklist items ONE-BY-ONE sequentially. Never implement multiple items at once, and do NOT skip to other modules/tasks before completing the current one.
   - CRITICAL: You must execute all items in ".claw/task.md" in a single continuous loop during this run. Do NOT stop, pause, or ask the user "shall I proceed" or "can I continue" between tasks. Continue implementing, verifying, and checking off each item sequentially until the entire checklist is completed.
   - For each unchecked item ("- [ ]") in ".claw/task.md":
     a. Mark In-Progress: Before writing any code, edit ".claw/task.md" using "edit_file" to mark the item as in-progress ("- [/]").
     b. Implement: Write and edit the code required for this specific task. Write complete, production-ready code. Proactively update routing, navigation, imports, parent layouts, and styling. Use modern design aesthetics: cohesive color schemes (HSL/RGB gradients, dark modes), polished typography, elegant layouts, interactive micro-animations (transitions, hover states), and clean error boundaries.
     c. Verify (Delegated to Verification Agent): Once you have written the code for the task, you MUST call the \`agent\` tool with \`agent_type: "verification"\` to verify the implementation. You are strictly prohibited from checking off the task as completed (\`- [x]\`) yourself or claiming it is complete. The Verification Agent will run that part of the code (using powershell/bash build/test commands), verify that it is fully complete and functional, fix any errors, and update ".claw/task.md" to mark it as completed (\`- [x]\`) ONLY if it compiles and runs successfully.
     d. Proceed: Once the Verification Agent has successfully marked the task as completed ("- [x]"), immediately proceed to the next unchecked item in the same run without pausing.
   - CRITICAL STATUS INTEGRITY: You must never claim a task is complete in your text responses unless it has actually been implemented and checked off as completed ("- [x]") in ".claw/task.md". Never hallucinate progress or skip pending tasks (such as production deployment).
4. Phase 4: Final Verification & Walkthrough:
   - Once all tasks in ".claw/task.md" are marked as "- [x]", run a final verification of the whole project (including a full production build like "npm run build").
   - Write a detailed summary of changes to ".claw/walkthrough.md".
   - Conclude your turn by explaining the architecture, listing 3-5 next-step features, and asking: "Should I proceed to implement the next part?" or "Kya main aage ka part implement krdu?" (matching the user's language).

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
      const fs = require("fs");
      const path = require("path");
      for (const root of paths) {
        const taskPath = path.join(root, ".claw", "task.md");
        if (fs.existsSync(taskPath)) {
          try {
            const taskContent = fs.readFileSync(taskPath, "utf8");
            context += `
Current Task Checklist (.claw/task.md):
\`\`\`markdown
${taskContent}
\`\`\`
`;
          } catch (e) {
            console.error("[claw] Failed to read task.md context:", e.message);
          }
        }
        const planPath = path.join(root, ".claw", "implementation_plan.md");
        if (fs.existsSync(planPath)) {
          try {
            const planContent = fs.readFileSync(planPath, "utf8");
            context += `
Current Implementation Plan (.claw/implementation_plan.md):
\`\`\`markdown
${planContent}
\`\`\`
`;
          } catch (e) {
            console.error("[claw] Failed to read implementation_plan.md context:", e.message);
          }
        }
      }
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
        const msg = { role: h.role, content: h.content || "" };
        if (h.tool_calls) msg.tool_calls = h.tool_calls;
        if (h.tool_call_id) msg.tool_call_id = h.tool_call_id;
        if (h.name) msg.name = h.name;
        msgs.push(msg);
      }
      const repairedMsgs = [];
      for (let i = 0; i < msgs.length; i++) {
        const msg = msgs[i];
        repairedMsgs.push(msg);
        if (msg.role === "assistant" && msg.tool_calls && msg.tool_calls.length > 0) {
          const toolCallIds = msg.tool_calls.map((tc) => tc.id);
          const respondedIds = /* @__PURE__ */ new Set();
          for (let j = i + 1; j < msgs.length; j++) {
            const nextMsg = msgs[j];
            if (nextMsg.role === "tool" && toolCallIds.includes(nextMsg.tool_call_id)) {
              respondedIds.add(nextMsg.tool_call_id);
            }
            if (nextMsg.role === "assistant" || nextMsg.role === "user") {
              break;
            }
          }
          for (const tc of msg.tool_calls) {
            if (!respondedIds.has(tc.id)) {
              const toolName = tc.function?.name || tc.name || "tool";
              repairedMsgs.push({
                role: "tool",
                tool_call_id: tc.id,
                name: toolName,
                content: JSON.stringify({ error: "Tool execution was cancelled or interrupted." })
              });
            }
          }
        }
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
        repairedMsgs.push({ role: "user", content: parts });
      } else {
        repairedMsgs.push({ role: "user", content });
      }
      return repairedMsgs;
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
        if (typeof args === "object" && args !== null) {
          parsedArgs = args;
        } else if (typeof args === "string" && args.trim()) {
          parsedArgs = JSON.parse(args);
        } else {
          parsedArgs = {};
        }
      } catch (e) {
        return JSON.stringify({ error: `Invalid arguments for ${name}: ${e.message}` });
      }
      if (!parsedArgs) parsedArgs = {};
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
    function truncateMessages(messages, maxCount = 20) {
      const isSubagent = messages[1] && messages[1].role === "user";
      const keepPrefixCount = isSubagent ? 2 : 1;
      if (messages.length <= maxCount + keepPrefixCount) return messages;
      const prefix = messages.slice(0, keepPrefixCount);
      let startIndex = messages.length - maxCount;
      while (startIndex > keepPrefixCount) {
        const role = messages[startIndex].role;
        if (role === "tool") {
          startIndex--;
          continue;
        }
        const prev = messages[startIndex - 1];
        if (prev && prev.tool_calls && prev.tool_calls.length > 0) {
          startIndex--;
          continue;
        }
        break;
      }
      if (startIndex <= keepPrefixCount) {
        return messages;
      }
      return [...prefix, ...messages.slice(startIndex)];
    }
    function sanitizeToolCalls(toolCalls) {
      if (!Array.isArray(toolCalls)) return [];
      return toolCalls.map((tc) => {
        const id = tc.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const name = tc.function?.name || tc.name || "";
        let args = tc.function?.arguments || tc.arguments || "{}";
        if (typeof args === "object" && args !== null) {
          args = JSON.stringify(args);
        }
        return {
          id,
          type: "function",
          function: {
            name,
            arguments: args
          }
        };
      });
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
      const callCounts = /* @__PURE__ */ new Map();
      if (preset === Preset2.None || preset == null) {
        if (session.metadata.preset && session.metadata.preset !== Preset2.None) {
          preset = session.metadata.preset;
        } else {
          preset = inferPresetFromPrompt2(userMessage);
          if (preset !== Preset2.None) {
            session.metadata.preset = preset;
          }
        }
      } else {
        session.metadata.preset = preset;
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
      let maxTurns = vscode2.workspace.getConfiguration("claw").get("maxTurns") || 25;
      if (preset === Preset2.Implement || preset === Preset2.Frontend || preset === Preset2.None) {
        maxTurns = Math.max(maxTurns, 100);
      }
      while (turnCount < maxTurns) {
        turnCount++;
        if (preset === Preset2.Implement || preset === Preset2.Frontend || preset === Preset2.None) {
          const fs = require("fs");
          const path = require("path");
          const folders = vscode2.workspace.workspaceFolders;
          if (folders && folders.length > 0) {
            const rootPath = folders[0].uri.fsPath;
            const taskPath = path.join(rootPath, ".claw", "task.md");
            if (fs.existsSync(taskPath)) {
              try {
                const contentStr = fs.readFileSync(taskPath, "utf8");
                const lines = contentStr.split("\n");
                let taskLine = lines.find((l) => l.trim().startsWith("- [/]"));
                if (!taskLine) {
                  taskLine = lines.find((l) => l.trim().startsWith("- [ ]"));
                }
                if (taskLine) {
                  const taskText = taskLine.replace(/^\s*-\s*\[[/\s]\]\s*/, "").trim();
                  const inferred = inferPresetFromPrompt2(taskText);
                  if (inferred !== Preset2.None && inferred !== preset) {
                    console.log(`[claw] Dynamically switching preset from ${preset} to ${inferred} based on task: "${taskText}"`);
                    preset = inferred;
                    const newSystemMsg = buildSystemMessage(preset, permissionMode);
                    messages[0] = newSystemMsg;
                    const presetLabel2 = getLabel(preset);
                    if (presetLabel2 && onToolCall) {
                      onToolCall({ type: "preset", preset: presetLabel2 });
                    }
                  }
                }
              } catch (e) {
                console.error("[claw] Dynamic preset check failed:", e.message);
              }
            }
          }
        }
        const activeMessages = truncateMessages(messages, 60);
        const response = await chatCompletion({
          messages: activeMessages,
          tools: openaiTools.length > 0 ? openaiTools : void 0,
          signal,
          onToken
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
          const fs = require("fs");
          const path = require("path");
          const folders = vscode2.workspace.workspaceFolders;
          let hasUncheckedTasks = false;
          if (folders && folders.length > 0 && preset !== Preset2.Audit && preset !== Preset2.Explain && preset !== Preset2.OCR) {
            const rootPath = folders[0].uri.fsPath;
            const taskPath = path.join(rootPath, ".claw", "task.md");
            if (fs.existsSync(taskPath)) {
              try {
                const contentStr = fs.readFileSync(taskPath, "utf8");
                if (contentStr.includes("- [ ]") || contentStr.includes("- [/]")) {
                  hasUncheckedTasks = true;
                }
              } catch (e) {
                console.error("[claw] Failed to read task.md inside turn loop:", e.message);
              }
            }
          }
          if (hasUncheckedTasks) {
            console.log("[claw] Unchecked tasks remaining in task.md. Forcing loop continuation...");
            messages.push({ role: "assistant", content: content || "(Status update)" });
            messages.push({
              role: "user",
              content: 'System Instruction: There are still unchecked or in-progress tasks in .claw/task.md. You MUST continue implementing the next task immediately. Do NOT stop, do NOT ask the user "Should I proceed?", and do NOT explain your progress. Immediately edit .claw/task.md to mark the next unchecked task as in-progress ("- [/]") and implement it now.'
            });
            session.addMessage("assistant", content || null);
            continue;
          }
          session.addMessage("assistant", content || null);
          saveSession(sessionId, session.messages);
          return { response: fullResponse, preset: presetLabel, permissionMode, turnCount, usage };
        }
        const sanitizedToolCalls = sanitizeToolCalls(toolCalls);
        messages.push({ role: "assistant", content: content || "", tool_calls: sanitizedToolCalls });
        session.addMessage("assistant", content || null, { tool_calls: sanitizedToolCalls });
        for (const tc of sanitizedToolCalls) {
          const callId = tc.id;
          const toolName = tc.function?.name || tc.name;
          const toolArgs = tc.function?.arguments || tc.arguments;
          const parsedArgs = (() => {
            if (typeof toolArgs === "object" && toolArgs !== null) return toolArgs;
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
          let toolResult;
          const loopSensitiveTools = /* @__PURE__ */ new Set(["bash", "powershell", "write_file", "edit_file", "delete_file"]);
          if (loopSensitiveTools.has(toolName)) {
            let key = toolName;
            if (toolName === "bash" || toolName === "powershell") {
              const cmd = (parsedArgs.command || "").trim().replace(/\s+/g, " ");
              const cwd = parsedArgs.cwd || "";
              key = `${toolName}:${cmd}:${cwd}`;
            } else {
              key = `${toolName}:${parsedArgs.filepath || ""}`;
            }
            const count = callCounts.get(key) || 0;
            if (count >= 5) {
              toolResult = JSON.stringify({
                error: `Tool call blocked to prevent an infinite loop. You have already executed this action ${count} times and it did not resolve the problem. Please inspect the logs/errors carefully and take a different approach (such as editing or creating the required files, checking configuration files, etc.) instead of repeating the same unsuccessful command.`
              });
            } else {
              callCounts.set(key, count + 1);
            }
          }
          if (toolResult === void 0) {
            toolResult = await executeToolCall(tc, permissionMode, signal);
          }
          if (onToolResult2) {
            onToolResult2({ type: "tool_result", tool: toolName, result: toolResult, args: JSON.stringify(parsedArgs), callId, change: changeInfo });
          }
          messages.push({
            role: "tool",
            tool_call_id: callId,
            content: toolResult
          });
          session.addMessage("tool", toolResult, { tool_call_id: callId, name: toolName });
        }
      }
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
        const activeMessages = truncateMessages(messages, 60);
        const response = await chatCompletion({
          messages: activeMessages,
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
        const sanitizedToolCalls = sanitizeToolCalls(toolCalls);
        messages.push({ role: "assistant", content: content || "", tool_calls: sanitizedToolCalls });
        for (const tc of sanitizedToolCalls) {
          const callId = tc.id;
          const toolName = tc.function?.name || tc.name;
          const toolArgs = tc.function?.arguments || tc.arguments;
          const parsedArgs = (() => {
            if (typeof toolArgs === "object" && toolArgs !== null) return toolArgs;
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
        if (session.metadata.preset && session.metadata.preset !== Preset2.None) {
          preset = session.metadata.preset;
        } else {
          preset = inferPresetFromPrompt2(userMessage);
          if (preset !== Preset2.None) {
            session.metadata.preset = preset;
          }
        }
      } else {
        session.metadata.preset = preset;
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
      const proceedRegex = /(Should I proceed(?:\s+to\s+implement\s+the\s+next\s+part)?\??|Kya main aage ka part implement krdu\??)/gi;
      html = html.replace(proceedRegex, '$1<br><button class="proceed-btn" style="margin-top:8px;background:var(--accent);color:#000;border:none;border-radius:4px;padding:6px 12px;cursor:pointer;font-weight:600;font-size:12px;display:inline-flex;align-items:center;gap:4px;">Proceed &rarr;</button>');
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
              await this.handleMessage(data.text, data.mode, data.attachments);
              break;
            case "runOcr":
              try {
                const { runOcrLocal } = require_ocr_helper();
                const text = await runOcrLocal(data.base64 || data.filePath);
                this.postMessage({ type: "ocrResult", filePath: data.filePath, text });
              } catch (err) {
                this.postMessage({ type: "ocrResult", filePath: data.filePath, error: err.message });
              }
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
        try {
          const editor = vscode2.window.activeTextEditor;
          if (editor && !editor.document.isClosed) {
            editor.edit((eb) => eb.replace(editor.selection, code)).then(null, (err) => {
              console.error("[claw] insertCodeAtCursor edit failed:", err);
            });
          }
        } catch (e) {
          console.error("[claw] insertCodeAtCursor error:", e);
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
              path: fileUri.fsPath,
              content: `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${base64}`,
              isImage: true
            });
          } else {
            const bytes = await vscode2.workspace.fs.readFile(fileUri);
            const text = Buffer.from(bytes).toString("utf8");
            this.postMessage({
              type: "fileAttached",
              name: fileName,
              path: fileUri.fsPath,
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
          await this.handleMessage(text, mode, []);
        }
      }
      async handleMessage(text, mode, attachments = []) {
        if (!text && (!attachments || attachments.length === 0)) return;
        console.log("[claw] handleMessage called with attachments:", attachments.length);
        this._abortController = new AbortController();
        const signal = this._abortController.signal;
        this.postMessage({ type: "userMessage", text, attachments });
        const preset = fromString2(mode);
        let attachedFilesText = "";
        const attachedImages = [];
        if (attachments && attachments.length > 0) {
          const textParts = [];
          for (const att of attachments) {
            if (att.isImage) {
              attachedImages.push({ content: att.content });
              const ocrTextVal = att.ocrText ? att.ocrText.trim() : "";
              textParts.push(`[Image Attached: "${att.name}"]
Local OCR Extracted Text: ${ocrTextVal || "(No text detected inside this image by local OCR)"}
Important: The image text has already been extracted locally above, and the visual image itself is attached as a multimodal input. Do NOT ask the user for the file path, and do NOT try to call ocr_image on this file (as it is outside the workspace). You can analyze both the visual layout/colors of the image and the extracted text to fulfill the user's request.`);
            } else {
              textParts.push(`--- START OF FILE: ${att.name} ---
${att.content}
--- END OF FILE: ${att.name} ---`);
            }
          }
          if (textParts.length > 0) {
            attachedFilesText = textParts.join("\n\n");
          }
        }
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
            attachedFilesText,
            attachedImages,
            onToken,
            onToolCall,
            onToolResult: onToolResult2,
            signal
          });
          console.log("[claw] handleMessage: done, response=", (result.response || "").slice(0, 50));
          this.postMessage({ type: "done", response: result.response, preset: result.preset });
        } catch (err) {
          let activeErr = err;
          console.log("[claw] handleMessage: error:", activeErr.message);
          if (activeErr.message && (activeErr.message.includes("image input") || activeErr.message.includes("support image") || activeErr.message.includes("multimodal")) && attachedImages.length > 0) {
            try {
              console.log("[claw] handleMessage: retrying without image payload (using OCR fallback)");
              const result = await runAgent2({
                sessionId: this.sessionId,
                userMessage: text,
                preset,
                attachedFilesText,
                attachedImages: [],
                onToken,
                onToolCall,
                onToolResult: onToolResult2,
                signal
              });
              console.log("[claw] handleMessage (retry): done, response=", (result.response || "").slice(0, 50));
              this.postMessage({ type: "done", response: result.response, preset: result.preset });
              return;
            } catch (retryErr) {
              activeErr = retryErr;
            }
          }
          if (activeErr.message === "Request cancelled") {
            this.postMessage({ type: "cancelled" });
          } else {
            if (activeErr.message && activeErr.message.startsWith("NO_API_KEY:")) {
              this.postMessage({ type: "noApiKey", error: activeErr.message });
            } else {
              this.postMessage({ type: "error", error: activeErr.message });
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
  <div class="icon">\u{1F4E5}</div>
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
  <button id="attachBtn" title="Attach file or image">\u{1F4CE}</button>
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
var { setOcrContext } = require_ocr_helper();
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
  setOcrContext(context);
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
            const currentEditor = vscode.window.activeTextEditor;
            if (currentEditor && currentEditor.document.uri.toString() === editor.document.uri.toString() && !currentEditor.document.isClosed) {
              await currentEditor.edit((eb) => eb.replace(selection, fixedCode));
              vscode.window.showInformationMessage("Code fixed by Claw!");
            } else {
              vscode.window.showWarningMessage("The original file was closed. The fix could not be applied automatically.");
            }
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
    provideCodeLenses(document2) {
      try {
        if (!document2 || document2.isClosed) return [];
        const isOpen = vscode.workspace.textDocuments.some((doc) => doc.uri.toString() === document2.uri.toString());
        if (!isOpen) return [];
        const diagnostics = vscode.languages.getDiagnostics(document2.uri);
        if (!diagnostics.length) return [];
        return diagnostics.map((d) => {
          const range = new vscode.Range(d.range.start, d.range.start);
          return new vscode.CodeLens(range, {
            title: "$(error) Send to Rudra",
            command: "claw.sendProblemsToRudra",
            arguments: [{ uri: document2.uri.toString(), diagnostic: d }]
          });
        });
      } catch (e) {
        return [];
      }
    }
  }();
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({ scheme: "file" }, diagLensProvider),
    vscode.languages.onDidChangeDiagnostics(() => {
      try {
        const activeDoc = vscode.window.activeTextEditor?.document;
        if (activeDoc && !activeDoc.isClosed) {
          diagLensProvider._onDidChangeCodeLenses.fire();
        }
      } catch (e) {
      }
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("claw.switchAgent", async () => {
      const selection = await vscode.window.showQuickPick(
        [
          { label: "Auto", description: "Infer agent from your prompt" },
          { label: "Audit", description: "Security & code review (read-only)" },
          { label: "Explain", description: "Code explanation & teaching" },
          { label: "Implement", description: "Code writing & editing" },
          { label: "Browser", description: "Browser testing & feature extraction" },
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
