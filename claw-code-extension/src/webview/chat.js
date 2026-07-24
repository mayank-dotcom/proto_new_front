const vscode = require('vscode');
const path = require('path');
const { getFrontendUrl } = require('../backend/client');
const { runAgent, runChatOnly } = require('../runtime/conversation');
const { getSession, deleteSession, listSessions, listStoredSessions, loadSessionIntoMemory, deleteStoredSession } = require('../runtime/session');
const { Preset, fromString } = require('../agents/presets');
const { ChangeStore } = require('../runtime/change_store');
const fileTools = require('../tools/file');
const bashTools = require('../tools/bash');
function isWebviewUri(val) {
  if (typeof val !== "string") return false;
  return val.includes("vscode-webview") || val.includes("vscode-resource") || val.includes("vscode-cdn") || val.includes("webview") || val.startsWith("vscode-webview-resource://");
}
function makeAssetPathsAbsolute(items, workspaceFolder) {
  if (!items || !Array.isArray(items)) return;
  for (const item of items) {
    const resolvePath = (val) => {
      if (val && typeof val === "string" && !val.startsWith("data:") && !isWebviewUri(val)) {
        if (!path.isAbsolute(val) && !val.startsWith("http://") && !val.startsWith("https://")) {
          return vscode.Uri.joinPath(workspaceFolder.uri, val).fsPath;
        }
        return val;
      }
      return val;
    };
    if (item.assetPath) {
      item.assetPath = resolvePath(item.assetPath);
    }
    if (item.fillImage) {
      if (!isWebviewUri(item.fillImage) && !path.isAbsolute(item.fillImage)) {
        item.fillImage = resolvePath(item.fillImage);
      } else if (isWebviewUri(item.fillImage) && item.assetPath) {
        item.fillImage = item.assetPath;
      }
    }
    if (item.fillVideo) {
      if (!isWebviewUri(item.fillVideo) && !path.isAbsolute(item.fillVideo)) {
        item.fillVideo = resolvePath(item.fillVideo);
      } else if (isWebviewUri(item.fillVideo) && item.assetPath) {
        item.fillVideo = item.assetPath;
      }
    }
    if (item.content) {
      if (!isWebviewUri(item.content) && !path.isAbsolute(item.content)) {
        item.content = resolvePath(item.content);
      } else if (isWebviewUri(item.content) && item.assetPath) {
        item.content = item.assetPath;
      }
    }
    if (!item.assetPath) {
      item.assetPath = item.content || item.fillImage || item.fillVideo;
    }
    if (item.items && Array.isArray(item.items)) {
      makeAssetPathsAbsolute(item.items, workspaceFolder);
    }
  }
}
function makeAssetPathsRelative(items, workspaceFolder) {
  if (!items || !Array.isArray(items)) return;
  const wsPath = workspaceFolder.uri.fsPath;
  const toRelative = (val) => {
    if (val && typeof val === "string" && path.isAbsolute(val)) {
      const relativePath = path.relative(wsPath, val);
      if (!relativePath.startsWith("..") && !path.isAbsolute(relativePath)) {
        return relativePath.replace(/\\/g, "/");
      }
    }
    return val;
  };
  for (const item of items) {
    item.assetPath = toRelative(item.assetPath);
    item.fillImage = toRelative(item.fillImage);
    item.fillVideo = toRelative(item.fillVideo);
    item.content = toRelative(item.content);
    if (item.items && Array.isArray(item.items)) {
      makeAssetPathsRelative(item.items, workspaceFolder);
    }
  }
}
async function attachBase64Representations(items) {
  if (!items || !Array.isArray(items)) return;
  const fs = require("fs");
  for (const item of items) {
    const getBase64 = (filePath) => {
      try {
        if (filePath && typeof filePath === "string" && path.isAbsolute(filePath) && fs.existsSync(filePath)) {
          const ext = path.extname(filePath).substring(1).toLowerCase();
          const mime = ext === "jpg" ? "jpeg" : ext;
          const data = fs.readFileSync(filePath).toString("base64");
          return `data:image/${mime};base64,${data}`;
        }
      } catch (err) {
        console.error("[claw] Failed to read file for base64:", err.message);
      }
      return null;
    };
    if (item.fillImage && !item.fillImageBase64) {
      const b64 = getBase64(item.fillImage);
      if (b64) item.fillImageBase64 = b64;
    }
    if (item.content && !item.contentBase64) {
      const b64 = getBase64(item.content);
      if (b64) item.contentBase64 = b64;
    }
    if (item.items && Array.isArray(item.items)) {
      await attachBase64Representations(item.items);
    }
  }
}
async function recreateLocalFilesFromBase64(items, workspaceFolder) {
  if (!items || !Array.isArray(items)) return;
  const assetsUri = vscode.Uri.joinPath(workspaceFolder.uri, "rudra-assets");
  for (const item of items) {
    const writeBase64ToFile = async (b64, relativePath) => {
      try {
        if (!b64 || !b64.startsWith("data:") || !relativePath || relativePath.startsWith("http://") || relativePath.startsWith("https://")) return;
        const fileUri = path.isAbsolute(relativePath) ? vscode.Uri.file(relativePath) : vscode.Uri.joinPath(workspaceFolder.uri, relativePath);
        const fileExists = await vscode.workspace.fs.stat(fileUri).then(() => true, () => false);
        if (!fileExists) {
          const match = b64.match(/^data:image\/([a-z+]+);base64,(.+)$/i);
          if (match) {
            await vscode.workspace.fs.createDirectory(assetsUri);
            await vscode.workspace.fs.writeFile(fileUri, Buffer.from(match[2], "base64"));
            console.log("[claw] Recreated missing component image file locally: " + relativePath);
          }
        }
      } catch (err) {
        console.error("[claw] Failed to recreate local file from base64:", err.message);
      }
    };
    if (item.fillImageBase64 && item.fillImage) {
      await writeBase64ToFile(item.fillImageBase64, item.fillImage);
    }
    if (item.contentBase64 && item.content) {
      await writeBase64ToFile(item.contentBase64, item.content);
    }
    if (item.items && Array.isArray(item.items)) {
      await recreateLocalFilesFromBase64(item.items, workspaceFolder);
    }
  }
}
function convertAbsolutePathsToWebviewUris(items, webview) {
  if (!items || !Array.isArray(items)) return;
  for (const item of items) {
    const convertIfAbs = (val) => {
      if (val && typeof val === "string" && path.isAbsolute(val)) {
        return webview.asWebviewUri(vscode.Uri.file(val)).toString();
      }
      return val;
    };
    item.fillImage = convertIfAbs(item.fillImage);
    item.fillVideo = convertIfAbs(item.fillVideo);
    item.content = convertIfAbs(item.content);
    item.assetPath = convertIfAbs(item.assetPath);
    if (item.items && Array.isArray(item.items)) {
      convertAbsolutePathsToWebviewUris(item.items, webview);
    }
  }
}
async function autoCopyRudraAssets(workspaceFolder) {
  try {
    const assetsUri = vscode.Uri.joinPath(workspaceFolder.uri, "rudra-assets");
    try {
      await vscode.workspace.fs.stat(assetsUri);
    } catch (e) {
      return;
    }
    const findPublicDirs = async (dirUri, depth = 0) => {
      if (depth > 4) return [];
      const results = [];
      try {
        const entries = await vscode.workspace.fs.readDirectory(dirUri);
        for (const [name, type] of entries) {
          if (type === vscode.FileType.Directory) {
            if (name === "node_modules" || name === ".git" || name === ".next" || name === "dist" || name === "build" || name === "out" || name === "target" || name === "bin" || name === "obj" || name === "rudra-assets") {
              continue;
            }
            const childUri = vscode.Uri.joinPath(dirUri, name);
            if (name === "public") {
              results.push(childUri);
            } else {
              const subResults = await findPublicDirs(childUri, depth + 1);
              results.push(...subResults);
            }
          }
        }
      } catch (err) {
      }
      return results;
    };
    const publicDirs = await findPublicDirs(workspaceFolder.uri);
    const rootPublic = vscode.Uri.joinPath(workspaceFolder.uri, "public");
    if (!publicDirs.some((d) => d.fsPath === rootPublic.fsPath)) {
      try {
        await vscode.workspace.fs.stat(vscode.Uri.joinPath(workspaceFolder.uri, "package.json"));
        publicDirs.push(rootPublic);
      } catch (e) {
      }
    }
    if (publicDirs.length === 0) {
      return;
    }
    const sourceFiles = await vscode.workspace.fs.readDirectory(assetsUri);
    for (const pubDir of publicDirs) {
      const destUri = vscode.Uri.joinPath(pubDir, "rudra-assets");
      try {
        await vscode.workspace.fs.stat(destUri);
      } catch (e) {
        await vscode.workspace.fs.createDirectory(destUri);
      }
      for (const [fileName, fileType] of sourceFiles) {
        if (fileType === vscode.FileType.File) {
          const srcFile = vscode.Uri.joinPath(assetsUri, fileName);
          const destFile = vscode.Uri.joinPath(destUri, fileName);
          try {
            await vscode.workspace.fs.copy(srcFile, destFile, { overwrite: true });
          } catch (copyErr) {
            console.error("[claw] Error copying " + fileName + " to public: ", copyErr.message);
          }
        }
      }
      console.log("[claw] Automatically copied rudra-assets to: " + destUri.fsPath);
    }
  } catch (globalErr) {
    console.error("[claw] Global error in autoCopyRudraAssets:", globalErr.message);
  }
}
var ClawChatViewProvider = class {
  constructor(context) {
    this.context = context;
    this.view = void 0;
    this.sessionId = `session_${Date.now()}`;
    this.currentPreset = Preset.None;
    this._abortController = null;
    this._connected = false;
    this.sketchPanel = void 0;
    this.visionPanel = void 0;
  }
  resolveWebviewView(webviewView) {
    this.view = webviewView;
    const localRoots = [this.context.extensionUri];
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (workspaceFolder) {
      localRoots.push(workspaceFolder.uri);
    }
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: localRoots
    };
    const darkLogoUri = webviewView.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "public", "dark.png")).toString();
    const darkTextUri = webviewView.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "public", "dark_text.png")).toString();
    webviewView.webview.html = this.getHtml(darkLogoUri, darkTextUri);
    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case "getConnectionStatus":
          this.postMessage({ type: "connectionStatus", connected: !!require('../backend/client').getApiKey() });
          break;
        case "sendMessage":
          await this.handleMessage(data.text, data.mode, data.attachments, data.model);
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
          this.currentPreset = fromString(data.mode);
          break;
        case "cancel":
          this.cancelRequest();
          break;
        case "clearChat":
          getSession(this.sessionId).clear();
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
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(data.path));
            await vscode.window.showTextDocument(doc);
          } catch (e) {
            vscode.window.showErrorMessage(`Cannot open file: ${e.message}`);
          }
          break;
        case "insertCode":
          this.insertCodeAtCursor(data.code);
          break;
        case "getSelectedCode":
          this.sendSelectedCode();
          break;
        case "connectAccount":
          vscode.commands.executeCommand("claw.connectAccount");
          break;
        case "openDashboard":
          vscode.env.openExternal(vscode.Uri.parse(getFrontendUrl() + "/user/analytics"));
          break;
        case "refreshProfile":
          {
            const { checkApiKey, getApiKey: getApiKey2 } = require('../backend/client');
            if (getApiKey2()) {
              try {
                const user = await checkApiKey();
                if (user) {
                  this.postMessage({ type: "userInfo", name: user.name, plan: user.plan_name || "", tokens: user.tokens_remaining || 0 });
                }
              } catch (e) {
                vscode.window.showErrorMessage("Profile refresh failed: " + e.message);
              }
            }
          }
          break;
        case "disconnect":
          vscode.workspace.getConfiguration("claw").update("apiKey", "", vscode.ConfigurationTarget.Global);
          vscode.window.showInformationMessage("Rudra: Account disconnected.");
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
            vscode.window.showErrorMessage(`Failed to reject change: ${e.message}`);
            this.postMessage({ type: "changeResult", callId: data.callId, status: "rejected", error: e.message });
          }
          break;
        case "openSketchCanvas":
          this.openSketchCanvas(data.items || []);
          break;
        case "openVisionPanel":
          this.openVisionPanel();
          break;
        case "listSessions":
          try {
            const list = await listStoredSessions();
            this.postMessage({ type: "sessionList", sessions: list });
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to list sessions: ${e.message}`);
          }
          break;
        case "optimizePrompt":
          try {
            const { chatCompletion } = require('../backend/client');
            const systemPrompt = "You are a professional prompt engineer. Your task is to rewrite the user's prompt to be more descriptive, clear, and optimized for an AI coding assistant. Maintain the core request and technology context, but improve clarity and detail. Respond ONLY with the optimized prompt, with no intro, no outro, and no markdown formatting.";
            const config = vscode.workspace.getConfiguration("claw");
            const defaultModel = config.get("defaultModel") || "deepseek/deepseek-chat";
            const response = await chatCompletion({
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: data.text }
              ],
              model: defaultModel
            });
            const optimizedText = response.content || response.choices?.[0]?.message?.content || "";
            this.postMessage({ type: "promptOptimized", text: optimizedText });
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to optimize prompt: ${e.message}`);
            this.postMessage({ type: "promptOptimized", text: data.text });
          }
          break;
        case "loadSession":
          try {
            const session = await loadSessionIntoMemory(data.sessionId);
            this.sessionId = data.sessionId;
            this.postMessage({ type: "sessionLoaded", sessionId: data.sessionId, messages: session.messages });
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to load session: ${e.message}`);
          }
          break;
        case "deleteSession":
          try {
            await deleteStoredSession(data.sessionId);
            if (this.sessionId === data.sessionId) {
              this.sessionId = `session_${Date.now()}`;
              this.postMessage({ type: "chatCleared" });
            }
            const list = await listStoredSessions();
            this.postMessage({ type: "sessionList", sessions: list });
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to delete session: ${e.message}`);
          }
          break;
        case "editAndResend":
          try {
            const session = getSession(this.sessionId);
            let bubbleCount = 0;
            let targetMsgIndex = -1;
            for (let i = 0; i < session.messages.length; i++) {
              const msg = session.messages[i];
              if (msg.role === "user" || msg.role === "assistant") {
                if (bubbleCount === data.index) {
                  targetMsgIndex = i;
                  break;
                }
                bubbleCount++;
              }
            }
            if (targetMsgIndex !== -1) {
              const originalMsg = session.messages[targetMsgIndex];
              const attachments = originalMsg.attachments || [];
              session.messages = session.messages.slice(0, targetMsgIndex);
               const { saveSession } = require('../runtime/session_store');
               await saveSession(this.sessionId, session.messages);
               await this.handleMessage(data.text, this.currentPreset, attachments, data.model);
            }
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to edit and resend: ${e.message}`);
          }
          break;
        case "restoreToIndex":
          try {
            const ok = await vscode.window.showWarningMessage(
              "Are you sure you want to restore to this point? All subsequent messages will be deleted.",
              { modal: true },
              "Yes"
            );
            if (ok !== "Yes") break;
            const session = getSession(this.sessionId);
            const bubbleIndex = data.index;
            const { ChangeStore: ChangeStore2 } = require('../runtime/change_store');
            const componentStore = require('../runtime/component_store');
            const fs = require("fs");
            const path2 = require("path");
            const workspaceFolder2 = vscode.workspace.workspaceFolders?.[0];
            const workspaceRoot = workspaceFolder2 ? workspaceFolder2.uri.fsPath : process.cwd();
            const changesToRevert = ChangeStore2.getChangesAfterBubble(bubbleIndex);
            let revertedCount = 0;
            let revertErrors = [];
            for (const change of changesToRevert) {
              try {
                if (!change.filepath) continue;
                const absolutePath = path2.isAbsolute(change.filepath) ? change.filepath : path2.resolve(workspaceRoot, change.filepath);
                if (change.action === "created") {
                  if (fs.existsSync(absolutePath)) {
                    fs.unlinkSync(absolutePath);
                  }
                } else if (change.action === "deleted") {
                  if (change.originalContent != null) {
                    fs.mkdirSync(path2.dirname(absolutePath), { recursive: true });
                    fs.writeFileSync(absolutePath, change.originalContent, "utf8");
                  }
                } else {
                  if (change.originalContent != null) {
                    fs.mkdirSync(path2.dirname(absolutePath), { recursive: true });
                    fs.writeFileSync(absolutePath, change.originalContent, "utf8");
                  }
                }
                revertedCount++;
              } catch (revErr) {
                revertErrors.push(`${change.filepath}: ${revErr.message}`);
              }
            }
            ChangeStore2.clearBubblesFrom(bubbleIndex);
            let bubbleCount = 0;
            let targetMsgIndex = -1;
            for (let i = 0; i < session.messages.length; i++) {
              const msg = session.messages[i];
              if (msg.role === "user" || msg.role === "assistant") {
                if (bubbleCount === bubbleIndex) {
                  targetMsgIndex = i;
                  break;
                }
                bubbleCount++;
              }
            }
            if (targetMsgIndex !== -1) {
              session.messages = session.messages.slice(0, targetMsgIndex);
               const { saveSession } = require('../runtime/session_store');
               await saveSession(this.sessionId, session.messages);
             }
             this.postMessage({
              type: "restoreConfirmed",
              index: bubbleIndex,
              textToRestore: data.textToRestore
            });
            if (revertedCount > 0) {
              vscode.window.showInformationMessage(
                `Rudra: Restored chat + reverted ${revertedCount} file change${revertedCount > 1 ? "s" : ""}.`
              );
            }
            if (revertErrors.length > 0) {
              vscode.window.showWarningMessage(`Rudra: Could not revert: ${revertErrors.join(", ")}`);
            }
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to restore: ${e.message}`);
          }
          break;
        case "clearAllSessions":
          try {
            const ok = await vscode.window.showWarningMessage(
              "Are you sure you want to clear all session history? This cannot be undone.",
              { modal: true },
              "Yes"
            );
            if (ok !== "Yes") break;
            const list = await listStoredSessions();
            for (const s of list) {
              await deleteStoredSession(s.sessionId);
            }
            this.sessionId = `session_${Date.now()}`;
            this.postMessage({ type: "chatCleared" });
            this.postMessage({ type: "sessionList", sessions: [] });
            vscode.window.showInformationMessage("All session history cleared.");
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to clear history: ${e.message}`);
          }
          break;
        case "confirmReviewAll":
          try {
            const answer = await vscode.window.showWarningMessage(
              `Review Changes: Would you like to accept or reject all ${data.changesCount} file changes?`,
              { modal: true },
              "Accept All",
              "Reject All"
            );
            if (answer === "Accept All") {
              this.postMessage({ type: "reviewAllConfirmed", action: "accept" });
            } else if (answer === "Reject All") {
              this.postMessage({ type: "reviewAllConfirmed", action: "reject" });
            }
          } catch (e) {
            vscode.window.showErrorMessage(`Failed to review changes: ${e.message}`);
          }
          break;
        case "openReviewFiles":
          try {
            const fs = require("fs");
            const path2 = require("path");
            const workspaceFolder2 = vscode.workspace.workspaceFolders?.[0];
            const workspaceRoot = workspaceFolder2 ? workspaceFolder2.uri.fsPath : process.cwd();
            for (const filepath of data.filepaths) {
              if (!filepath) continue;
              const absolutePath = path2.isAbsolute(filepath) ? filepath : path2.resolve(workspaceRoot, filepath);
              if (fs.existsSync(absolutePath)) {
                try {
                  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(absolutePath));
                  await vscode.window.showTextDocument(doc, { preview: false });
                } catch (openErr) {
                  console.error("[claw] Failed to open file:", absolutePath, openErr.message);
                }
              }
            }
          } catch (e) {
            console.error("[claw] openReviewFiles failed:", e.message);
          }
          break;
      }
    });
    this._connected = !!require('../backend/client').getApiKey();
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
    const editor = vscode.window.activeTextEditor;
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
      const editor = vscode.window.activeTextEditor;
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
    const files = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: {
        "Supported Files": ["jpg", "jpeg", "png", "bmp", "webp", "gif", "pdf", "txt", "md", "js", "ts", "py", "rs", "go", "json"]
      }
    });
    if (!files || !files[0]) return;
    const fileUri = files[0];
    const fileName = vscode.workspace.asRelativePath(fileUri);
    const ext = fileName.split(".").pop().toLowerCase();
    const imageExts = ["jpg", "jpeg", "png", "bmp", "webp", "gif"];
    try {
      if (imageExts.includes(ext)) {
        const bytes = await vscode.workspace.fs.readFile(fileUri);
        const base64 = Buffer.from(bytes).toString("base64");
        this.postMessage({
          type: "fileAttached",
          name: fileName,
          path: fileUri.fsPath,
          content: `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${base64}`,
          isImage: true
        });
      } else {
        const bytes = await vscode.workspace.fs.readFile(fileUri);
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
      vscode.window.showErrorMessage(`Failed to read file: ${err.message}`);
    }
  }
  async sendFileTree() {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      this.postMessage({ type: "fileTree", files: [] });
      return;
    }
    try {
      const uris = await vscode.workspace.findFiles("**/*", "{**/node_modules/**,**/.git/**,**/dist/**,**/build/**}", 500);
      const files = uris.map((uri) => vscode.workspace.asRelativePath(uri));
      this.postMessage({ type: "fileTree", files });
    } catch (e) {
      this.postMessage({ type: "fileTree", files: [] });
    }
  }
  async sendMessageToChat(text, mode) {
    if (this.view) {
      vscode.commands.executeCommand("workbench.view.extension.claw-sidebar");
      await this.handleMessage(text, mode, []);
    }
  }
  async handleMessage(text, mode, attachments = [], model = null) {
    if (!text && (!attachments || attachments.length === 0)) return;
    console.log("[claw] handleMessage called with attachments:", attachments.length);
    attachments = attachments ? [...attachments] : [];
    if (text && typeof text === "string") {
      const matches = [...text.matchAll(/(?:^|\s)@([a-zA-Z0-9_\-\.\/]+)/g)];
      const mentions = matches.map((m) => m[1]);
      if (mentions.length > 0) {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (workspaceFolder) {
          const fs = require("fs");
          const path2 = require("path");
          for (const relPath of mentions) {
            const fullPath = path2.join(workspaceFolder.uri.fsPath, relPath);
            try {
              if (fs.existsSync(fullPath)) {
                const stat = fs.statSync(fullPath);
                if (stat.isFile()) {
                  const content = fs.readFileSync(fullPath, "utf8");
                  if (!attachments.some((att) => att.name === relPath)) {
                    attachments.push({
                      name: relPath,
                      content,
                      isImage: false,
                      isSketch: false
                    });
                  }
                } else if (stat.isDirectory()) {
                  const listFiles = (dir, results = [], depth = 0) => {
                    if (depth > 3 || results.length > 50) return results;
                    const items = fs.readdirSync(dir);
                    for (const item of items) {
                      if (["node_modules", ".git", "dist", "build"].includes(item)) continue;
                      const fp = path2.join(dir, item);
                      const s = fs.statSync(fp);
                      if (s.isFile()) {
                        results.push(path2.relative(workspaceFolder.uri.fsPath, fp));
                      } else if (s.isDirectory()) {
                        listFiles(fp, results, depth + 1);
                      }
                    }
                    return results;
                  };
                  const dirFiles = listFiles(fullPath);
                  const dirContent = `Files inside directory ${relPath}:
` + dirFiles.map((f) => `- ${f}`).join("\n");
                  if (!attachments.some((att) => att.name === relPath)) {
                    attachments.push({
                      name: relPath + " (Directory Tree)",
                      content: dirContent,
                      isImage: false,
                      isSketch: false
                    });
                  }
                }
              }
            } catch (err) {
              console.error(`[claw] Failed to attach mention context for ${relPath}:`, err.message);
            }
          }
        }
      }
    }
    this._abortController = new AbortController();
    const signal = this._abortController.signal;
    this.postMessage({ type: "userMessage", text, attachments });
    let attachedFilesText = "";
    const attachedImages = [];
    if (attachments && attachments.length > 0) {
      const textParts = [];
      for (const att of attachments) {
        if (att.isImage) {
          attachedImages.push({ content: att.content });
          let featureResult = "";
          let featSuccess = false;
          try {
            const { chatCompletion } = require('../backend/client');
            const featMessages = [
              { role: "system", content: 'You are an EXTREME pixel-perfect UI/UX visual analyst. Your output will be used by a frontend developer to recreate the EXACT UI. You MUST output ALL four sections (Colors, Components, Icons, Typography). PRIORITY 1: exact hex colors for EVERY element. PRIORITY 2: exact component positions, alignment, spacing (px). PRIORITY 3: every icon with type, color, size. NO generic descriptions like "modern".' },
              { role: "user", content: [{ type: "image_url", image_url: { url: att.content } }, { type: "text", text: "CRITICAL: Analyze this UI image. You MUST output ALL four sections below. Each section is MANDATORY:\n\n## COLORS\nEvery color as exact hex: page_bg, card_bg, primary_text, secondary_text, accent, button_bg, button_text, input_border, icon_color, divider, shadow, hover, etc.\n\n## COMPONENTS\nList EVERY component top-to-bottom, left-to-right. For each: name, position (top/left/right/bottom), dimensions, what is above/below it, alignment, spacing.\n\n## ICONS\nEvery icon with: type (SVG path shape/font icon name/emoji), color hex, size px, location in UI.\n\n## TYPOGRAPHY\nEvery text style: text content, font, size(px), weight, color, alignment.\n\nOutput as plain lists. ONLY concrete values. NO generic descriptions." }] }
            ];
            const featResponse = await chatCompletion({ messages: featMessages, model: "google/gemini-2.5-flash-lite" });
            featureResult = featResponse.content || featResponse.choices?.[0]?.message?.content || "";
            featSuccess = !!featureResult;
            console.log(`[claw] Auto feature extraction for "${att.name}": ${featureResult.slice(0, 100)}...`);
          } catch (e) {
            console.error("[claw] Auto feature extraction failed:", e.message);
            featureResult = "";
          }
          if (featSuccess) {
            textParts.push(`[Image Attached: "${att.name}"]

### Auto Feature Extraction Report:
${featureResult}

---
CRITICAL INSTRUCTIONS: START your response with ALL THREE sections below. EACH IS MANDATORY:

Colors extracted: bg=#..., text=#..., accent=#..., card=#..., border=#..., shadow=rgba(...)
Components detected: header(at top, full width), sidebar(left, 280px), cards(3-column grid, 24px gap), button(blue, rounded, 14px padding), ...
Icons: search(magnifying glass, #777, 20px), settings(gear, #333, 18px), plus(circle +, #28A745, 24px)

The original image is also attached. Use the report data as your PRIMARY source.`);
          } else {
            textParts.push(`[Image Attached: "${att.name}"]

### SYSTEM INSTRUCTION: Feature extraction pre-processing failed, but the image IS attached below as multimodal input. You MUST analyze the image yourself and START your response with ALL THREE sections:

Colors extracted: bg=#..., text=#..., accent=#..., ...
Components detected: header(top), sidebar(left), cards(grid), ...
Icons: search(magnifying glass, #777), settings(gear, #333), ...

ALL THREE SECTIONS ARE MANDATORY. DO NOT SKIP ANY.`);
          }
        } else if (att.isSketch) {
          if (att.sketchImage) {
            attachedImages.push({ content: att.sketchImage });
          }
          try {
            const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
            if (workspaceFolder) {
              const fileUri = vscode.Uri.joinPath(workspaceFolder.uri, att.name);
              let cleanContent = att.content;
              try {
                const sketchData = JSON.parse(att.content);
                if (sketchData.items && Array.isArray(sketchData.items)) {
                  makeAssetPathsAbsolute(sketchData.items, workspaceFolder);
                  cleanContent = JSON.stringify(sketchData, null, 2);
                }
              } catch (parseErr) {
                console.error("[claw] Failed to clean sketch items:", parseErr.message);
              }
              await vscode.workspace.fs.writeFile(fileUri, Buffer.from(cleanContent, "utf8"));
            }
          } catch (e) {
            console.error("[claw] Failed to auto-save sketch file:", e.message);
          }
          let sketchDesc = "";
          try {
            const sketchData = JSON.parse(att.content);
            if (sketchData.items && Array.isArray(sketchData.items)) {
              const cw = att.canvasWidth || sketchData.canvasWidth || 1440;
              const ch = att.canvasHeight || sketchData.canvasHeight || 900;
              const pct = (val, total) => Math.max(0, Math.min(100, Math.round(val / total * 100)));
              const parseItems = (items) => {
                return items.map((item, i) => {
                  let effectDesc = "";
                  const activeEffects = item.effects || (item.effect && item.effect !== "none" ? [item.effect] : []);
                  if (activeEffects.length > 0) {
                    const descriptions = activeEffects.map((eff) => {
                      if (eff === "glassmorphism") {
                        const gColor = item.glassColor || "#ffffff";
                        const gOpacity = item.glassOpacity !== void 0 ? item.glassOpacity : 0.12;
                        return `glassmorphism (color: ${gColor}, opacity: ${gOpacity})`;
                      } else if (eff === "shadow") {
                        const sColor = item.shadowColor || "#000000";
                        const sBlur = item.shadowBlur !== void 0 ? item.shadowBlur : 10;
                        const sDir = item.shadowDir || "all";
                        return `shadow (direction: ${sDir}, blur: ${sBlur}px, color: ${sColor})`;
                      } else {
                        return eff;
                      }
                    });
                    effectDesc = `, effects: [${descriptions.join(", ")}]`;
                  }
                  let roundDesc = "";
                  if (item.borderRadius && item.borderRadius > 0) {
                    roundDesc = `, corner-roundness: ${item.borderRadius}px`;
                  }
                  let fillDesc = "";
                  if (item.fillType === "solid") {
                    fillDesc = `, fill: solid ${item.fillColor}`;
                  } else if (item.fillType === "gradient") {
                    fillDesc = `, fill: linear-gradient from ${item.fillColor} to ${item.fillColor2}`;
                  } else if (item.fillType === "image") {
                    fillDesc = `, fill: image "${item.assetPath || "inserted image"}"`;
                  } else if (item.fillType === "video") {
                    fillDesc = `, fill: video "${item.assetPath || "inserted video"}"`;
                  }
                  let rotationDesc = "";
                  if (item.rotation && item.rotation !== 0) {
                    rotationDesc = `, rotation: ${item.rotation}\xB0`;
                  }
                  let backgroundNote = "";
                  if (item.isBackground) {
                    backgroundNote = ` [BACKGROUND - treat as background element (use position:absolute with z-index:0 behind other elements)]`;
                  } else if (item.fillType === "image") {
                    backgroundNote = ` [BACKGROUND - use CSS background-image: url(...), NOT <img> tag]`;
                  } else if (item.fillType === "video") {
                    backgroundNote = ` [BACKGROUND - use <video> with position:absolute, z-index:0, object-fit:cover behind content]`;
                  }
                  let commentDesc = "";
                  if (item.comment) {
                    commentDesc = `, instruction: "${item.comment}"`;
                  }
                  if (item.kind === "pen") {
                    const bounds = item.points.reduce((acc, p) => {
                      acc.minX = Math.min(acc.minX, p.x);
                      acc.minY = Math.min(acc.minY, p.y);
                      acc.maxX = Math.max(acc.maxX, p.x);
                      acc.maxY = Math.max(acc.maxY, p.y);
                      return acc;
                    }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
                    return `  [${i}] Freehand stroke: ${item.points.length} points, bounds (left:${pct(bounds.minX, cw)}%, top:${pct(bounds.minY, ch)}%) to (right:${pct(bounds.maxX, cw)}%, bottom:${pct(bounds.maxY, ch)}%), color: ${item.color}, thickness: ${item.size}px${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "rect") {
                    const typeLabel = item.isBackground ? "Background Rectangle/Container" : "Rectangle";
                    return `  [${i}] ${typeLabel}: position (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%), color: ${item.color}, thickness: ${item.size}px${roundDesc}${fillDesc}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "circle") {
                    return `  [${i}] Circle/Ellipse: position (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%), color: ${item.color}, thickness: ${item.size}px${fillDesc}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "triangle") {
                    return `  [${i}] Triangle: position (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%), color: ${item.color}, thickness: ${item.size}px${roundDesc}${fillDesc}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "capsule") {
                    return `  [${i}] Capsule (Pill Shape): position (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%), color: ${item.color}, thickness: ${item.size}px${fillDesc}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "line") {
                    return `  [${i}] Straight Line: from (left:${pct(item.x1, cw)}%, top:${pct(item.y1, ch)}%) to (left:${pct(item.x2, cw)}%, top:${pct(item.y2, ch)}%), color: ${item.color}, thickness: ${item.size}px${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "arrow") {
                    return `  [${i}] Arrow: from (left:${pct(item.x1, cw)}%, top:${pct(item.y1, ch)}%) to (left:${pct(item.x2, cw)}%, top:${pct(item.y2, ch)}%), color: ${item.color}, thickness: ${item.size}px${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "text") {
                    const weightDesc = item.fontWeight && item.fontWeight !== "normal" ? `, font weight: ${item.fontWeight}` : "";
                    const styleDesc = item.fontStyle && item.fontStyle !== "normal" ? `, font style: ${item.fontStyle}` : "";
                    const underlineDesc = item.underline ? `, underlined: true` : "";
                    const textH = Math.max(item.size || 16, 1);
                    const textTop = item.y - textH;
                    return `  [${i}] Text annotation: "${item.text}" at (left:${pct(item.x, cw)}%, top:${pct(textTop, ch)}%, height:${pct(textH, ch)}%), color: ${item.color}, font size: ${item.size}px, font family: ${item.fontFamily || "default"}${weightDesc}${styleDesc}${underlineDesc}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "image") {
                    const typeLabel = item.isBackground ? "Background Image" : "Inserted Image";
                    const pathDesc = item.assetPath ? `, asset path: "${item.assetPath}"` : "";
                    const maskDesc = item.mask && item.mask !== "none" ? `, mask/fit-in-shape: "${item.mask}"` : "";
                    return `  [${i}] ${typeLabel}: position (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%)${pathDesc}${maskDesc}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "icon") {
                    const pathDataNote = item.svgPath ? `, exact SVG path: "${item.svgPath}"` : "";
                    return `  [${i}] Icon: "${item.name}" at (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%), color: ${item.color}, stroke width: ${item.size}px${pathDataNote}${rotationDesc}${commentDesc}${effectDesc}${backgroundNote}`;
                  }
                  if (item.kind === "group") {
                    const children = parseItems(item.items || []).map((line) => "    " + line);
                    return `  [${i}] Group: position (left:${pct(item.x, cw)}%, top:${pct(item.y, ch)}%), size (width:${pct(item.w, cw)}%, height:${pct(item.h, ch)}%) containing:
${children.join("\n")}`;
                  }
                  return `  [${i}] Unknown: ${JSON.stringify(item)}`;
                });
              };
              const itemDescs = parseItems(sketchData.items);
              const stripBase64FromItems = (items) => {
                return items.map((item) => {
                  const copy = { ...item };
                  if (copy.content && typeof copy.content === "string" && copy.content.startsWith("data:")) {
                    copy.content = `(base64 data, length: ${copy.content.length})`;
                  }
                  if (copy.fillVideo && typeof copy.fillVideo === "string" && copy.fillVideo.startsWith("data:")) {
                    copy.fillVideo = `(base64 data, length: ${copy.fillVideo.length})`;
                  }
                  if (copy.fillImage && typeof copy.fillImage === "string" && copy.fillImage.startsWith("data:")) {
                    copy.fillImage = `(base64 data, length: ${copy.fillImage.length})`;
                  }
                  if (copy.items) {
                    copy.items = stripBase64FromItems(copy.items);
                  }
                  return copy;
                });
              };
              const cleanItems = stripBase64FromItems(sketchData.items);
              sketchDesc = `[User Sketch: "${att.name}"]
The user drew a sketch with ${sketchData.items.length} elements on a ${cw}x${ch} canvas (aspect-ratio: ${cw}/${ch}):

${itemDescs.join("\n")}

\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
MONDATORY IMPLEMENTATION INSTRUCTIONS:
\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
1. CANVAS WRAPPER: Create a single parent div with position:relative; width:100%; aspect-ratio:${cw}/${ch}; overflow:hidden
2. EACH ITEM = ONE ELEMENT: Implement ALL ${sketchData.items.length} items above as separate HTML elements with position:absolute
3. EXACT COORDINATES: left=(item.x/${cw}*100)%, top=(item.y/${ch}*100)%, width=(item.w/${cw}*100)%, height=(item.h/${ch}*100)%. NOTE: For "text" items, the top and height in the item description above are already baseline-adjusted \u2014 use those values directly for CSS top and height
4. EXACT STYLES: Use the EXACT colors, fonts, sizes, effects listed above \u2014 DO NOT approximate or substitute
5. ASSETS: Any item with an assetPath \u2192 use /rudra-assets/[filename] ONLY \u2014 NEVER use placeholder URLs
6. VERIFICATION: The canvas screenshot is attached as an image \u2014 visually compare your HTML output against it
7. DO NOT HALLUCINATE: Do not add extra elements, change colors/fonts, or deviate from the JSON data

Exact pixel-level JSON (excluding base64) for reference:
\`\`\`json
${JSON.stringify(cleanItems, null, 2)}
\`\`\``;
            } else {
              sketchDesc = `[User Sketch: "${att.name}"]
Sketch data (raw JSON):
\`\`\`json
${att.content}
\`\`\``;
            }
          } catch (e) {
            sketchDesc = `[User Sketch: "${att.name}"]
Raw data:
\`\`\`json
${att.content}
\`\`\``;
          }
          let sketchItemCount = 0;
          try {
            sketchItemCount = JSON.parse(att.content).items?.length || 0;
          } catch (_) {
          }
          let finalText = "";
          if (att.extraText) {
            finalText = att.extraText + "\n\n";
          }
          finalText += sketchDesc + "\n\nCRITICAL BACKGROUND RULE: Any element tagged [BACKGROUND...] above is a BACKGROUND image/video. Place it as CSS background-image (background-size: cover) or as a positioned <video> behind content. Do NOT use <img> tags for elements marked BACKGROUND." + (sketchItemCount > 0 ? "\n\nANTI-HALLUCINATION REMINDER: You MUST implement ALL " + sketchItemCount + " canvas items listed above. Apply all 7 canvas rules strictly." : "");
          textParts.push(finalText);
          if (!mode || mode === "none" || mode === "") {
            mode = "frontend";
          }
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
    const preset = fromString(mode);
    const subagentType = mode === "browser" ? "browser" : mode === "frontend" ? "frontend" : null;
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
      const result = await runAgent({
        sessionId: this.sessionId,
        userMessage: text,
        preset,
        subagentType,
        model,
        attachedFilesText,
        attachedImages,
        onToken,
        onToolCall,
        onToolResult: onToolResult2,
        signal
      });
      console.log("[claw] handleMessage: done, response=", (result.response || "").slice(0, 50));
      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      if (workspaceFolder) {
        try {
          await autoCopyRudraAssets(workspaceFolder);
        } catch (e) {
          console.error("[claw] Auto-copy failed: ", e.message);
        }
      }
      this.postMessage({ type: "done", response: result.response, preset: result.preset });
    } catch (err) {
      let activeErr = err;
      console.log("[claw] handleMessage: error:", activeErr.message, activeErr.stack);
      if (activeErr.message && (activeErr.message.includes("image input") || activeErr.message.includes("support image") || activeErr.message.includes("multimodal")) && attachedImages.length > 0) {
        try {
          console.log("[claw] handleMessage: retrying without image payload (using OCR fallback)");
          const result = await runAgent({
            sessionId: this.sessionId,
            userMessage: text,
            preset,
            subagentType,
            model,
            attachedFilesText,
            attachedImages: [],
            onToken,
            onToolCall,
            onToolResult: onToolResult2,
            signal
          });
          console.log("[claw] handleMessage (retry): done, response=", (result.response || "").slice(0, 50));
          const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
          if (workspaceFolder) {
            try {
              await autoCopyRudraAssets(workspaceFolder);
            } catch (e) {
              console.error("[claw] Auto-copy failed: ", e.message);
            }
          }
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
  async openSketchCanvas(initialItems) {
    if (this.sketchPanel) {
      this.sketchPanel.reveal(vscode.ViewColumn.Active);
      return;
    }
    const localRoots = [this.context.extensionUri];
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (workspaceFolder) {
      localRoots.push(workspaceFolder.uri);
    }
    this.sketchPanel = vscode.window.createWebviewPanel(
      "claw.sketchCanvas",
      "Rudra Sketch Canvas",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: localRoots
      }
    );
    let webviewInitialItems = JSON.parse(JSON.stringify(initialItems || []));
    if (webviewInitialItems.length === 0) {
      try {
        const componentStore = require('../runtime/component_store');
        const autosave = await componentStore.loadComponent("autosave_component");
        if (autosave && autosave.items && autosave.items.length > 0) {
          webviewInitialItems = autosave.items;
        }
      } catch (e) {
        console.error("[claw] Failed to load autosave component:", e.message);
      }
    }
    if (workspaceFolder) {
      await recreateLocalFilesFromBase64(webviewInitialItems, workspaceFolder);
      makeAssetPathsAbsolute(webviewInitialItems, workspaceFolder);
    }
    convertAbsolutePathsToWebviewUris(webviewInitialItems, this.sketchPanel.webview);
    this.sketchPanel.webview.html = this.getSketchHtml(webviewInitialItems);
    this.sketchPanel.webview.onDidReceiveMessage(async (data) => {
      if (data.type === "sendSketch") {
        this.postMessage({
          type: "sketchAttached",
          items: data.items,
          image: data.image,
          canvasWidth: data.canvasWidth,
          canvasHeight: data.canvasHeight
        });
        vscode.window.showInformationMessage("Rudra: Sketch attached to chat!");
      }
      if (data.type === "saveAsset") {
        try {
          const workspaceFolder2 = vscode.workspace.workspaceFolders?.[0];
          if (workspaceFolder2) {
            const assetsUri = vscode.Uri.joinPath(workspaceFolder2.uri, "rudra-assets");
            await vscode.workspace.fs.createDirectory(assetsUri);
            const base64Data = data.data.split(",")[1];
            const buffer = Buffer.from(base64Data, "base64");
            const fileUri = vscode.Uri.joinPath(assetsUri, data.name);
            await vscode.workspace.fs.writeFile(fileUri, buffer);
            vscode.window.showInformationMessage(`Rudra: Saved asset to rudra-assets/${data.name}`);
            try {
              const publicUri = vscode.Uri.joinPath(workspaceFolder2.uri, "public");
              const staticUri = vscode.Uri.joinPath(workspaceFolder2.uri, "static");
              const publicExists = await vscode.workspace.fs.stat(publicUri).then(() => true, () => false);
              const staticExists = await vscode.workspace.fs.stat(staticUri).then(() => true, () => false);
              if (publicExists) {
                const publicAssetsUri = vscode.Uri.joinPath(publicUri, "rudra-assets");
                await vscode.workspace.fs.createDirectory(publicAssetsUri);
                await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(publicAssetsUri, data.name), buffer);
              }
              if (staticExists) {
                const staticAssetsUri = vscode.Uri.joinPath(staticUri, "rudra-assets");
                await vscode.workspace.fs.createDirectory(staticAssetsUri);
                await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(staticAssetsUri, data.name), buffer);
              }
            } catch (err) {
              console.error("[claw] Failed to copy asset to static folders:", err.message);
            }
          }
        } catch (e) {
          vscode.window.showErrorMessage(`Rudra: Failed to save asset: ${e.message}`);
        }
      }
      if (data.type === "getComponents") {
        try {
          const componentStore = require('../runtime/component_store');
          const components = await componentStore.listComponents({
            search: data.search,
            sortBy: data.sortBy
          });
          const workspaceFolder2 = vscode.workspace.workspaceFolders?.[0];
          for (const comp of components) {
            if (workspaceFolder2) {
              await recreateLocalFilesFromBase64(comp.items, workspaceFolder2);
              makeAssetPathsAbsolute(comp.items, workspaceFolder2);
            }
            convertAbsolutePathsToWebviewUris(comp.items, this.sketchPanel.webview);
          }
          this.sketchPanel.webview.postMessage({
            type: "loadComponents",
            components
          });
        } catch (e) {
        }
      }
      if (data.type === "saveComponent") {
        try {
          const componentStore = require('../runtime/component_store');
          const workspaceFolder2 = vscode.workspace.workspaceFolders?.[0];
          if (workspaceFolder2) {
            const assetsUri = vscode.Uri.joinPath(workspaceFolder2.uri, "rudra-assets");
            await vscode.workspace.fs.createDirectory(assetsUri);
            const extractAndSaveBase64Images = async (items, compName, depth) => {
              depth = depth || 0;
              for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.fillImage && typeof item.fillImage === "string" && item.fillImage.startsWith("data:")) {
                  try {
                    const match = item.fillImage.match(/^data:image\/([a-z+]+);base64,(.+)$/i);
                    if (match) {
                      let ext = match[1] === "jpeg" ? "jpg" : match[1];
                      if (ext.includes("+")) ext = ext.split("+")[0];
                      const safeName = (compName || "comp").replace(/[^a-zA-Z0-9_-]/g, "_");
                      const fileName = safeName + "_fill_" + depth + "_" + i + "." + ext;
                      const imgUri = vscode.Uri.joinPath(assetsUri, fileName);
                      await vscode.workspace.fs.writeFile(imgUri, Buffer.from(match[2], "base64"));
                      item.fillImageBase64 = item.fillImage;
                      if (!item.assetPath) item.assetPath = imgUri.fsPath;
                      item.fillImage = imgUri.fsPath;
                      console.log("[claw] Component image extracted to rudra-assets/" + fileName);
                    }
                  } catch (imgErr) {
                    console.error("[claw] Failed to save fillImage:", imgErr.message);
                  }
                }
                if (item.content && typeof item.content === "string" && item.content.startsWith("data:")) {
                  try {
                    const match = item.content.match(/^data:image\/([a-z+]+);base64,(.+)$/i);
                    if (match) {
                      let ext = match[1] === "jpeg" ? "jpg" : match[1];
                      if (ext.includes("+")) ext = ext.split("+")[0];
                      const safeName = (compName || "comp").replace(/[^a-zA-Z0-9_-]/g, "_");
                      const fileName = safeName + "_img_" + depth + "_" + i + "." + ext;
                      const imgUri = vscode.Uri.joinPath(assetsUri, fileName);
                      await vscode.workspace.fs.writeFile(imgUri, Buffer.from(match[2], "base64"));
                      item.contentBase64 = item.content;
                      if (!item.assetPath) item.assetPath = imgUri.fsPath;
                      item.content = imgUri.fsPath;
                      console.log("[claw] Component image extracted to rudra-assets/" + fileName);
                    }
                  } catch (imgErr) {
                    console.error("[claw] Failed to save content image:", imgErr.message);
                  }
                }
                if (item.kind === "group" && item.items && Array.isArray(item.items)) {
                  await extractAndSaveBase64Images(item.items, compName, depth + 1);
                }
              }
            };
            await extractAndSaveBase64Images(data.items, data.name);
            makeAssetPathsAbsolute(data.items, workspaceFolder2);
            await attachBase64Representations(data.items);
            makeAssetPathsRelative(data.items, workspaceFolder2);
            const component = {
              id: data.isAutosave ? "autosave_component" : "comp_" + Date.now(),
              name: data.name,
              items: data.items,
              isAutosave: !!data.isAutosave
            };
            await componentStore.saveComponent(component);
            if (!data.isAutosave) {
              vscode.window.showInformationMessage('Rudra: Saved component "' + data.name + '" (synced to cloud)');
            }
            const allComponents = await componentStore.listComponents({});
            const webviewComponents = JSON.parse(JSON.stringify(allComponents));
            for (const comp of webviewComponents) {
              await recreateLocalFilesFromBase64(comp.items, workspaceFolder2);
              makeAssetPathsAbsolute(comp.items, workspaceFolder2);
              convertAbsolutePathsToWebviewUris(comp.items, this.sketchPanel.webview);
            }
            this.sketchPanel.webview.postMessage({
              type: "loadComponents",
              components: webviewComponents
            });
          }
        } catch (e) {
          if (!data.isAutosave) {
            vscode.window.showErrorMessage("Rudra: Failed to save component: " + e.message);
          } else {
            console.error("Rudra: Failed to auto-save component:", e.message);
          }
        }
      }
      if (data.type === "deleteComponent") {
        try {
          const componentStore = require('../runtime/component_store');
          await componentStore.deleteComponent(data.id);
          const components = await componentStore.listComponents({});
          const webviewComponents = JSON.parse(JSON.stringify(components));
          const workspaceFolder2 = vscode.workspace.workspaceFolders?.[0];
          for (const comp of webviewComponents) {
            if (workspaceFolder2) {
              await recreateLocalFilesFromBase64(comp.items, workspaceFolder2);
              makeAssetPathsAbsolute(comp.items, workspaceFolder2);
            }
            convertAbsolutePathsToWebviewUris(comp.items, this.sketchPanel.webview);
          }
          this.sketchPanel.webview.postMessage({
            type: "loadComponents",
            components: webviewComponents
          });
        } catch (e) {
        }
      }
      if (data.type === "visionLoadUrl") {
        try {
          const vision = require('../tools/vision');
          const result = await vision.navigateToUrl(data.url);
          this.sketchPanel.webview.postMessage({ type: "visionUrlLoaded", title: result.title, url: result.url });
        } catch (e) {
          this.sketchPanel.webview.postMessage({ type: "visionError", error: e.message });
        }
      }
      if (data.type === "visionStartCapture") {
        try {
          const vision = require('../tools/vision');
          await vision.startCapture((elementData) => {
            this.sketchPanel.webview.postMessage({ type: "visionElementCaptured", element: elementData });
          });
          this.sketchPanel.webview.postMessage({ type: "visionCaptureStarted" });
        } catch (e) {
          this.sketchPanel.webview.postMessage({ type: "visionError", error: e.message });
        }
      }
      if (data.type === "visionStopCapture") {
        try {
          const vision = require('../tools/vision');
          await vision.stopCapture();
          this.sketchPanel.webview.postMessage({ type: "visionCaptureStopped" });
        } catch (e) {
          this.sketchPanel.webview.postMessage({ type: "visionError", error: e.message });
        }
      }
      if (data.type === "visionCaptureToCanvas") {
        try {
          const vision = require('../tools/vision');
          const wsFolder = vscode.workspace.workspaceFolders?.[0];
          const results = [];
          const vidFileMap = {};
          const targetCanvasW = data.canvasWidth || 1440;
          const targetCanvasH = data.canvasHeight || 900;
          for (const el of data.elements) {
            const canvasW = targetCanvasW;
            const canvasH = targetCanvasH;
            if (el.images && el.images.length > 0) {
              for (let i = 0; i < el.images.length; i++) {
                const img = el.images[i];
                const vkey = img.vid || (img.src ? img.src.substring(0, 80) : null);
                if (vkey && vidFileMap[vkey]) {
                  img.filename = vidFileMap[vkey];
                  continue;
                }
                const isIcon = img.type === "svg" || img.type === "icon-font" || img.type === "pseudo-icon";
                const isRegularImg = img.type === "img" || img.type === "background-image" || !img.type && img.src;
                if (!isIcon && !isRegularImg) continue;
                try {
                  if (wsFolder) {
                    const assetsUri = vscode.Uri.joinPath(wsFolder.uri, "rudra-assets");
                    await vscode.workspace.fs.createDirectory(assetsUri);
                    let buffer;
                    let filename;
                    if (isIcon && img.vid) {
                      let screenshotDataUrl = null;
                      if (img.screenshotDataUrl) {
                        screenshotDataUrl = img.screenshotDataUrl;
                      } else if (img.selector) {
                        screenshotDataUrl = await vision.captureElementScreenshot(img.selector);
                      }
                      if (!screenshotDataUrl && img.vid) {
                        screenshotDataUrl = await vision.captureVidScreenshot(img.vid);
                      }
                      if (!screenshotDataUrl && img.rect) {
                        screenshotDataUrl = await vision.captureRectScreenshot(img.rect);
                      }
                      if (screenshotDataUrl) {
                        const match = screenshotDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
                        if (match) {
                          filename = "vision_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + ".png";
                          buffer = Buffer.from(match[2], "base64");
                        }
                      }
                      if (!buffer && img.src && img.src.startsWith("data:image/svg")) {
                        filename = "vision_svg_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + ".svg";
                        const svgMatch = img.src.match(/^data:image\/svg\+xml;base64,(.+)$/);
                        if (svgMatch) buffer = Buffer.from(svgMatch[1], "base64");
                        else {
                          const rawMatch = img.src.match(/^data:image\/svg\+xml,(.+)$/);
                          if (rawMatch) buffer = Buffer.from(decodeURIComponent(rawMatch[1]));
                        }
                      }
                    } else if (img.src && img.src.startsWith("data:image/svg")) {
                      filename = "vision_svg_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + ".svg";
                      const svgMatch = img.src.match(/^data:image\/svg\+xml;base64,(.+)$/);
                      if (svgMatch) buffer = Buffer.from(svgMatch[1], "base64");
                      else {
                        const rawMatch = img.src.match(/^data:image\/svg\+xml,(.+)$/);
                        if (rawMatch) buffer = Buffer.from(decodeURIComponent(rawMatch[1]));
                      }
                    } else if (img.src && img.src.startsWith("data:")) {
                      const match = img.src.match(/^data:image\/(\w+);base64,(.+)$/);
                      if (match) {
                        const ext = match[1] === "jpeg" ? "jpg" : match[1];
                        filename = "vision_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + "." + ext;
                        buffer = Buffer.from(match[2], "base64");
                      }
                    } else if (img.src) {
                      if (img.vid && isRegularImg) {
                        let screenshotDataUrl = null;
                        if (img.selector) {
                          screenshotDataUrl = await vision.captureElementScreenshot(img.selector);
                        }
                        if (!screenshotDataUrl && img.vid) {
                          screenshotDataUrl = await vision.captureVidScreenshot(img.vid);
                        }
                        if (screenshotDataUrl) {
                          const match = screenshotDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
                          if (match) {
                            filename = "vision_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + ".png";
                            buffer = Buffer.from(match[2], "base64");
                          }
                        }
                      }
                      if (!buffer) {
                        try {
                          const downloaded = await vision.downloadImageToAssets(img.src, assetsUri.fsPath);
                          filename = downloaded.filename;
                          buffer = downloaded.buffer;
                        } catch (_) {
                        }
                      }
                    }
                    if (buffer && filename) {
                      const fileUri = vscode.Uri.joinPath(assetsUri, filename);
                      await vscode.workspace.fs.writeFile(fileUri, buffer);
                      img.filename = filename;
                      if (vkey) vidFileMap[vkey] = filename;
                      try {
                        const publicUri = vscode.Uri.joinPath(wsFolder.uri, "public", "rudra-assets");
                        await vscode.workspace.fs.createDirectory(publicUri);
                        await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(publicUri, filename), buffer);
                      } catch (_) {
                      }
                    }
                  }
                } catch (e) {
                  console.error("[vision-canvas] Failed to save image:", e.message);
                }
              }
            }
            const items = vision.elementToSketchItems(el, canvasW, canvasH);
            let imgItemIdx = 0;
            for (const item of items) {
              if (item.kind === "image" && el.images && el.images.length > 0) {
                const matchingImg = el.images[imgItemIdx];
                if (matchingImg) {
                  const vkey = matchingImg.vid || (matchingImg.src ? matchingImg.src.substring(0, 80) : null);
                  if (vkey && vidFileMap[vkey]) {
                    item.assetPath = "rudra-assets/" + vidFileMap[vkey];
                  }
                }
                imgItemIdx++;
              }
            }
            results.push(...items);
            const webEls = items.filter((it) => it.kind === "webElement");
            for (const webEl of webEls) {
              if (webEl.htmlSnapshot && el.images && el.images.length > 0) {
                let snap = webEl.htmlSnapshot;
                for (const img of el.images) {
                  if (img.src && img.filename) {
                    snap = snap.split(img.src.substring(0, 80)).join("/rudra-assets/" + img.filename);
                  }
                }
                webEl.htmlSnapshot = snap;
              }
            }
          }
          if (results.length > 0) {
            const minX = Math.min(...results.map((it) => it.x));
            const minY = Math.min(...results.map((it) => it.y));
            const margin = 80;
            const shiftX = margin - minX;
            const shiftY = margin - minY;
            if (Math.abs(shiftX) > 10 || Math.abs(shiftY) > 10) {
              for (const item of results) {
                item.x += shiftX;
                item.y += shiftY;
              }
            }
          }
          for (const item of results) {
            if (item.kind === "image" && (!item.content || item.content === "") && item.assetPath) {
              if (wsFolder) {
                item.content = vscode.Uri.joinPath(wsFolder.uri, item.assetPath).fsPath;
              } else {
                item.content = item.assetPath;
              }
            }
          }
          if (wsFolder) {
            convertAbsolutePathsToWebviewUris(results, this.sketchPanel.webview);
          }
          this.sketchPanel.webview.postMessage({ type: "visionItemsAdded", items: results });
          vscode.window.showInformationMessage("Rudra: " + results.length + " elements added to canvas from vision scan!");
        } catch (e) {
          this.sketchPanel.webview.postMessage({ type: "visionError", error: e.message });
        }
      }
    });
    this.sketchPanel.onDidDispose(() => {
      this.sketchPanel = void 0;
    });
  }
  async openVisionPanel() {
    if (this.visionPanel) {
      this.visionPanel.reveal(vscode.ViewColumn.Active);
      return;
    }
    const localRoots = [this.context.extensionUri];
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (workspaceFolder) {
      localRoots.push(workspaceFolder.uri);
    }
    this.visionPanel = vscode.window.createWebviewPanel(
      "claw.vision",
      "Rudra Vision",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: localRoots
      }
    );
    this.visionPanel.webview.html = this.getVisionHtml();
    const vision = require('../tools/vision');
    this.visionPanel.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case "loadUrl": {
          try {
            const result = await vision.navigateToUrl(data.url);
            this.visionPanel.webview.postMessage({ type: "urlLoaded", title: result.title, url: result.url });
          } catch (e) {
            this.visionPanel.webview.postMessage({ type: "error", error: e.message });
          }
          break;
        }
        case "startCapture": {
          try {
            await vision.startCapture((elementData) => {
              this.visionPanel.webview.postMessage({ type: "elementCaptured", element: elementData });
            });
            this.visionPanel.webview.postMessage({ type: "captureStarted" });
          } catch (e) {
            this.visionPanel.webview.postMessage({ type: "error", error: e.message });
          }
          break;
        }
        case "stopCapture": {
          await vision.stopCapture();
          this.visionPanel.webview.postMessage({ type: "captureStopped" });
          break;
        }
        case "takeScreenshot": {
          try {
            const screenshot = await vision.screenshotPage();
            this.visionPanel.webview.postMessage({ type: "screenshot", image: screenshot });
          } catch (e) {
            this.visionPanel.webview.postMessage({ type: "error", error: e.message });
          }
          break;
        }
        case "downloadImages": {
          try {
            const wsFolder = vscode.workspace.workspaceFolders?.[0];
            if (!wsFolder) throw new Error("No workspace folder");
            const assetsUri = vscode.Uri.joinPath(wsFolder.uri, "rudra-assets");
            await vscode.workspace.fs.createDirectory(assetsUri);
            const results = [];
            for (const imgUrl of data.images) {
              try {
                const downloaded = await vision.downloadImageToAssets(imgUrl, assetsUri.fsPath);
                const fileUri = vscode.Uri.joinPath(assetsUri, downloaded.filename);
                await vscode.workspace.fs.writeFile(fileUri, downloaded.buffer);
                results.push({ originalUrl: imgUrl, filename: downloaded.filename });
                try {
                  const publicUri = vscode.Uri.joinPath(wsFolder.uri, "public", "rudra-assets");
                  await vscode.workspace.fs.createDirectory(publicUri);
                  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(publicUri, downloaded.filename), downloaded.buffer);
                } catch (_) {
                }
              } catch (e) {
                results.push({ originalUrl: imgUrl, error: e.message });
              }
            }
            this.visionPanel.webview.postMessage({ type: "imagesDownloaded", results });
          } catch (e) {
            this.visionPanel.webview.postMessage({ type: "error", error: e.message });
          }
          break;
        }
        case "captureToSketch": {
          try {
            const wsFolder = vscode.workspace.workspaceFolders?.[0];
            const results = [];
            const vidFileMap = {};
            const detailedDescriptions = [];
            for (const el of data.elements) {
              const canvasW = el.viewportWidth || 1920;
              const canvasH = el.viewportHeight || 1080;
              if (el.images && el.images.length > 0) {
                for (let i = 0; i < el.images.length; i++) {
                  const img = el.images[i];
                  const vkey = img.vid || (img.src ? img.src.substring(0, 80) : null);
                  if (vkey && vidFileMap[vkey]) {
                    img.filename = vidFileMap[vkey];
                    continue;
                  }
                  const isIcon = img.type === "svg" || img.type === "icon-font" || img.type === "pseudo-icon";
                  if (!isIcon) {
                    continue;
                  }
                  try {
                    const assetsUri = vscode.Uri.joinPath(wsFolder.uri, "rudra-assets");
                    await vscode.workspace.fs.createDirectory(assetsUri);
                    let buffer;
                    let filename;
                    if (img.vid && (img.type === "svg" || img.type === "icon-font" || img.type === "pseudo-icon")) {
                      let screenshotDataUrl = null;
                      if (img.selector) {
                        screenshotDataUrl = await vision.captureElementScreenshot(img.selector);
                      }
                      if (!screenshotDataUrl && img.vid) {
                        screenshotDataUrl = await vision.captureVidScreenshot(img.vid);
                      }
                      if (screenshotDataUrl) {
                        const match = screenshotDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
                        if (match) {
                          filename = "vision_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + ".png";
                          buffer = Buffer.from(match[2], "base64");
                        }
                      }
                    } else if (img.src && img.src.startsWith("data:image/svg")) {
                      filename = "vision_svg_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + ".svg";
                      const svgMatch = img.src.match(/^data:image\/svg\+xml;base64,(.+)$/);
                      if (svgMatch) {
                        buffer = Buffer.from(svgMatch[1], "base64");
                      } else {
                        const rawMatch = img.src.match(/^data:image\/svg\+xml,(.+)$/);
                        if (rawMatch) {
                          buffer = Buffer.from(decodeURIComponent(rawMatch[1]));
                        }
                      }
                    } else if (img.src && img.src.startsWith("data:")) {
                      const match = img.src.match(/^data:image\/(\w+);base64,(.+)$/);
                      if (match) {
                        const ext = match[1] === "jpeg" ? "jpg" : match[1];
                        filename = "vision_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8) + "." + ext;
                        buffer = Buffer.from(match[2], "base64");
                      }
                    } else if (img.src) {
                      const downloaded = await vision.downloadImageToAssets(img.src, assetsUri.fsPath);
                      filename = downloaded.filename;
                      buffer = downloaded.buffer;
                    }
                    if (buffer && filename) {
                      const fileUri = vscode.Uri.joinPath(assetsUri, filename);
                      await vscode.workspace.fs.writeFile(fileUri, buffer);
                      img.filename = filename;
                      if (vkey) vidFileMap[vkey] = filename;
                      try {
                        const publicUri = vscode.Uri.joinPath(wsFolder.uri, "public", "rudra-assets");
                        await vscode.workspace.fs.createDirectory(publicUri);
                        await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(publicUri, filename), buffer);
                      } catch (_) {
                      }
                    }
                  } catch (e) {
                    console.error("[vision] Failed to save image:", e.message);
                  }
                }
              }
              const items = vision.elementToSketchItems(el, canvasW, canvasH);
              for (const item of items) {
                if (item.assetPath && el.images && el.images.length > 0) {
                  const matchingImg = el.images.find((img) => {
                    const vkey = img.vid || (img.src ? img.src.substring(0, 80) : null);
                    return vkey && vidFileMap[vkey];
                  });
                  if (matchingImg) {
                    const vkey = matchingImg.vid || (matchingImg.src ? matchingImg.src.substring(0, 80) : null);
                    item.assetPath = "rudra-assets/" + vidFileMap[vkey];
                  }
                }
              }
              results.push(...items);
              const elDesc = {
                tag: el.tag,
                id: el.id,
                classes: el.classes,
                text: el.text,
                rect: el.rect,
                styles: el.styles,
                resolvedBgColor: el.resolvedBgColor,
                resolvedColor: el.resolvedColor,
                viewportWidth: el.viewportWidth,
                viewportHeight: el.viewportHeight,
                images: el.images
                // now includes filename!
              };
              detailedDescriptions.push(elDesc);
            }
            let screenshot = null;
            try {
              screenshot = await vision.screenshotPage();
            } catch (_) {
            }
            const pageInfo = await vision.getPageInfo();
            const vpWidth = data.elements.length > 0 && data.elements[0].viewportWidth || pageInfo && pageInfo.viewportWidth || 1920;
            const vpHeight = data.elements.length > 0 && data.elements[0].viewportHeight || pageInfo && pageInfo.viewportHeight || 1080;
            const detailedText = `[Vision Capture - Detailed Element Data]
The following elements were captured from the web page. Use this EXACT CSS properties and values to recreate the UI.
---
${JSON.stringify(detailedDescriptions, null, 2)}
---
CRITICAL: You MUST use the exact values from the styles object for each element!
Use the screenshot attached as an image to verify your result!`;
            this.postMessage({
              type: "sketchAttached",
              items: results,
              image: screenshot,
              canvasWidth: vpWidth,
              canvasHeight: vpHeight,
              extraText: detailedText
            });
            this.visionPanel.webview.postMessage({ type: "captureToSketchDone" });
            vscode.window.showInformationMessage("Rudra: Vision capture attached to chat!");
          } catch (e) {
            this.visionPanel.webview.postMessage({ type: "error", error: e.message });
          }
          break;
        }
      }
    });
    this.visionPanel.onDidDispose(() => {
      this.visionPanel = void 0;
      vision.closeVisionBrowser().catch(() => {
      });
    });
  }
  getVisionHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
<style>
:root { --bg: #09090b; --surface: #121215; --surface2: #1c1c21; --text: #f4f4f5; --text-muted: #71717a; --accent: #3b82f6; --border: #232328; --success: #10b981; --danger: #ef4444; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
.header { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--surface); border-bottom: 1px solid var(--border); flex-shrink: 0; }
.header h2 { font-size: 14px; font-weight: 600; white-space: nowrap; }
.url-bar { flex: 1; display: flex; gap: 8px; align-items: center; }
.url-input { flex: 1; padding: 8px 12px; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; color: var(--text); font-size: 13px; outline: none; font-family: monospace; }
.url-input:focus { border-color: var(--accent); }
.url-input::placeholder { color: var(--text-muted); }
.btn { padding: 8px 16px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font-size: 12px; cursor: pointer; transition: all 0.15s ease; display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.btn:hover { background: #2a2a32; border-color: #3f3f50; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn.primary:hover { background: #2563eb; }
.btn.success { background: var(--success); border-color: var(--success); color: #fff; }
.btn.success:hover { opacity: 0.9; }
.btn.danger { background: var(--danger); border-color: var(--danger); color: #fff; }
.btn.danger:hover { opacity: 0.9; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.content { flex: 1; display: flex; overflow: hidden; }
.sidebar { width: 320px; border-right: 1px solid var(--border); display: flex; flex-direction: column; background: var(--surface); flex-shrink: 0; overflow: hidden; }
.sidebar-header { padding: 12px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; }
.sidebar-header h3 { font-size: 13px; font-weight: 600; }
.sidebar-actions { display: flex; gap: 6px; }
.elements-list { flex: 1; overflow-y: auto; padding: 8px; }
.element-card { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin-bottom: 8px; cursor: default; transition: border-color 0.15s ease; }
.element-card:hover { border-color: var(--accent); }
.element-card .tag { font-size: 11px; font-family: monospace; color: var(--accent); margin-bottom: 4px; }
.element-card .info { font-size: 11px; color: var(--text-muted); line-height: 1.5; }
.element-card .info span { display: inline-block; background: var(--surface2); padding: 1px 6px; border-radius: 3px; margin: 1px 2px 1px 0; font-family: monospace; font-size: 10px; }
.element-card .text-preview { font-size: 11px; color: var(--text); margin-top: 6px; padding: 6px 8px; background: var(--surface2); border-radius: 4px; max-height: 40px; overflow: hidden; }
.element-card .media-badge { display: inline-flex; align-items: center; gap: 4px; font-size: 10px; color: var(--success); margin-top: 6px; }
.element-card .remove-btn { float: right; background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 11px; padding: 2px; }
.element-card .remove-btn:hover { color: var(--danger); }
.empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--text-muted); text-align: center; padding: 20px; }
.empty-state i { font-size: 32px; margin-bottom: 12px; opacity: 0.5; }
.empty-state p { font-size: 13px; line-height: 1.6; }
.status-bar { padding: 8px 16px; background: var(--surface); border-top: 1px solid var(--border); font-size: 11px; color: var(--text-muted); display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--text-muted); }
.status-dot.active { background: var(--success); animation: pulse 1.5s infinite; }
@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
.capture-hint { padding: 12px 16px; background: rgba(59,130,246,0.1); border: 1px solid rgba(59,130,246,0.3); border-radius: 8px; margin: 8px; font-size: 12px; color: var(--accent); line-height: 1.5; display: none; }
.capture-hint.active { display: block; }
</style>
</head>
<body>
<div class="header">
  <h2><i class="fas fa-eye" style="color:var(--accent);"></i> Vision</h2>
  <div class="url-bar">
<input type="text" class="url-input" id="urlInput" placeholder="Enter URL to capture UI from..." />
<button class="btn primary" id="loadBtn"><i class="fas fa-globe"></i> Load</button>
  </div>
  <button class="btn" id="screenshotBtn" disabled><i class="fas fa-camera"></i> Screenshot</button>
</div>
<div class="content">
  <div class="sidebar">
<div class="sidebar-header">
  <h3>Captured Elements</h3>
  <div class="sidebar-actions">
    <button class="btn" id="clearBtn" disabled title="Clear all"><i class="fas fa-trash"></i></button>
  </div>
</div>
<div class="capture-hint" id="captureHint">
  <i class="fas fa-info-circle"></i> <strong>Capture mode active.</strong> Click on any element in the browser to capture its details. Each click captures one element.
</div>
<div class="elements-list" id="elementsList">
  <div class="empty-state" id="emptyState">
    <i class="fas fa-crosshairs"></i>
    <p>Enter a URL and start capture mode to begin selecting elements from any website.</p>
  </div>
</div>
<div style="padding:12px 16px; border-top:1px solid var(--border); display:flex; gap:8px;">
  <button class="btn success" id="captureBtn" disabled style="flex:1;"><i class="fas fa-crosshairs"></i> Start Capture</button>
  <button class="btn primary" id="sendToChatBtn" disabled style="flex:1;"><i class="fas fa-paper-plane"></i> Send to Chat</button>
</div>
  </div>
</div>
<div class="status-bar">
  <div class="status-dot" id="statusDot"></div>
  <span id="statusText">Ready</span>
</div>
<script>
(function() {
  const vscode = acquireVsCodeApi();
  const urlInput = document.getElementById('urlInput');
  const loadBtn = document.getElementById('loadBtn');
  const screenshotBtn = document.getElementById('screenshotBtn');
  const captureBtn = document.getElementById('captureBtn');
  const sendToChatBtn = document.getElementById('sendToChatBtn');
  const clearBtn = document.getElementById('clearBtn');
  const elementsList = document.getElementById('elementsList');
  const emptyState = document.getElementById('emptyState');
  const captureHint = document.getElementById('captureHint');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  let capturedElements = [];
  let captureActive = false;

  function updateUI() {
const hasElements = capturedElements.length > 0;
sendToChatBtn.disabled = !hasElements;
clearBtn.disabled = !hasElements;
if (hasElements) emptyState.style.display = 'none';
else emptyState.style.display = '';
  }

  function renderElements() {
const cards = elementsList.querySelectorAll('.element-card');
cards.forEach(c => c.remove());
capturedElements.forEach((el, idx) => {
  const card = document.createElement('div');
  card.className = 'element-card';
  let classesHtml = (el.classes || []).slice(0, 3).map(c => '<span>.' + c + '</span>').join('');
  let textPreview = el.text ? '<div class="text-preview">' + el.text.substring(0, 100) + '</div>' : '';
  let mediaBadge = '';
  if (el.images && el.images.length > 0) {
    const types = {};
    el.images.forEach(img => {
      const t = img.type || 'image';
      types[t] = (types[t] || 0) + 1;
    });
    const parts = Object.entries(types).map(([t, c]) => c + ' ' + t.replace('-', ' '));
    mediaBadge = '<div class="media-badge"><i class="fas fa-image"></i> ' + parts.join(', ') + '</div>';
  }
  card.innerHTML = '<button class="remove-btn" data-idx="' + idx + '"><i class="fas fa-times"></i></button>' +
    '<div class="tag">&lt;' + el.tag + (el.id ? '#' + el.id : '') + '&gt;</div>' +
    '<div class="info">' + (el.rect.width + 'x' + el.rect.height) + ' ' + classesHtml + '</div>' +
    textPreview + mediaBadge;
  elementsList.appendChild(card);
});
elementsList.querySelectorAll('.remove-btn').forEach(btn => {
  btn.addEventListener('click', function() {
    const idx = parseInt(this.getAttribute('data-idx'));
    capturedElements.splice(idx, 1);
    renderElements();
    updateUI();
  });
});
updateUI();
  }

  loadBtn.addEventListener('click', () => {
const url = urlInput.value.trim();
if (!url) return;
statusText.textContent = 'Loading...';
captureBtn.disabled = true;
captureBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
screenshotBtn.disabled = true;
vscode.postMessage({ type: 'loadUrl', url: url });
  });

  urlInput.addEventListener('keydown', (e) => {
if (e.key === 'Enter') {
  const url = urlInput.value.trim();
  if (!url) return;
  statusText.textContent = 'Loading...';
  captureBtn.disabled = true;
  captureBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
  screenshotBtn.disabled = true;
  vscode.postMessage({ type: 'loadUrl', url: url });
}
  });

  captureBtn.addEventListener('click', () => {
if (!captureActive) {
  vscode.postMessage({ type: 'startCapture' });
} else {
  vscode.postMessage({ type: 'stopCapture' });
}
  });

  screenshotBtn.addEventListener('click', () => {
vscode.postMessage({ type: 'takeScreenshot' });
  });

  clearBtn.addEventListener('click', () => {
capturedElements = [];
renderElements();
  });

  sendToChatBtn.addEventListener('click', () => {
if (capturedElements.length === 0) return;
// Disable button and show loading
sendToChatBtn.disabled = true;
sendToChatBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Transferring...';
statusText.textContent = 'Processing elements and transferring to chat...';
vscode.postMessage({ type: 'captureToSketch', elements: capturedElements });
  });

  window.addEventListener('message', (e) => {
const msg = e.data;
switch (msg.type) {
  case 'urlLoaded':
    statusDot.classList.add('active');
    statusText.textContent = msg.title || msg.url;
    captureBtn.disabled = false;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    screenshotBtn.disabled = false;
    break;
  case 'captureStarted':
    captureActive = true;
    captureBtn.innerHTML = '<i class="fas fa-stop"></i> Stop Capture';
    captureBtn.className = 'btn danger';
    captureHint.classList.add('active');
    statusText.textContent = 'Capture mode active - click elements to capture';
    break;
  case 'captureStopped':
    captureActive = false;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    captureHint.classList.remove('active');
    statusText.textContent = 'Capture stopped (' + capturedElements.length + ' elements)';
    break;
  case 'browserClosed':
    captureActive = false;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    captureBtn.disabled = true;
    screenshotBtn.disabled = true;
    statusDot.classList.remove('active');
    statusText.textContent = 'Browser closed. Enter a URL to reopen.';
    break;
  case 'elementCaptured':
    capturedElements.push(msg.element);
    renderElements();
    statusText.textContent = 'Captured: <' + msg.element.tag + '> (' + capturedElements.length + ' total)';
    break;
  case 'screenshot':
    const link = document.createElement('a');
    link.href = msg.image;
    link.download = 'vision_screenshot.png';
    link.click();
    statusText.textContent = 'Screenshot saved';
    break;
  case 'imagesDownloaded':
    statusText.textContent = msg.results.length + ' images downloaded to rudra-assets';
    break;
  case 'captureToSketchDone':
    sendToChatBtn.disabled = false;
    sendToChatBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Send to Chat';
    statusText.textContent = 'Elements sent to chat';
    break;
  case 'error':
    statusText.textContent = 'Error: ' + msg.error;
    statusDot.classList.remove('active');
    sendToChatBtn.disabled = false;
    sendToChatBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Send to Chat';
    captureBtn.disabled = true;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    screenshotBtn.disabled = true;
    break;
}
  });
})();
</script>
</body>
</html>`;
  }
  getSketchHtml(initialItems = []) {
    const base64InitialItems = Buffer.from(JSON.stringify(initialItems)).toString("base64");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Pacifico&family=Playfair+Display:ital,wght@0,400;0,700;1,400&family=Roboto:wght@400;700&family=Caveat:wght@400;700&family=Permanent+Marker&family=Fira+Code:wght@400;700&family=Share+Tech+Mono&family=Outfit:wght@400;700&family=Cinzel:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
<style>
:root {
  --bg: #09090b;
  --surface: #121215;
  --surface2: #1c1c21;
  --text: #f4f4f5;
  --text-muted: #71717a;
  --accent: #ffffff;
  --success: #10b981;
  --border: #232328;
}
body.light-theme {
  --bg: #ffffff;
  --surface: #f4f4f5;
  --surface2: #e4e4e7;
  --text: #09090b;
  --text-muted: #71717a;
  --accent: #000000;
  --border: #d4d4d8;
}
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--text);
  overflow: hidden;
  height: 100vh;
  display: flex;
  flex-direction: column;
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
  flex-wrap: wrap;
}
.toolbar button {
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 6px 12px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.15s ease;
  display: flex;
  align-items: center;
  gap: 6px;
}
.toolbar button:hover {
  background: var(--surface2);
  border-color: var(--text-muted);
}
.toolbar button.active {
  background: var(--text) !important;
  color: var(--bg) !important;
  border-color: var(--text) !important;
  font-weight: 600;
}
.toolbar .separator {
  width: 1px;
  height: 24px;
  background: var(--border);
  margin: 0 4px;
  flex-shrink: 0;
}
.toolbar .sketch-color {
  width: 28px;
  height: 28px;
  border: 1px solid var(--border);
  padding: 0;
  cursor: pointer;
  background: none;
  border-radius: 6px;
}
.toolbar .sketch-size {
  width: 80px;
  cursor: pointer;
  accent-color: var(--accent);
}
.toolbar .sketch-stroke-label {
  font-size: 11px;
  color: var(--text-muted);
}
.toolbar .sketch-status {
  font-size: 12px;
  color: var(--text-muted);
  margin-left: 12px;
}
.send-btn {
  margin-left: auto;
  background: var(--success) !important;
  color: #fff !important;
  border-color: var(--success) !important;
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3);
}
.send-btn:hover {
  background: #059669 !important;
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.5);
}
.canvas-container {
  flex: 1;
  position: relative;
  background: var(--bg);
  overflow: hidden;
}
.component-sidebar {
  width: 240px;
  background: var(--surface);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  z-index: 10;
  height: 100%;
  position: absolute;
  left: 0;
  top: 0;
}
.emulator-sidebar {
  width: 320px;
  background: var(--surface);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  height: 100%;
  z-index: 10;
  position: absolute;
  right: 0;
  top: 0;
}
.sidebar-collapsed {
  width: 0 !important;
  overflow: hidden;
  border: none !important;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: default;
}
/* Sketch Text Modal */
.sketch-text-modal {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px;
  z-index: 100;
  box-shadow: 0 8px 24px rgba(0,0,0,0.6);
  min-width: 280px;
}
.sketch-text-modal label { font-size: 12px; color: var(--text-muted); display: block; margin-bottom: 8px; }
.sketch-text-modal input { width: 100%; background: #262626; color: var(--text); border: 1px solid var(--border); border-radius: 4px; padding: 6px 8px; font-size: 13px; outline: none; box-sizing: border-box; }
.sketch-text-modal input:focus { border-color: var(--accent); }
.sketch-text-modal .modal-btns { display: flex; gap: 6px; justify-content: flex-end; margin-top: 10px; }
.sketch-text-modal .modal-btns button { padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 600; border: none; background: var(--surface2); color: var(--text); }
.sketch-text-modal .modal-btns button:hover { background: #333; }
.sketch-text-modal .modal-btns button#sketchTextOk { background: var(--accent); color: #fff; }

/* Toast Notification */
.toast {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%) translateY(100px);
  background: rgba(16, 185, 129, 0.95);
  color: #fff;
  padding: 10px 20px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 4px 12px rgba(0,0,0,0.3);
  z-index: 200;
  transition: transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  pointer-events: none;
}

/* Context Menu */
.context-menu {
  position: fixed;
  background: rgba(26, 26, 26, 0.95);
  backdrop-filter: blur(8px);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 0;
  box-shadow: 0 10px 30px rgba(0,0,0,0.5);
  display: none;
  z-index: 1000;
  min-width: 200px;
}
.context-menu .menu-item {
  padding: 8px 16px;
  font-size: 12px;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--text);
  transition: background 0.2s;
}
.context-menu .menu-item:hover {
  background: var(--surface2);
}
.context-menu .menu-item .shortcut {
  font-size: 10px;
  color: var(--text-muted);
  margin-left: 12px;
}
.context-menu .menu-divider {
  height: 1px;
  background: var(--border);
  margin: 4px 0;
}

.component-sidebar .sidebar-header {
  padding: 12px 16px;
  font-size: 13px;
  font-weight: 700;
  border-bottom: 1px solid var(--border);
  color: var(--accent);
  display: flex;
  align-items: center;
  gap: 6px;
}
.component-sidebar .component-list {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.component-sidebar .empty-state {
  font-size: 11px;
  color: var(--text-muted);
  text-align: center;
  margin-top: 40px;
  line-height: 1.5;
}
.component-search-area {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.search-input-wrapper {
  display: flex;
  align-items: center;
  background: var(--surface2);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 0 8px;
  gap: 6px;
}
.search-input-wrapper .search-icon {
  color: var(--text-muted);
  font-size: 12px;
}
.search-input-wrapper .clear-search-icon {
  color: var(--text-muted);
  font-size: 12px;
  padding: 4px;
}
.search-input-wrapper .clear-search-icon:hover {
  color: var(--text);
}
.component-search-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--text);
  font-size: 12px;
  padding: 6px 0;
  font-family: inherit;
}
.component-search-input::placeholder {
  color: var(--text-muted);
}
.component-sort-select {
  background: var(--surface2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 4px 6px;
  font-size: 11px;
  outline: none;
  cursor: pointer;
  font-family: inherit;
}
.component-card {
  background: var(--surface2);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 8px 12px;
  cursor: pointer;
  transition: all 0.2s;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.component-card:hover {
  border-color: var(--accent);
  background: #333;
}
.component-card .comp-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.component-card .comp-meta {
  font-size: 10px;
  color: var(--text-muted);
}
.component-card .delete-comp {
  cursor: pointer;
  color: var(--text-muted);
  font-size: 16px;
  padding: 0 4px;
  line-height: 1;
  transition: color 0.2s;
}
.component-card .delete-comp:hover {
  color: #ef4444;
}
.toast.show {
  transform: translateX(-50%) translateY(0);
}
.effect-badge {
  background: var(--surface2);
  color: var(--text);
  font-size: 10px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: default;
  border: 1px solid var(--border);
  box-shadow: 0 2px 5px rgba(0,0,0,0.2);
}
.effect-badge .remove-effect {
  cursor: pointer;
  font-weight: bold;
  opacity: 0.8;
  font-size: 12px;
  line-height: 1;
}
.effect-badge .remove-effect:hover {
  opacity: 1;
  color: #ef4444;
}
.icon-picker-item {
  aspect-ratio: 1;
  border: 1px solid #333;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;
  background: #1a1a1a;
}
.icon-picker-item:hover {
  border-color: var(--accent);
  background: #252525;
}
#sketchTransparentBorder {
  background: none;
  border: 1px solid var(--border);
  padding: 4px 8px;
  font-size: 11px;
  cursor: pointer;
  border-radius: 6px;
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
}
#sketchTransparentBorder:hover {
  border-color: var(--text-muted);
  color: var(--text);
}
.sketch-text-btn.active {
  background: var(--text) !important;
  border-color: var(--text) !important;
  color: var(--bg) !important;
}

/* Vision Scan Panel */
.vision-panel {
  width: 340px;
  background: var(--surface);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  height: 100%;
  z-index: 10;
  position: absolute;
  right: 0;
  top: 0;
  transition: width 0.2s ease;
}
.vision-panel.vision-collapsed {
  width: 0 !important;
  overflow: hidden;
  border: none !important;
}
.vision-panel .vp-header {
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 700;
  border-bottom: 1px solid var(--border);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}
.vision-panel .vp-header-title {
  display: flex;
  align-items: center;
  gap: 6px;
}
.vision-panel .vp-url-bar {
  display: flex;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.vision-panel .vp-url-input {
  flex: 1;
  padding: 7px 10px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 5px;
  color: var(--text);
  font-size: 12px;
  outline: none;
  font-family: monospace;
}
.vision-panel .vp-url-input:focus { border-color: #3b82f6; }
.vision-panel .vp-url-input::placeholder { color: var(--text-muted); }
.vision-panel .vp-btn {
  padding: 6px 12px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--surface2);
  color: var(--text);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s ease;
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.vision-panel .vp-btn:hover { background: #2a2a32; border-color: #3f3f50; }
.vision-panel .vp-btn.primary { background: #3b82f6; border-color: #3b82f6; color: #fff; }
.vision-panel .vp-btn.primary:hover { background: #2563eb; }
.vision-panel .vp-btn.success { background: #10b981; border-color: #10b981; color: #fff; }
.vision-panel .vp-btn.success:hover { opacity: 0.9; }
.vision-panel .vp-btn.danger { background: #ef4444; border-color: #ef4444; color: #fff; }
.vision-panel .vp-btn.danger:hover { opacity: 0.9; }
.vision-panel .vp-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.vision-panel .vp-elements-header {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}
.vision-panel .vp-elements-header h4 { font-size: 12px; font-weight: 600; }
.vision-panel .vp-elements-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}
.vision-panel .vp-element-card {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 6px;
  cursor: default;
  transition: border-color 0.15s ease;
}
.vision-panel .vp-element-card:hover { border-color: #3b82f6; }
.vision-panel .vp-element-card .tag { font-size: 10px; font-family: monospace; color: #3b82f6; margin-bottom: 3px; }
.vision-panel .vp-element-card .info { font-size: 10px; color: var(--text-muted); line-height: 1.4; }
.vision-panel .vp-element-card .info span {
  display: inline-block;
  background: var(--surface2);
  padding: 1px 5px;
  border-radius: 3px;
  margin: 1px 2px 1px 0;
  font-family: monospace;
  font-size: 9px;
}
.vision-panel .vp-element-card .text-preview {
  font-size: 10px;
  color: var(--text);
  margin-top: 4px;
  padding: 4px 6px;
  background: var(--surface2);
  border-radius: 3px;
  max-height: 32px;
  overflow: hidden;
}
.vision-panel .vp-element-card .remove-btn {
  float: right;
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 10px;
  padding: 2px;
}
.vision-panel .vp-element-card .remove-btn:hover { color: #ef4444; }
.vision-panel .vp-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-muted);
  text-align: center;
  padding: 16px;
}
.vision-panel .vp-empty-state i { font-size: 24px; margin-bottom: 8px; opacity: 0.5; }
.vision-panel .vp-empty-state p { font-size: 11px; line-height: 1.5; }
.vision-panel .vp-actions {
  padding: 8px 12px;
  border-top: 1px solid var(--border);
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.vision-panel .vp-actions .vp-btn { flex: 1; }
.vision-panel .vp-status {
  padding: 6px 12px;
  background: var(--surface);
  border-top: 1px solid var(--border);
  font-size: 10px;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.vision-panel .vp-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-muted);
}
.vision-panel .vp-status-dot.active { background: #10b981; animation: pulse 1.5s infinite; }
.vision-panel .vp-capture-hint {
  padding: 8px 12px;
  background: rgba(59,130,246,0.1);
  border: 1px solid rgba(59,130,246,0.3);
  border-radius: 6px;
  margin: 6px 8px;
  font-size: 11px;
  color: #3b82f6;
  line-height: 1.4;
  display: none;
}
.vision-panel .vp-capture-hint.active { display: block; }

/* CSS Editor Panel */
.css-editor-panel {
  position: fixed; top: 52px; right: 0; width: 300px; max-height: calc(100vh - 52px);
  background: var(--surface); border-left: 1px solid var(--border); z-index: 900;
  display: none; flex-direction: column; overflow: hidden; font-size: 12px;
}
.css-editor-panel.open { display: flex; }
.css-editor-panel .ce-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 12px; border-bottom: 1px solid var(--border); background: var(--surface);
}
.css-editor-panel .ce-header-title { font-size: 12px; font-weight: 600; display: flex; align-items: center; gap: 6px; }
.css-editor-panel .ce-header-title i { color: #3b82f6; }
.css-editor-panel .ce-close { background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; font-size: 14px; }
.css-editor-panel .ce-close:hover { color: var(--text); }
.css-editor-panel .ce-body {
  flex: 1; overflow-y: auto; padding: 8px 12px 16px;
}
.css-editor-panel .ce-section { margin-bottom: 10px; }
.css-editor-panel .ce-section-title {
  font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;
  color: var(--text-muted); margin-bottom: 6px; display: flex; align-items: center; gap: 4px;
}
.css-editor-panel .ce-row {
  display: flex; align-items: center; gap: 6px; margin-bottom: 5px;
}
.css-editor-panel .ce-label {
  font-size: 11px; color: var(--text-muted); min-width: 60px; flex-shrink: 0;
}
.css-editor-panel .ce-input {
  flex: 1; background: var(--bg); border: 1px solid var(--border); color: var(--text);
  border-radius: 4px; padding: 4px 6px; font-size: 11px; font-family: 'Fira Code', monospace;
  outline: none; min-width: 0;
}
.css-editor-panel .ce-input:focus { border-color: #3b82f6; }
.css-editor-panel .ce-input[type="color"] { padding: 0; width: 28px; height: 24px; cursor: pointer; flex: none; }
.css-editor-panel .ce-input[type="number"] { width: 60px; flex: none; }
.css-editor-panel .ce-row-multi {
  display: grid; grid-template-columns: 1fr 1fr; gap: 4px 6px; margin-bottom: 5px;
}
.css-editor-panel .ce-row-multi .ce-input { width: 100%; }
.css-editor-panel .ce-tag {
  font-size: 10px; font-family: monospace; color: #3b82f6; background: rgba(59,130,246,0.1);
  padding: 2px 6px; border-radius: 3px; margin-bottom: 8px; display: inline-block;
}
.css-editor-panel::-webkit-scrollbar { width: 4px; }
.css-editor-panel::-webkit-scrollbar-track { background: transparent; }
.css-editor-panel::-webkit-scrollbar-thumb { background: #333; border-radius: 2px; }
</style>
</head>
<body>
<div class="toolbar" id="sketchToolbar">
  <button data-tool="select" title="Select, Move, Resize (Hold Shift for multi-select)"><i class="fas fa-mouse-pointer"></i> Select</button>
  <button class="active" data-tool="pen" title="Pen (freehand draw)"><i class="fas fa-pen"></i> Pen</button>
  <button data-tool="rect" title="Rectangle"><i class="far fa-square"></i> Rect</button>
  <button data-tool="circle" title="Circle"><i class="far fa-circle"></i> Circle</button>
  <button data-tool="triangle" title="Triangle"><i class="fas fa-play" style="transform: rotate(-90deg); font-size: 10px;"></i> Triangle</button>
  <button data-tool="capsule" title="Capsule"><i class="fas fa-circle-notch"></i> Capsule</button>
  <button data-tool="line" title="Straight Line"><i class="fas fa-minus"></i> Line</button>
  <button data-tool="arrow" title="Arrow"><i class="fas fa-long-arrow-alt-right" style="transform: rotate(-45deg);"></i> Arrow</button>
  <button data-tool="text" title="Text"><i class="fas fa-font"></i> Text</button>
  <button data-tool="eraser" title="Eraser"><i class="fas fa-eraser"></i> Eraser</button>
  <button id="sketchAddImage" title="Insert Image"><i class="far fa-image"></i> Image</button>
  <button id="sketchAddVideo" title="Insert Video"><i class="fas fa-video"></i> Video</button>
  <button id="sketchAddIcon" title="Insert Icon"><i class="fas fa-icons"></i> Icon</button>
  
  <span class="separator"></span>
  <button id="sketchGroup" title="Group selected items (Shift+Click multiple)" style="display:none;"><i class="fas fa-object-group"></i> Group</button>
  <button id="sketchUngroup" title="Ungroup selected group" style="display:none;"><i class="fas fa-object-ungroup"></i> Ungroup</button>
  <button id="sketchToggleRuler" title="Toggle Rulers"><i class="fas fa-ruler"></i> Ruler: ON</button>
  <button id="toggleLibrary" title="Toggle Component Library"><i class="fas fa-cubes"></i> Library</button>
  <button id="toggleEmulator" title="Toggle Live View Emulator"><i class="fas fa-mobile-alt"></i> Emulator</button>
  <button id="toggleVision" title="Toggle Vision Scan - Capture elements from websites"><i class="fas fa-eye"></i> Vision Scan</button>
  <button id="sketchThemeToggle" title="Toggle Light/Dark Theme"><i class="fas fa-sun"></i> Theme</button>
  
  <span class="separator"></span>
  <input type="color" class="sketch-color" id="sketchColor" value="#ffffff" title="Stroke color">
  <button id="sketchTransparentBorder" title="Make Border Transparent">No Border</button>
  <span class="sketch-stroke-label">Size</span>
  <input type="range" class="sketch-size" id="sketchSize" min="1" max="8" value="2" title="Stroke size">
 
  <span class="sketch-stroke-label">Roundness</span>
  <input type="range" class="sketch-size" id="sketchRoundness" min="0" max="50" value="0" title="Border Radius (Corners)">
 
  <span class="sketch-stroke-label">Rotate</span>
  <input type="range" class="sketch-size" id="sketchRotate" min="0" max="360" value="0" title="Rotate selected elements">
  <span id="sketchRotateVal" style="font-size: 11px; color: var(--text-muted); width: 30px; display: inline-block; text-align: right; margin-left: -2px;">0\xB0</span>
 
  <span class="separator"></span>
  <span class="sketch-stroke-label">Fill</span>
  <select id="sketchFillType" style="background:var(--surface2);color:var(--text);border:1px solid var(--border);padding:4px 8px;border-radius:6px;font-size:12px;width:80px;outline:none;cursor:pointer;">
<option value="none">None</option>
<option value="solid">Solid</option>
<option value="gradient">Gradient</option>
<option value="image">Image</option>
<option value="video">Video</option>
  </select>
  <input type="color" class="sketch-color" id="sketchFillColor" value="#8b5cf6" title="Fill Color" style="display:none;width:24px;height:24px;">
  <input type="color" class="sketch-color" id="sketchFillColor2" value="#d946ef" title="Gradient End Color" style="display:none;width:24px;height:24px;">
  <select id="sketchGradientPreset" style="display:none;background:var(--surface2);color:var(--text);border:1px solid var(--border);padding:4px 8px;border-radius:6px;font-size:12px;width:100px;outline:none;cursor:pointer;" title="Gradient Preset">
<option value="custom">Custom</option>
<option value="sunset">Sunset</option>
<option value="lava">Lava</option>
<option value="neon">Neon</option>
<option value="forest">Forest</option>
<option value="carbon">Carbon</option>
<option value="candy">Candy</option>
  </select>

  <span class="separator"></span>
  <span class="sketch-stroke-label">Font</span>
  <select id="sketchFont" style="background:var(--surface2);color:var(--text);border:1px solid #3a3a3a;padding:4px 8px;border-radius:6px;font-size:12px;width:105px;outline:none;cursor:pointer;">
<option value="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif">Default</option>
<option value="'Inter', sans-serif">Inter</option>
<option value="'Roboto', sans-serif">Roboto</option>
<option value="'Outfit', sans-serif">Outfit</option>
<option value="'Playfair Display', serif">Playfair</option>
<option value="'Cinzel', serif">Cinzel</option>
<option value="'Pacifico', cursive">Pacifico (Script)</option>
<option value="'Caveat', cursive">Caveat (Handwriting)</option>
<option value="'Permanent Marker', cursive">Permanent Marker</option>
<option value="'Fira Code', monospace">Fira Code (Coding)</option>
<option value="'Share Tech Mono', monospace">Share Tech (Terminal)</option>
<option value="'Courier New', monospace">Courier (Typewriter)</option>
  </select>
  <input type="number" id="sketchFontSize" min="8" max="120" value="24" title="Font Size (px)" style="width:45px;background:var(--surface2);color:var(--text);border:1px solid #3a3a3a;padding:4px;border-radius:6px;font-size:12px;outline:none;cursor:pointer;text-align:center;">
  <button id="sketchTextBold" class="sketch-text-btn" title="Bold" style="font-weight:bold;width:26px;height:26px;border-radius:6px;border:1px solid #3a3a3a;background:none;color:var(--text);cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;transition:all 0.2s;">B</button>
  <button id="sketchTextItalic" class="sketch-text-btn" title="Italic" style="font-style:italic;width:26px;height:26px;border-radius:6px;border:1px solid #3a3a3a;background:none;color:var(--text);cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;transition:all 0.2s;">I</button>
  <button id="sketchTextUnderline" class="sketch-text-btn" title="Underline" style="text-decoration:underline;width:26px;height:26px;border-radius:6px;border:1px solid #3a3a3a;background:none;color:var(--text);cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;transition:all 0.2s;">U</button>

  <span class="sketch-stroke-label">Effects</span>
  <select id="sketchEffect" style="background:var(--surface2);color:var(--text);border:1px solid #3a3a3a;padding:4px 8px;border-radius:6px;font-size:12px;width:110px;outline:none;cursor:pointer;">
<option value="">+ Add Effect...</option>
<optgroup label="Visual Effects">
  <option value="shadow">Shadow</option>
  <option value="glow">Glow</option>
  <option value="glassmorphism">Glassmorphism</option>
  <option value="blur">Blur</option>
  <option value="hover-zoom">Hover Zoom</option>
  <option value="fade-in">Fade In</option>
</optgroup>
<optgroup label="Animations">
  <option value="pulse">Pulse (Scale)</option>
  <option value="float">Float (Up/Down)</option>
  <option value="spin">Spin</option>
  <option value="wobble">Wobble</option>
  <option value="glow-pulse">Glow Pulse</option>
</optgroup>
<optgroup label="Sliders / Layouts" id="optgroupCarousel">
  <option value="carousel" id="optCarousel" disabled>Carousel (Select 2+ items)</option>
</optgroup>
<option value="custom">Custom...</option>
  </select>
  <span id="sketchActiveEffects" style="display:inline-flex;align-items:center;gap:4px;margin-left:6px;"></span>

  <!-- Glassmorphism Controls -->
  <span id="glassControls" style="display:none;align-items:center;gap:6px;">
<span class="sketch-stroke-label">Glass Color</span>
<input type="color" class="sketch-color" id="sketchGlassColor" value="#ffffff" title="Glass Background Color">
<span class="sketch-stroke-label">Opacity</span>
<input type="range" class="sketch-size" id="sketchGlassOpacity" min="0" max="1" step="0.05" value="0.12" title="Glass Opacity" style="width:60px;">
  </span>

  <!-- Shadow Controls -->
  <span id="shadowControls" style="display:none;align-items:center;gap:6px;">
<span class="sketch-stroke-label">Shadow Dir</span>
<select id="sketchShadowDir" style="background:var(--surface2);color:var(--text);border:1px solid #3a3a3a;padding:4px 8px;border-radius:6px;font-size:12px;width:75px;outline:none;cursor:pointer;">
  <option value="all">All</option>
  <option value="right">Right</option>
  <option value="left">Left</option>
  <option value="top">Top</option>
  <option value="bottom">Bottom</option>
</select>
<span class="sketch-stroke-label">Blur</span>
<input type="range" class="sketch-size" id="sketchShadowBlur" min="0" max="30" value="10" title="Shadow Blur" style="width:60px;">
<span class="sketch-stroke-label">Color</span>
<input type="color" class="sketch-color" id="sketchShadowColor" value="#000000" title="Shadow Color">
  </span>

  <span class="sketch-stroke-label" id="sketchMaskLabel" style="display:none;">Mask</span>
  <select id="sketchMask" style="display:none;background:var(--surface2);color:var(--text);border:1px solid var(--border);padding:4px 8px;border-radius:6px;font-size:12px;width:100px;outline:none;cursor:pointer;" title="Mask Image inside Shape">
<option value="none">None</option>
<option value="circle">Circle</option>
<option value="capsule">Capsule</option>
<option value="triangle">Triangle</option>
<option value="rounded-rect">Rounded Rect</option>
  </select>

  <span class="separator"></span>
  <span class="sketch-stroke-label">Instruction</span>
  <input type="text" id="sketchComment" placeholder="e.g., 'Login Button', 'Card'" style="background:var(--surface2);color:var(--text);border:1px solid var(--border);padding:4px 8px;border-radius:6px;font-size:12px;width:160px;outline:none;">

  <span class="separator"></span>
  <span id="zoomPercent" style="font-size:12px;min-width:45px;text-align:center;background:var(--surface2);border:1px solid var(--border);padding:4px 8px;border-radius:6px;cursor:pointer;" title="Click to reset to 100% (Use Mouse Wheel to Zoom)"><i class="fas fa-search-plus"></i> 100%</span>

  <span class="separator"></span>
  <button id="sketchUndo" title="Undo last stroke"><i class="fas fa-undo"></i> Undo</button>
  <button id="sketchClear" title="Clear all"><i class="fas fa-trash-alt"></i> Clear</button>
  <span class="sketch-status" id="sketchStatus">0 items</span>
  <button class="send-btn" id="sendToChat"><i class="fas fa-check"></i> Send to Rudra</button>
</div>
<div class="canvas-container" id="sketchCanvasWrap" style="position: relative; height: calc(100vh - 53px); overflow: hidden;">
  <!-- Component Library Sidebar -->
  <div class="component-sidebar" id="componentSidebar">
<div class="sidebar-header">
  <span><i class="fas fa-cubes"></i> Component Library</span>
</div>
<div class="component-search-area">
  <div class="search-input-wrapper">
    <i class="fas fa-search search-icon"></i>
    <input type="text" class="component-search-input" id="componentSearchInput" placeholder="Search components..." />
    <i class="fas fa-times clear-search-icon" id="clearSearchBtn" style="display:none; cursor:pointer;"></i>
  </div>
  <select class="component-sort-select" id="componentSortSelect">
    <option value="recent">Recently Saved</option>
    <option value="name">Name (A-Z)</option>
  </select>
</div>
<div class="component-list" id="componentList">
  <div class="empty-state">No components saved yet. Group elements and right-click to save them here!</div>
</div>
  </div>
  
  <!-- Canvas Viewport -->
  <div class="canvas-viewport" id="canvasViewport" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden;">
<canvas id="sketchCanvas"></canvas>
<div id="webElementOverlay" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; overflow: hidden; z-index: 1;"></div>
<input type="file" id="sketchImageInput" style="display:none;" accept="image/*">
<input type="file" id="sketchVideoInput" style="display:none;" accept="video/*">

<!-- Custom Scrollbar Overlays -->
<div id="sketchScrollH" style="position: absolute; left: 24px; bottom: 4px; right: 24px; height: 8px; background: rgba(0,0,0,0.35); z-index: 100; border-radius: 4px; display: none; box-sizing: border-box;">
  <div id="sketchScrollThumbH" style="position: absolute; top: 1px; height: 6px; background: rgba(255,255,255,0.25); border-radius: 3px; cursor: pointer; min-width: 20px; transition: background 0.2s;" onmouseenter="this.style.background='rgba(255,255,255,0.5)'" onmouseleave="this.style.background='rgba(255,255,255,0.25)'"></div>
</div>
<div id="sketchScrollV" style="position: absolute; right: 4px; top: 24px; bottom: 24px; width: 8px; background: rgba(0,0,0,0.35); z-index: 100; border-radius: 4px; display: none; box-sizing: border-box;">
  <div id="sketchScrollThumbV" style="position: absolute; left: 1px; width: 6px; background: rgba(255,255,255,0.25); border-radius: 3px; cursor: pointer; min-height: 20px; transition: background 0.2s;" onmouseenter="this.style.background='rgba(255,255,255,0.5)'" onmouseleave="this.style.background='rgba(255,255,255,0.25)'"></div>
</div>
  </div>

  <!-- Live View Emulator -->
  <div class="emulator-sidebar" id="emulatorPanel">
<div class="sidebar-header" style="padding: 12px 16px; font-size: 13px; font-weight: 700; border-bottom: 1px solid var(--border); color: var(--accent); display: flex; align-items: center; justify-content: space-between; gap: 8px;">
  <div style="display:flex; align-items:center; gap:6px;">
    <span><i class="fas fa-mobile-alt"></i> Emulator</span>
    <select id="emulatorDevice" style="background: var(--surface2); color: var(--text); border: 1px solid var(--border); padding: 2px 4px; border-radius: 4px; font-size: 11px; outline: none; cursor: pointer;">
      <option value="desktop">Desktop</option>
      <option value="tablet">Tablet</option>
      <option value="mobile">Mobile</option>
    </select>
  </div>
  <div style="display:flex; align-items:center; gap:3px;">
    <button id="btnEmulatorZoomOut" title="Zoom Out" style="background:var(--surface2); color:var(--text); border:1px solid var(--border); padding:1px 5px; border-radius:4px; cursor:pointer; font-size:10px; font-weight:bold; outline:none;">-</button>
    <span id="emulatorZoomVal" style="font-size:10px; min-width:32px; text-align:center; color:var(--text-muted); display:inline-block;">Auto</span>
    <button id="btnEmulatorZoomIn" title="Zoom In" style="background:var(--surface2); color:var(--text); border:1px solid var(--border); padding:1px 5px; border-radius:4px; cursor:pointer; font-size:10px; font-weight:bold; outline:none;">+</button>
    <button id="btnEmulatorZoomReset" title="Reset Zoom" style="background:var(--surface2); color:var(--text); border:1px solid var(--border); padding:1px 4px; border-radius:4px; cursor:pointer; font-size:9px; outline:none;">Fit</button>
  </div>
</div>
<div class="emulator-viewport" style="flex: 1; background: #09090b; display: flex; align-items: center; justify-content: center; padding: 16px; overflow: auto; position: relative;">
  <!-- Device Wrapper styles laptop bezel or phone bezel dynamically -->
  <div id="deviceWrapper" style="position: relative; display: flex; flex-direction: column; align-items: center; box-sizing: border-box;">
    <div id="emulatorScreen" style="position: relative; background: #111114; box-shadow: 0 10px 30px rgba(0,0,0,0.5); overflow: hidden; box-sizing: border-box;">
      <!-- Elements rendered here dynamically -->
    </div>
  </div>
</div>
  </div>

  <!-- Vision Scan Panel -->
  <div class="vision-panel vision-collapsed" id="visionPanel">
<div class="vp-header">
  <div class="vp-header-title"><i class="fas fa-eye" style="color:#3b82f6;"></i> Vision Scan</div>
  <button class="vp-btn" id="vpCloseBtn" title="Close Vision Panel" style="padding:4px 8px;"><i class="fas fa-times"></i></button>
</div>
<div class="vp-url-bar">
  <input type="text" class="vp-url-input" id="vpUrlInput" placeholder="Enter URL to scan..." />
  <button class="vp-btn primary" id="vpLoadBtn"><i class="fas fa-globe"></i> Load</button>
</div>
<div class="vp-elements-header">
  <h4><i class="fas fa-crosshairs" style="color:#3b82f6; margin-right:4px;"></i> Captured (<span id="vpCount">0</span>)</h4>
  <button class="vp-btn" id="vpClearBtn" title="Clear all" style="padding:3px 6px;" disabled><i class="fas fa-trash"></i></button>
</div>
<div class="vp-capture-hint" id="vpCaptureHint">
  <i class="fas fa-info-circle"></i> <strong>Capture active.</strong> Click elements in the browser to scan them.
</div>
<div class="vp-elements-list" id="vpElementsList">
  <div class="vp-empty-state" id="vpEmptyState">
    <i class="fas fa-crosshairs"></i>
    <p>Enter a URL and start capture to scan elements from any website directly onto your canvas.</p>
  </div>
</div>
<div class="vp-actions">
  <button class="vp-btn success" id="vpCaptureBtn" disabled><i class="fas fa-crosshairs"></i> Start Capture</button>
  <button class="vp-btn primary" id="vpAddToCanvasBtn" disabled><i class="fas fa-plus"></i> Add to Canvas</button>
</div>
<div class="vp-status">
  <div class="vp-status-dot" id="vpStatusDot"></div>
  <span id="vpStatusText">Ready</span>
</div>
  </div>
</div>

<!-- CSS Editor Panel (for webElement) -->
<div class="css-editor-panel" id="cssEditorPanel">
  <div class="ce-header">
    <div class="ce-header-title"><i class="fas fa-code"></i> CSS Editor</div>
    <button class="ce-close" id="ceCloseBtn"><i class="fas fa-times"></i></button>
  </div>
  <div class="ce-body" id="ceBody">
    <div class="ce-tag" id="ceTag">&lt;div&gt;</div>

    <div class="ce-section">
      <div class="ce-section-title"><i class="fas fa-palette"></i> Background</div>
      <div class="ce-row">
        <span class="ce-label">Color</span>
        <input type="color" class="ce-input" id="ceBgColor" />
        <input type="text" class="ce-input" id="ceBgColorText" placeholder="transparent" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Image</span>
        <input type="text" class="ce-input" id="ceBgImage" placeholder="url(...)" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Size</span>
        <input type="text" class="ce-input" id="ceBgSize" placeholder="auto" />
      </div>
    </div>

    <div class="ce-section">
      <div class="ce-section-title"><i class="fas fa-font"></i> Typography</div>
      <div class="ce-row">
        <span class="ce-label">Color</span>
        <input type="color" class="ce-input" id="ceColor" />
        <input type="text" class="ce-input" id="ceColorText" placeholder="#000" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Font</span>
        <input type="text" class="ce-input" id="ceFontFamily" placeholder="inherit" />
      </div>
      <div class="ce-row-multi">
        <input type="text" class="ce-input" id="ceFontSize" placeholder="14px" title="Font Size" />
        <input type="text" class="ce-input" id="ceFontWeight" placeholder="400" title="Font Weight" />
      </div>
      <div class="ce-row-multi">
        <input type="text" class="ce-input" id="ceLineHeight" placeholder="1.5" title="Line Height" />
        <input type="text" class="ce-input" id="ceLetterSpacing" placeholder="0" title="Letter Spacing" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Align</span>
        <select class="ce-input" id="ceTextAlign">
          <option value="">auto</option>
          <option value="left">left</option>
          <option value="center">center</option>
          <option value="right">right</option>
          <option value="justify">justify</option>
        </select>
      </div>
      <div class="ce-row">
        <span class="ce-label">Decor</span>
        <select class="ce-input" id="ceTextDecor">
          <option value="">none</option>
          <option value="underline">underline</option>
          <option value="line-through">line-through</option>
          <option value="overline">overline</option>
        </select>
      </div>
    </div>

    <div class="ce-section">
      <div class="ce-section-title"><i class="fas fa-border-all"></i> Border</div>
      <div class="ce-row-multi">
        <input type="text" class="ce-input" id="ceBorderWidth" placeholder="0" title="Border Width" />
        <input type="text" class="ce-input" id="ceBorderStyle" placeholder="solid" title="Border Style" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Color</span>
        <input type="color" class="ce-input" id="ceBorderColor" />
        <input type="text" class="ce-input" id="ceBorderColorText" placeholder="transparent" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Radius</span>
        <input type="text" class="ce-input" id="ceBorderRadius" placeholder="0" />
      </div>
    </div>

    <div class="ce-section">
      <div class="ce-section-title"><i class="fas fa-arrows-alt"></i> Box Model</div>
      <div class="ce-row">
        <span class="ce-label">Padding</span>
        <input type="text" class="ce-input" id="cePadding" placeholder="0" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Margin</span>
        <input type="text" class="ce-input" id="ceMargin" placeholder="0" />
      </div>
    </div>

    <div class="ce-section">
      <div class="ce-section-title"><i class="fas fa-magic"></i> Effects</div>
      <div class="ce-row">
        <span class="ce-label">Shadow</span>
        <input type="text" class="ce-input" id="ceBoxShadow" placeholder="none" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Opacity</span>
        <input type="text" class="ce-input" id="ceOpacity" placeholder="1" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Transform</span>
        <input type="text" class="ce-input" id="ceTransform" placeholder="none" />
      </div>
      <div class="ce-row">
        <span class="ce-label">Display</span>
        <select class="ce-input" id="ceDisplay">
          <option value="">auto</option>
          <option value="block">block</option>
          <option value="flex">flex</option>
          <option value="grid">grid</option>
          <option value="inline">inline</option>
          <option value="inline-block">inline-block</option>
          <option value="none">none</option>
        </select>
      </div>
      <div class="ce-row">
        <span class="ce-label">Overflow</span>
        <select class="ce-input" id="ceOverflow">
          <option value="">auto</option>
          <option value="visible">visible</option>
          <option value="hidden">hidden</option>
          <option value="scroll">scroll</option>
        </select>
      </div>
    </div>

    <div class="ce-section">
      <div class="ce-section-title"><i class="fas fa-layer-group"></i> Flex Layout</div>
      <div class="ce-row">
        <span class="ce-label">Direction</span>
        <select class="ce-input" id="ceFlexDir">
          <option value="">none</option>
          <option value="row">row</option>
          <option value="column">column</option>
          <option value="row-reverse">row-reverse</option>
          <option value="column-reverse">column-reverse</option>
        </select>
      </div>
      <div class="ce-row">
        <span class="ce-label">Justify</span>
        <select class="ce-input" id="ceJustify">
          <option value="">none</option>
          <option value="flex-start">flex-start</option>
          <option value="center">center</option>
          <option value="flex-end">flex-end</option>
          <option value="space-between">space-between</option>
          <option value="space-around">space-around</option>
        </select>
      </div>
      <div class="ce-row">
        <span class="ce-label">Align</span>
        <select class="ce-input" id="ceAlignItems">
          <option value="">none</option>
          <option value="flex-start">flex-start</option>
          <option value="center">center</option>
          <option value="flex-end">flex-end</option>
          <option value="stretch">stretch</option>
        </select>
      </div>
      <div class="ce-row">
        <span class="ce-label">Gap</span>
        <input type="text" class="ce-input" id="ceGap" placeholder="0" />
      </div>
    </div>
  </div>
</div>

<!-- Custom Context Menu -->
<div class="context-menu" id="sketchContextMenu">
  <div class="menu-item" id="ctxEditText"><i class="fas fa-edit"></i> Edit Text</div>
  <div class="menu-item" id="ctxEditCss" style="display:none;"><i class="fas fa-code"></i> Edit CSS</div>
  <div class="menu-divider" id="ctxTextDivider"></div>
  <div class="menu-item" id="ctxCopy"><i class="far fa-copy"></i> Copy <span class="shortcut">Ctrl+C</span></div>
  <div class="menu-item" id="ctxPaste"><i class="fas fa-paste"></i> Paste <span class="shortcut">Ctrl+V</span></div>
  <div class="menu-item" id="ctxDelete"><i class="far fa-trash-alt"></i> Delete <span class="shortcut">Del</span></div>
  <div class="menu-divider"></div>
  <div class="menu-item" id="ctxGroup"><i class="fas fa-object-group"></i> Group <span class="shortcut">Ctrl+G</span></div>
  <div class="menu-item" id="ctxUngroup"><i class="fas fa-object-ungroup"></i> Ungroup <span class="shortcut">Ctrl+Shift+G</span></div>
  <div class="menu-divider"></div>
  <div class="menu-item" id="ctxToggleBackground"><i class="far fa-image"></i> Set as Background</div>
  <div class="menu-divider"></div>
  <div class="menu-item" id="ctxBringToFront"><i class="fas fa-angle-double-up"></i> Bring to Front</div>
  <div class="menu-item" id="ctxSendToBack"><i class="fas fa-angle-double-down"></i> Send to Back</div>
  <div class="menu-item" id="ctxBringForward"><i class="fas fa-angle-up"></i> Bring Forward</div>
  <div class="menu-item" id="ctxSendBackward"><i class="fas fa-angle-down"></i> Send Backward</div>
  <div class="menu-divider"></div>
  <div class="menu-item" id="ctxCreateComponent" style="color:var(--accent);font-weight:600;"><i class="fas fa-cubes"></i> Save as Component</div>
</div>

<div class="toast" id="toast">Sketch attached to chat!</div>

<script>
(function() {
  const vscode = acquireVsCodeApi();
  const sketchItems = [];
  // Load initial items if any
  let initialItems = [];
  try {
const rawB64 = "${base64InitialItems}";
if (rawB64 && rawB64.trim() !== '') {
  initialItems = JSON.parse(decodeURIComponent(escape(window.atob(rawB64))));
}
  } catch (e) {
console.error('[sketch] Failed to parse initial items:', e);
  }
  if (initialItems && initialItems.length > 0) {
sketchItems.push(...initialItems);
  }

  let sketchTool = initialItems && initialItems.length > 0 ? 'select' : 'pen';
  let sketchColor = '#ffffff';
  let sketchSize = 2;
  let sketchRoundness = 0;
  let zoomScale = 1.0;
  let baseCanvasWidth = 1440;
  let baseCanvasHeight = 900;
  let drawingItem = null;
  let textModalOpen = false;
  let textAnchor = null;

  // Multi-select support
  let selectedItems = [];
  let isResizing = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let dragStartPoints = [];

  // Drag selection box variables
  let isSelectingBox = false;
  let selectionBoxStart = null;
  let selectionBoxEnd = null;

  // Panning variables
  let panX = 0;
  let panY = 0;
  let isPanning = false;
  let panStart = null;
  let panOffsetStart = null;
  let spacePressed = false;
  let hasDraggedRight = false;
  let dragStartMouse = null;
  let showRuler = true;

  const GRADIENT_PRESETS = {
sunset: { c1: '#ff7e5f', c2: '#feb47b' },
lava: { c1: '#f12711', c2: '#f5af19' },
neon: { c1: '#f72585', c2: '#7209b7' },
forest: { c1: '#11998e', c2: '#38ef7d' },
carbon: { c1: '#282828', c2: '#121212' },
candy: { c1: '#ff9a9e', c2: '#fecfef' }
  };

  const sketchCanvas = document.getElementById('sketchCanvas');

  function sketchPointerPos(e) {
const rect = sketchCanvas.getBoundingClientRect();
const clientW = rect.width;
const clientH = rect.height;

const fitScale = Math.min(clientW / baseCanvasWidth, clientH / baseCanvasHeight);
const offsetX = (clientW - baseCanvasWidth * fitScale) / 2;
const offsetY = (clientH - baseCanvasHeight * fitScale) / 2;

const canvasX = e.clientX - rect.left;
const canvasY = e.clientY - rect.top;

return {
  x: ((canvasX - offsetX) / fitScale - panX) / zoomScale,
  y: ((canvasY - offsetY) / fitScale - panY) / zoomScale
};
  }
  const sketchWrap = document.getElementById('sketchCanvasWrap');
  const sketchColorInput = document.getElementById('sketchColor');
  const sketchSizeInput = document.getElementById('sketchSize');
  const sketchRoundnessInput = document.getElementById('sketchRoundness');
  const sketchRotateInput = document.getElementById('sketchRotate');
  const sketchRotateVal = document.getElementById('sketchRotateVal');
  const sketchFillTypeInput = document.getElementById('sketchFillType');
  const sketchFillColorInput = document.getElementById('sketchFillColor');
  const sketchFillColor2Input = document.getElementById('sketchFillColor2');
  const sketchGradientPreset = document.getElementById('sketchGradientPreset');
  const sketchFontInput = document.getElementById('sketchFont');
  const sketchFontSizeInput = document.getElementById('sketchFontSize');
  const sketchTextBoldBtn = document.getElementById('sketchTextBold');
  const sketchTextItalicBtn = document.getElementById('sketchTextItalic');
  const sketchTextUnderlineBtn = document.getElementById('sketchTextUnderline');
  const sketchEffectInput = document.getElementById('sketchEffect');
  const sketchMaskInput = document.getElementById('sketchMask');
  const sketchCommentInput = document.getElementById('sketchComment');

  // Glassmorphism & Shadow Inputs
  const sketchGlassColorInput = document.getElementById('sketchGlassColor');
  const sketchGlassOpacityInput = document.getElementById('sketchGlassOpacity');
  const sketchShadowDirInput = document.getElementById('sketchShadowDir');
  const sketchShadowBlurInput = document.getElementById('sketchShadowBlur');
  const sketchShadowColorInput = document.getElementById('sketchShadowColor');
  const sketchStatus = document.getElementById('sketchStatus');
  const sketchUndo = document.getElementById('sketchUndo');
  const sketchClear = document.getElementById('sketchClear');
  const sketchAddImage = document.getElementById('sketchAddImage');
  const sketchImageInput = document.getElementById('sketchImageInput');
  const sketchAddVideo = document.getElementById('sketchAddVideo');
  const sketchVideoInput = document.getElementById('sketchVideoInput');
  const sketchAddIcon = document.getElementById('sketchAddIcon');
  const sendToChatBtn = document.getElementById('sendToChat');
  const toast = document.getElementById('toast');
  const canvasViewport = document.getElementById('canvasViewport');

  let backgroundAspect = null; // w/h ratio when a background image covers the canvas, null = freeform

  // Undo/Redo/Clipboard state
  const undoStack = [];
  const redoStack = [];
  let clipboard = [];

  function stripCircularRefs(item) {
if (!item || typeof item !== 'object') return item;
if (Array.isArray(item)) {
  return item.map(stripCircularRefs);
}
const copy = { ...item };
delete copy.imgElement;
delete copy.videoElement;
if (copy.items && Array.isArray(copy.items)) {
  copy.items = copy.items.map(stripCircularRefs);
}
return copy;
  }

  let autoSaveTimeout = null;
  function triggerAutoSave() {
if (autoSaveTimeout) clearTimeout(autoSaveTimeout);
autoSaveTimeout = setTimeout(() => {
  if (sketchItems.length === 0) return;
  vscode.postMessage({
    type: 'saveComponent',
    name: 'Canvas Auto-save',
    isAutosave: true,
    items: stripCircularRefs(sketchItems)
  });
}, 2000);
  }

  window.addEventListener('pagehide', () => {
if (sketchItems.length > 0) {
  vscode.postMessage({
    type: 'saveComponent',
    name: 'Canvas Auto-save',
    isAutosave: true,
    items: stripCircularRefs(sketchItems)
  });
}
  });

  function pushCanvasState() {
if (undoStack.length > 50) undoStack.shift();
undoStack.push(JSON.stringify(stripCircularRefs(sketchItems)));
redoStack.length = 0;
triggerAutoSave();
  }

  let isAnimLoopRunning = false;
  function startAnimLoopIfNeeded() {
const hasVideo = sketchItems.some(it => it.kind === 'video' || (it.kind === 'group' && it.items.some(c => c.kind === 'video')));
const hasAnimation = sketchItems.some(it => (it.effects && it.effects.some(eff => ['pulse', 'float', 'spin', 'glow-pulse', 'wobble', 'carousel'].includes(eff))));
if ((hasVideo || hasAnimation) && !isAnimLoopRunning) {
  isAnimLoopRunning = true;
  runAnimLoop();
}
  }
  function runAnimLoop() {
const hasVideo = sketchItems.some(it => it.kind === 'video' || (it.kind === 'group' && it.items.some(c => c.kind === 'video')));
const hasAnimation = sketchItems.some(it => (it.effects && it.effects.some(eff => ['pulse', 'float', 'spin', 'glow-pulse', 'wobble', 'carousel'].includes(eff))));
if (!hasVideo && !hasAnimation) {
  isAnimLoopRunning = false;
  return;
}
sketchRedraw();
requestAnimationFrame(runAnimLoop);
  }
  
  const sketchGroupBtn = document.getElementById('sketchGroup');
  const sketchUngroupBtn = document.getElementById('sketchUngroup');
  const zoomPercentText = document.getElementById('zoomPercent');
  const toggleLibraryBtn = document.getElementById('toggleLibrary');
  const componentSidebar = document.getElementById('componentSidebar');

  function updateFillColorVisibility() {
const type = sketchFillTypeInput.value;
const preset = sketchGradientPreset.value;
if (type === 'solid') {
  sketchFillColorInput.style.display = 'inline-block';
  sketchFillColor2Input.style.display = 'none';
  sketchGradientPreset.style.display = 'none';
} else if (type === 'gradient') {
  sketchGradientPreset.style.display = 'inline-block';
  if (preset === 'custom') {
    sketchFillColorInput.style.display = 'inline-block';
    sketchFillColor2Input.style.display = 'inline-block';
  } else {
    sketchFillColorInput.style.display = 'none';
    sketchFillColor2Input.style.display = 'none';
  }
} else {
  sketchFillColorInput.style.display = 'none';
  sketchFillColor2Input.style.display = 'none';
  sketchGradientPreset.style.display = 'none';
}
  }

  function updateEffectControlsVisibility() {
// Determine visibility based on active effects of selected item
const active = selectedItems.length === 1 ? selectedItems[0] : null;
const effects = active ? (active.effects || []) : [];
const glassCtrls = document.getElementById('glassControls');
const shadowCtrls = document.getElementById('shadowControls');
if (!glassCtrls || !shadowCtrls) return;

glassCtrls.style.display = effects.includes('glassmorphism') ? 'inline-flex' : 'none';
shadowCtrls.style.display = effects.includes('shadow') ? 'inline-flex' : 'none';
  }

  function renderActiveEffectsBadges(item) {
const container = document.getElementById('sketchActiveEffects');
if (!container) return;
container.innerHTML = '';

const effects = item ? (item.effects || []) : [];

// Update sub-controls
updateEffectControlsVisibility();

effects.forEach(eff => {
  const badge = document.createElement('span');
  badge.className = 'effect-badge';
  
  let name = eff;
  if (eff === 'shadow') name = 'Shadow';
  else if (eff === 'glow') name = 'Glow';
  else if (eff === 'glassmorphism') name = 'Glass';
  else if (eff === 'blur') name = 'Blur';
  else if (eff === 'hover-zoom') name = 'Hover Zoom';
  else if (eff === 'fade-in') name = 'Fade In';
  else if (eff === 'pulse') name = 'Pulse';
  else if (eff === 'float') name = 'Float';
  else if (eff === 'spin') name = 'Spin';
  else if (eff === 'wobble') name = 'Wobble';
  else if (eff === 'glow-pulse') name = 'Glow Pulse';
  
  badge.innerHTML = name + ' <span class="remove-effect">&times;</span>';
  badge.querySelector('.remove-effect').addEventListener('click', (e) => {
    e.stopPropagation();
    pushCanvasState();
    applyPropertyToItem(item, 'effects', { action: 'remove', effect: eff });
    renderActiveEffectsBadges(item);
    sketchRedraw();
  });
  container.appendChild(badge);
});
  }

  function distanceToSegment(p, p1, p2) {
const A = p.x - p1.x;
const B = p.y - p1.y;
const C = p2.x - p1.x;
const D = p2.y - p1.y;
const dot = A * C + B * D;
const len_sq = C * C + D * D;
let param = -1;
if (len_sq !== 0) param = dot / len_sq;
let xx, yy;
if (param < 0) {
  xx = p1.x;
  yy = p1.y;
} else if (param > 1) {
  xx = p2.x;
  yy = p2.y;
} else {
  xx = p1.x + param * C;
  yy = p1.y + param * D;
}
const dx = p.x - xx;
const dy = p.y - yy;
return Math.sqrt(dx * dx + dy * dy);
  }

  function findItemAt(pos) {
for (let i = sketchItems.length - 1; i >= 0; i--) {
  const it = sketchItems[i];
  if (it.kind === 'rect' || it.kind === 'image' || it.kind === 'video' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'group' || it.kind === 'icon' || it.kind === 'webElement') {
    const x = Math.min(it.x, it.x + it.w);
    const y = Math.min(it.y, it.y + it.h);
    const w = Math.abs(it.w);
    const h = Math.abs(it.h);
    if (it.kind === 'circle') {
      const cx = it.x + it.w / 2;
      const cy = it.y + it.h / 2;
      const rx = Math.abs(it.w / 2);
      const ry = Math.abs(it.h / 2);
      if (rx > 0 && ry > 0) {
        const inside = (Math.pow(pos.x - cx, 2) / Math.pow(rx, 2)) + (Math.pow(pos.y - cy, 2) / Math.pow(ry, 2)) <= 1;
        if (inside) return it;
      }
    } else {
      if (pos.x >= x && pos.x <= x + w && pos.y >= y && pos.y <= y + h) {
        return it;
      }
    }
  } else if (it.kind === 'text') {
    const size = it.size || 16;
    const w = (it.text || '').length * (size * 0.6);
    const h = size;
    const x = it.x;
    const y = it.y - h;
    if (pos.x >= x && pos.x <= x + w && pos.y >= y && pos.y <= y + h) {
      return it;
    }
  } else if (it.kind === 'arrow' || it.kind === 'line') {
    if (distanceToSegment(pos, { x: it.x1, y: it.y1 }, { x: it.x2, y: it.y2 }) < 10) {
      return it;
    }
  } else if (it.kind === 'pen') {
    for (const p of it.points) {
      const dx = pos.x - p.x;
      const dy = pos.y - p.y;
      if (Math.sqrt(dx * dx + dy * dy) < 12) {
        return it;
      }
    }
  }
}
return null;
  }

  function isNearResizeHandle(pos, it) {
if (it.isBackground) return false;
let rx, ry;
if (it.kind === 'rect' || it.kind === 'image' || it.kind === 'video' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'group' || it.kind === 'icon' || it.kind === 'webElement') {
  rx = it.x + it.w;
  ry = it.y + it.h;
} else if (it.kind === 'arrow' || it.kind === 'line') {
  rx = it.x2;
  ry = it.y2;
} else if (it.kind === 'text') {
  const size = it.size || 16;
  rx = it.x + (it.text || '').length * (size * 0.6);
  ry = it.y;
} else if (it.kind === 'pen') {
  const bounds = it.points.reduce((acc, p) => {
    acc.maxX = Math.max(acc.maxX, p.x);
    acc.maxY = Math.max(acc.maxY, p.y);
    return acc;
  }, { maxX: -Infinity, maxY: -Infinity });
  rx = bounds.maxX;
  ry = bounds.maxY;
}

if (rx !== undefined && ry !== undefined) {
  const dx = pos.x - rx;
  const dy = pos.y - ry;
  return (Math.abs(dx) <= 12 && Math.abs(dy) <= 12);
}
return false;
  }

  function rectsIntersect(r1, r2) {
return !(r2.x > r1.x + r1.w || 
         r2.x + r2.w < r1.x || 
         r2.y > r1.y + r1.h || 
         r2.y + r2.h < r1.y);
  }

  function getItemBounds(it) {
let x, y, w, h;
if (it.kind === 'rect' || it.kind === 'image' || it.kind === 'video' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'group' || it.kind === 'icon' || it.kind === 'webElement') {
  x = Math.min(it.x, it.x + it.w);
  y = Math.min(it.y, it.y + it.h);
  w = Math.abs(it.w);
  h = Math.abs(it.h);
} else if (it.kind === 'text') {
  const size = it.size || 16;
  w = (it.text || '').length * (size * 0.6);
  h = size;
  x = it.x;
  y = it.y - h;
} else if (it.kind === 'arrow' || it.kind === 'line') {
  x = Math.min(it.x1, it.x2);
  y = Math.min(it.y1, it.y2);
  w = Math.abs(it.x2 - it.x1);
  h = Math.abs(it.y2 - it.y1);
} else if (it.kind === 'pen') {
  const bounds = it.points.reduce((acc, p) => {
    acc.minX = Math.min(acc.minX, p.x); acc.minY = Math.min(acc.minY, p.y);
    acc.maxX = Math.max(acc.maxX, p.x); acc.maxY = Math.max(acc.maxY, p.y);
    return acc;
  }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  x = bounds.minX;
  y = bounds.minY;
  w = bounds.maxX - bounds.minX;
  h = bounds.maxY - bounds.minY;
}
return { x, y, w, h };
  }

  function drawSelectionBorder(ctx, it) {
if (it.isBackground) return;
ctx.save();
ctx.strokeStyle = '#a1a1aa';
ctx.lineWidth = 1.5 / zoomScale;
ctx.setLineDash([4, 4]);

const bounds = getItemBounds(it);

ctx.strokeRect(bounds.x - 4, bounds.y - 4, bounds.w + 8, bounds.h + 8);

// Resize Handle
let hx, hy;
if (it.kind === 'rect' || it.kind === 'image' || it.kind === 'video' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'group' || it.kind === 'icon' || it.kind === 'webElement') {
  hx = it.x + it.w;
  hy = it.y + it.h;
} else if (it.kind === 'arrow' || it.kind === 'line') {
  hx = it.x2;
  hy = it.y2;
} else if (it.kind === 'text') {
  hx = bounds.x + bounds.w;
  hy = bounds.y + bounds.h;
} else if (it.kind === 'pen') {
  hx = bounds.x + bounds.w;
  hy = bounds.y + bounds.h;
}

if (hx !== undefined && hy !== undefined) {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.setLineDash([]);
  ctx.lineWidth = 2 / zoomScale;
  ctx.beginPath();
  ctx.arc(hx, hy, 5 / zoomScale, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();
}
ctx.restore();
  }

  function updateCanvasCursor(e) {
if (spacePressed) {
  sketchCanvas.style.cursor = isPanning ? 'grabbing' : 'grab';
  return;
}
if (isPanning) {
  sketchCanvas.style.cursor = 'grabbing';
  return;
}
if (sketchTool !== 'select') {
  sketchCanvas.style.cursor = 'crosshair';
  return;
}
if (!e) {
  sketchCanvas.style.cursor = 'default';
  return;
}
const pos = sketchPointerPos(e);
if (selectedItems.length === 1 && isNearResizeHandle(pos, selectedItems[0])) {
  const it = selectedItems[0];
  if (it.kind === 'arrow' || it.kind === 'line') {
    sketchCanvas.style.cursor = 'move';
  } else {
    sketchCanvas.style.cursor = 'se-resize';
  }
} else {
  const hoverItem = findItemAt(pos);
  if (hoverItem) {
    sketchCanvas.style.cursor = 'move';
  } else {
    sketchCanvas.style.cursor = 'default';
  }
}
  }

  function updateGroupButtons() {
if (selectedItems.length > 1) {
  sketchGroupBtn.style.display = 'inline-flex';
  sketchUngroupBtn.style.display = 'none';
} else if (selectedItems.length === 1 && selectedItems[0].kind === 'group') {
  sketchGroupBtn.style.display = 'none';
  sketchUngroupBtn.style.display = 'inline-flex';
} else {
  sketchGroupBtn.style.display = 'none';
  sketchUngroupBtn.style.display = 'none';
}

const optCarousel = document.getElementById('optCarousel');
if (optCarousel) {
  if (selectedItems.length >= 2) {
    optCarousel.disabled = false;
    optCarousel.textContent = '\u{1F3A0} Carousel Slider';
  }
}
  }

  function sketchRedraw() {
const cvs = sketchCanvas;
const wrap = canvasViewport || sketchWrap;
if (!cvs || !wrap) return;
const dpr = window.devicePixelRatio || 1;
const rect = wrap.getBoundingClientRect();

const canvasW = rect.width;
const canvasH = rect.height;

cvs.style.marginLeft = '0px';
cvs.style.marginTop = '0px';

cvs.width = Math.max(1, Math.round(canvasW * dpr));
cvs.height = Math.max(1, Math.round(canvasH * dpr));
cvs.style.width = canvasW + 'px';
cvs.style.height = canvasH + 'px';

const ctx = cvs.getContext('2d');
if (!ctx) return;
ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
const w = cvs.clientWidth, h = cvs.clientHeight;
ctx.clearRect(0, 0, w, h);

ctx.save();

// Fit scale & Centering translation to support static layout coordinates (responsiveness)
const fitScale = Math.min(w / baseCanvasWidth, h / baseCanvasHeight);
const offsetX = (w - baseCanvasWidth * fitScale) / 2;
const offsetY = (h - baseCanvasHeight * fitScale) / 2;

ctx.translate(offsetX, offsetY);
ctx.scale(fitScale, fitScale);

// Apply user panning & zooming relative to the fit coordinate frame
ctx.translate(panX, panY);
ctx.scale(zoomScale, zoomScale);
 
// Draw dot grid inside base canvas coordinate space
ctx.fillStyle = document.body.classList.contains('light-theme') ? '#a1a1aa' : '#2d2d2d';
const step = 20;
for (let y = 0; y < baseCanvasHeight; y += step) {
  for (let x = 0; x < baseCanvasWidth; x += step) {
    ctx.fillRect(x, y, 1, 1);
  }
}

const all = drawingItem ? [...sketchItems, drawingItem] : sketchItems;
for (const it of all) sketchDrawItem(ctx, it);

if (sketchTool === 'select') {
  for (const it of selectedItems) {
    drawSelectionBorder(ctx, it);
  }

  // Draw active drag selection box
  if (isSelectingBox && selectionBoxStart && selectionBoxEnd) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = 1.5 / zoomScale;
    ctx.setLineDash([4, 4]);
    const x = Math.min(selectionBoxStart.x, selectionBoxEnd.x);
    const y = Math.min(selectionBoxStart.y, selectionBoxEnd.y);
    const w = Math.abs(selectionBoxEnd.x - selectionBoxStart.x);
    const h = Math.abs(selectionBoxEnd.y - selectionBoxStart.y);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }
}

ctx.restore();

// Draw temporary text anchor indicator
if (sketchTool === 'text' && textAnchor) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(textAnchor.x, textAnchor.y, 4, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
}

sketchStatus.textContent = sketchItems.length + ' items';
updateGroupButtons();
if (showRuler) {
  drawRulers(ctx);
}
updateEmulator();
updateWebElementOverlay(fitScale, offsetX, offsetY, panX, panY, zoomScale);
  }

  function updateWebElementOverlay(fitScale, offsetX, offsetY, panX, panY, zoomScale) {
    const overlay = document.getElementById('webElementOverlay');
    if (!overlay) return;
    const allItems = drawingItem ? [...sketchItems, drawingItem] : sketchItems;
    const webEls = allItems.filter(it => it.kind === 'webElement');
    // Reuse or create wrapper
    let wrapper = overlay.querySelector('#webElementLayer');
    if (!wrapper) {
      wrapper = document.createElement('div');
      wrapper.id = 'webElementLayer';
      wrapper.style.position = 'absolute';
      wrapper.style.left = '0';
      wrapper.style.top = '0';
      wrapper.style.transformOrigin = '0 0';
      wrapper.style.pointerEvents = 'none';
      overlay.appendChild(wrapper);
    }
    wrapper.style.transform = 'translate(' + offsetX + 'px,' + offsetY + 'px) scale(' + fitScale + ') translate(' + panX + 'px,' + panY + 'px) scale(' + zoomScale + ')';
    // Track existing DOM nodes by item index for reuse
    const existing = {};
    wrapper.querySelectorAll('.webElement-dom').forEach(el => {
      const idx = el.getAttribute('data-item-idx');
      if (idx !== null) existing[idx] = el;
    });
    const usedIdxs = new Set();
    webEls.forEach((it, i) => {
      const key = String(sketchItems.indexOf(it));
      usedIdxs.add(key);
      let el = existing[key];
      if (!el) {
        el = document.createElement('div');
        el.className = 'webElement-dom';
        el.style.position = 'absolute';
        el.style.boxSizing = 'border-box';
        el.style.overflow = 'hidden';
        el.setAttribute('data-item-idx', key);
        wrapper.appendChild(el);
      }
      // Position in canvas coordinates — the wrapper transform handles screen mapping
      el.style.left = it.x + 'px';
      el.style.top = it.y + 'px';
      el.style.width = it.w + 'px';
      el.style.height = it.h + 'px';
      // Apply CSS from the item (same logic as emulator)
      const css = it.css || {};
      if (css.backgroundColor) el.style.backgroundColor = css.backgroundColor;
      if (css.color) el.style.color = css.color;
      if (css.borderTopWidth) { el.style.borderTopWidth = css.borderTopWidth; el.style.borderTopStyle = css.borderTopStyle || 'solid'; el.style.borderTopColor = css.borderTopColor || css.borderColor || 'transparent'; }
      if (css.borderRightWidth) { el.style.borderRightWidth = css.borderRightWidth; el.style.borderRightStyle = css.borderRightStyle || 'solid'; el.style.borderRightColor = css.borderRightColor || css.borderColor || 'transparent'; }
      if (css.borderBottomWidth) { el.style.borderBottomWidth = css.borderBottomWidth; el.style.borderBottomStyle = css.borderBottomStyle || 'solid'; el.style.borderBottomColor = css.borderBottomColor || css.borderColor || 'transparent'; }
      if (css.borderLeftWidth) { el.style.borderLeftWidth = css.borderLeftWidth; el.style.borderLeftStyle = css.borderLeftStyle || 'solid'; el.style.borderLeftColor = css.borderLeftColor || css.borderColor || 'transparent'; }
      if (css.borderTopLeftRadius) el.style.borderTopLeftRadius = css.borderTopLeftRadius;
      if (css.borderTopRightRadius) el.style.borderTopRightRadius = css.borderTopRightRadius;
      if (css.borderBottomLeftRadius) el.style.borderBottomLeftRadius = css.borderBottomLeftRadius;
      if (css.borderBottomRightRadius) el.style.borderBottomRightRadius = css.borderBottomRightRadius;
      if (css.fontFamily) el.style.fontFamily = css.fontFamily;
      if (css.fontSize) el.style.fontSize = css.fontSize;
      if (css.fontWeight) el.style.fontWeight = css.fontWeight;
      if (css.fontStyle) el.style.fontStyle = css.fontStyle;
      if (css.textAlign) el.style.textAlign = css.textAlign;
      if (css.letterSpacing) el.style.letterSpacing = css.letterSpacing;
      if (css.textDecoration) el.style.textDecoration = css.textDecoration;
      if (css.textTransform) el.style.textTransform = css.textTransform;
      if (css.whiteSpace) el.style.whiteSpace = css.whiteSpace;
      if (css.wordBreak) el.style.wordBreak = css.wordBreak;
      if (css.textShadow && css.textShadow !== 'none') el.style.textShadow = css.textShadow;
      if (css.lineHeight) el.style.lineHeight = css.lineHeight;
      if (css.paddingTop) el.style.paddingTop = css.paddingTop;
      if (css.paddingRight) el.style.paddingRight = css.paddingRight;
      if (css.paddingBottom) el.style.paddingBottom = css.paddingBottom;
      if (css.paddingLeft) el.style.paddingLeft = css.paddingLeft;
      if (css.boxShadow && css.boxShadow !== 'none') el.style.boxShadow = css.boxShadow;
      if (css.backgroundImage && css.backgroundImage !== 'none') {
        el.style.backgroundImage = css.backgroundImage;
        if (css.backgroundSize) el.style.backgroundSize = css.backgroundSize;
        if (css.backgroundPosition) el.style.backgroundPosition = css.backgroundPosition;
        if (css.backgroundRepeat) el.style.backgroundRepeat = css.backgroundRepeat;
      }
      if (css.opacity && css.opacity !== '1') el.style.opacity = css.opacity;
      if (css.display) el.style.display = css.display;
      if (css.flexDirection) el.style.flexDirection = css.flexDirection;
      if (css.justifyContent) el.style.justifyContent = css.justifyContent;
      if (css.alignItems) el.style.alignItems = css.alignItems;
      if (css.gap) el.style.gap = css.gap;
      if (css.overflow) el.style.overflow = css.overflow;
      if (css.backdropFilter && css.backdropFilter !== 'none') el.style.backdropFilter = css.backdropFilter;
      if (css.filter && css.filter !== 'none') el.style.filter = css.filter;
      // Set htmlSnapshot content
      if (it.htmlSnapshot && it.htmlSnapshot.trim()) {
        el.innerHTML = '<style>input,select,textarea,button{border:none !important;outline:none !important;box-shadow:none !important;}</style>' + it.htmlSnapshot;
      } else if (it.text) {
        el.textContent = it.text;
        el.style.color = el.style.color || '#ffffff';
        el.style.fontSize = el.style.fontSize || '14px';
        el.style.fontFamily = el.style.fontFamily || 'sans-serif';
      }
    });
    // Remove orphaned elements
    wrapper.querySelectorAll('.webElement-dom').forEach(el => {
      if (!usedIdxs.has(el.getAttribute('data-item-idx'))) el.remove();
    });
  }

  function drawRulers(ctx) {
const w = sketchCanvas.width;
const h = sketchCanvas.height;

ctx.save();
ctx.setTransform(1, 0, 0, 1, 0, 0);

const isLight = document.body.classList.contains('light-theme');
ctx.fillStyle = isLight ? '#f4f4f5' : '#18181c';
ctx.fillRect(0, 0, w, 20);
ctx.fillRect(0, 0, 20, h);

ctx.strokeStyle = isLight ? '#d4d4d8' : '#2d2d34';
ctx.lineWidth = 1;
ctx.beginPath();
ctx.moveTo(0, 20);
ctx.lineTo(w, 20);
ctx.moveTo(20, 0);
ctx.lineTo(20, h);
ctx.stroke();

ctx.fillStyle = isLight ? '#e4e4e7' : '#252529';
ctx.fillRect(0, 0, 20, 20);
ctx.strokeRect(0, 0, 20, 20);

ctx.fillStyle = isLight ? '#71717a' : '#8e8e93';
ctx.strokeStyle = isLight ? '#d4d4d8' : '#3a3a3c';
ctx.font = '9px monospace';
ctx.textAlign = 'left';
ctx.textBaseline = 'top';

const startX = Math.floor((-panX) / zoomScale);
const endX = Math.ceil((w - panX) / zoomScale);
const startY = Math.floor((-panY) / zoomScale);
const endY = Math.ceil((h - panY) / zoomScale);

let step = 100;
if (zoomScale < 0.25) step = 500;
else if (zoomScale < 0.6) step = 200;
else if (zoomScale > 2.5) step = 50;
else if (zoomScale > 5) step = 10;

const subStep = step / 10;
const midStep = step / 2;

const firstX = Math.floor(startX / subStep) * subStep;
for (let x = firstX; x <= endX; x += subStep) {
  const screenX = x * zoomScale + panX;
  if (screenX < 20) continue;
  
  ctx.beginPath();
  ctx.moveTo(screenX, 20);
  if (x % step === 0) {
    ctx.lineTo(screenX, 6);
    ctx.stroke();
    ctx.fillText(x, screenX + 3, 2);
  } else if (x % midStep === 0) {
    ctx.lineTo(screenX, 11);
    ctx.stroke();
  } else {
    ctx.lineTo(screenX, 15);
    ctx.stroke();
  }
}

const firstY = Math.floor(startY / subStep) * subStep;
for (let y = firstY; y <= endY; y += subStep) {
  const screenY = y * zoomScale + panY;
  if (screenY < 20) continue;
  
  ctx.beginPath();
  ctx.moveTo(20, screenY);
  if (y % step === 0) {
    ctx.lineTo(6, screenY);
    ctx.stroke();
    ctx.save();
    ctx.translate(2, screenY + 2);
    ctx.fillText(y, 0, 0);
    ctx.restore();
  } else if (y % midStep === 0) {
    ctx.lineTo(11, screenY);
    ctx.stroke();
  } else {
    ctx.lineTo(15, screenY);
    ctx.stroke();
  }
}

ctx.restore();
  }

  function drawShapePattern(ctx, it) {
if (it.fillType === 'image' && it.fillImage) {
  if (it.imgElement) {
    ctx.drawImage(it.imgElement, it.x, it.y, it.w, it.h);
  } else {
    const img = new Image();
    img.src = it.fillImage;
    img.onload = function() {
      it.imgElement = img;
      if (it.isBackground) {
        recalcBackgroundAspect();
        updateBackgroundItemBounds();
      }
      sketchRedraw();
    };
  }
} else if (it.fillType === 'video' && it.fillVideo) {
  if (it.videoElement) {
    ctx.drawImage(it.videoElement, it.x, it.y, it.w, it.h);
  } else {
    const video = document.createElement('video');
    video.src = it.fillVideo;
    video.autoplay = true;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.onloadeddata = function() {
      video.play().catch(err => console.log('Video play failed:', err));
      it.videoElement = video;
      if (it.isBackground) {
        recalcBackgroundAspect();
        updateBackgroundItemBounds();
      }
      startAnimLoopIfNeeded();
      sketchRedraw();
    };
  }
}
  }

  function sketchDrawItem(ctx, it) {
const activeEffects = it.effects || (it.effect && it.effect !== 'none' ? [it.effect] : []);

let scale = 1.0;
let dx = 0, dy = 0;
let rotation = 0;
let shadowBlurBonus = 0;

const time = Date.now() / 1000;

if (activeEffects.includes('pulse')) {
  scale = 1 + Math.sin(time * 3) * 0.05;
}
if (activeEffects.includes('float')) {
  dy = Math.sin(time * 2.5) * 8;
}
if (activeEffects.includes('spin')) {
  rotation = time * 1.5;
}
if (activeEffects.includes('wobble')) {
  rotation = Math.sin(time * 5) * 0.1;
}

const itemRotation = (it.rotation || 0) * Math.PI / 180;
rotation += itemRotation;

if (activeEffects.includes('glow-pulse')) {
  shadowBlurBonus = Math.sin(time * 4) * 8 + 8;
}

ctx.save();

// Apply item opacity
if (it.opacity !== undefined && it.opacity !== null && it.opacity !== 1) {
  ctx.globalAlpha = it.opacity;
}

// Apply animation transforms around item center
const bounds = getItemBounds(it);
const cx = bounds.x + bounds.w / 2;
const cy = bounds.y + bounds.h / 2;

if (dx !== 0 || dy !== 0) {
  ctx.translate(dx, dy);
}
if (scale !== 1.0 || rotation !== 0) {
  ctx.translate(cx, cy);
  if (scale !== 1.0) ctx.scale(scale, scale);
  if (rotation !== 0) ctx.rotate(rotation);
  ctx.translate(-cx, -cy);
}

ctx.lineCap = 'round';
ctx.lineJoin = 'round';
if (it.color === 'transparent') {
  ctx.strokeStyle = 'rgba(0,0,0,0)';
} else {
  ctx.strokeStyle = it.color || '#ffffff';
}
ctx.fillStyle = it.color || '#ffffff';
ctx.lineWidth = it.size || 2;

// Apply visual effects on canvas!
let hasBlur = activeEffects.includes('blur');
if (hasBlur) {
  ctx.filter = 'blur(3px)';
}

if (activeEffects.includes('shadow')) {
  const sColor = it.shadowColor || '#000000';
  const sBlur = (it.shadowBlur !== undefined ? it.shadowBlur : 10) + shadowBlurBonus;
  const sDir = it.shadowDir || 'all';
  ctx.shadowColor = sColor;
  ctx.shadowBlur = sBlur;
  
  let ox = 0, oy = 0;
  const offsetVal = 5;
  if (sDir === 'right') ox = offsetVal;
  else if (sDir === 'left') ox = -offsetVal;
  else if (sDir === 'bottom') oy = offsetVal;
  else if (sDir === 'top') oy = -offsetVal;
  
  ctx.shadowOffsetX = ox;
  ctx.shadowOffsetY = oy;
} else if (activeEffects.includes('glow') || activeEffects.includes('glow-pulse')) {
  ctx.shadowColor = it.color || '#ffffff';
  ctx.shadowBlur = 15 + shadowBlurBonus;
}

// Glassmorphism translucent fill
if (activeEffects.includes('glassmorphism')) {
  ctx.save();
  const gColor = it.glassColor || '#ffffff';
  const gOpacity = it.glassOpacity !== undefined ? it.glassOpacity : 0.12;
  let r = 255, g = 255, b = 255;
  if (gColor.startsWith('#')) {
    const hex = gColor.replace('#', '');
    if (hex.length === 3) {
      r = parseInt(hex[0]+hex[0], 16);
      g = parseInt(hex[1]+hex[1], 16);
      b = parseInt(hex[2]+hex[2], 16);
    } else if (hex.length === 6) {
      r = parseInt(hex.substring(0, 2), 16);
      g = parseInt(hex.substring(2, 4), 16);
      b = parseInt(hex.substring(4, 6), 16);
    }
  }
  ctx.fillStyle = 'rgba(' + r + ', ' + g + ', ' + b + ', ' + gOpacity + ')';
  if (it.kind === 'rect') {
    const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/2, Math.abs(it.h)/2);
    ctx.beginPath();
    ctx.roundRect(it.x, it.y, it.w, it.h, r);
    ctx.fill();
  } else if (it.kind === 'circle') {
    ctx.beginPath();
    ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
    ctx.fill();
  } else if (it.kind === 'triangle') {
    const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/4, Math.abs(it.h)/4);
    ctx.beginPath();
    if (r === 0) {
      ctx.moveTo(it.x + it.w / 2, it.y);
      ctx.lineTo(it.x + it.w, it.y + it.h);
      ctx.lineTo(it.x, it.y + it.h);
    } else {
      const x1 = it.x + it.w/2, y1 = it.y;
      const x2 = it.x + it.w, y2 = it.y + it.h;
      const x3 = it.x, y3 = it.y + it.h;
      ctx.moveTo(x1, y1 + r);
      ctx.arcTo(x1, y1, x2, y2, r);
      ctx.arcTo(x2, y2, x3, y3, r);
      ctx.arcTo(x3, y3, x1, y1, r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (it.kind === 'capsule') {
    const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
    ctx.beginPath();
    ctx.roundRect(it.x, it.y, it.w, it.h, r);
    ctx.fill();
  }
  ctx.restore();
} else {
  // Regular shape fill (Solid / Gradient)
  if (it.fillType === 'solid') {
    ctx.save();
    ctx.fillStyle = it.fillColor || '#8b5cf6';
    if (it.kind === 'rect') {
      const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/2, Math.abs(it.h)/2);
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.fill();
    } else if (it.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
      ctx.fill();
    } else if (it.kind === 'triangle') {
      const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/4, Math.abs(it.h)/4);
      ctx.beginPath();
      if (r === 0) {
        ctx.moveTo(it.x + it.w / 2, it.y);
        ctx.lineTo(it.x + it.w, it.y + it.h);
        ctx.lineTo(it.x, it.y + it.h);
      } else {
        const x1 = it.x + it.w/2, y1 = it.y;
        const x2 = it.x + it.w, y2 = it.y + it.h;
        const x3 = it.x, y3 = it.y + it.h;
        ctx.moveTo(x1, y1 + r);
        ctx.arcTo(x1, y1, x2, y2, r);
        ctx.arcTo(x2, y2, x3, y3, r);
        ctx.arcTo(x3, y3, x1, y1, r);
      }
      ctx.closePath();
      ctx.fill();
    } else if (it.kind === 'capsule') {
      const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.fill();
    }
    ctx.restore();
  } else if (it.fillType === 'gradient') {
    ctx.save();
    const bounds = getItemBounds(it);
    const grad = ctx.createLinearGradient(bounds.x, bounds.y, bounds.x + bounds.w, bounds.y + bounds.h);
    grad.addColorStop(0, it.fillColor || '#8b5cf6');
    grad.addColorStop(1, it.fillColor2 || '#d946ef');
    ctx.fillStyle = grad;
    
    if (it.kind === 'rect') {
      const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/2, Math.abs(it.h)/2);
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.fill();
    } else if (it.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
      ctx.fill();
    } else if (it.kind === 'triangle') {
      const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/4, Math.abs(it.h)/4);
      ctx.beginPath();
      if (r === 0) {
        ctx.moveTo(it.x + it.w / 2, it.y);
        ctx.lineTo(it.x + it.w, it.y + it.h);
        ctx.lineTo(it.x, it.y + it.h);
      } else {
        const x1 = it.x + it.w/2, y1 = it.y;
        const x2 = it.x + it.w, y2 = it.y + it.h;
        const x3 = it.x, y3 = it.y + it.h;
        ctx.moveTo(x1, y1 + r);
        ctx.arcTo(x1, y1, x2, y2, r);
        ctx.arcTo(x2, y2, x3, y3, r);
        ctx.arcTo(x3, y3, x1, y1, r);
      }
      ctx.closePath();
      ctx.fill();
    } else if (it.kind === 'capsule') {
      const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.fill();
    }
    ctx.restore();
  } else if (it.fillType === 'image' || it.fillType === 'video') {
    ctx.save();
    ctx.beginPath();
    if (it.kind === 'rect') {
      const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/2, Math.abs(it.h)/2);
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
    } else if (it.kind === 'circle') {
      ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
    } else if (it.kind === 'triangle') {
      const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/4, Math.abs(it.h)/4);
      if (r === 0) {
        ctx.moveTo(it.x + it.w / 2, it.y);
        ctx.lineTo(it.x + it.w, it.y + it.h);
        ctx.lineTo(it.x, it.y + it.h);
      } else {
        const x1 = it.x + it.w/2, y1 = it.y;
        const x2 = it.x + it.w, y2 = it.y + it.h;
        const x3 = it.x, y3 = it.y + it.h;
        ctx.moveTo(x1, y1 + r);
        ctx.arcTo(x1, y1, x2, y2, r);
        ctx.arcTo(x2, y2, x3, y3, r);
        ctx.arcTo(x3, y3, x1, y1, r);
      }
      ctx.closePath();
    } else if (it.kind === 'capsule') {
      const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
    }
    ctx.clip();
    drawShapePattern(ctx, it);
    ctx.restore();
  }
}

if (it.kind === 'pen') {
  if (it.points.length < 2) { ctx.restore(); return; }
  if (it.isEraser) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = it.size || 16;
    ctx.beginPath();
    ctx.moveTo(it.points[0].x, it.points[0].y);
    for (let i = 1; i < it.points.length; i++) ctx.lineTo(it.points[i].x, it.points[i].y);
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.moveTo(it.points[0].x, it.points[0].y);
    for (let i = 1; i < it.points.length; i++) ctx.lineTo(it.points[i].x, it.points[i].y);
    ctx.stroke();
  }
} else if (it.kind === 'rect') {
  const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/2, Math.abs(it.h)/2);
  ctx.beginPath();
  ctx.roundRect(it.x, it.y, it.w, it.h, r);
  ctx.stroke();
} else if (it.kind === 'circle') {
  ctx.beginPath();
  const cx = it.x + it.w / 2;
  const cy = it.y + it.h / 2;
  const rx = Math.abs(it.w / 2);
  const ry = Math.abs(it.h / 2);
  ctx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
  ctx.stroke();
} else if (it.kind === 'triangle') {
  const r = Math.min(it.borderRadius || 0, Math.abs(it.w)/4, Math.abs(it.h)/4);
  ctx.beginPath();
  if (r === 0) {
    ctx.moveTo(it.x + it.w / 2, it.y);
    ctx.lineTo(it.x + it.w, it.y + it.h);
    ctx.lineTo(it.x, it.y + it.h);
  } else {
    const x1 = it.x + it.w/2, y1 = it.y;
    const x2 = it.x + it.w, y2 = it.y + it.h;
    const x3 = it.x, y3 = it.y + it.h;
    ctx.moveTo(x1, y1 + r);
    ctx.arcTo(x1, y1, x2, y2, r);
    ctx.arcTo(x2, y2, x3, y3, r);
    ctx.arcTo(x3, y3, x1, y1, r);
  }
  ctx.closePath();
  ctx.stroke();
} else if (it.kind === 'capsule') {
  const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
  ctx.beginPath();
  ctx.roundRect(it.x, it.y, it.w, it.h, r);
  ctx.stroke();
} else if (it.kind === 'line') {
  ctx.beginPath();
  ctx.moveTo(it.x1, it.y1);
  ctx.lineTo(it.x2, it.y2);
  ctx.stroke();
} else if (it.kind === 'arrow') {
  ctx.beginPath();
  ctx.moveTo(it.x1, it.y1);
  ctx.lineTo(it.x2, it.y2);
  ctx.stroke();
  const ang = Math.atan2(it.y2 - it.y1, it.x2 - it.x1);
  const len = 10 + (it.size || 2) * 2;
  ctx.beginPath();
  ctx.moveTo(it.x2, it.y2);
  ctx.lineTo(it.x2 - len * Math.cos(ang - Math.PI / 6), it.y2 - len * Math.sin(ang - Math.PI / 6));
  ctx.moveTo(it.x2, it.y2);
  ctx.lineTo(it.x2 - len * Math.cos(ang + Math.PI / 6), it.y2 - len * Math.sin(ang + Math.PI / 6));
  ctx.stroke();
} else if (it.kind === 'text') {
  ctx.fillStyle = it.color || '#ffffff';
  const size = it.size || 16;
  const weight = it.fontWeight || 'normal';
  const style = it.fontStyle || 'normal';
  ctx.font = style + ' ' + weight + ' ' + size + 'px ' + (it.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif');
  // Apply text-align
  if (it.textAlign === 'center') {
    ctx.textAlign = 'center';
  } else if (it.textAlign === 'right') {
    ctx.textAlign = 'right';
  } else {
    ctx.textAlign = 'left';
  }
  ctx.fillText(it.text || '', it.x, it.y);
  ctx.textAlign = 'left'; // reset
  
  if (it.underline) {
    ctx.save();
    const textWidth = ctx.measureText(it.text || '').width;
    ctx.strokeStyle = it.color || '#ffffff';
    ctx.lineWidth = Math.max(1, size / 16);
    ctx.beginPath();
    ctx.moveTo(it.x, it.y + 3);
    ctx.lineTo(it.x + textWidth, it.y + 3);
    ctx.stroke();
    ctx.restore();
  }
} else if (it.kind === 'image') {
  if (it.imgElement) {
    ctx.save();
    let hasMask = false;
    if (it.mask === 'circle') {
      ctx.beginPath();
      ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
      ctx.clip();
      hasMask = true;
    } else if (it.mask === 'capsule') {
      ctx.beginPath();
      const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.clip();
      hasMask = true;
    } else if (it.mask === 'triangle') {
      ctx.beginPath();
      ctx.moveTo(it.x + it.w / 2, it.y);
      ctx.lineTo(it.x + it.w, it.y + it.h);
      ctx.lineTo(it.x, it.y + it.h);
      ctx.closePath();
      ctx.clip();
      hasMask = true;
    } else if (it.mask === 'rounded-rect' || (it.borderRadius && it.borderRadius > 0)) {
      ctx.beginPath();
      const r = Math.min(it.borderRadius || 8, Math.abs(it.w)/2, Math.abs(it.h)/2);
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.clip();
      hasMask = true;
    }
    
    ctx.drawImage(it.imgElement, it.x, it.y, it.w, it.h);
    ctx.restore();

    // Draw border if stroke color is set and has a mask
    if (hasMask && it.color) {
      ctx.save();
      ctx.strokeStyle = it.color;
      ctx.lineWidth = it.size || 2;
      if (it.mask === 'circle') {
        ctx.beginPath();
        ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
        ctx.stroke();
      } else if (it.mask === 'capsule') {
        ctx.beginPath();
        const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
        ctx.roundRect(it.x, it.y, it.w, it.h, r);
        ctx.stroke();
      } else if (it.mask === 'triangle') {
        ctx.beginPath();
        ctx.moveTo(it.x + it.w / 2, it.y);
        ctx.lineTo(it.x + it.w, it.y + it.h);
        ctx.lineTo(it.x, it.y + it.h);
        ctx.closePath();
        ctx.stroke();
      } else if (it.mask === 'rounded-rect' || (it.borderRadius && it.borderRadius > 0)) {
        ctx.beginPath();
        const r = Math.min(it.borderRadius || 8, Math.abs(it.w)/2, Math.abs(it.h)/2);
        ctx.roundRect(it.x, it.y, it.w, it.h, r);
        ctx.stroke();
      }
      ctx.restore();
    }
  } else {
    const img = new Image();
    img.src = it.content;
    img.onload = function() {
      it.imgElement = img;
      if (it.isBackground) {
        recalcBackgroundAspect();
        updateBackgroundItemBounds();
      }
      sketchRedraw();
    };
  }
} else if (it.kind === 'video') {
  if (it.videoElement) {
    ctx.save();
    let hasMask = false;
    if (it.mask === 'circle') {
      ctx.beginPath();
      ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
      ctx.clip();
      hasMask = true;
    } else if (it.mask === 'capsule') {
      ctx.beginPath();
      const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.clip();
      hasMask = true;
    } else if (it.mask === 'triangle') {
      ctx.beginPath();
      ctx.moveTo(it.x + it.w / 2, it.y);
      ctx.lineTo(it.x + it.w, it.y + it.h);
      ctx.lineTo(it.x, it.y + it.h);
      ctx.closePath();
      ctx.clip();
      hasMask = true;
    } else if (it.mask === 'rounded-rect' || (it.borderRadius && it.borderRadius > 0)) {
      ctx.beginPath();
      const r = Math.min(it.borderRadius || 8, Math.abs(it.w)/2, Math.abs(it.h)/2);
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.clip();
      hasMask = true;
    }
    
    ctx.drawImage(it.videoElement, it.x, it.y, it.w, it.h);
    ctx.restore();

    // Draw border if stroke color is set and has a mask
    if (hasMask && it.color) {
      ctx.save();
      ctx.strokeStyle = it.color;
      ctx.lineWidth = it.size || 2;
      if (it.mask === 'circle') {
        ctx.beginPath();
        ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, 2 * Math.PI);
        ctx.stroke();
      } else if (it.mask === 'capsule') {
        ctx.beginPath();
        const r = Math.min(Math.abs(it.w), Math.abs(it.h)) / 2;
        ctx.roundRect(it.x, it.y, it.w, it.h, r);
        ctx.stroke();
      } else if (it.mask === 'triangle') {
        ctx.beginPath();
        ctx.moveTo(it.x + it.w / 2, it.y);
        ctx.lineTo(it.x + it.w, it.y + it.h);
        ctx.lineTo(it.x, it.y + it.h);
        ctx.closePath();
        ctx.stroke();
      } else if (it.mask === 'rounded-rect' || (it.borderRadius && it.borderRadius > 0)) {
        ctx.beginPath();
        const r = Math.min(it.borderRadius || 8, Math.abs(it.w)/2, Math.abs(it.h)/2);
        ctx.roundRect(it.x, it.y, it.w, it.h, r);
        ctx.stroke();
      }
      ctx.restore();
    }
  } else {
    const video = document.createElement('video');
    video.src = it.content;
    video.autoplay = true;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.onloadeddata = function() {
      video.play().catch(err => console.log('Video play failed:', err));
      it.videoElement = video;
      if (it.isBackground) {
        recalcBackgroundAspect();
        updateBackgroundItemBounds();
      }
      startAnimLoopIfNeeded();
      sketchRedraw();
    };
  }
} else if (it.kind === 'group') {
  for (const child of it.items) {
    sketchDrawItem(ctx, child);
  }
} else if (it.kind === 'icon') {
  ctx.save();
  if (it.color === 'transparent') {
    ctx.strokeStyle = 'rgba(0,0,0,0)';
  } else {
    ctx.strokeStyle = it.color || '#ffffff';
  }
  ctx.lineWidth = it.size || 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  
  ctx.translate(it.x, it.y);
  ctx.scale(it.w / 24, it.h / 24);
  
  const pathData = it.svgPath;
  if (pathData) {
    const p2d = new Path2D(pathData);
    ctx.stroke(p2d);
  }
  ctx.restore();
} else if (it.kind === 'webElement') {
  // DOM overlay handles the actual htmlSnapshot rendering — canvas draws a basic fallback
  renderWebElFallback(ctx, it);
  }

function renderWebElFallback(ctx, it) {
    ctx.save();
    const css = it.css || {};
    const bgC = css.backgroundColor && css.backgroundColor !== 'transparent' && css.backgroundColor !== 'rgba(0, 0, 0, 0)' ? css.backgroundColor : (it.fillColor || 'rgba(60,60,80,0.7)');
    const r = Math.min(parseInt(css.borderTopLeftRadius) || it.borderRadius || 0, Math.abs(it.w)/2, Math.abs(it.h)/2);
    if (bgC && bgC !== 'transparent') {
      ctx.fillStyle = bgC;
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.fill();
    }
    const bw = parseInt(css.borderTopWidth || css.borderWidth || '0') || 0;
    if (bw > 0) {
      ctx.strokeStyle = css.borderTopColor || css.borderColor || '#cccccc';
      ctx.lineWidth = bw;
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, r);
      ctx.stroke();
    }
    if (it.text) {
      const tc = css.color || it.color || '#ffffff';
      const fs = Math.max(8, parseInt(css.fontSize) || 14);
      const fw = css.fontWeight || 'normal';
      const fst = css.fontStyle || 'normal';
      const ff = css.fontFamily ? css.fontFamily.split(',')[0].trim().replace(/"/g, '').replace(/'/g, '') : 'sans-serif';
      ctx.fillStyle = tc;
      ctx.font = fst + ' ' + fw + ' ' + fs + 'px ' + ff;
      ctx.textAlign = css.textAlign || 'left';
      ctx.textBaseline = 'top';
      const pl = parseInt(css.paddingLeft) || 8;
      const pt = parseInt(css.paddingTop) || 8;
      const maxW = it.w - pl - (parseInt(css.paddingRight) || 8);
      const lines = it.text.split('\\n');
      const lh = parseFloat(css.lineHeight) || fs * 1.4;
      let ly = it.y + pt;
      for (const line of lines) {
        if (ly + fs > it.y + it.h) break;
        ctx.fillText(line.substring(0, Math.ceil(maxW / (fs * 0.6))), it.x + pl, ly);
        ly += lh;
      }
    }
    ctx.restore();
  }

// Draw comment badge
let offsetBadge = 0;
if (it.comment) {
  ctx.save();
  const bounds = getItemBounds(it);
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#f59e0b';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 4;
  const text = '\u{1F4AC} ' + (it.comment.length > 25 ? it.comment.substring(0, 25) + '...' : it.comment);
  ctx.fillText(text, bounds.x, bounds.y - 12);
  offsetBadge = ctx.measureText(text).width + 8;
  ctx.restore();
}

// Draw background badge
if (it.isBackground) {
  ctx.save();
  const bounds = getItemBounds(it);
  ctx.font = '10px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#10b981'; // Green
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 4;
  ctx.fillText('\u{1F5BC} BG', bounds.x + offsetBadge, bounds.y - 12);
  ctx.restore();
}
  }

  function storeOriginalPositions(it) {
it.originalX = it.x;
it.originalY = it.y;
if (it.kind === 'arrow' || it.kind === 'line') {
  it.originalX1 = it.x1;
  it.originalY1 = it.y1;
  it.originalX2 = it.x2;
  it.originalY2 = it.y2;
} else if (it.kind === 'pen') {
  it.originalPoints = it.points.map(p => ({ ...p }));
} else if (it.kind === 'text') {
  it.originalSize = it.size || 16;
  const bounds = getItemBounds(it);
  it.originalH = bounds.h;
} else {
  it.originalW = it.w;
  it.originalH = it.h;
}
if (it.kind === 'group' && it.items) {
  it.items.forEach(storeOriginalPositions);
}
  }

  function applyDragShift(it, shiftX, shiftY) {
if (it.kind === 'arrow' || it.kind === 'line') {
  it.x1 = it.originalX1 + shiftX;
  it.y1 = it.originalY1 + shiftY;
  it.x2 = it.originalX2 + shiftX;
  it.y2 = it.originalY2 + shiftY;
  it.x = it.x1;
  it.y = it.y1;
} else if (it.kind === 'pen') {
  it.points = it.originalPoints.map(p => ({
    x: p.x + shiftX,
    y: p.y + shiftY
  }));
} else if (it.kind === 'group') {
  it.x = it.originalX + shiftX;
  it.y = it.originalY + shiftY;
  it.items.forEach(child => applyDragShift(child, shiftX, shiftY));
} else {
  it.x = it.originalX + shiftX;
  it.y = it.originalY + shiftY;
}
  }

  function applyGroupResize(it, scaleX, scaleY, parentX, parentY) {
if (it.kind === 'group') {
  it.w = it.originalW * scaleX;
  it.h = it.originalH * scaleY;
  it.items.forEach(child => applyGroupResize(child, scaleX, scaleY, parentX, parentY));
} else if (it.kind === 'arrow' || it.kind === 'line') {
  it.x1 = parentX + (it.originalX1 - parentX) * scaleX;
  it.y1 = parentY + (it.originalY1 - parentY) * scaleY;
  it.x2 = parentX + (it.originalX2 - parentX) * scaleX;
  it.y2 = parentY + (it.originalY2 - parentY) * scaleY;
  it.x = it.x1;
  it.y = it.y1;
} else if (it.kind === 'pen') {
  it.points = it.originalPoints.map(p => ({
    x: parentX + (p.x - parentX) * scaleX,
    y: parentY + (p.y - parentY) * scaleY
  }));
} else if (it.kind === 'text') {
  it.x = parentX + (it.originalX - parentX) * scaleX;
  it.y = parentY + (it.originalY - parentY) * scaleY;
  it.size = Math.max(12, Math.round(it.originalSize * scaleY));
} else {
  it.x = parentX + (it.originalX - parentX) * scaleX;
  it.y = parentY + (it.originalY - parentY) * scaleY;
  it.w = it.originalW * scaleX;
  it.h = it.originalH * scaleY;
}
  }

  const offsetItem = (it, dx, dy) => {
if (it.kind === 'rect' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'text' || it.kind === 'image' || it.kind === 'video' || it.kind === 'icon' || it.kind === 'webElement') {
  it.x += dx;
  it.y += dy;
} else if (it.kind === 'arrow' || it.kind === 'line') {
  it.x1 += dx;
  it.y1 += dy;
  it.x2 += dx;
  it.y2 += dy;
} else if (it.kind === 'pen') {
  it.points.forEach(p => {
    p.x += dx;
    p.y += dy;
  });
} else if (it.kind === 'group') {
  it.x += dx;
  it.y += dy;
  it.items.forEach(child => offsetItem(child, dx, dy));
}
  };

  function applyPropertyToItem(it, propName, value) {
if (propName === 'effects') {
  if (!it.effects) it.effects = [];
  if (value.action === 'add') {
    if (!it.effects.includes(value.effect)) {
      it.effects.push(value.effect);
    }
  } else if (value.action === 'remove') {
    it.effects = it.effects.filter(e => e !== value.effect);
  }
} else {
  it[propName] = value;
}

if (it.kind === 'group' && it.items) {
  it.items.forEach(child => applyPropertyToItem(child, propName, value));
}
  }

  function sketchPointerDown(e) {
const cvs = sketchCanvas;
if (!cvs) return;
const pos = sketchPointerPos(e);

// Check if we should pan: Spacebar pressed, Middle Click (1), or Right Click (2)
const shouldPan = spacePressed || e.button === 1 || e.button === 2;
if (shouldPan) {
  isPanning = true;
  panStart = { x: e.clientX, y: e.clientY };
  panOffsetStart = { x: panX, y: panY };
  sketchCanvas.style.cursor = 'grabbing';
  return;
}

cvs.setPointerCapture(e.pointerId);

if (sketchTool === 'select') {
  // 1. Check if resize handle is clicked (only when exactly 1 item is selected)
  if (selectedItems.length === 1 && isNearResizeHandle(pos, selectedItems[0])) {
    isResizing = true;
    const it = selectedItems[0];
    storeOriginalPositions(it);
    sketchRedraw();
    return;
  }
  
  // 2. Check if clicked an item
  const clicked = findItemAt(pos);
  if (clicked) {
    if (e.shiftKey) {
      // Toggle item in multi-select
      const idx = selectedItems.indexOf(clicked);
      if (idx === -1) {
        selectedItems.push(clicked);
      } else {
        selectedItems.splice(idx, 1);
      }
    } else {
      // Regular select (if item is already in selection, keep selection for dragging)
      if (!selectedItems.includes(clicked)) {
        selectedItems = [clicked];
      }
    }
    
    if (selectedItems.length === 1) {
      const active = selectedItems[0];
      closeCssEditor();
      
      if (!active.effects) {
        active.effects = active.effect && active.effect !== 'none' ? [active.effect] : [];
      }
      renderActiveEffectsBadges(active);
      
      sketchRoundnessInput.value = active.borderRadius || 0;
      sketchRotateInput.value = active.rotation || 0;
      sketchRotateVal.textContent = (active.rotation || 0) + '\xB0';
      if (active.color && active.color !== 'transparent') {
        sketchColorInput.value = active.color;
      }
      sketchFillTypeInput.value = active.fillType || 'none';
      sketchFillColorInput.value = active.fillColor || '#3b82f6';
      sketchFillColor2Input.value = active.fillColor2 || '#1d4ed8';
      sketchCommentInput.value = active.comment || '';
      
      // Determine if the current colors match any preset
      let matchedPreset = 'custom';
      for (const key in GRADIENT_PRESETS) {
        if (GRADIENT_PRESETS[key].c1 === active.fillColor && GRADIENT_PRESETS[key].c2 === active.fillColor2) {
          matchedPreset = key;
          break;
        }
      }
      sketchGradientPreset.value = matchedPreset;
      
      updateFillColorVisibility();
      if (active.kind === 'text') {
        sketchFontInput.value = active.fontFamily || "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      }
      if (active.kind === 'image' || active.kind === 'video') {
        document.getElementById('sketchMaskLabel').style.display = 'inline-block';
        document.getElementById('sketchMask').style.display = 'inline-block';
        document.getElementById('sketchMask').value = active.mask || 'none';
      } else {
        document.getElementById('sketchMaskLabel').style.display = 'none';
        document.getElementById('sketchMask').style.display = 'none';
      }
      
      // Sync glassmorphism and shadow values
      if (sketchGlassColorInput) sketchGlassColorInput.value = active.glassColor || '#ffffff';
      if (sketchGlassOpacityInput) sketchGlassOpacityInput.value = active.glassOpacity !== undefined ? active.glassOpacity : 0.12;
      if (sketchShadowDirInput) sketchShadowDirInput.value = active.shadowDir || 'all';
      if (sketchShadowBlurInput) sketchShadowBlurInput.value = active.shadowBlur !== undefined ? active.shadowBlur : 10;
      if (sketchShadowColorInput) sketchShadowColorInput.value = active.shadowColor || '#000000';
      updateEffectControlsVisibility();
      updateTextFormatButtons();
    } else {
      closeCssEditor();
      document.getElementById('sketchMaskLabel').style.display = 'none';
      document.getElementById('sketchMask').style.display = 'none';
      if (sketchEffectInput) sketchEffectInput.value = '';
      renderActiveEffectsBadges(null);
      updateTextFormatButtons();
    }

    // Setup drag offsets for all selected items
    isResizing = false;
    dragStartMouse = pos;
    selectedItems.forEach(it => {
      storeOriginalPositions(it);
    });
  } else {
    // Clicked empty space
    selectedItems = [];
    isResizing = false;
    closeCssEditor();
    sketchCommentInput.value = '';
    sketchFillTypeInput.value = 'none';
    sketchEffectInput.value = '';
    updateFillColorVisibility();
    renderActiveEffectsBadges(null);
    document.getElementById('sketchMaskLabel').style.display = 'none';
    document.getElementById('sketchMask').style.display = 'none';

    // Start drag selection box
    isSelectingBox = true;
    selectionBoxStart = pos;
    selectionBoxEnd = pos;
  }
  sketchRedraw();
  return;
}

if (sketchTool === 'text') {
  textAnchor = pos;
  if (!textModalOpen) {
    showSketchTextModal();
  } else {
    sketchRedraw(); // Move the visual indicator dot!
  }
  return;
}
if (sketchTool === 'pen' || sketchTool === 'eraser') {
  drawingItem = {
    kind: 'pen',
    points: [pos],
    color: sketchTool === 'eraser' ? '#151515' : sketchColor,
    size: sketchTool === 'eraser' ? sketchSize * 8 : sketchSize,
    effect: sketchEffectInput.value,
    comment: '',
    isEraser: sketchTool === 'eraser'
  };
} else if (sketchTool === 'rect') {
  drawingItem = { kind: 'rect', x: pos.x, y: pos.y, w: 0, h: 0, color: sketchColor, size: sketchSize, borderRadius: sketchRoundness, fillType: sketchFillTypeInput.value, fillColor: sketchFillColorInput.value, fillColor2: sketchFillColor2Input.value, effect: sketchEffectInput.value, comment: '' };
} else if (sketchTool === 'circle') {
  drawingItem = { kind: 'circle', x: pos.x, y: pos.y, w: 0, h: 0, color: sketchColor, size: sketchSize, fillType: sketchFillTypeInput.value, fillColor: sketchFillColorInput.value, fillColor2: sketchFillColor2Input.value, effect: sketchEffectInput.value, comment: '' };
} else if (sketchTool === 'triangle') {
  drawingItem = { kind: 'triangle', x: pos.x, y: pos.y, w: 0, h: 0, color: sketchColor, size: sketchSize, borderRadius: sketchRoundness, fillType: sketchFillTypeInput.value, fillColor: sketchFillColorInput.value, fillColor2: sketchFillColor2Input.value, effect: sketchEffectInput.value, comment: '' };
} else if (sketchTool === 'capsule') {
  drawingItem = { kind: 'capsule', x: pos.x, y: pos.y, w: 0, h: 0, color: sketchColor, size: sketchSize, fillType: sketchFillTypeInput.value, fillColor: sketchFillColorInput.value, fillColor2: sketchFillColor2Input.value, effect: sketchEffectInput.value, comment: '' };
} else if (sketchTool === 'line') {
  drawingItem = { kind: 'line', x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y, color: sketchColor, size: sketchSize, effect: sketchEffectInput.value, comment: '' };
} else if (sketchTool === 'arrow') {
  drawingItem = { kind: 'arrow', x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y, color: sketchColor, size: sketchSize, effect: sketchEffectInput.value, comment: '' };
}
sketchRedraw();
  }

  function sketchPointerMove(e) {
if (isPanning && panStart && panOffsetStart) {
  const dx = e.clientX - panStart.x;
  const dy = e.clientY - panStart.y;
  panX = panOffsetStart.x + dx;
  panY = panOffsetStart.y + dy;
  if (e.buttons === 2) {
    hasDraggedRight = true;
  }
  sketchRedraw();
  return;
}

const pos = sketchPointerPos(e);

if (sketchTool === 'select') {
  if (isSelectingBox) {
    selectionBoxEnd = pos;
    const boxX = Math.min(selectionBoxStart.x, selectionBoxEnd.x);
    const boxY = Math.min(selectionBoxStart.y, selectionBoxEnd.y);
    const boxW = Math.abs(selectionBoxEnd.x - selectionBoxStart.x);
    const boxH = Math.abs(selectionBoxEnd.y - selectionBoxStart.y);
    const boxRect = { x: boxX, y: boxY, w: boxW, h: boxH };

    const newSelection = [];
    for (const it of sketchItems) {
      const itemBounds = getItemBounds(it);
      if (rectsIntersect(boxRect, itemBounds)) {
        newSelection.push(it);
      }
    }
    selectedItems = newSelection;
    sketchRedraw();
    return;
  }

  if (selectedItems.length === 0 || (!isResizing && e.buttons !== 1)) {
    updateCanvasCursor(e);
  }
  if (e.buttons !== 1) return;

  if (isResizing && selectedItems.length === 1) {
    const it = selectedItems[0];
    if (it.isBackground) return;
    if (it.kind === 'rect' || it.kind === 'image' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'icon' || it.kind === 'webElement') {
      it.w = pos.x - it.x;
      it.h = pos.y - it.y;
      if (it.kind === 'webElement') { it._svgImgReady = false; it._svgImgElement = null; }
    } else if (it.kind === 'arrow' || it.kind === 'line') {
      it.x2 = pos.x;
      it.y2 = pos.y;
    } else if (it.kind === 'text') {
     
      const newH = pos.y - it.originalY;
      const scale = it.originalH > 0 ? (newH / it.originalH) : 1;
      it.size = Math.max(12, Math.round(it.originalSize * scale));
    } else if (it.kind === 'pen') {
      const newW = pos.x - it.originalX;
      const newH = pos.y - it.originalY;
      const scaleX = it.originalW > 0 ? (newW / it.originalW) : 1;
      const scaleY = it.originalH > 0 ? (newH / it.originalH) : 1;
      it.points = it.originalPoints.map(p => ({
        x: it.originalX + (p.x - it.originalX) * scaleX,
        y: it.originalY + (p.y - it.originalY) * scaleY
      }));
    } else if (it.kind === 'group') {
      it.w = pos.x - it.x;
      it.h = pos.y - it.y;
      const scaleX = it.originalW > 0 ? (it.w / it.originalW) : 1;
      const scaleY = it.originalH > 0 ? (it.h / it.originalH) : 1;
      it.items.forEach(child => applyGroupResize(child, scaleX, scaleY, it.x, it.y));
    }
  } else {
    // Drag all selected items
    const shiftX = pos.x - dragStartMouse.x;
    const shiftY = pos.y - dragStartMouse.y;
    selectedItems.forEach(it => {
      if (it.isBackground) return;
      applyDragShift(it, shiftX, shiftY);
    });
  }
  sketchRedraw();
  return;
}

if (!drawingItem) return;
if (drawingItem.kind === 'pen') {
  drawingItem.points.push(pos);
} else if (drawingItem.kind === 'rect' || drawingItem.kind === 'circle' || drawingItem.kind === 'triangle' || drawingItem.kind === 'capsule') {
  drawingItem.w = pos.x - drawingItem.x;
  drawingItem.h = pos.y - drawingItem.y;
} else if (drawingItem.kind === 'arrow' || drawingItem.kind === 'line') {
  drawingItem.x2 = pos.x;
  drawingItem.y2 = pos.y;
}
sketchRedraw();
  }

  function normalizeItemCoords(it) {
if (it && it.w !== undefined && it.h !== undefined && it.kind !== 'group') {
  if (it.w < 0) {
    it.x += it.w;
    it.w = Math.abs(it.w);
  }
  if (it.h < 0) {
    it.y += it.h;
    it.h = Math.abs(it.h);
  }
}
  }

  function sketchPointerUp(e) {
if (isPanning) {
  isPanning = false;
  updateCanvasCursor(e);
  return;
}

if (sketchTool === 'select') {
  if (isResizing || selectedItems.length > 0) {
    pushCanvasState();
    selectedItems.forEach(normalizeItemCoords);
  }
  isResizing = false;
  isSelectingBox = false;
  sketchRedraw();
  return;
}
const cur = drawingItem;
drawingItem = null;
if (!cur) return;
normalizeItemCoords(cur);
pushCanvasState();
sketchItems.push(JSON.parse(JSON.stringify(cur)));
sketchRedraw();
  }

  function recalcBackgroundAspect() {
backgroundAspect = null;
for (const item of sketchItems) {
  if (item.isBackground) {
    const asp = getImageAspectFromItem(item);
    if (asp) {
      backgroundAspect = asp;
      if (item.w && item.h) {
        baseCanvasWidth = item.w;
        baseCanvasHeight = item.h;
      }
      break;
    }
  }
}
const hasBg = sketchItems.some(it => it.isBackground);
if (!hasBg) {
  baseCanvasWidth = 1440;
  baseCanvasHeight = 900;
}
  }

  function sketchUndoFn() {
if (undoStack.length === 0) return;
const currentState = JSON.stringify(stripCircularRefs(sketchItems));
redoStack.push(currentState);
const prevState = JSON.parse(undoStack.pop());
sketchItems.length = 0;
sketchItems.push(...prevState);
selectedItems = [];
recalcBackgroundAspect();
sketchRedraw();
triggerAutoSave();
  }

  function sketchRedoFn() {
if (redoStack.length === 0) return;
const currentState = JSON.stringify(stripCircularRefs(sketchItems));
undoStack.push(currentState);
const nextState = JSON.parse(redoStack.pop());
sketchItems.length = 0;
sketchItems.push(...nextState);
selectedItems = [];
recalcBackgroundAspect();
sketchRedraw();
triggerAutoSave();
  }

  function sketchClearFn() {
if (sketchItems.length === 0) return;
pushCanvasState();
sketchItems.length = 0;
selectedItems = [];
backgroundAspect = null;
sketchRedraw();
  }

  function showSketchTextModal() {
if (textModalOpen) return;
textModalOpen = true;
const existing = document.getElementById('sketchTextModal');
if (existing) existing.remove();
const modal = document.createElement('div');
modal.className = 'sketch-text-modal';
modal.id = 'sketchTextModal';
modal.innerHTML = '<label>Enter text:</label><input type="text" id="sketchTextInput" autofocus placeholder="Type here..."><div class="modal-btns"><button id="sketchTextCancel">Cancel</button><button id="sketchTextOk">Add Text</button></div>';
document.body.appendChild(modal);
const input = document.getElementById('sketchTextInput');
input.focus();
document.getElementById('sketchTextCancel').onclick = closeSketchTextModal;
document.getElementById('sketchTextOk').onclick = submitSketchText;
input.onkeydown = function(e) { if (e.key === 'Enter') submitSketchText(); if (e.key === 'Escape') closeSketchTextModal(); };
  }

  function closeSketchTextModal() {
textModalOpen = false;
textAnchor = null;
const el = document.getElementById('sketchTextModal');
if (el) el.remove();
sketchRedraw();
  }

  function submitSketchText() {
const input = document.getElementById('sketchTextInput');
const text = input ? input.value.trim() : '';
if (!text || !textAnchor) { closeSketchTextModal(); return; }
sketchItems.push({
  kind: 'text',
  x: textAnchor.x, y: textAnchor.y,
  text: text,
  color: (sketchColor === 'transparent' ? (sketchColorInput.value || '#ffffff') : sketchColor),
  size: Number(sketchFontSizeInput.value) || 24,
  fontFamily: sketchFontInput.value,
  fontWeight: sketchTextBoldBtn.classList.contains('active') ? 'bold' : 'normal',
  fontStyle: sketchTextItalicBtn.classList.contains('active') ? 'italic' : 'normal',
  underline: sketchTextUnderlineBtn.classList.contains('active'),
  effect: sketchEffectInput.value,
  comment: ''
});
textAnchor = null;
closeSketchTextModal();
sketchRedraw();
  }

  function editTextElement(item) {
if (textModalOpen) return;
textModalOpen = true;
const existing = document.getElementById('sketchTextModal');
if (existing) existing.remove();

const modal = document.createElement('div');
modal.className = 'sketch-text-modal';
modal.id = 'sketchTextModal';
modal.innerHTML = '<label>Edit text:</label>' +
  '<input type="text" id="sketchTextInput" autofocus placeholder="Type here...">' +
  '<div class="modal-btns">' +
    '<button id="sketchTextCancel">Cancel</button>' +
    '<button id="sketchTextOk">Save</button>' +
  '</div>';
document.body.appendChild(modal);

const input = document.getElementById('sketchTextInput');
input.value = item.text || '';
input.focus();
input.select();

const saveChanges = () => {
  const newText = input.value.trim();
  if (newText) {
    pushCanvasState();
    item.text = newText;
    sketchRedraw();
  }
  closeSketchTextModal();
};

document.getElementById('sketchTextCancel').onclick = closeSketchTextModal;
document.getElementById('sketchTextOk').onclick = saveChanges;

input.onkeydown = function(e) {
  if (e.key === 'Enter') saveChanges();
  if (e.key === 'Escape') closeSketchTextModal();
};
  }

  function showCustomPromptModal(labelText, defaultValue, placeholderText, onConfirm, onCancel) {
const existing = document.getElementById('sketchPromptModal');
if (existing) existing.remove();

const modal = document.createElement('div');
modal.className = 'sketch-text-modal';
modal.id = 'sketchPromptModal';
modal.innerHTML = '<label>' + labelText + '</label>' +
  '<input type="text" id="sketchPromptInput" value="' + defaultValue + '" autofocus placeholder="' + placeholderText + '">' +
  '<div class="modal-btns">' +
    '<button id="sketchPromptCancel">Cancel</button>' +
    '<button id="sketchPromptOk" style="background:var(--accent);color:#fff;">OK</button>' +
  '</div>';
document.body.appendChild(modal);

const input = document.getElementById('sketchPromptInput');
input.focus();
input.select();

const closeModal = () => {
  modal.remove();
  if (onCancel) onCancel();
};

document.getElementById('sketchPromptCancel').onclick = closeModal;
document.getElementById('sketchPromptOk').onclick = () => {
  const val = input.value.trim();
  if (val) {
    onConfirm(val);
  }
  closeModal();
};

input.onkeydown = (e) => {
  if (e.key === 'Enter') {
    const val = input.value.trim();
    if (val) onConfirm(val);
    closeModal();
  }
  if (e.key === 'Escape') {
    closeModal();
  }
};
  }

  function showConfirmModal(message, onConfirm) {
const existing = document.getElementById('sketchConfirmModal');
if (existing) existing.remove();

const modal = document.createElement('div');
modal.className = 'sketch-text-modal';
modal.id = 'sketchConfirmModal';
modal.innerHTML = '<label>' + message + '</label>' +
  '<div class="modal-btns" style="margin-top:15px;">' +
    '<button id="sketchConfirmCancel">Cancel</button>' +
    '<button id="sketchConfirmOk" style="background:#ef4444;color:#fff;">Delete</button>' +
  '</div>';
document.body.appendChild(modal);

const closeModal = () => {
  modal.remove();
};

document.getElementById('sketchConfirmCancel').onclick = closeModal;
document.getElementById('sketchConfirmOk').onclick = () => {
  onConfirm();
  closeModal();
};
  }

  const ICONS_LIST = [
{ name: 'home', path: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10' },
{ name: 'search', path: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.35-4.35' },
{ name: 'settings', path: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.1a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z M12 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z' },
{ name: 'user', path: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
{ name: 'heart', path: 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z' },
{ name: 'star', path: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' },
{ name: 'bell', path: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9 M13.73 21a2 2 0 0 1-3.46 0' },
{ name: 'mail', path: 'M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z M22 6l-10 7L2 6' },
{ name: 'phone', path: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z' },
{ name: 'lock', path: 'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2z M7 11V7a5 5 0 0 1 10 0v4' },
{ name: 'unlock', path: 'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2z M7 11V7a5 5 0 0 1 9.9-1' },
{ name: 'edit', path: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7 M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4z' },
{ name: 'trash', path: 'M3 6h18 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M10 11v6 M14 11v6' },
{ name: 'plus', path: 'M12 5v14 M5 12h14' },
{ name: 'minus', path: 'M5 12h14' },
{ name: 'check', path: 'M20 6L9 17l-5-5' },
{ name: 'close', path: 'M18 6L6 18 M6 6l12 12' },
{ name: 'menu', path: 'M3 12h18 M3 6h18 M3 18h18' },
{ name: 'info', path: 'M12 16v-4 M12 8h.01 M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0z' },
{ name: 'alert', path: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01' },
{ name: 'arrow-left', path: 'M19 12H5 M12 19l-7-7 7-7' },
{ name: 'arrow-right', path: 'M5 12h14 M12 5l7 7-7 7' },
{ name: 'arrow-up', path: 'M12 19V5 M5 12l7-7 7 7' },
{ name: 'arrow-down', path: 'M12 5v14 M19 12l-7 7-7-7' },
{ name: 'chevron-left', path: 'M15 18l-6-6 6-6' },
{ name: 'chevron-right', path: 'M9 18l6-6-6-6' },
{ name: 'chevron-up', path: 'M18 15l-6-6-6 6' },
{ name: 'chevron-down', path: 'M6 9l6 6 6-6' },
{ name: 'cart', path: 'M9 21a1 1 0 1 0 0 2 1 1 0 0 0 0-2z M20 21a1 1 0 1 0 0 2 1 1 0 0 0 0-2z M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6' },
{ name: 'share', path: 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8 M16 6l-4-4-4 4 M12 2v13' },
{ name: 'download', path: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3' },
{ name: 'upload', path: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12' },
{ name: 'calendar', path: 'M19 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z M16 2v4 M8 2v4 M3 10h18' },
{ name: 'globe', path: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' },
{ name: 'filter', path: 'M22 3H2l8 9.46V19l4 2v-8.54L22 3z' }
  ];

  function showIconPickerModal() {
const existing = document.getElementById('sketchIconModal');
if (existing) existing.remove();

const modal = document.createElement('div');
modal.className = 'sketch-text-modal';
modal.id = 'sketchIconModal';
modal.style.width = '380px';
modal.style.maxHeight = '450px';
modal.style.overflow = 'hidden';
modal.style.display = 'flex';
modal.style.flexDirection = 'column';

let gridHtml = '<div class="icon-picker-grid" style="display:grid;grid-template-columns:repeat(5, 1fr);gap:10px;overflow-y:auto;padding:10px;max-height:300px;">';

ICONS_LIST.forEach((ico, idx) => {
  gridHtml += '<div class="icon-picker-item" data-idx="' + idx + '" title="' + ico.name + '">' +
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;">' +
      '<path d="' + ico.path + '"></path>' +
    '</svg>' +
  '</div>';
});
gridHtml += '</div>';

modal.innerHTML = '<label style="margin-bottom:10px;font-weight:bold;display:block;">Select Icon to Insert:</label>' +
  gridHtml +
  '<div class="modal-btns" style="margin-top:15px;flex-shrink:0;">' +
    '<button id="sketchIconCancel">Cancel</button>' +
  '</div>';

document.body.appendChild(modal);

const closeModal = () => {
  modal.remove();
};

document.getElementById('sketchIconCancel').onclick = closeModal;

modal.querySelectorAll('.icon-picker-item').forEach(item => {
  item.onclick = () => {
    const idx = parseInt(item.getAttribute('data-idx'));
    const selectedIcon = ICONS_LIST[idx];
    insertIconToCanvas(selectedIcon);
    closeModal();
  };
});
  }

  function insertIconToCanvas(iconObj) {
pushCanvasState();
const size = 48;
const item = {
  kind: 'icon',
  name: iconObj.name,
  svgPath: iconObj.path,
  x: (baseCanvasWidth - size) / 2,
  y: (baseCanvasHeight - size) / 2,
  w: size,
  h: size,
  color: sketchColor,
  size: sketchSize,
  comment: '',
  effects: []
};
sketchItems.push(item);
selectedItems = [item];
sketchTool = 'select';
document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(b) {
  b.classList.toggle('active', b.getAttribute('data-tool') === 'select');
});
updateCanvasCursor();
sketchRedraw();
  }

  // Zoom Actions via Mouse Wheel / Trackpad Scroll
  sketchCanvas.addEventListener('wheel', function(e) {
e.preventDefault();
const zoomFactor = 0.05;
if (e.deltaY < 0) {
  zoomScale = Math.min(3.0, zoomScale + zoomFactor);
} else {
  zoomScale = Math.max(0.4, zoomScale - zoomFactor);
}
zoomPercentText.textContent = '\u{1F50D} ' + Math.round(zoomScale * 100) + '%';
sketchRedraw();
  }, { passive: false });

  zoomPercentText.addEventListener('click', () => {
zoomScale = 1.0;
zoomPercentText.textContent = '\u{1F50D} 100%';
sketchRedraw();
  });

  // Group / Ungroup Actions
  sketchGroupBtn.addEventListener('click', () => {
if (selectedItems.length <= 1) return;

// Compute bounding box for the group
const bounds = selectedItems.reduce((acc, it) => {
  const b = getItemBounds(it);
  const x2 = b.x + b.w;
  const y2 = b.y + b.h;
  acc.minX = Math.min(acc.minX, b.x, x2);
  acc.minY = Math.min(acc.minY, b.y, y2);
  acc.maxX = Math.max(acc.maxX, b.x, x2);
  acc.maxY = Math.max(acc.maxY, b.y, y2);
  return acc;
}, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

const group = {
  kind: 'group',
  x: bounds.minX,
  y: bounds.minY,
  w: bounds.maxX - bounds.minX,
  h: bounds.maxY - bounds.minY,
  items: [...selectedItems]
};

// Remove group members from main list and insert group
selectedItems.forEach(it => {
  const idx = sketchItems.indexOf(it);
  if (idx !== -1) sketchItems.splice(idx, 1);
});

sketchItems.push(group);
selectedItems = [group];
sketchRedraw();
  });

  sketchUngroupBtn.addEventListener('click', () => {
if (selectedItems.length !== 1 || selectedItems[0].kind !== 'group') return;
const group = selectedItems[0];

// Remove group and add its children back to the canvas
const idx = sketchItems.indexOf(group);
if (idx !== -1) {
  sketchItems.splice(idx, 1);
  sketchItems.push(...group.items);
  selectedItems = [...group.items];
}
sketchRedraw();
  });

  const sketchResizeObserver = new ResizeObserver(function() { sketchRedraw(); });
  sketchResizeObserver.observe(canvasViewport || sketchWrap);

  document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(btn) {
btn.addEventListener('click', function() {
  document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(b) { b.classList.remove('active'); });
  btn.classList.add('active');
  sketchTool = btn.getAttribute('data-tool');
  updateCanvasCursor();
  sketchRedraw();
});
  });

  sketchColorInput.addEventListener('input', function(e) {
sketchColor = e.target.value;
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'color', e.target.value);
});
sketchRedraw();
  });
  
  sketchSizeInput.addEventListener('input', function(e) {
sketchSize = Number(e.target.value);
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'size', Number(e.target.value));
});
sketchRedraw();
  });

  const sketchTransparentBorderBtn = document.getElementById('sketchTransparentBorder');
  sketchTransparentBorderBtn.addEventListener('click', () => {
pushCanvasState();
const allTransparent = selectedItems.length > 0 && selectedItems.every(it => it.color === 'transparent');

if (allTransparent) {
  const restoreColor = sketchColorInput.value || '#ffffff';
  sketchColor = restoreColor;
  selectedItems.forEach(it => {
    applyPropertyToItem(it, 'color', restoreColor);
  });
} else {
  sketchColor = 'transparent';
  selectedItems.forEach(it => {
    applyPropertyToItem(it, 'color', 'transparent');
  });
}
sketchRedraw();
  });
  
  sketchRoundnessInput.addEventListener('input', function(e) {
sketchRoundness = Number(e.target.value);
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'borderRadius', sketchRoundness);
});
sketchRedraw();
  });

  sketchRotateInput.addEventListener('input', function(e) {
const val = Number(e.target.value);
sketchRotateVal.textContent = val + '\xB0';
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'rotation', val);
});
sketchRedraw();
  });
  sketchRotateInput.addEventListener('change', () => pushCanvasState());
  
  sketchFillTypeInput.addEventListener('change', function(e) {
const val = e.target.value;
updateFillColorVisibility();

if (val === 'image') {
  sketchImageInput.click();
} else if (val === 'video') {
  sketchVideoInput.click();
}

selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fillType', val);
});
sketchRedraw();
  });

  sketchFillColorInput.addEventListener('input', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fillColor', e.target.value);
});
sketchRedraw();
  });

  sketchFillColor2Input.addEventListener('input', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fillColor2', e.target.value);
});
sketchRedraw();
  });

  sketchGradientPreset.addEventListener('change', function(e) {
const preset = e.target.value;
if (preset !== 'custom' && GRADIENT_PRESETS[preset]) {
  const colors = GRADIENT_PRESETS[preset];
  sketchFillColorInput.value = colors.c1;
  sketchFillColor2Input.value = colors.c2;
}
updateFillColorVisibility();
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fillColor', sketchFillColorInput.value);
  applyPropertyToItem(it, 'fillColor2', sketchFillColor2Input.value);
});
sketchRedraw();
  });

  sketchCommentInput.addEventListener('input', function(e) {
if (selectedItems.length === 1) {
  selectedItems[0].comment = e.target.value;
  sketchRedraw();
}
  });

  sketchMaskInput.addEventListener('change', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'mask', e.target.value);
});
sketchRedraw();
  });

  function loadVideoItem(file, dataUrl) {
const video = document.createElement('video');
video.src = dataUrl;
video.autoplay = true;
video.loop = true;
video.muted = true;
video.playsInline = true;

video.onloadeddata = function() {
  video.play().catch(err => console.log('Video play failed:', err));
  
  const maxW = baseCanvasWidth * 0.6;
  const maxH = baseCanvasHeight * 0.6;
  let w = video.videoWidth || 320;
  let h = video.videoHeight || 240;
  if (w > maxW) { h = h * (maxW / w); w = maxW; }
  if (h > maxH) { w = w * (maxH / h); h = maxH; }
  
  const item = {
    kind: 'video',
    x: (baseCanvasWidth - w) / 2,
    y: (baseCanvasHeight - h) / 2,
    w: w,
    h: h,
    content: dataUrl,
    videoElement: video,
    effect: sketchEffectInput.value,
    comment: '',
    assetPath: 'rudra-assets/' + file.name,
    mask: 'none'
  };
  
  sketchItems.push(item);
  selectedItems = [item];
  sketchTool = 'select';
  document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(b) {
    b.classList.toggle('active', b.getAttribute('data-tool') === 'select');
  });
  updateCanvasCursor();
  sketchRedraw();
  startAnimLoopIfNeeded();
  
  // Auto-save video asset to workspace rudra-assets directory!
  vscode.postMessage({
    type: 'saveAsset',
    name: file.name,
    data: dataUrl
  });
};
  }

  sketchAddVideo.addEventListener('click', () => {
sketchVideoInput.click();
  });

  sketchVideoInput.addEventListener('change', (e) => {
const file = e.target.files?.[0];
if (file) {
  const reader = new FileReader();
  reader.onload = function(event) {
    const dataUrl = event.target.result;
    
    // Check if we have selected shapes to apply this video as a fill
    const selectedShapes = selectedItems.filter(it => it.kind === 'rect' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule');
    if (selectedShapes.length > 0) {
      selectedShapes.forEach(it => {
        it.fillType = 'video';
        it.fillVideo = dataUrl;
        it.videoElement = null; // force reload
        it.assetPath = 'rudra-assets/' + file.name;
      });
      startAnimLoopIfNeeded();
      sketchRedraw();
      
      // Save asset to workspace
      vscode.postMessage({ type: 'saveAsset', name: file.name, data: dataUrl });
      e.target.value = '';
      return;
    }

    loadVideoItem(file, dataUrl);
    e.target.value = '';
  };
  reader.readAsDataURL(file);
} else {
  e.target.value = '';
}
  });

  // Font selector change
  sketchFontInput.addEventListener('change', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fontFamily', e.target.value);
});
sketchRedraw();
  });

  sketchFontSizeInput.addEventListener('input', function(e) {
const val = Math.max(8, Number(e.target.value));
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'size', val);
});
sketchRedraw();
  });
  sketchFontSizeInput.addEventListener('change', () => pushCanvasState());

  sketchTextBoldBtn.addEventListener('click', function() {
pushCanvasState();
const allBold = selectedItems.length > 0 && selectedItems.every(it => it.fontWeight === 'bold');
const newVal = allBold ? 'normal' : 'bold';
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fontWeight', newVal);
});
updateTextFormatButtons();
sketchRedraw();
  });

  sketchTextItalicBtn.addEventListener('click', function() {
pushCanvasState();
const allItalic = selectedItems.length > 0 && selectedItems.every(it => it.fontStyle === 'italic');
const newVal = allItalic ? 'normal' : 'italic';
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'fontStyle', newVal);
});
updateTextFormatButtons();
sketchRedraw();
  });

  sketchTextUnderlineBtn.addEventListener('click', function() {
pushCanvasState();
const allUnderline = selectedItems.length > 0 && selectedItems.every(it => it.underline);
const newVal = !allUnderline;
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'underline', newVal);
});
updateTextFormatButtons();
sketchRedraw();
  });

  const sketchToggleRulerBtn = document.getElementById('sketchToggleRuler');
  sketchToggleRulerBtn.addEventListener('click', () => {
showRuler = !showRuler;
sketchToggleRulerBtn.textContent = showRuler ? '\u{1F4CF} Ruler: ON' : '\u{1F4CF} Ruler: OFF';
sketchToggleRulerBtn.style.background = showRuler ? '#2a3a5a' : 'none';
sketchRedraw();
  });

  function updateTextFormatButtons() {
const active = selectedItems.length === 1 ? selectedItems[0] : null;
if (active && active.kind === 'text') {
  sketchTextBoldBtn.classList.toggle('active', active.fontWeight === 'bold');
  sketchTextItalicBtn.classList.toggle('active', active.fontStyle === 'italic');
  sketchTextUnderlineBtn.classList.toggle('active', !!active.underline);
  sketchFontSizeInput.value = active.size || 16;
} else {
  sketchTextBoldBtn.classList.remove('active');
  sketchTextItalicBtn.classList.remove('active');
  sketchTextUnderlineBtn.classList.remove('active');
}
  }

  /* ===== CSS Editor Panel for webElement ===== */
  let cssEditorTarget = null;
  const cssEditorPanel = document.getElementById('cssEditorPanel');
  const ceCloseBtn = document.getElementById('ceCloseBtn');
  const ceBody = document.getElementById('ceBody');

  function openCssEditor(item) {
    if (!item || item.kind !== 'webElement') { closeCssEditor(); return; }
    cssEditorTarget = item;
    cssEditorPanel.classList.add('open');
    populateCssEditor(item);
  }
  function closeCssEditor() {
    cssEditorTarget = null;
    cssEditorPanel.classList.remove('open');
  }
  ceCloseBtn.addEventListener('click', closeCssEditor);

  function cssVal(v, fallback) {
    if (!v || v === '') return fallback || '';
    return v;
  }

  function populateCssEditor(item) {
    const c = item.css || {};
    document.getElementById('ceTag').textContent = '<' + (item.html || '').replace(/<(\w+).*/, '$1').substring(0, 20) + '>';

    setCeInput('ceBgColor', 'ceBgColorText', c.backgroundColor);
    setCeInput('ceColor', 'ceColorText', c.color);
    document.getElementById('ceBgImage').value = cssVal(c.backgroundImage);
    document.getElementById('ceBgSize').value = cssVal(c.backgroundSize);
    document.getElementById('ceFontFamily').value = cssVal(c.fontFamily);
    document.getElementById('ceFontSize').value = cssVal(c.fontSize);
    document.getElementById('ceFontWeight').value = cssVal(c.fontWeight);
    document.getElementById('ceLineHeight').value = cssVal(c.lineHeight);
    document.getElementById('ceLetterSpacing').value = cssVal(c.letterSpacing);
    document.getElementById('ceTextAlign').value = c.textAlign || '';
    document.getElementById('ceTextDecor').value = cssVal(c.textDecoration);
    document.getElementById('ceBorderWidth').value = cssVal(c.borderWidth, cssVal(c.borderTopWidth));
    document.getElementById('ceBorderStyle').value = cssVal(c.borderStyle, cssVal(c.borderTopStyle));
    setCeInput('ceBorderColor', 'ceBorderColorText', c.borderColor || c.borderTopColor);
    document.getElementById('ceBorderRadius').value = cssVal(c.borderRadius);
    document.getElementById('cePadding').value = cssVal(c.padding);
    document.getElementById('ceMargin').value = cssVal(c.margin);
    document.getElementById('ceBoxShadow').value = cssVal(c.boxShadow);
    document.getElementById('ceOpacity').value = cssVal(c.opacity, '1');
    document.getElementById('ceTransform').value = cssVal(c.transform);
    document.getElementById('ceDisplay').value = c.display || '';
    document.getElementById('ceOverflow').value = c.overflow || '';
    document.getElementById('ceFlexDir').value = c.flexDirection || '';
    document.getElementById('ceJustify').value = c.justifyContent || '';
    document.getElementById('ceAlignItems').value = c.alignItems || '';
    document.getElementById('ceGap').value = cssVal(c.gap);
  }

  function setCeInput(colorId, textId, val) {
    const colorEl = document.getElementById(colorId);
    const textEl = document.getElementById(textId);
    const rgb = parseRgbToHex(val);
    colorEl.value = rgb || '#000000';
    textEl.value = val || '';
  }

  function parseRgbToHex(str) {
    if (!str) return null;
    if (str.startsWith('#')) return str.length === 4 ? '#' + str[1]+str[1]+str[2]+str[2]+str[3]+str[3] : str;
    const m = str.match(new RegExp('rgba?\\\\(\\\\s*(\\\\d+)\\\\s*,\\\\s*(\\\\d+)\\\\s*,\\\\s*(\\\\d+)'));
    if (m) return '#' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('');
    return null;
  }

  function buildFullCssText(css) {
    return Object.entries(css).filter(([,v]) => v && v !== '').map(([k,v]) => {
      const prop = k.replace(/([A-Z])/g, '-$1').toLowerCase();
      return prop + ':' + v;
    }).join(';');
  }

  function invalidateSvgCache(it) {
    if (it) { it._svgImgReady = false; it._svgImgElement = null; it._svgRenderFailed = false; }
  }

  function onCssEditorChange(propName, value, cssKey) {
    if (!cssEditorTarget) return;
    pushCanvasState();
    if (!cssEditorTarget.css) cssEditorTarget.css = {};
    cssEditorTarget.css[cssKey] = value;
    cssEditorTarget.fullCssText = buildFullCssText(cssEditorTarget.css);
    invalidateSvgCache(cssEditorTarget);
    sketchRedraw();
  }

  // Background color
  document.getElementById('ceBgColor').addEventListener('input', function(e) {
    document.getElementById('ceBgColorText').value = e.target.value;
    onCssEditorChange('backgroundColor', e.target.value, 'backgroundColor');
  });
  document.getElementById('ceBgColorText').addEventListener('change', function(e) {
    document.getElementById('ceBgColor').value = parseRgbToHex(e.target.value) || '#000000';
    onCssEditorChange('backgroundColor', e.target.value, 'backgroundColor');
  });
  // Text color
  document.getElementById('ceColor').addEventListener('input', function(e) {
    document.getElementById('ceColorText').value = e.target.value;
    onCssEditorChange('color', e.target.value, 'color');
  });
  document.getElementById('ceColorText').addEventListener('change', function(e) {
    document.getElementById('ceColor').value = parseRgbToHex(e.target.value) || '#000000';
    onCssEditorChange('color', e.target.value, 'color');
  });
  // Border color
  document.getElementById('ceBorderColor').addEventListener('input', function(e) {
    document.getElementById('ceBorderColorText').value = e.target.value;
    onCssEditorChange('borderColor', e.target.value, 'borderTopColor');
  });
  document.getElementById('ceBorderColorText').addEventListener('change', function(e) {
    document.getElementById('ceBorderColor').value = parseRgbToHex(e.target.value) || '#000000';
    onCssEditorChange('borderColor', e.target.value, 'borderTopColor');
  });

  // Generic text/select inputs
  const ceSimpleMap = {
    ceBgImage: 'backgroundImage', ceBgSize: 'backgroundSize',
    ceFontFamily: 'fontFamily', ceFontSize: 'fontSize', ceFontWeight: 'fontWeight',
    ceLineHeight: 'lineHeight', ceLetterSpacing: 'letterSpacing',
    ceTextAlign: 'textAlign', ceTextDecor: 'textDecoration',
    ceBorderWidth: 'borderTopWidth', ceBorderStyle: 'borderTopStyle',
    ceBorderRadius: 'borderTopLeftRadius',
    cePadding: 'paddingTop', ceMargin: 'marginTop',
    ceBoxShadow: 'boxShadow', ceOpacity: 'opacity',
    ceTransform: 'transform', ceDisplay: 'display', ceOverflow: 'overflow',
    ceFlexDir: 'flexDirection', ceJustify: 'justifyContent',
    ceAlignItems: 'alignItems', ceGap: 'gap'
  };
  for (const [elId, cssKey] of Object.entries(ceSimpleMap)) {
    const el = document.getElementById(elId);
    if (!el) continue;
    el.addEventListener('change', function(e) { onCssEditorChange(cssKey, e.target.value, cssKey); });
    el.addEventListener('input', function(e) {
      if (el.tagName === 'SELECT') onCssEditorChange(cssKey, e.target.value, cssKey);
    });
  }

  // ===== End CSS Editor Panel =====

  // Effect selector change
  sketchEffectInput.addEventListener('change', function(e) {
const val = e.target.value;
if (!val) return;

if (val === 'custom') {
  showCustomPromptModal(
    "Enter custom effect description (e.g., 'animated-bounce'):",
    "",
    "e.g., animated-bounce, rainbow-gradient",
    (customEffect) => {
      pushCanvasState();
      selectedItems.forEach(it => {
        applyPropertyToItem(it, 'effects', { action: 'add', effect: customEffect });
      });
      if (selectedItems.length === 1) {
        renderActiveEffectsBadges(selectedItems[0]);
      }
      startAnimLoopIfNeeded();
      sketchRedraw();
    }
  );
} else {
  pushCanvasState();
  selectedItems.forEach(it => {
    applyPropertyToItem(it, 'effects', { action: 'add', effect: val });
  });
  if (selectedItems.length === 1) {
    renderActiveEffectsBadges(selectedItems[0]);
  }
  startAnimLoopIfNeeded();
  sketchRedraw();
}
sketchEffectInput.value = '';
  });

  sketchGlassColorInput.addEventListener('input', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'glassColor', e.target.value);
});
sketchRedraw();
  });
  sketchGlassColorInput.addEventListener('change', () => pushCanvasState());

  sketchGlassOpacityInput.addEventListener('input', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'glassOpacity', Number(e.target.value));
});
sketchRedraw();
  });
  sketchGlassOpacityInput.addEventListener('change', () => pushCanvasState());

  sketchShadowDirInput.addEventListener('change', function(e) {
pushCanvasState();
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'shadowDir', e.target.value);
});
sketchRedraw();
  });

  sketchShadowBlurInput.addEventListener('input', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'shadowBlur', Number(e.target.value));
});
sketchRedraw();
  });
  sketchShadowBlurInput.addEventListener('change', () => pushCanvasState());

  sketchShadowColorInput.addEventListener('input', function(e) {
selectedItems.forEach(it => {
  applyPropertyToItem(it, 'shadowColor', e.target.value);
});
sketchRedraw();
  });
  sketchShadowColorInput.addEventListener('change', () => pushCanvasState());

  sketchUndo.addEventListener('click', sketchUndoFn);
  sketchClear.addEventListener('click', sketchClearFn);

  sketchAddImage.addEventListener('click', () => {
sketchImageInput.click();
  });

  sketchImageInput.addEventListener('change', (e) => {
const file = e.target.files?.[0];
if (file) {
  const reader = new FileReader();
  reader.onload = function(event) {
    const dataUrl = event.target.result;
    
    // Check if we have selected shapes to apply this image as a fill
    const selectedShapes = selectedItems.filter(it => it.kind === 'rect' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule');
    if (selectedShapes.length > 0) {
      selectedShapes.forEach(it => {
        it.fillType = 'image';
        it.fillImage = dataUrl;
        it.imgElement = null; // force reload
        it.assetPath = 'rudra-assets/' + file.name;
      });
      sketchRedraw();
      
      // Save asset to workspace
      vscode.postMessage({ type: 'saveAsset', name: file.name, data: dataUrl });
      e.target.value = '';
      return;
    }

    const img = new Image();
    img.src = dataUrl;
    img.onload = function() {
      const maxW = baseCanvasWidth * 0.6;
      const maxH = baseCanvasHeight * 0.6;
      let w = img.width;
      let h = img.height;
      if (w > maxW) { h = h * (maxW / w); w = maxW; }
      if (h > maxH) { w = w * (maxH / h); h = maxH; }
      const item = {
        kind: 'image',
        x: (baseCanvasWidth - w) / 2,
        y: (baseCanvasHeight - h) / 2,
        w: w,
        h: h,
        content: dataUrl,
        imgElement: img,
        effect: sketchEffectInput.value,
        comment: '',
        assetPath: 'rudra-assets/' + file.name
      };
      sketchItems.push(item);
      selectedItems = [item];
      sketchTool = 'select';
      document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(b) {
        b.classList.toggle('active', b.getAttribute('data-tool') === 'select');
      });
      updateCanvasCursor();
      sketchRedraw();
      
      // Auto-save image asset to workspace rudra-assets directory!
      vscode.postMessage({
        type: 'saveAsset',
        name: file.name,
        data: dataUrl
      });
      e.target.value = '';
    };
  };
  reader.readAsDataURL(file);
} else {
  e.target.value = '';
}
  });

  sketchWrap.addEventListener('dragover', (e) => {
e.preventDefault();
e.stopPropagation();
  });

  sketchWrap.addEventListener('drop', async (e) => {
e.preventDefault();
e.stopPropagation();
const files = e.dataTransfer.files;
if (files && files.length > 0) {
  const file = files[0];
  if (file.type.startsWith('image/')) {
    const reader = new FileReader();
    reader.onload = function(event) {
      const dataUrl = event.target.result;
      const img = new Image();
      img.src = dataUrl;
      img.onload = function() {
        const maxW = baseCanvasWidth * 0.6;
        const maxH = baseCanvasHeight * 0.6;
        let w = img.width;
        let h = img.height;
        if (w > maxW) { h = h * (maxW / w); w = maxW; }
        if (h > maxH) { w = w * (maxH / h); h = maxH; }
        const item = {
          kind: 'image',
          x: (baseCanvasWidth - w) / 2,
          y: (baseCanvasHeight - h) / 2,
          w: w,
          h: h,
          content: dataUrl,
          imgElement: img,
          effect: sketchEffectInput.value,
          comment: '',
          assetPath: 'rudra-assets/' + file.name
        };
        sketchItems.push(item);
        selectedItems = [item];
        sketchTool = 'select';
        document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(b) {
          b.classList.toggle('active', b.getAttribute('data-tool') === 'select');
        });
        updateCanvasCursor();
        sketchRedraw();
        
        // Auto-save image asset to workspace rudra-assets directory!
        vscode.postMessage({
          type: 'saveAsset',
          name: file.name,
          data: dataUrl
        });
      };
    };
    reader.readAsDataURL(file);
  } else if (file.type.startsWith('video/')) {
    const reader = new FileReader();
    reader.onload = function(event) {
      loadVideoItem(file, event.target.result);
    };
    reader.readAsDataURL(file);
  }
}
  });

  window.addEventListener('keydown', (e) => {
if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
  return;
}
if (e.code === 'Space') {
  spacePressed = true;
  if (sketchTool === 'select') {
    sketchCanvas.style.cursor = 'grab';
  }
}
  });
  window.addEventListener('keyup', (e) => {
if (e.code === 'Space') {
  spacePressed = false;
  updateCanvasCursor();
}
  });

  window.addEventListener('keydown', (e) => {
// Intercept Ctrl+A early \u2014 prevent browser default select-all on UI elements
if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
  const active = document.activeElement;
  const isInput = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
  if (isInput) {
    active.select();
    e.stopPropagation();
    return;
  }
  e.preventDefault();
  if (sketchItems.length > 0) {
    selectedItems = [...sketchItems];
    updateCanvasCursor();
    sketchRedraw();
  }
  return;
}
if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
  return;
}

// Arrow keys movement
if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectedItems.length > 0) {
  e.preventDefault();
  pushCanvasState();
  const amount = e.shiftKey ? 10 : 1;
  let dx = 0, dy = 0;
  if (e.key === 'ArrowUp') dy = -amount;
  if (e.key === 'ArrowDown') dy = amount;
  if (e.key === 'ArrowLeft') dx = -amount;
  if (e.key === 'ArrowRight') dx = amount;
  selectedItems.forEach(it => {
    offsetItem(it, dx, dy);
  });
  sketchRedraw();
  return;
}

const isCtrl = e.ctrlKey || e.metaKey;

// Copy
if (isCtrl && e.key.toLowerCase() === 'c') {
  e.preventDefault();
  copySelected();
}

// Paste
if (isCtrl && e.key.toLowerCase() === 'v') {
  e.preventDefault();
  pasteSelected();
}

// Group / Ungroup
if (isCtrl && e.key.toLowerCase() === 'g') {
  e.preventDefault();
  if (e.shiftKey) {
    sketchUngroupBtn.click();
  } else {
    sketchGroupBtn.click();
  }
}

// Undo / Redo
if (isCtrl && e.key.toLowerCase() === 'z') {
  e.preventDefault();
  if (e.shiftKey) {
    sketchRedoFn();
  } else {
    sketchUndoFn();
  }
}
if (isCtrl && e.key.toLowerCase() === 'y') {
  e.preventDefault();
  sketchRedoFn();
}

// Delete
if (sketchTool === 'select' && selectedItems.length > 0) {
  if (e.key === 'Delete' || e.key === 'Backspace') {
    pushCanvasState();
    selectedItems.forEach(it => {
      const idx = sketchItems.indexOf(it);
      if (idx !== -1) {
        sketchItems.splice(idx, 1);
      }
    });
    selectedItems = [];
    updateCanvasCursor();
    sketchRedraw();
  }
}
  });

  function copySelected() {
if (selectedItems.length === 0) return;
clipboard = JSON.parse(JSON.stringify(stripCircularRefs(selectedItems)));
  }

  function pasteSelected() {
if (clipboard.length === 0) return;
pushCanvasState();

const pasted = JSON.parse(JSON.stringify(clipboard));

pasted.forEach(it => {
  offsetItem(it, 25, 25);
  sketchItems.push(it);
});

selectedItems = pasted;
sketchRedraw();
  }

  // Right-click Context Menu handlers
  const contextMenu = document.getElementById('sketchContextMenu');
  
  sketchCanvas.addEventListener('contextmenu', (e) => {
e.preventDefault();
if (hasDraggedRight) {
  hasDraggedRight = false;
  return;
}
const rect = sketchCanvas.getBoundingClientRect();
const pos = sketchPointerPos(e);

const clicked = findItemAt(pos);
if (clicked) {
  if (!selectedItems.includes(clicked)) {
    selectedItems = [clicked];
  }
} else {
  if (!e.shiftKey) {
    selectedItems = [];
  }
}
sketchRedraw();

// Toggle visibility of options
document.getElementById('ctxCopy').style.display = selectedItems.length > 0 ? 'flex' : 'none';
document.getElementById('ctxDelete').style.display = selectedItems.length > 0 ? 'flex' : 'none';
document.getElementById('ctxGroup').style.display = selectedItems.length > 1 ? 'flex' : 'none';
document.getElementById('ctxUngroup').style.display = (selectedItems.length === 1 && selectedItems[0].kind === 'group') ? 'flex' : 'none';
document.getElementById('ctxCreateComponent').style.display = selectedItems.length > 0 ? 'flex' : 'none';

const ctxToggleBackground = document.getElementById('ctxToggleBackground');
if (ctxToggleBackground) {
  ctxToggleBackground.style.display = selectedItems.length > 0 ? 'flex' : 'none';
  if (selectedItems.length > 0) {
    const isBg = selectedItems.every(it => it.isBackground);
    ctxToggleBackground.textContent = isBg ? '\u{1F513} Remove Background' : '\u{1F5BC} Set as Background';
  }
}

const isSingleText = selectedItems.length === 1 && selectedItems[0].kind === 'text';
document.getElementById('ctxEditText').style.display = isSingleText ? 'flex' : 'none';
const isSingleWebEl = selectedItems.length === 1 && selectedItems[0].kind === 'webElement';
document.getElementById('ctxEditCss').style.display = isSingleWebEl ? 'flex' : 'none';
document.getElementById('ctxTextDivider').style.display = (isSingleText || isSingleWebEl) ? 'block' : 'none';

const hasSel = selectedItems.length > 0;
document.getElementById('ctxBringToFront').style.display = hasSel ? 'flex' : 'none';
document.getElementById('ctxSendToBack').style.display = hasSel ? 'flex' : 'none';
document.getElementById('ctxBringForward').style.display = hasSel ? 'flex' : 'none';
document.getElementById('ctxSendBackward').style.display = hasSel ? 'flex' : 'none';

document.getElementById('ctxPaste').style.display = clipboard.length > 0 ? 'flex' : 'none';

contextMenu.style.left = e.clientX + 'px';
contextMenu.style.top = e.clientY + 'px';
contextMenu.style.display = 'block';
  });
  
  document.addEventListener('click', (e) => {
contextMenu.style.display = 'none';
  });
  
  document.getElementById('ctxCopy').addEventListener('click', copySelected);
  document.getElementById('ctxPaste').addEventListener('click', pasteSelected);
  document.getElementById('ctxDelete').addEventListener('click', () => {
if (selectedItems.length > 0) {
  pushCanvasState();
  selectedItems.forEach(it => {
    const idx = sketchItems.indexOf(it);
    if (idx !== -1) sketchItems.splice(idx, 1);
  });
  selectedItems = [];
  recalcBackgroundAspect();
  sketchRedraw();
}
  });
  document.getElementById('ctxGroup').addEventListener('click', () => {
sketchGroupBtn.click();
  });
  document.getElementById('ctxUngroup').addEventListener('click', () => {
sketchUngroupBtn.click();
  });
  
  document.getElementById('ctxEditText').addEventListener('click', () => {
if (selectedItems.length === 1 && selectedItems[0].kind === 'text') {
  editTextElement(selectedItems[0]);
}
  });
  document.getElementById('ctxEditCss').addEventListener('click', () => {
if (selectedItems.length === 1 && selectedItems[0].kind === 'webElement') {
  openCssEditor(selectedItems[0]);
}
  });
  
  function getImageAspectFromItem(it) {
if (it.kind === 'image' && it.imgElement && it.imgElement.naturalWidth) {
  return it.imgElement.naturalWidth / it.imgElement.naturalHeight;
}
if (it.kind === 'video' && it.videoElement && it.videoElement.videoWidth) {
  return it.videoElement.videoWidth / it.videoElement.videoHeight;
}
if (it.fillType === 'image' && it.imgElement && it.imgElement.naturalWidth) {
  return it.imgElement.naturalWidth / it.imgElement.naturalHeight;
}
if (it.w && it.h) {
  return it.w / it.h;
}
return null;
  }

  function updateBackgroundItemBounds() {
for (const item of sketchItems) {
  if (item.isBackground) {
    item.x = 0;
    item.y = 0;
    item.w = baseCanvasWidth;
    item.h = baseCanvasHeight;
  }
}
  }

  document.getElementById('ctxToggleBackground').addEventListener('click', () => {
if (selectedItems.length > 0) {
  pushCanvasState();
  const targetBg = !selectedItems.every(it => it.isBackground);
  selectedItems.forEach(it => {
    it.isBackground = targetBg;
    if (targetBg) {
      if (!it.comment) it.comment = 'BACKGROUND';
      
      it.x = 0;
      it.y = 0;
      
      const asp = getImageAspectFromItem(it);
      if (asp) {
        if (it.imgElement && it.imgElement.naturalWidth) {
          baseCanvasWidth = it.imgElement.naturalWidth;
          baseCanvasHeight = it.imgElement.naturalHeight;
        } else if (it.w && it.h) {
          baseCanvasWidth = it.w;
          baseCanvasHeight = it.h;
        }
      }
      
      if (it.kind === 'rect' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'image' || it.kind === 'video') {
        it.w = baseCanvasWidth;
        it.h = baseCanvasHeight;
      }
      
      // Send to back of sketchItems (index 0) so it acts as background layer
      const idx = sketchItems.indexOf(it);
      if (idx !== -1) {
        sketchItems.splice(idx, 1);
        sketchItems.unshift(it);
      }
    } else {
      if (it.comment === 'BACKGROUND') it.comment = '';
    }
  });
  
  // Recalculate backgroundAspect from (remaining) background items
  recalcBackgroundAspect();
  
  // Redraw: this resizes the canvas to match backgroundAspect
  sketchRedraw();
  
  // After canvas resize, update all background items to fill the new canvas bounds
  updateBackgroundItemBounds();
  sketchRedraw();
}
  });
  
  document.getElementById('ctxBringToFront').addEventListener('click', bringToFront);
  document.getElementById('ctxSendToBack').addEventListener('click', sendToBack);
  document.getElementById('ctxBringForward').addEventListener('click', bringForward);
  document.getElementById('ctxSendBackward').addEventListener('click', sendBackward);
  
  function bringToFront() {
if (selectedItems.length === 0) return;
pushCanvasState();
const sorted = [...selectedItems].sort((a, b) => sketchItems.indexOf(a) - sketchItems.indexOf(b));
sorted.forEach(it => {
  const idx = sketchItems.indexOf(it);
  if (idx !== -1) {
    sketchItems.splice(idx, 1);
    sketchItems.push(it);
  }
});
sketchRedraw();
  }
  
  function sendToBack() {
if (selectedItems.length === 0) return;
pushCanvasState();
const sorted = [...selectedItems].sort((a, b) => sketchItems.indexOf(b) - sketchItems.indexOf(a));
sorted.forEach(it => {
  const idx = sketchItems.indexOf(it);
  if (idx !== -1) {
    sketchItems.splice(idx, 1);
    sketchItems.unshift(it);
  }
});
sketchRedraw();
  }
  
  function bringForward() {
if (selectedItems.length === 0) return;
pushCanvasState();
const sorted = [...selectedItems].sort((a, b) => sketchItems.indexOf(b) - sketchItems.indexOf(a));
sorted.forEach(it => {
  const idx = sketchItems.indexOf(it);
  if (idx !== -1 && idx < sketchItems.length - 1) {
    const temp = sketchItems[idx + 1];
    sketchItems[idx + 1] = it;
    sketchItems[idx] = temp;
  }
});
sketchRedraw();
  }
  
  function sendBackward() {
if (selectedItems.length === 0) return;
pushCanvasState();
const sorted = [...selectedItems].sort((a, b) => sketchItems.indexOf(a) - sketchItems.indexOf(b));
sorted.forEach(it => {
  const idx = sketchItems.indexOf(it);
  if (idx > 0) {
    const temp = sketchItems[idx - 1];
    sketchItems[idx - 1] = it;
    sketchItems[idx] = temp;
  }
});
sketchRedraw();
  }
  document.getElementById('ctxCreateComponent').addEventListener('click', () => {
if (selectedItems.length > 0) {
  showCustomPromptModal(
    "Enter Component Name:",
    "My Component",
    "e.g., Navbar, Card, Button",
    (name) => {
      const strippedItems = stripCircularRefs(selectedItems);
      vscode.postMessage({
        type: 'saveComponent',
        name: name,
        items: strippedItems
      });
    }
  );
}
  });

  // Component Library Sidebar handlers
  let libraryComponents = [];
  let searchTimeout = null;
  
  window.addEventListener('message', (event) => {
const msg = event.data;
if (msg.type === 'loadComponents') {
  libraryComponents = msg.components || [];
  renderComponentLibrary();
}
// Forward vision messages to vision panel handler
if (msg.type && msg.type.startsWith('vision') && window.__handleVisionMsg) {
  window.__handleVisionMsg(msg);
}
  });
  
  function fetchComponents() {
const searchInput = document.getElementById('componentSearchInput');
const sortSelect = document.getElementById('componentSortSelect');
const search = searchInput ? searchInput.value : '';
const sortBy = sortSelect ? sortSelect.value : 'recent';
vscode.postMessage({
  type: 'getComponents',
  search: search || undefined,
  sortBy: sortBy === 'name' ? 'name' : undefined,
});
  }
  
  function renderComponentLibrary() {
const container = document.getElementById('componentList');
if (!container) return;
container.innerHTML = '';

if (libraryComponents.length === 0) {
  const searchInput = document.getElementById('componentSearchInput');
  const hasSearch = searchInput && searchInput.value.trim().length > 0;
  if (hasSearch) {
    container.innerHTML = '<div class="empty-state">No components match your search.</div>';
  } else {
    container.innerHTML = '<div class="empty-state">No components saved yet. Group elements and right-click to save them here!</div>';
  }
  return;
}

libraryComponents.forEach(comp => {
  const card = document.createElement('div');
  card.className = 'component-card';
  card.innerHTML = '<div class="comp-info" style="flex:1;min-width:0;text-align:left;">' +
    '<div class="comp-name" title="' + comp.name.replace(/"/g, '&quot;') + '">' + comp.name.replace(/</g, '&lt;') + '</div>' +
    '<div class="comp-meta">' + comp.items.length + ' elements</div>' +
    '</div>' +
    '<span class="delete-comp" title="Delete Component">&times;</span>';
  
  card.addEventListener('click', (e) => {
    if (e.target.classList.contains('delete-comp')) {
      e.stopPropagation();
      showConfirmModal('Delete component "' + comp.name.replace(/"/g, '&quot;') + '"?', () => {
        vscode.postMessage({ type: 'deleteComponent', id: comp.id });
      });
      return;
    }
    insertComponent(comp);
  });
  
  container.appendChild(card);
});
  }
  
  // Search input handler with debounce
  const componentSearchInput = document.getElementById('componentSearchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const componentSortSelect = document.getElementById('componentSortSelect');
  
  if (componentSearchInput) {
componentSearchInput.addEventListener('input', () => {
  const val = componentSearchInput.value.trim();
  clearSearchBtn.style.display = val.length > 0 ? 'block' : 'none';
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(fetchComponents, 300);
});

componentSearchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    clearTimeout(searchTimeout);
    fetchComponents();
  }
});
  }
  
  if (clearSearchBtn) {
clearSearchBtn.addEventListener('click', () => {
  componentSearchInput.value = '';
  clearSearchBtn.style.display = 'none';
  fetchComponents();
  componentSearchInput.focus();
});
  }
  
  if (componentSortSelect) {
componentSortSelect.addEventListener('change', fetchComponents);
  }
  
  function insertComponent(comp) {
pushCanvasState();
const items = JSON.parse(JSON.stringify(comp.items));

const bounds = items.reduce((acc, it) => {
  const b = getItemBounds(it);
  const x2 = b.x + b.w;
  const y2 = b.y + b.h;
  acc.minX = Math.min(acc.minX, b.x, x2);
  acc.minY = Math.min(acc.minY, b.y, y2);
  acc.maxX = Math.max(acc.maxX, b.x, x2);
  acc.maxY = Math.max(acc.maxY, b.y, y2);
  return acc;
}, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

const compW = bounds.maxX - bounds.minX;
const compH = bounds.maxY - bounds.minY;

const targetX = (baseCanvasWidth - compW) / 2;
const targetY = (baseCanvasHeight - compH) / 2;

const dx = targetX - bounds.minX;
const dy = targetY - bounds.minY;

const offsetItem = (it, dx, dy) => {
  if (it.kind === 'rect' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'text' || it.kind === 'image' || it.kind === 'video' || it.kind === 'icon') {
    it.x += dx;
    it.y += dy;
  } else if (it.kind === 'arrow' || it.kind === 'line') {
    it.x1 += dx;
    it.y1 += dy;
    it.x2 += dx;
    it.y2 += dy;
  } else if (it.kind === 'pen') {
    it.points.forEach(p => {
      p.x += dx;
      p.y += dy;
    });
  } else if (it.kind === 'group') {
    it.x += dx;
    it.y += dy;
    it.items.forEach(child => offsetItem(child, dx, dy));
  }
};

items.forEach(it => {
  offsetItem(it, dx, dy);
  sketchItems.push(it);
});

selectedItems = items;
sketchRedraw();
  }

  // Load components on startup
  fetchComponents();

  sketchAddIcon.addEventListener('click', showIconPickerModal);

  const sketchThemeToggle = document.getElementById('sketchThemeToggle');
  if (sketchThemeToggle) {
sketchThemeToggle.addEventListener('click', () => {
  document.body.classList.toggle('light-theme');
  const isLight = document.body.classList.contains('light-theme');
  const icon = sketchThemeToggle.querySelector('i');
  if (icon) {
    icon.className = isLight ? 'fas fa-moon' : 'fas fa-sun';
  }
  sketchRedraw();
});
  }

  toggleLibraryBtn.addEventListener('click', () => {
componentSidebar.classList.toggle('sidebar-collapsed');
toggleLibraryBtn.classList.toggle('active', !componentSidebar.classList.contains('sidebar-collapsed'));
  });

  sketchCanvas.addEventListener('pointerdown', sketchPointerDown);
  sketchCanvas.addEventListener('pointermove', sketchPointerMove);
  sketchCanvas.addEventListener('pointerup', sketchPointerUp);
  sketchCanvas.addEventListener('pointercancel', sketchPointerUp);
  
  sketchCanvas.addEventListener('dblclick', (e) => {
const pos = sketchPointerPos(e);
const clicked = findItemAt(pos);
if (clicked && clicked.kind === 'text') {
  editTextElement(clicked);
} else if (clicked && clicked.kind === 'webElement') {
  selectedItems = [clicked];
  sketchRedraw();
}
  });
  
  sketchCanvas.style.touchAction = 'none';

  sendToChatBtn.addEventListener('click', () => {
const prevSel = [...selectedItems];
selectedItems = [];
sketchRedraw();
const image = sketchCanvas.toDataURL('image/png');
selectedItems = prevSel;
sketchRedraw();

const strippedItems = stripCircularRefs(sketchItems);
vscode.postMessage({
  type: 'sendSketch',
  items: strippedItems,
  image: image,
  canvasWidth: baseCanvasWidth,
  canvasHeight: baseCanvasHeight
});

// Show Toast Notification
toast.classList.add('show');
setTimeout(() => {
  toast.classList.remove('show');
}, 2500);
  });

  // State for emulator zoom (null means Auto Fit)
  let emulatorZoomScale = null;

  // Emulator setup and live-updating rendering function
  const toggleEmulatorBtn = document.getElementById('toggleEmulator');
  const emulatorPanel = document.getElementById('emulatorPanel');
  const emulatorDeviceSelect = document.getElementById('emulatorDevice');
  
  const btnEmulatorZoomIn = document.getElementById('btnEmulatorZoomIn');
  const btnEmulatorZoomOut = document.getElementById('btnEmulatorZoomOut');
  const btnEmulatorZoomReset = document.getElementById('btnEmulatorZoomReset');
  const emulatorZoomVal = document.getElementById('emulatorZoomVal');
  
  if (toggleEmulatorBtn && emulatorPanel) {
// Default to open
toggleEmulatorBtn.classList.add('active');

toggleEmulatorBtn.addEventListener('click', () => {
  emulatorPanel.classList.toggle('sidebar-collapsed');
  toggleEmulatorBtn.classList.toggle('active', !emulatorPanel.classList.contains('sidebar-collapsed'));
});
  }

  if (emulatorDeviceSelect) {
emulatorDeviceSelect.addEventListener('change', () => {
  emulatorZoomScale = null; // Reset to auto fit on device change
  sketchRedraw();
});
  }

  // Zoom button listeners
  const autoScaleValue = () => {
const screen = document.getElementById('emulatorScreen');
if (!screen) return 1.0;
const parent = screen.parentElement;
if (!parent) return 1.0;
const deviceType = (emulatorDeviceSelect ? emulatorDeviceSelect.value : 'desktop') || 'desktop';
let targetW = 1440, targetH = 900;
if (deviceType === 'tablet') { targetW = 768; targetH = 1024; }
else if (deviceType === 'mobile') { targetW = 375; targetH = 667; }
const parentW = parent.clientWidth - 32;
const parentH = parent.clientHeight - 32;
return Math.min(parentW / targetW, parentH / targetH);
  };

  if (btnEmulatorZoomIn) {
btnEmulatorZoomIn.addEventListener('click', () => {
  const current = emulatorZoomScale !== null ? emulatorZoomScale : autoScaleValue();
  emulatorZoomScale = Math.min(3.0, current + 0.1);
  sketchRedraw();
});
  }
  if (btnEmulatorZoomOut) {
btnEmulatorZoomOut.addEventListener('click', () => {
  const current = emulatorZoomScale !== null ? emulatorZoomScale : autoScaleValue();
  emulatorZoomScale = Math.max(0.1, current - 0.1);
  sketchRedraw();
});
  }
  if (btnEmulatorZoomReset) {
btnEmulatorZoomReset.addEventListener('click', () => {
  emulatorZoomScale = null; // back to fit
  sketchRedraw();
});
  }

  // Custom Scrollbars dragging logic
  const scrollH = document.getElementById('sketchScrollH');
  const thumbH = document.getElementById('sketchScrollThumbH');
  const scrollV = document.getElementById('sketchScrollV');
  const thumbV = document.getElementById('sketchScrollThumbV');
  
  let isDraggingScrollH = false;
  let isDraggingScrollV = false;
  let startScrollMouseX = 0;
  let startScrollMouseY = 0;
  let startScrollPanX = 0;
  let startScrollPanY = 0;

  if (thumbH) {
thumbH.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  isDraggingScrollH = true;
  startScrollMouseX = e.clientX;
  startScrollPanX = panX;
  thumbH.setPointerCapture(e.pointerId);
});
thumbH.addEventListener('pointermove', (e) => {
  if (!isDraggingScrollH) return;
  const dx = e.clientX - startScrollMouseX;
  const cw = sketchCanvas.clientWidth;
  let minX = 0, maxX = cw;
  sketchItems.forEach(it => {
    const b = getItemBounds(it);
    const left = b.x * zoomScale + panX;
    const right = (b.x + b.w) * zoomScale + panX;
    minX = Math.min(minX, left, right);
    maxX = Math.max(maxX, left, right);
  });
  minX -= 100; maxX += 100;
  const totalW = maxX - minX;
  const thumbW = Math.max(20, (cw / totalW) * (cw - 48));
  const maxScroll = cw - 48 - thumbW;
  if (maxScroll <= 0) return;
  
  const ratio = dx / maxScroll;
  panX = startScrollPanX - ratio * (totalW - cw);
  sketchRedraw();
});
const releaseH = () => { isDraggingScrollH = false; };
thumbH.addEventListener('pointerup', releaseH);
thumbH.addEventListener('pointercancel', releaseH);
  }

  if (thumbV) {
thumbV.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  isDraggingScrollV = true;
  startScrollMouseY = e.clientY;
  startScrollPanY = panY;
  thumbV.setPointerCapture(e.pointerId);
});
thumbV.addEventListener('pointermove', (e) => {
  if (!isDraggingScrollV) return;
  const dy = e.clientY - startScrollMouseY;
  const ch = sketchCanvas.clientHeight;
  let minY = 0, maxY = ch;
  sketchItems.forEach(it => {
    const b = getItemBounds(it);
    const top = b.y * zoomScale + panY;
    const bottom = (b.y + b.h) * zoomScale + panY;
    minY = Math.min(minY, top, bottom);
    maxY = Math.max(maxY, top, bottom);
  });
  minY -= 100; maxY += 100;
  const totalH = maxY - minY;
  const thumbH_val = Math.max(20, (ch / totalH) * (ch - 48));
  const maxScroll = ch - 48 - thumbH_val;
  if (maxScroll <= 0) return;
  
  const ratio = dy / maxScroll;
  panY = startScrollPanY - ratio * (totalH - ch);
  sketchRedraw();
});
const releaseV = () => { isDraggingScrollV = false; };
thumbV.addEventListener('pointerup', releaseV);
thumbV.addEventListener('pointercancel', releaseV);
  }

  function updateScrollbarsOverlay() {
if (!scrollH || !thumbH || !scrollV || !thumbV) return;
const cw = sketchCanvas.clientWidth;
const ch = sketchCanvas.clientHeight;
if (cw <= 0 || ch <= 0) return;

let minX = 0, maxX = cw;
let minY = 0, maxY = ch;
sketchItems.forEach(it => {
  const b = getItemBounds(it);
  const left = b.x * zoomScale + panX;
  const right = (b.x + b.w) * zoomScale + panX;
  const top = b.y * zoomScale + panY;
  const bottom = (b.y + b.h) * zoomScale + panY;
  minX = Math.min(minX, left, right);
  maxX = Math.max(maxX, left, right);
  minY = Math.min(minY, top, bottom);
  maxY = Math.max(maxY, top, bottom);
});

minX -= 100; maxX += 100;
minY -= 100; maxY += 100;
const totalW = maxX - minX;
const totalH = maxY - minY;

if (totalW > cw + 10) {
  scrollH.style.display = 'block';
  const thumbW = Math.max(20, (cw / totalW) * (cw - 48));
  thumbH.style.width = thumbW + 'px';
  const ratio = (0 - minX) / (totalW - cw);
  const maxScroll = cw - 48 - thumbW;
  thumbH.style.left = Math.max(0, Math.min(maxScroll, ratio * maxScroll)) + 'px';
} else {
  scrollH.style.display = 'none';
}

if (totalH > ch + 10) {
  scrollV.style.display = 'block';
  const thumbH_val = Math.max(20, (ch / totalH) * (ch - 48));
  thumbV.style.height = thumbH_val + 'px';
  const ratio = (0 - minY) / (totalH - ch);
  const maxScroll = ch - 48 - thumbH_val;
  thumbV.style.top = Math.max(0, Math.min(maxScroll, ratio * maxScroll)) + 'px';
} else {
  scrollV.style.display = 'none';
}
  }

  function updateEmulator() {
const screen = document.getElementById('emulatorScreen');
const wrapper = document.getElementById('deviceWrapper');
if (!screen || !wrapper) return;

// Call scrollbars updater as well
updateScrollbarsOverlay();

const deviceType = (emulatorDeviceSelect ? emulatorDeviceSelect.value : 'desktop') || 'desktop';

let targetW = 1440;
let targetH = 900;

// Clear laptop base & phone notch additions
const existingBase = document.getElementById('laptopBase');
if (existingBase) existingBase.remove();
const existingNotch = document.getElementById('phoneNotch');
if (existingNotch) existingNotch.remove();

// Apply styling based on selected device mockup
if (deviceType === 'desktop') {
  targetW = 1440;
  targetH = 900;
  wrapper.style.border = '14px solid #1f1f23';
  wrapper.style.borderRadius = '12px 12px 0 0';
  wrapper.style.background = '#111114';
  wrapper.style.boxShadow = '0 15px 40px rgba(0,0,0,0.6)';
  
  // Laptop stand base (rectangle stand at the bottom)
  const base = document.createElement('div');
  base.id = 'laptopBase';
  base.style.width = 'calc(100% + 40px)';
  base.style.height = '14px';
  base.style.background = 'linear-gradient(to bottom, #d1d5db, #9ca3af)';
  base.style.borderRadius = '0 0 10px 10px';
  base.style.borderBottom = '3px solid #4b5563';
  base.style.marginTop = '0px';
  base.style.position = 'relative';
  base.style.boxShadow = '0 4px 10px rgba(0,0,0,0.4)';
  // notch in screen base opener
  base.innerHTML = '<div style="position:absolute; top:0; left:50%; transform:translateX(-50%); width:60px; height:4px; background:#4b5563; border-radius:0 0 4px 4px;"></div>';
  wrapper.appendChild(base);
} else if (deviceType === 'tablet') {
  targetW = 768;
  targetH = 1024;
  wrapper.style.border = '16px solid #1a1a1a';
  wrapper.style.borderRadius = '24px';
  wrapper.style.background = '#111114';
  wrapper.style.boxShadow = '0 15px 35px rgba(0,0,0,0.5)';
  
  // Tablet top camera indicator
  const notch = document.createElement('div');
  notch.id = 'phoneNotch';
  notch.style.position = 'absolute';
  notch.style.top = '-11px';
  notch.style.left = '50%';
  notch.style.transform = 'translateX(-50%)';
  notch.style.width = '6px';
  notch.style.height = '6px';
  notch.style.background = '#333';
  notch.style.borderRadius = '50%';
  wrapper.appendChild(notch);
} else if (deviceType === 'mobile') {
  targetW = 375;
  targetH = 667;
  wrapper.style.border = '14px solid #1a1a1d';
  wrapper.style.borderRadius = '32px';
  wrapper.style.background = '#111114';
  wrapper.style.boxShadow = '0 15px 35px rgba(0,0,0,0.5)';
  
  // Phone top speaker notch
  const notch = document.createElement('div');
  notch.id = 'phoneNotch';
  notch.style.position = 'absolute';
  notch.style.top = '-9px';
  notch.style.left = '50%';
  notch.style.transform = 'translateX(-50%)';
  notch.style.width = '80px';
  notch.style.height = '12px';
  notch.style.background = '#1a1a1d';
  notch.style.borderRadius = '0 0 8px 8px';
  notch.style.zIndex = '100';
  notch.innerHTML = '<div style="width:24px; height:2px; background:#444; margin:3px auto 0; border-radius:1px;"></div>';
  wrapper.appendChild(notch);
}

screen.style.width = targetW + 'px';
screen.style.height = targetH + 'px';

// Scale computation
let scale = 1.0;
if (emulatorZoomScale !== null) {
  scale = emulatorZoomScale;
  if (emulatorZoomVal) emulatorZoomVal.textContent = Math.round(scale * 100) + '%';
} else {
  scale = autoScaleValue();
  if (emulatorZoomVal) emulatorZoomVal.textContent = 'Auto (' + Math.round(scale * 100) + '%)';
}

wrapper.style.transform = 'scale(' + scale + ')';
wrapper.style.transformOrigin = 'center center';

screen.innerHTML = '';

const baseW = baseCanvasWidth;
const baseH = baseCanvasHeight;

const pctX = (val) => (val / baseW) * 100;
const pctY = (val) => (val / baseH) * 100;

// Draw elements inside emulator screen
const flattenItems = (list) => {
  const flat = [];
  list.forEach(it => {
    if (it.kind === 'group' && it.items && Array.isArray(it.items)) {
      flat.push(...flattenItems(it.items));
    } else {
      flat.push(it);
    }
  });
  return flat;
};

const flatAll = flattenItems(drawingItem ? [...sketchItems, drawingItem] : sketchItems);
const carouselItems = flatAll.filter(it => it.effects && it.effects.includes('carousel'));
const activeCarouselIndex = carouselItems.length > 1 ? Math.floor(Date.now() / 2500) % carouselItems.length : 0;

flatAll.forEach((it, idx) => {
  const el = document.createElement('div');
  el.style.position = 'absolute';
  const fontScale = targetH / baseH;
  
  // Determine position
  if (it.isBackground) {
    el.style.left = '0%';
    el.style.top = '0%';
    el.style.width = '100%';
    el.style.height = '100%';
    el.style.zIndex = '0';
  } else if (it.kind === 'rect' || it.kind === 'circle' || it.kind === 'triangle' || it.kind === 'capsule' || it.kind === 'image' || it.kind === 'video' || it.kind === 'group' || it.kind === 'icon' || it.kind === 'webElement') {
    el.style.left = pctX(it.x) + '%';
    el.style.top = pctY(it.y) + '%';
    el.style.width = pctX(it.w) + '%';
    el.style.height = pctY(it.h) + '%';
  } else if (it.kind === 'text') {
    el.style.left = pctX(it.x) + '%';
    el.style.top = pctY(it.y - (it.size || 16)) + '%';
    el.style.width = 'auto';
    el.style.height = 'auto';
  } else if (it.kind === 'line' || it.kind === 'arrow') {
    const minX = Math.min(it.x1, it.x2);
    const minY = Math.min(it.y1, it.y2);
    const w = Math.abs(it.x2 - it.x1);
    const h = Math.abs(it.y2 - it.y1);
    el.style.left = pctX(minX) + '%';
    el.style.top = pctY(minY) + '%';
    el.style.width = pctX(w) + '%';
    el.style.height = pctY(h) + '%';
  } else if (it.kind === 'pen') {
    const bounds = it.points.reduce((acc, p) => {
      acc.minX = Math.min(acc.minX, p.x); acc.minY = Math.min(acc.minY, p.y);
      acc.maxX = Math.max(acc.maxX, p.x); acc.maxY = Math.max(acc.maxY, p.y);
      return acc;
    }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
    const w = bounds.maxX - bounds.minX;
    const h = bounds.maxY - bounds.minY;
    el.style.left = pctX(bounds.minX) + '%';
    el.style.top = pctY(bounds.minY) + '%';
    el.style.width = pctX(w) + '%';
    el.style.height = pctY(h) + '%';
  }

  // Check if it's part of a carousel slideshow in the emulator
  const isCarouselItem = it.effects && it.effects.includes('carousel');
  if (isCarouselItem && carouselItems.length > 1) {
    el.style.transition = 'opacity 0.5s ease-in-out';
    if (carouselItems[activeCarouselIndex] === it) {
      el.style.opacity = '1';
      el.style.zIndex = '5';
    } else {
      el.style.opacity = '0';
      el.style.zIndex = '1';
      el.style.pointerEvents = 'none';
    }
  }
  
  el.style.boxSizing = 'border-box';
  const shouldHaveBorder = !['text', 'line', 'arrow', 'pen', 'icon'].includes(it.kind);
  if (shouldHaveBorder && it.color && it.color !== 'transparent') {
    el.style.borderColor = it.color;
    el.style.borderWidth = (it.size || 2) + 'px';
    el.style.borderStyle = 'solid';
  }
  
  if (it.borderRadius && it.borderRadius > 0) {
    el.style.borderRadius = it.borderRadius + 'px';
  }
  
  // Fills
  if (it.fillType === 'solid') {
    el.style.backgroundColor = it.fillColor || '#3b82f6';
  } else if (it.fillType === 'gradient') {
    el.style.background = 'linear-gradient(135deg, ' + (it.fillColor || '#3b82f6') + ', ' + (it.fillColor2 || '#1d4ed8') + ')';
  } else if (it.fillType === 'image' && it.fillImage) {
    el.style.backgroundImage = 'url("' + it.fillImage + '")';
    el.style.backgroundSize = '100% 100%';
    el.style.backgroundPosition = 'center';
  } else if (it.fillType === 'video' && it.fillVideo) {
    const vid = document.createElement('video');
    vid.src = it.fillVideo;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    vid.style.width = '100%';
    vid.style.height = '100%';
    vid.style.objectFit = 'fill';
    el.appendChild(vid);
  }
  
  if (it.kind === 'triangle') {
    const triSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    triSvg.setAttribute('viewBox', '0 0 100 100');
    triSvg.style.position = 'absolute';
    triSvg.style.top = '0';
    triSvg.style.left = '0';
    triSvg.style.width = '100%';
    triSvg.style.height = '100%';
    triSvg.style.overflow = 'visible';
    triSvg.style.pointerEvents = 'none';
    const triPoly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    triPoly.setAttribute('points', '50,0 100,100 0,100');
    triPoly.setAttribute('fill', it.fillType === 'solid' ? (it.fillColor || '#3b82f6') : (it.fillType === 'gradient' ? 'url(#triGrad_' + idx + ')' : 'none'));
    if (it.fillType === 'gradient') {
      const triDefs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      const triGrad = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
      triGrad.setAttribute('id', 'triGrad_' + idx);
      triGrad.setAttribute('x1', '0%'); triGrad.setAttribute('y1', '0%');
      triGrad.setAttribute('x2', '100%'); triGrad.setAttribute('y2', '100%');
      const stop1 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
      stop1.setAttribute('offset', '0%');
      stop1.setAttribute('stop-color', it.fillColor || '#3b82f6');
      const stop2 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
      stop2.setAttribute('offset', '100%');
      stop2.setAttribute('stop-color', it.fillColor2 || '#1d4ed8');
      triGrad.appendChild(stop1);
      triGrad.appendChild(stop2);
      triDefs.appendChild(triGrad);
      triSvg.appendChild(triDefs);
    }
    if (it.color && it.color !== 'transparent') {
      triPoly.setAttribute('stroke', it.color);
      triPoly.setAttribute('stroke-width', (it.size || 2) + '');
      triPoly.setAttribute('stroke-linejoin', 'round');
    }
    triSvg.appendChild(triPoly);
    el.style.background = 'none';
    el.style.border = 'none';
    el.style.padding = '0';
    el.style.display = 'flex';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
    el.style.overflow = 'visible';
    el.appendChild(triSvg);
  } else if (it.kind === 'circle') {
    el.style.borderRadius = '50%';
  } else if (it.kind === 'capsule') {
    el.style.borderRadius = '9999px';
  } else if (it.kind === 'text') {
    el.textContent = it.text || '';
    el.style.color = it.color || '#ffffff';
    el.style.fontSize = ((it.size || 16) * fontScale) + 'px';
    el.style.fontFamily = it.fontFamily || 'Inter, sans-serif';
    el.style.fontWeight = it.fontWeight || 'normal';
    el.style.fontStyle = it.fontStyle || 'normal';
    el.style.textDecoration = it.underline ? 'underline' : 'none';
    el.style.whiteSpace = 'nowrap';
  } else if (it.kind === 'image' && it.content) {
    el.style.backgroundImage = 'url("' + it.content + '")';
    el.style.backgroundSize = '100% 100%';
    el.style.backgroundPosition = 'center';
    if (it.mask === 'circle') el.style.borderRadius = '50%';
    else if (it.mask === 'capsule') el.style.borderRadius = '9999px';
    else if (it.mask === 'rounded-rect' || (it.borderRadius && it.borderRadius > 0)) el.style.borderRadius = (it.borderRadius || 8) + 'px';
  } else if (it.kind === 'video' && it.content) {
    const vid = document.createElement('video');
    vid.src = it.content;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    vid.style.width = '100%';
    vid.style.height = '100%';
    vid.style.objectFit = 'fill';
    if (it.mask === 'circle') vid.style.borderRadius = '50%';
    else if (it.mask === 'capsule') vid.style.borderRadius = '9999px';
    else if (it.mask === 'rounded-rect' || (it.borderRadius && it.borderRadius > 0)) vid.style.borderRadius = (it.borderRadius || 8) + 'px';
    el.appendChild(vid);
  } else if (it.kind === 'icon' && it.svgPath) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.fill = 'none';
    svg.style.stroke = it.color || '#ffffff';
    svg.style.strokeWidth = (it.size || 2) + '';
    svg.style.strokeLinecap = 'round';
    svg.style.strokeLinejoin = 'round';
    
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', it.svgPath);
    svg.appendChild(path);
    el.appendChild(svg);
  } else if (it.kind === 'line' || it.kind === 'arrow' || it.kind === 'pen') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.overflow = 'visible';
    
    const strokeColor = it.color || '#ffffff';
    const strokeW = it.size || 2;
    
    if (it.kind === 'line' || it.kind === 'arrow') {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      const minX = Math.min(it.x1, it.x2);
      const minY = Math.min(it.y1, it.y2);
      line.setAttribute('x1', (it.x1 - minX) + '');
      line.setAttribute('y1', (it.y1 - minY) + '');
      line.setAttribute('x2', (it.x2 - minX) + '');
      line.setAttribute('y2', (it.y2 - minY) + '');
      line.setAttribute('stroke', strokeColor);
      line.setAttribute('stroke-width', strokeW + '');
      svg.appendChild(line);
    } else if (it.kind === 'pen' && it.points.length > 1) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const bounds = it.points.reduce((acc, p) => {
        acc.minX = Math.min(acc.minX, p.x); acc.minY = Math.min(acc.minY, p.y);
        return acc;
      }, { minX: Infinity, minY: Infinity });
      
      let d = 'M ' + (it.points[0].x - bounds.minX) + ' ' + (it.points[0].y - bounds.minY);
      for (let i = 1; i < it.points.length; i++) {
        d += ' L ' + (it.points[i].x - bounds.minX) + ' ' + (it.points[i].y - bounds.minY);
      }
      path.setAttribute('d', d);
      path.setAttribute('stroke', strokeColor);
      path.setAttribute('stroke-width', strokeW + '');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
    }
    el.appendChild(svg);
  } else if (it.kind === 'webElement') {
    // Pixel-perfect rendering: apply all captured CSS properties directly
    const css = it.css || {};
    const scaleFactor = targetH / baseH;
    // Apply all CSS properties from capture
    if (css.backgroundColor) el.style.backgroundColor = css.backgroundColor;
    if (css.color) el.style.color = css.color;
    // Borders - use individual sides for precision
    if (css.borderTopWidth) {
      el.style.borderTopWidth = css.borderTopWidth;
      el.style.borderTopStyle = css.borderTopStyle || 'solid';
      el.style.borderTopColor = css.borderTopColor || css.borderColor || 'transparent';
    }
    if (css.borderRightWidth) {
      el.style.borderRightWidth = css.borderRightWidth;
      el.style.borderRightStyle = css.borderRightStyle || 'solid';
      el.style.borderRightColor = css.borderRightColor || css.borderColor || 'transparent';
    }
    if (css.borderBottomWidth) {
      el.style.borderBottomWidth = css.borderBottomWidth;
      el.style.borderBottomStyle = css.borderBottomStyle || 'solid';
      el.style.borderBottomColor = css.borderBottomColor || css.borderColor || 'transparent';
    }
    if (css.borderLeftWidth) {
      el.style.borderLeftWidth = css.borderLeftWidth;
      el.style.borderLeftStyle = css.borderLeftStyle || 'solid';
      el.style.borderLeftColor = css.borderLeftColor || css.borderColor || 'transparent';
    }
    // Border radius per corner
    if (css.borderTopLeftRadius) el.style.borderTopLeftRadius = css.borderTopLeftRadius;
    if (css.borderTopRightRadius) el.style.borderTopRightRadius = css.borderTopRightRadius;
    if (css.borderBottomLeftRadius) el.style.borderBottomLeftRadius = css.borderBottomLeftRadius;
    if (css.borderBottomRightRadius) el.style.borderBottomRightRadius = css.borderBottomRightRadius;
    // Typography
    if (css.fontFamily) el.style.fontFamily = css.fontFamily;
    if (css.fontWeight) el.style.fontWeight = css.fontWeight;
    if (css.fontStyle) el.style.fontStyle = css.fontStyle;
    if (css.textAlign) el.style.textAlign = css.textAlign;
    if (css.letterSpacing) el.style.letterSpacing = css.letterSpacing;
    if (css.textDecoration) el.style.textDecoration = css.textDecoration;
    if (css.textTransform) el.style.textTransform = css.textTransform;
    if (css.whiteSpace) el.style.whiteSpace = css.whiteSpace;
    if (css.wordBreak) el.style.wordBreak = css.wordBreak;
    if (css.textShadow && css.textShadow !== 'none') el.style.textShadow = css.textShadow;
    // Scale font size to emulator
    if (css.fontSize) {
      const origPx = parseFloat(css.fontSize) || 14;
      el.style.fontSize = (origPx * scaleFactor) + 'px';
    }
    // Scale line-height
    if (css.lineHeight && css.lineHeight !== 'normal') {
      const lhPx = parseFloat(css.lineHeight);
      if (!isNaN(lhPx)) el.style.lineHeight = (lhPx * scaleFactor) + 'px';
      else el.style.lineHeight = css.lineHeight;
    }
    // Scale padding
    if (css.paddingTop) el.style.paddingTop = (parseFloat(css.paddingTop) * scaleFactor) + 'px';
    if (css.paddingRight) el.style.paddingRight = (parseFloat(css.paddingRight) * scaleFactor) + 'px';
    if (css.paddingBottom) el.style.paddingBottom = (parseFloat(css.paddingBottom) * scaleFactor) + 'px';
    if (css.paddingLeft) el.style.paddingLeft = (parseFloat(css.paddingLeft) * scaleFactor) + 'px';
    // Box shadow
    if (css.boxShadow && css.boxShadow !== 'none') el.style.boxShadow = css.boxShadow;
    // Background image / gradient
    if (css.backgroundImage && css.backgroundImage !== 'none') {
      el.style.backgroundImage = css.backgroundImage;
      if (css.backgroundSize) el.style.backgroundSize = css.backgroundSize;
      if (css.backgroundPosition) el.style.backgroundPosition = css.backgroundPosition;
      if (css.backgroundRepeat) el.style.backgroundRepeat = css.backgroundRepeat;
    }
    // Opacity
    if (css.opacity && css.opacity !== '1') el.style.opacity = css.opacity;
    // Flex layout
    if (css.display) el.style.display = css.display;
    if (css.flexDirection) el.style.flexDirection = css.flexDirection;
    if (css.justifyContent) el.style.justifyContent = css.justifyContent;
    if (css.alignItems) el.style.alignItems = css.alignItems;
    if (css.gap) el.style.gap = css.gap;
    // Content: use htmlSnapshot if available, else text
    if (it.htmlSnapshot && it.htmlSnapshot.trim()) {
      el.innerHTML = '<style>input,select,textarea,button{border:none !important;outline:none !important;box-shadow:none !important;}</style>' + it.htmlSnapshot;
    } else if (it.text) {
      el.textContent = it.text;
    }
    el.style.overflow = 'hidden';
    el.style.boxSizing = 'border-box';
  }
  
  const activeEffects = it.effects || (it.effect && it.effect !== 'none' ? [it.effect] : []);
  if (activeEffects.includes('glassmorphism')) {
    const gColor = it.glassColor || '#ffffff';
    const gOpacity = it.glassOpacity !== undefined ? it.glassOpacity : 0.12;
    let r = 255, g = 255, b = 255;
    if (gColor.startsWith('#')) {
      const hex = gColor.replace('#', '');
      if (hex.length === 3) {
        r = parseInt(hex[0]+hex[0], 16);
        g = parseInt(hex[1]+hex[1], 16);
        b = parseInt(hex[2]+hex[2], 16);
      } else if (hex.length === 6) {
        r = parseInt(hex.substring(0, 2), 16);
        g = parseInt(hex.substring(2, 4), 16);
        b = parseInt(hex.substring(4, 6), 16);
      }
    }
    el.style.backgroundColor = 'rgba(' + r + ', ' + g + ', ' + b + ', ' + gOpacity + ')';
    el.style.backdropFilter = 'blur(12px)';
    el.style.border = '1px solid rgba(255, 255, 255, 0.15)';
  }
  if (activeEffects.includes('shadow')) {
    const sColor = it.shadowColor || '#000000';
    const sBlur = it.shadowBlur !== undefined ? it.shadowBlur : 10;
    const sDir = it.shadowDir || 'all';
    let ox = 0, oy = 0;
    if (sDir === 'right') ox = 5;
    else if (sDir === 'left') ox = -5;
    else if (sDir === 'bottom') oy = 5;
    else if (sDir === 'top') oy = -5;
    el.style.boxShadow = ox + 'px ' + oy + 'px ' + sBlur + 'px ' + sColor;
  } else if (activeEffects.includes('glow')) {
    el.style.boxShadow = '0 0 15px ' + (it.color || '#3b82f6');
  }
  
  // Visual indicator for background elements in emulator
  if (it.isBackground) {
    el.style.outline = '1px dashed #10b981';
  }

  if (it.rotation && it.rotation !== 0) {
    el.style.transform = 'rotate(' + it.rotation + 'deg)';
  }
  
  screen.appendChild(el);
});
  }

  // \u2500\u2500\u2500 Vision Scan Panel \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  const toggleVisionBtn = document.getElementById('toggleVision');
  const visionPanelEl = document.getElementById('visionPanel');
  const vpUrlInput = document.getElementById('vpUrlInput');
  const vpLoadBtn = document.getElementById('vpLoadBtn');
  const vpCaptureBtn = document.getElementById('vpCaptureBtn');
  const vpAddToCanvasBtn = document.getElementById('vpAddToCanvasBtn');
  const vpClearBtn = document.getElementById('vpClearBtn');
  const vpCloseBtn = document.getElementById('vpCloseBtn');
  const vpElementsList = document.getElementById('vpElementsList');
  const vpEmptyState = document.getElementById('vpEmptyState');
  const vpCountEl = document.getElementById('vpCount');
  const vpCaptureHint = document.getElementById('vpCaptureHint');
  const vpStatusDot = document.getElementById('vpStatusDot');
  const vpStatusText = document.getElementById('vpStatusText');

  let vpCapturedElements = [];
  let vpCaptureActive = false;

  function vpUpdateUI() {
const has = vpCapturedElements.length > 0;
vpAddToCanvasBtn.disabled = !has;
vpClearBtn.disabled = !has;
vpCountEl.textContent = vpCapturedElements.length;
if (vpEmptyState) vpEmptyState.style.display = has ? 'none' : '';
  }

  function vpRenderElements() {
const cards = vpElementsList.querySelectorAll('.vp-element-card');
cards.forEach(c => c.remove());
vpCapturedElements.forEach((el, idx) => {
  const card = document.createElement('div');
  card.className = 'vp-element-card';
  let classesHtml = (el.classes || []).slice(0, 3).map(c => '<span>.' + c + '</span>').join('');
  let textPreview = el.text ? '<div class="text-preview">' + el.text.substring(0, 80) + '</div>' : '';
  card.innerHTML = '<button class="remove-btn" data-idx="' + idx + '"><i class="fas fa-times"></i></button>' +
    '<div class="tag">&lt;' + el.tag + (el.id ? '#' + el.id : '') + '&gt;</div>' +
    '<div class="info">' + (el.rect.width + 'x' + el.rect.height) + ' ' + classesHtml + '</div>' +
    textPreview;
  vpElementsList.appendChild(card);
});
vpElementsList.querySelectorAll('.remove-btn').forEach(btn => {
  btn.addEventListener('click', function() {
    const idx = parseInt(this.getAttribute('data-idx'));
    vpCapturedElements.splice(idx, 1);
    vpRenderElements();
    vpUpdateUI();
  });
});
vpUpdateUI();
  }

  if (toggleVisionBtn && visionPanelEl) {
toggleVisionBtn.addEventListener('click', () => {
  const isCollapsed = visionPanelEl.classList.contains('vision-collapsed');
  visionPanelEl.classList.toggle('vision-collapsed', !isCollapsed);
  toggleVisionBtn.classList.toggle('active', isCollapsed);
  if (isCollapsed && vpCapturedElements.length === 0) {
    // Auto-resize canvas when panel opens
    setTimeout(sketchRedraw, 50);
  }
});
  }

  if (vpCloseBtn) {
vpCloseBtn.addEventListener('click', () => {
  visionPanelEl.classList.add('vision-collapsed');
  toggleVisionBtn.classList.remove('active');
});
  }

  if (vpLoadBtn) {
vpLoadBtn.addEventListener('click', () => {
  const url = vpUrlInput.value.trim();
  if (!url) return;
  vpStatusText.textContent = 'Loading...';
  vpCaptureBtn.disabled = true;
  vpCaptureBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
  vscode.postMessage({ type: 'visionLoadUrl', url: url });
});
  }

  if (vpUrlInput) {
vpUrlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const url = vpUrlInput.value.trim();
    if (!url) return;
    vpStatusText.textContent = 'Loading...';
    vpCaptureBtn.disabled = true;
    vpCaptureBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    vscode.postMessage({ type: 'visionLoadUrl', url: url });
  }
});
  }

  if (vpCaptureBtn) {
vpCaptureBtn.addEventListener('click', () => {
  if (!vpCaptureActive) {
    vscode.postMessage({ type: 'visionStartCapture' });
  } else {
    vscode.postMessage({ type: 'visionStopCapture' });
  }
});
  }

  if (vpClearBtn) {
vpClearBtn.addEventListener('click', () => {
  vpCapturedElements = [];
  vpRenderElements();
});
  }

  if (vpAddToCanvasBtn) {
vpAddToCanvasBtn.addEventListener('click', () => {
  if (vpCapturedElements.length === 0) return;
  vpAddToCanvasBtn.disabled = true;
  vpAddToCanvasBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';
  vpStatusText.textContent = 'Converting elements to canvas items...';
  vscode.postMessage({ type: 'visionCaptureToCanvas', elements: vpCapturedElements, canvasWidth: baseCanvasWidth, canvasHeight: baseCanvasHeight });
});
  }

  // Handle messages from extension host for vision
  // (extends the existing message listener at line 5827)
  // We use a separate approach: override the existing listener by adding another one
  // Actually, we'll handle it via the existing message listener by adding cases there.
  // Since we can't modify the existing listener easily, we'll use a custom event approach.
  // Instead, let's just add handling in the existing window message listener.
  // The existing listener is at ~line 5827. We'll modify it.
  // For now, we define the handler functions that will be called from the message listener.

  function _handleVisionMessage(msg) {
switch (msg.type) {
  case 'visionUrlLoaded':
    vpStatusDot.classList.add('active');
    vpStatusText.textContent = msg.title || msg.url;
    vpCaptureBtn.disabled = false;
    vpCaptureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    vpCaptureBtn.className = 'vp-btn success';
    break;
  case 'visionCaptureStarted':
    vpCaptureActive = true;
    vpCaptureBtn.innerHTML = '<i class="fas fa-stop"></i> Stop Capture';
    vpCaptureBtn.className = 'vp-btn danger';
    vpCaptureHint.classList.add('active');
    vpStatusText.textContent = 'Capture active - click elements in browser';
    break;
  case 'visionCaptureStopped':
    vpCaptureActive = false;
    vpCaptureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    vpCaptureBtn.className = 'vp-btn success';
    vpCaptureHint.classList.remove('active');
    vpStatusText.textContent = 'Capture stopped (' + vpCapturedElements.length + ' elements)';
    break;
  case 'visionElementCaptured':
    vpCapturedElements.push(msg.element);
    vpRenderElements();
    vpStatusText.textContent = 'Captured: <' + msg.element.tag + '> (' + vpCapturedElements.length + ' total)';
    break;
  case 'visionBrowserClosed':
    vpCaptureActive = false;
    vpCaptureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    vpCaptureBtn.className = 'vp-btn success';
    vpCaptureBtn.disabled = true;
    vpStatusDot.classList.remove('active');
    vpStatusText.textContent = 'Browser closed. Enter a URL to reopen.';
    break;
  case 'visionError':
    vpStatusText.textContent = 'Error: ' + msg.error;
    vpStatusDot.classList.remove('active');
    vpCaptureBtn.disabled = true;
    vpCaptureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    vpCaptureBtn.className = 'vp-btn success';
    break;
  case 'visionItemsAdded': {
    // Items were converted and added to canvas
    const items = msg.items || [];
    console.log('[VISION_DEBUG] visionItemsAdded received', items.length, 'items');
    items.forEach((it, i) => {
      console.log('[VISION_DEBUG] item', i, 'kind:', it.kind, 'hasCss:', !!it.css, 'cssKeys:', it.css ? Object.keys(it.css).length : 0, 'hasHtmlSnapshot:', !!it.htmlSnapshot, 'htmlSnapshotLen:', it.htmlSnapshot ? it.htmlSnapshot.length : 0, 'hasFullCssText:', !!it.fullCssText, 'fullCssTextLen:', it.fullCssText ? it.fullCssText.length : 0);
      if (it.css) {
        const sampleProps = {};
        ['backgroundColor','color','fontSize','fontWeight','display','padding','borderRadius','boxShadow','opacity'].forEach(k => {
          if (it.css[k]) sampleProps[k] = it.css[k];
        });
        console.log('[VISION_DEBUG] item', i, 'css sample:', JSON.stringify(sampleProps));
      }
    });
    if (items.length > 0) {
      pushCanvasState();
      items.forEach(it => sketchItems.push(it));
      sketchRedraw();
      startAnimLoopIfNeeded();
      if (typeof updateEmulator === 'function') updateEmulator();
      sketchStatus.textContent = sketchItems.length + ' items';
      toast.textContent = 'Added ' + items.length + ' elements from vision scan!';
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 2500);
      vpCapturedElements = [];
      vpRenderElements();
    }
    vpAddToCanvasBtn.disabled = false;
    vpAddToCanvasBtn.innerHTML = '<i class="fas fa-plus"></i> Add to Canvas';
    vpStatusText.textContent = items.length + ' elements added to canvas';
    break;
  }
}
  }

  // Inject vision message handling into the existing message listener
  const _origMsgListener = window.__sketchMsgListener;
  // We'll patch it by adding a check at the top of the existing listener
  // Actually, let's just add a second listener - vision messages have unique types so no conflict
  // But VS Code webview only supports one onMessage, so let's just use the same window.addEventListener
  // The existing listener at line 5827 already handles 'loadComponents'. We'll add vision handling there.
  // Since we can't easily modify the existing listener, we'll use a mutation approach.
  // Best approach: store a global function and call it from the existing listener.
  window.__handleVisionMsg = _handleVisionMessage;

  setTimeout(() => {
sketchRedraw();
updateCanvasCursor();
if (sketchItems.length > 0) {
  document.querySelectorAll('#sketchToolbar button[data-tool]').forEach(function(b) {
    b.classList.toggle('active', b.getAttribute('data-tool') === sketchTool);
  });
}
  }, 100);
  window.addEventListener('resize', sketchRedraw);
})();
</script>
</body>
</html>`;
  }
  getHtml(darkLogoUri = "", darkTextUri = "") {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
<style>
:root {
  --bg: #09090b;
  --surface: #121215;
  --surface2: #1c1c21;
  --text: #f4f4f5;
  --text-muted: #71717a;
  --accent: #ffffff;
  --border: #232328;
  --success: #10b981;
  --warn: #f59e0b;
  --error: #ef4444;
}
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
body {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: var(--bg);
  color: var(--text);
  font-size: 13px;
  line-height: 1.5;
  overflow: hidden;
  height: 100vh;
  display: flex;
  flex-direction: column;
}
::-webkit-scrollbar {
  width: 4px;
  height: 4px;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  background: #27272a;
  border-radius: 2px;
}
::-webkit-scrollbar-thumb:hover {
  background: #3f3f46;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: var(--bg);
  border-bottom: 1px solid #141417;
  height: 48px;
  flex-shrink: 0;
}
.header-left {
  display: flex;
  align-items: center;
}
.brand {
  display: flex;
  align-items: center;
}
.brand-logo {
  height: 20px;
  width: auto;
  display: block;
}
.brand-text {
  height: 10px;
  width: auto;
  margin-left: 8px;
  display: block;
}
.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  position: relative;
}
.header-icon-btn {
  position: relative;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid #1c1c24;
  background: #0d0d11;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: #a1a1aa;
  transition: all 0.2s ease;
  outline: none;
}
.header-icon-btn:hover {
  background: #18181b;
  border-color: #27272a;
  color: #fff;
}
.header-icon-btn.active {
  background: #18181b;
  border-color: var(--accent);
  color: var(--accent);
}
.status-dot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  border: 1px solid #09090b;
  font-size: 0px !important;
  color: transparent !important;
}
.status-dot.connected {
  background: #10b981;
}
.status-dot.disconnected {
  background: #f59e0b;
}
.preset-badge {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--surface2);
  color: var(--text);
  border: 1px solid var(--border);
  display: none !important;
  font-weight: 600;
  margin-left: 8px;
}
.profile-dropdown {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 8px;
  background: #09090b;
  border: 1px solid #232328;
  border-radius: 20px;
  width: 320px;
  box-shadow: 0 20px 40px rgba(0,0,0,0.6);
  z-index: 1500;
  display: none;
  padding: 18px;
}
.profile-dropdown.open {
  display: block;
}
.profile-dropdown .pd-header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-bottom: 18px;
  border-bottom: 1px solid #1c1c21;
  margin-bottom: 16px;
}
.profile-dropdown .pd-avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 1.5px solid #232328;
  background: #121215;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  font-weight: 600;
  flex-shrink: 0;
}
.profile-dropdown .pd-header-info {
  display: flex;
  flex-direction: column;
}
.profile-dropdown .pd-name {
  font-size: 16px;
  font-weight: 700;
  color: #ffffff;
}
.profile-dropdown .pd-plan {
  font-size: 12px;
  color: #71717a;
  margin-top: 3px;
  font-weight: 500;
}
.profile-dropdown .pd-card-row {
  margin-bottom: 14px;
}
.profile-dropdown .pd-card {
  background: #121215;
  border: 1px solid #232328;
  border-radius: 12px;
  padding: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.profile-dropdown .pd-card-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.profile-dropdown .pd-circle-icon {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #1c1c21;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #a1a1aa;
  font-size: 12px;
}
.profile-dropdown .pd-card-info {
  display: flex;
  flex-direction: column;
}
.profile-dropdown .pd-card-label {
  font-size: 9px;
  font-weight: 700;
  color: #71717a;
  letter-spacing: 0.5px;
  line-height: 1;
}
.profile-dropdown .pd-card-val {
  font-size: 13px;
  font-weight: 600;
  color: #ffffff;
  margin-top: 4px;
}
.profile-dropdown .pd-badge {
  font-size: 11px;
  background: #27272a;
  color: #e4e4e7;
  padding: 3px 10px;
  border-radius: 6px;
  font-weight: 600;
}
.profile-dropdown .pd-actions-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.profile-dropdown .pd-action-btn {
  background: #09090b;
  border: 1px solid #232328;
  border-radius: 12px;
  padding: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  transition: all 0.15s ease;
  user-select: none;
}
.profile-dropdown .pd-action-btn:hover {
  background: #121215;
  border-color: #3f3f46;
}
.profile-dropdown .pd-action-left {
  display: flex;
  align-items: center;
  gap: 12px;
  color: #ffffff;
  font-size: 13px;
  font-weight: 500;
}
.profile-dropdown .pd-chevron {
  color: #71717a;
  font-size: 10px;
  transition: transform 0.15s ease;
}
.profile-dropdown .pd-action-btn:hover .pd-chevron {
  transform: translateX(2px);
}
.profile-dropdown .pd-danger-btn {
  border-color: rgba(239, 68, 68, 0.25);
  background: rgba(239, 68, 68, 0.02);
}
.profile-dropdown .pd-danger-btn:hover {
  background: rgba(239, 68, 68, 0.06);
  border-color: rgba(239, 68, 68, 0.5);
}
.profile-dropdown .pd-danger-btn .pd-action-left {
  color: #ef4444;
}
.profile-dropdown .pd-danger-btn .pd-circle-icon {
  background: rgba(239, 68, 68, 0.08);
  color: #ef4444;
}
.profile-dropdown .pd-danger-btn .pd-chevron {
  color: #ef4444;
}
.chat-container {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
}
#chatContainer:has(.message) #emptyState,
#chatContainer:has(.thinking) #emptyState,
#chatContainer:has(.tool-progress) #emptyState {
  display: none !important;
}
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding-top: 18vh;
}
.center-logo {
  width: 80px;
  height: auto;
  opacity: 0.95;
}
.center-text {
  font-size: 15px;
  font-weight: 500;
  color: #f4f4f5;
  margin-top: 24px;
  font-family: inherit;
  letter-spacing: 0.1px;
}
.message {
  margin-bottom: 16px;
  padding: 12px 14px;
  border-radius: 8px;
  background: #121215;
  border: 1px solid #232328;
  white-space: pre-wrap;
  word-wrap: break-word;
  color: #e4e4e7;
  font-size: 13px;
}
.message.user {
  background: #1c1c21;
  border-color: #2e2e38;
}
.message.assistant {
  border-color: #1a2a22;
}
.message.tool {
  border-color: #27272a;
  font-size: 11px;
  color: #a1a1aa;
}
.message .label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: #71717a;
  margin-bottom: 6px;
  font-weight: 600;
}
.message .label.user-label {
  color: #a1a1aa;
}
.message .label.assistant-label {
  color: var(--accent);
}
.message .label.tool-label {
  color: var(--warn);
}
.thinking {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  color: #71717a;
  font-size: 12.5px;
}
.thinking .dot-pulse {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulse 1.2s infinite;
}
.thinking .dot-pulse:nth-child(2) {
  animation-delay: 0.2s;
}
.thinking .dot-pulse:nth-child(3) {
  animation-delay: 0.4s;
}
@keyframes pulse { 0%, 80%, 100% { opacity: 0.3; } 40% { opacity: 1; } }
.tool-call {
  display: inline-block;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--surface2);
  color: var(--warn);
  margin: 2px;
}
.tool-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  margin: 8px 0;
  background: #121215;
  border: 1px solid #232328;
  border-left: 3px solid var(--accent);
  border-radius: 8px;
  font-size: 12px;
}
.tool-progress .tool-spinner {
  width: 14px;
  height: 14px;
  border: 1.5px solid #232328;
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: tspin 0.7s linear infinite;
  flex-shrink: 0;
}
.tool-progress .tool-name {
  color: #fff;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
}
.tool-progress .tool-status {
  color: #71717a;
  margin-left: 8px;
  font-size: 10px;
}
.tool-progress.done {
  border-left-color: var(--success);
}
.tool-progress.done .tool-spinner {
  border-color: var(--success);
  animation: none;
}
.tool-progress .tool-spinner.done-icon {
  border: none;
  animation: none;
  color: var(--success);
  font-size: 14px;
  text-align: center;
}
.tool-progress.error {
  border-left-color: var(--error);
}
.tool-progress.error .tool-spinner {
  border: none;
  animation: none;
  color: var(--error);
  font-size: 14px;
  text-align: center;
}
@keyframes tspin { to { transform: rotate(360deg); } }
.message.tool {
  background: #09090b;
  border: 1px solid #1c1c21;
  border-radius: 6px;
  margin: 6px 0;
  padding: 0;
  font-family: 'Cascadia Code', 'Fira Code', 'JetBrains Mono', Consolas, monospace;
}
.message.tool .terminal-output {
  background: none;
  padding: 10px 12px;
  margin: 0;
  color: #d4d4d4;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 11.5px;
  line-height: 1.45;
  max-height: 300px;
  overflow-y: auto;
}
code {
  background: #1c1c21;
  color: #e4e4e7;
  border: 1px solid #2d2d39;
  padding: 1px 4px;
  border-radius: 4px;
  font-size: 11.5px;
  font-family: 'Cascadia Code', 'Fira Code', 'JetBrains Mono', Consolas, monospace;
}
.code-block {
  background: #09090b;
  border: 1px solid #1c1c21;
  border-radius: 8px;
  margin: 8px 0;
  overflow: hidden;
  position: relative;
}
.code-block .code-lang {
  position: absolute;
  top: 4px;
  right: 8px;
  font-size: 10px;
  color: #888;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.code-block:hover .copy-btn {
  opacity: 1;
}
.code-block .copy-btn:hover {
  background: #444;
  color: #fff;
}
.msg-content ul, .msg-content ol {
  margin: 4px 0;
  padding-left: 22px;
}
.msg-content li {
  margin: 2px 0;
}
.msg-content li > ul, .msg-content li > ol {
  margin: 0;
}
.msg-content h1 {
  font-size: 16px;
  font-weight: 700;
  margin: 12px 0 6px;
  color: #e6e6e6;
}
.msg-content h2 {
  font-size: 14px;
  font-weight: 700;
  margin: 10px 0 5px;
  color: #e6e6e6;
}
.msg-content h3 {
  font-size: 13px;
  font-weight: 600;
  margin: 8px 0 4px;
}
.msg-content p {
  margin: 4px 0;
}
.msg-content strong {
  color: #e6e6e6;
  font-weight: 700;
}
.msg-content em {
  font-style: italic;
}
.msg-content blockquote {
  border-left: 3px solid var(--accent);
  padding-left: 10px;
  margin: 6px 0;
  color: var(--text-muted);
}
.tool-progress.change-card {
  border-left-color: var(--success);
  cursor: default;
}
.tool-progress.change-card .change-buttons {
  display: flex;
  gap: 4px;
  margin-left: auto;
  flex-shrink: 0;
}
.tool-progress.change-card .change-accept,
.tool-progress.change-card .change-reject {
  border: none;
  border-radius: 3px;
  padding: 2px 8px;
  cursor: pointer;
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
}
.tool-progress.change-card .change-accept {
  background: var(--success);
  color: #000;
}
.tool-progress.change-card .change-reject {
  background: var(--error);
  color: #fff;
}
.tool-progress.change-card .change-accept:hover,
.tool-progress.change-card .change-reject:hover {
  opacity: 0.8;
}
.tool-progress.change-card .change-accept:disabled,
.tool-progress.change-card .change-reject:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.attachments-container {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px;
  background: var(--bg);
  border-top: 1px solid #141417;
}
.attachment-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  background: #121215;
  border: 1px solid #232328;
  border-radius: 6px;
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
.input-card {
  position: relative;
  margin: 12px;
  background: #121215;
  border: 1px solid #232328;
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: 0 4px 20px rgba(0,0,0,0.3);
  flex-shrink: 0;
}
.input-card textarea {
  width: 100%;
  background: transparent;
  color: #fff;
  border: none;
  font-family: inherit;
  font-size: 13.5px;
  resize: none;
  min-height: 28px;
  max-height: 140px;
  outline: none;
  line-height: 1.4;
}
.input-card textarea::placeholder {
  color: #52525b;
}
.input-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 6px;
  justify-content: space-between;
  align-items: center;
}
.toolbar-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.toolbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
@media (max-width: 320px) {
  .custom-select-trigger, .select-wrapper select {
padding: 4px 14px 4px 5px !important;
font-size: 10px !important;
background-position: right 3px top 50% !important;
background-size: 6px auto !important;
  }
  .toolbar-left button, .sketch-toggle {
width: 22px !important;
height: 22px !important;
  }
  .toolbar-right button#sendBtn,
  .toolbar-right button#cancelBtn,
  #magicWandBtn {
width: 22px !important;
height: 22px !important;
  }
  .toolbar-right button#sendBtn svg,
  .toolbar-right button#cancelBtn svg,
  #magicWandBtn svg,
  #magicWandBtn i {
width: 10px !important;
height: 10px !important;
font-size: 9px !important;
  }
}
.select-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}
.select-wrapper select {
  appearance: none;
  background: #1a1a20;
  border: 1px solid #282833;
  color: #e4e4e7;
  padding: 4px 20px 4px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
  background-image: url('data:image/svg+xml;charset=US-ASCII,<svg xmlns="http://www.w3.org/2000/svg" width="292.4" height="292.4" viewBox="0 0 292.4 292.4"><path fill="%23a1a1aa" d="M287 69.4a17.6 17.6 0 0 0-13-5.4H18.4c-5 0-9.3 1.8-12.9 5.4A17.6 17.6 0 0 0 0 82.2c0 5 1.8 9.3 5.4 12.9l128 127.9c3.6 3.6 7.8 5.4 12.8 5.4s9.2-1.8 12.8-5.4L287 95c3.5-3.5 5.4-7.8 5.4-12.8 0-5-1.9-9.2-5.5-12.8z"/></svg>');
  background-repeat: no-repeat;
  background-position: right 6px top 50%;
  background-size: 7px auto;
  transition: all 0.15s ease;
}
.select-wrapper select:hover {
  background-color: #23232c;
  border-color: #3f3f50;
  color: #fff;
}
.select-wrapper.has-icon select {
  padding-left: 24px;
}
.select-wrapper .select-icon {
  position: absolute;
  left: 8px;
  pointer-events: none;
  display: flex;
  align-items: center;
  color: #a1a1aa;
}
.toolbar-left button, .sketch-toggle {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid #282833;
  background: #1a1a20;
  color: #a1a1aa;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
  outline: none;
}
.toolbar-left button:hover, .sketch-toggle:hover {
  background: #23232c;
  border-color: #3f3f50;
  color: #fff;
}
.sketch-toggle.active {
  background: #23232c;
  border-color: var(--accent);
  color: var(--accent);
}
.sketch-dropdown-wrapper {
  position: relative;
  display: inline-flex;
}
.sketch-dropdown {
  display: none;
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  background: #1a1a20;
  border: 1px solid #282833;
  border-radius: 8px;
  padding: 4px;
  z-index: 9999;
  min-width: 120px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.5);
}
.sketch-dropdown.open {
  display: block;
}
.sketch-dropdown-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-radius: 6px;
  color: #a1a1aa;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.12s ease;
  white-space: nowrap;
}
.sketch-dropdown-item:hover {
  background: #23232c;
  color: #fff;
}
.sketch-dropdown-item i {
  width: 14px;
  text-align: center;
  font-size: 11px;
}
.toolbar-right button#sendBtn {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: #27272a;
  color: #d4d4d8;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
  outline: none;
}
.toolbar-right button#sendBtn:hover {
  background: #3f3f46;
  color: #fff;
}
.toolbar-right button#sendBtn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.toolbar-right button#cancelBtn {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: #ef4444;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: opacity 0.15s ease;
  outline: none;
}
.toolbar-right button#cancelBtn:hover {
  opacity: 0.9;
}
.bottom-nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: #09090b;
  border-top: 1px solid #141417;
  flex-shrink: 0;
}
.new-session-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid #1c1c24;
  background: #0d0d11;
  color: #a1a1aa;
  cursor: pointer;
  font-size: 11px;
  font-weight: 500;
  transition: all 0.2s ease;
  outline: none;
}
.new-session-btn:hover {
  background: #18181b;
  border-color: #27272a;
  color: #fff;
}
.nav-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.nav-icon-btn {
  background: transparent;
  border: none;
  color: #71717a;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  transition: all 0.2s ease;
  outline: none;
}
.nav-icon-btn:hover {
  color: #fff;
  background: #18181b;
}
.message-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(255, 255, 255, 0.03);
  justify-content: flex-end;
}
.action-btn {
  background: transparent;
  border: none;
  color: #71717a;
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
  outline: none;
}
.action-btn:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.06);
}
.action-btn.active-like {
  color: var(--success) !important;
}
.action-btn.active-dislike {
  color: var(--error) !important;
}
.message.generating .message-actions {
  display: none !important;
}
.history-modal-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(9, 9, 11, 0.85);
  backdrop-filter: blur(8px);
  z-index: 1800;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.25s ease;
}
.history-modal-overlay.open {
  opacity: 1;
  pointer-events: auto;
}
.history-modal {
  width: 90%;
  max-width: 400px;
  max-height: 80%;
  background: #0f0f13;
  border: 1px solid #1c1c24;
  border-radius: 16px;
  box-shadow: 0 20px 40px rgba(0,0,0,0.6);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transform: scale(0.95);
  transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.history-modal-overlay.open .history-modal {
  transform: scale(1);
}
.history-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 18px;
  border-bottom: 1px solid #1c1c24;
  flex-shrink: 0;
}
.history-modal-header h3 {
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.history-modal-header .close-btn {
  background: transparent;
  border: none;
  color: #a1a1aa;
  font-size: 20px;
  cursor: pointer;
  outline: none;
  line-height: 1;
}
.history-modal-header .close-btn:hover {
  color: #fff;
}
.history-search-container {
  padding: 12px 18px;
  border-bottom: 1px solid #1c1c24;
  display: flex;
  gap: 8px;
  align-items: center;
}
.history-search-input {
  flex: 1;
  background: #15151a;
  border: 1px solid #232328;
  color: #fff;
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 12px;
  outline: none;
  font-family: inherit;
}
.history-search-input::placeholder {
  color: #52525b;
}
.history-search-input:focus {
  border-color: var(--accent);
}
.history-modal-content {
  flex: 1;
  overflow-y: auto;
  padding: 12px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  scrollbar-width: none;
}
.history-modal-content::-webkit-scrollbar {
  display: none;
}
.session-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  background: #15151a;
  border: 1px solid #232328;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.session-item:hover {
  background: #1c1c24;
  border-color: #3f3f50;
}
.session-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
.session-title {
  font-size: 11.5px;
  font-weight: 500;
  color: #e4e4e7;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-date {
  font-size: 9px;
  color: #71717a;
}
.session-delete-btn {
  background: transparent;
  border: none;
  color: #71717a;
  cursor: pointer;
  padding: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  transition: all 0.15s ease;
  margin-left: 6px;
}
.session-delete-btn:hover {
  color: #ef4444;
  background: rgba(239, 68, 68, 0.1);
}
.dropzone-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(9, 9, 11, 0.85);
  backdrop-filter: blur(4px);
  border: 2px dashed var(--accent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  z-index: 2000;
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
.suggestion-prompts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  margin-top: 20px;
  max-width: 90%;
}
.suggestion-chip {
  background: #15151a;
  border: 1px solid #232328;
  color: #a1a1aa;
  padding: 6px 12px;
  border-radius: 20px;
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s ease;
  font-family: inherit;
  outline: none;
}
.suggestion-chip:hover {
  background: #1c1c24;
  border-color: #3f3f50;
  color: #fff;
}
.custom-select {
  position: relative;
  display: inline-block;
  user-select: none;
}
.custom-select-trigger {
  background: #1a1a20;
  border: 1px solid #282833;
  color: #e4e4e7;
  padding: 4px 20px 4px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  transition: all 0.15s ease;
  background-image: url('data:image/svg+xml;charset=US-ASCII,<svg xmlns="http://www.w3.org/2000/svg" width="292.4" height="292.4" viewBox="0 0 292.4 292.4"><path fill="%23a1a1aa" d="M287 69.4a17.6 17.6 0 0 0-13-5.4H18.4c-5 0-9.3 1.8-12.9 5.4A17.6 17.6 0 0 0 0 82.2c0 5 1.8 9.3 5.4 12.9l128 127.9c3.6 3.6 7.8 5.4 12.8 5.4s9.2-1.8 12.8-5.4L287 95c3.5-3.5 5.4-7.8 5.4-12.8 0-5-1.9-9.2-5.5-12.8z"/></svg>');
  background-repeat: no-repeat;
  background-position: right 6px top 50%;
  background-size: 7px auto;
}
.custom-select-trigger:hover {
  background-color: #23232c;
  border-color: #3f3f50;
  color: #fff;
}
.custom-options {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  min-width: 120px;
  background: #0f0f13;
  border: 1px solid #1c1c24;
  border-radius: 8px;
  box-shadow: 0 10px 25px rgba(0,0,0,0.5);
  display: none;
  flex-direction: column;
  padding: 4px;
  z-index: 1200;
}
.custom-select.open .custom-options {
  display: flex;
}
.custom-option {
  padding: 6px 10px;
  font-size: 11px;
  color: #a1a1aa;
  cursor: pointer;
  border-radius: 4px;
  transition: all 0.15s ease;
  text-align: left;
}
.custom-option:hover {
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
}
.custom-option.selected {
  background: var(--accent);
  color: #000;
  font-weight: 600;
}
.toolbar-right button#sendBtn, .toolbar-right button#cancelBtn {
  padding: 0 !important;
}
.toolbar-right button#sendBtn[style*="display: inline-block"] {
  display: inline-flex !important;
}
.toolbar-right button#cancelBtn[style*="display: inline-block"] {
  display: inline-flex !important;
}
.toolbar-right button#sendBtn svg, .toolbar-right button#cancelBtn svg {
  display: block !important;
  margin: 0 !important;
}
.nav-icon-btn, .header-icon-btn {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 0 !important;
}
.nav-icon-btn svg, .header-icon-btn svg {
  display: block !important;
  margin: 0 !important;
}
#magicWandBtn:hover {
  background: #3f3f46 !important;
  color: #fff !important;
}
#magicWandBtn.loading i {
  animation: magic-pulse 1.2s infinite ease-in-out !important;
}
@keyframes magic-pulse {
  0% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.18); opacity: 0.45; }
  100% { transform: scale(1); opacity: 1; }
}
.mention-dropdown {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  width: 100%;
  max-height: 200px;
  background: #1e1e24;
  border: 1px solid #2d2d37;
  border-radius: 8px;
  box-shadow: 0 -4px 12px rgba(0,0,0,0.4);
  z-index: 10000;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
.mention-dropdown-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: #e4e4e7;
  cursor: pointer;
  user-select: none;
  border-bottom: 1px solid rgba(255, 255, 255, 0.03);
}
.mention-dropdown-item:last-child {
  border-bottom: none;
}
.mention-dropdown-item:hover, .mention-dropdown-item.active {
  background: rgba(255, 255, 255, 0.08);
}
.mention-dropdown-item i {
  font-size: 13px;
  color: #a1a1aa;
  width: 16px;
  text-align: center;
}
</style>
</head>
<body>
<div class="dropzone-overlay" id="dropzoneOverlay">
  <div class="icon">\u{1F4E5}</div>
  <div class="text">Drop files or images here to attach</div>
</div>
<div class="history-modal-overlay" id="historyModal">
  <div class="history-modal">
<div class="history-modal-header">
  <h3>Chat History</h3>
  <div style="display:flex;align-items:center;gap:12px;">
    <button class="clear-all-btn" id="clearAllHistoryBtn" style="background:transparent;border:none;color:#ef4444;font-size:11px;font-weight:600;cursor:pointer;outline:none;padding:0;transition:opacity 0.15s ease;">Clear All</button>
    <button class="close-btn" id="closeHistoryBtn">&times;</button>
  </div>
</div>
<div class="history-search-container">
  <input type="text" class="history-search-input" id="historySearch" placeholder="Search sessions..." />
</div>
<div class="history-modal-content" id="historyList">
  <div style="text-align:center;color:var(--text-muted);margin-top:20px;font-size:11px;">Loading sessions...</div>
</div>
  </div>
</div>
<div class="header">
  <div class="header-left">
<div class="brand">
  <img src="${darkLogoUri}" class="brand-logo" alt="Logo" />
  <img src="${darkTextUri}" class="brand-text" alt="RUDRANEX" />
</div>
  </div>
  <div class="header-right">
<button class="header-icon-btn" id="newSessionHeaderBtn" title="New Session">
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
</button>
<button class="header-icon-btn" id="historyBtn" title="Chat History">
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
</button>
<button class="header-icon-btn" id="profileBtn" title="Account Settings">
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
  <span class="status-dot disconnected" id="avatarIcon">?</span>
</button>
<span id="profileName" style="display:none !important"></span>
<div class="profile-dropdown" id="profileDropdown">
  <div id="pdNotConnected">
    <div class="pd-header" style="text-align:center;padding:16px 12px">
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px">No account connected</div>
      <button class="pd-primary" id="pdConnect" style="padding:8px 20px">Connect Account</button>
    </div>
  </div>
  <div id="pdConnected" style="display:none">
    <div class="pd-header">
      <div class="pd-avatar" id="pdAvatar">M</div>
      <div class="pd-header-info">
        <div class="pd-name" id="pdName">User</div>
        <div class="pd-plan" id="pdPlan">Free Trial</div>
      </div>
    </div>
    
    <div class="pd-card-row">
      <div class="pd-card">
        <div class="pd-card-left">
          <div class="pd-circle-icon"><i class="far fa-user"></i></div>
          <div class="pd-card-info">
            <span class="pd-card-label">ROLE</span>
            <span class="pd-card-val" id="pdRole">User</span>
          </div>
        </div>
        <div class="pd-badge">user</div>
      </div>
    </div>

    <div class="pd-actions-list">
      <div class="pd-action-btn" id="pdRefresh">
        <div class="pd-action-left">
          <div class="pd-circle-icon"><i class="fas fa-redo-alt"></i></div>
          <span>Refresh Profile</span>
        </div>
        <i class="fas fa-chevron-right pd-chevron"></i>
      </div>

      <div class="pd-action-btn pd-danger-btn" id="pdDisconnect">
        <div class="pd-action-left">
          <div class="pd-circle-icon"><i class="fas fa-sign-out-alt"></i></div>
          <span>Disconnect Account</span>
        </div>
        <i class="fas fa-chevron-right pd-chevron"></i>
      </div>
    </div>
  </div>
</div>
  </div>
</div>
<div class="chat-container" id="chatContainer">
  <div class="empty-state" id="emptyState">
<img src="${darkLogoUri}" class="center-logo" alt="Logo" />
<div class="center-text">What shall we build today?</div>
<div class="suggestion-prompts" id="suggestionPrompts">
  <button class="suggestion-chip">Create Login Page</button>
  <button class="suggestion-chip">Audit this Code</button>
  <button class="suggestion-chip">Explain routing logic</button>
</div>
  </div>
</div>
<div class="attachments-container" id="attachmentsContainer" style="display:none"></div>
<div class="input-card">
  <div id="mentionDropdown" class="mention-dropdown" style="display:none;"></div>
  <textarea id="inputBox" rows="1" placeholder="Message Rudranex (Agent Mode)..."></textarea>
  <div class="input-toolbar">
<div class="toolbar-left">
  <div class="custom-select" id="customPresetSelect">
    <div class="custom-select-trigger" id="presetTrigger">
      <span class="trigger-text">Auto</span>
    </div>
    <div class="custom-options" id="presetOptions">
      <div class="custom-option selected" data-value="auto">Auto</div>
      <div class="custom-option" data-value="audit">Audit</div>
      <div class="custom-option" data-value="explain">Explain</div>
      <div class="custom-option" data-value="implement">Implement</div>
      <div class="custom-option" data-value="frontend">UI</div>
    </div>
  </div>
  <span class="preset-badge" id="presetBadge"></span>
  
  <div class="custom-select" id="customModelSelect">
    <div class="custom-select-trigger" id="modelTrigger">
      <span class="trigger-text">Pro</span>
    </div>
    <div class="custom-options" id="modelOptions">
      <div class="custom-option" data-value="basic">Basic</div>
      <div class="custom-option selected" data-value="pro">Pro</div>
      <div class="custom-option" data-value="ultra">Ultra</div>
    </div>
  </div>
  
  <button id="attachBtn" title="Attach file or image">
    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
  </button>

  <div class="sketch-dropdown-wrapper" id="sketchDropdownWrapper">
    <button id="sketchToggle" class="sketch-toggle" title="Sketch tools">
      <i class="fas fa-paintbrush" style="font-size:11px;"></i>
    </button>
    <div class="sketch-dropdown" id="sketchDropdown">
      <div class="sketch-dropdown-item" data-action="canvas">
        <i class="fas fa-vector-square"></i>
        <span>Canvas</span>
      </div>
      <div class="sketch-dropdown-item" data-action="vision">
        <i class="fas fa-eye"></i>
        <span>Vision</span>
      </div>
    </div>
  </div>
</div>

<div class="toolbar-right" style="display:flex;align-items:center;gap:6px;">
  <button id="magicWandBtn" title="Optimize Prompt (Magic Wand)" style="width:28px;height:28px;border-radius:50%;border:none;background:#27272a;color:#d4d4d8;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:all 0.15s ease;outline:none;padding:0;">
    <i class="fas fa-wand-magic-sparkles" style="font-size:11px;"></i>
  </button>
  <button id="sendBtn" title="Send Message">
    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
  </button>
  <button id="cancelBtn" class="cancel" title="Stop generating" style="display:none">
    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
  </button>
</div>
  </div>
</div>

<script>
(function() {
  const vscode = acquireVsCodeApi();
  const chatContainer = document.getElementById('chatContainer');
  const inputBox = document.getElementById('inputBox');
  const sendBtn = document.getElementById('sendBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const presetSelect = null;
  const presetBadge = document.getElementById('presetBadge');
  const profileBtn = document.getElementById('profileBtn');
  const profileDropdown = document.getElementById('profileDropdown');
  const avatarIcon = document.getElementById('avatarIcon');
  const profileName = document.getElementById('profileName');
  const pdName = document.getElementById('pdName');
  const pdPlan = document.getElementById('pdPlan');
  const pdRole = document.getElementById('pdRole');
  const pdAvatar = document.getElementById('pdAvatar');
  const pdNotConnected = document.getElementById('pdNotConnected');
  const pdConnected = document.getElementById('pdConnected');
  const attachBtn = document.getElementById('attachBtn');
  const attachmentsContainer = document.getElementById('attachmentsContainer');
  const dropzoneOverlay = document.getElementById('dropzoneOverlay');
  const mentionDropdown = document.getElementById('mentionDropdown');
  let mentionState = {
active: false,
query: '',
mode: 'menu', // 'menu', 'files', 'directories'
startIndex: -1,
activeIndex: 0,
files: [],
directories: []
  };

  let sessionChanges = [];

  let streaming = false;
  let profileOpen = false;
  let isConnected = false;
  let selectedModel = 'pro';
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

  const sketchToggle = document.getElementById('sketchToggle');
  const sketchDropdown = document.getElementById('sketchDropdown');
  const sketchDropdownWrapper = document.getElementById('sketchDropdownWrapper');
  let sketchDropdownOpen = false;

  sketchToggle.addEventListener('click', function(e) {
e.stopPropagation();
sketchDropdownOpen = !sketchDropdownOpen;
sketchDropdown.classList.toggle('open', sketchDropdownOpen);
  });

  document.addEventListener('click', () => {
sketchDropdownOpen = false;
sketchDropdown.classList.remove('open');
  });

  sketchDropdown.addEventListener('click', (e) => e.stopPropagation());

  document.querySelectorAll('.sketch-dropdown-item').forEach(item => {
item.addEventListener('click', function() {
  const action = this.getAttribute('data-action');
  sketchDropdownOpen = false;
  sketchDropdown.classList.remove('open');

  if (action === 'canvas') {
    const existingSketch = attachedFiles.find(f => f.isSketch);
    let existingItems = [];
    if (existingSketch) {
      try { existingItems = JSON.parse(existingSketch.content).items || []; } catch (e) {}
    }
    vscode.postMessage({ type: 'openSketchCanvas', items: existingItems });
  } else if (action === 'vision') {
    vscode.postMessage({ type: 'openVisionPanel' });
  }
});
  });

  vscode.postMessage({ type: 'getConnectionStatus' });

  function setProfileState(connected) {
isConnected = connected;
pdNotConnected.style.display = connected ? 'none' : '';
pdConnected.style.display = connected ? '' : 'none';
avatarIcon.className = 'status-dot ' + (connected ? 'connected' : 'disconnected');
avatarIcon.textContent = '';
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

  // Format tool target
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

  function addToolOutput(toolName, result) {
const el = document.createElement('div');
el.className = 'message tool';

const label = document.createElement('div');
label.style.cssText = 'font-size:11px;color:var(--text-muted);margin-bottom:6px;';
label.textContent = toolName;
el.appendChild(label);

if (typeof result === 'string' && result.startsWith('data:image/')) {
  const img = document.createElement('img');
  img.src = result;
  img.style.cssText = 'max-width:100%;border:1px solid var(--border);border-radius:6px;background:var(--surface2);';
  el.appendChild(img);
} else {
  const pre = document.createElement('pre');
  pre.style.cssText = 'margin:0;white-space:pre-wrap;font-family:Consolas,"Cascadia Code",monospace;font-size:12px;line-height:1.45;color:#d4d4d4;background:var(--surface2);border:1px solid var(--border);border-radius:6px;padding:10px;';
  if (typeof result === 'string') pre.textContent = result;
  else pre.textContent = JSON.stringify(result, null, 2);
  el.appendChild(pre);
}

chatContainer.appendChild(el);
chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  function addMessage(type, content, extra, attachments) {
const el = document.createElement('div');
el.className = 'message ' + type;

const labelMap = { user: 'You', assistant: 'Rudra', tool: 'Tool' };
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
    
    if (att.isSketch) {
      const img = document.createElement('img');
      img.src = att.sketchImage;
      img.style.cssText = 'width:14px;height:14px;object-fit:cover;border-radius:1px;';
      attEl.appendChild(img);
    }
    
    const nameSpan = document.createElement('span');
    nameSpan.textContent = att.name || (att.isSketch ? 'Sketch' : '');
    attEl.appendChild(nameSpan);
    
    if (att.isImage && att.ocrText) {
      const ocrBadge = document.createElement('span');
      ocrBadge.textContent = 'OCR';
      ocrBadge.style.cssText = 'font-size:8px;background:var(--success);color:#000;padding:0 3px;border-radius:2px;font-weight:bold;margin-left:4px;';
      ocrBadge.title = 'OCR Text:\\n' + att.ocrText;
      attEl.appendChild(ocrBadge);
    }
    
    if (att.isSketch) {
      let count = 0;
      try { if (att.content) count = (JSON.parse(att.content).items || []).length; } catch (e) {}
      const badge = document.createElement('span');
      badge.textContent = count + ' items';
      badge.style.cssText = 'font-size:8px;background:var(--accent);color:#000;padding:0 3px;border-radius:2px;font-weight:bold;margin-left:4px;';
      attEl.appendChild(badge);
    }
    
    attsDiv.appendChild(attEl);
  }
  el.appendChild(attsDiv);
}

if (content !== undefined && content !== null) {
  const text = document.createElement('div');
  text.className = 'msg-content';
  if (type === 'assistant') {
    text.innerHTML = renderMarkdown(content);
  } else {
    text.textContent = content;
  }
  el.appendChild(text);
}

if (type === 'user' || type === 'assistant') {
  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'message-actions';

  if (type === 'assistant') {
    // 1. Retry button
    const retryBtn = document.createElement('button');
    retryBtn.className = 'action-btn';
    retryBtn.title = 'Retry Generation';
    retryBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>';
    retryBtn.onclick = () => {
      const bubbles = Array.from(chatContainer.querySelectorAll('.message.user, .message.assistant'));
      const myIndex = bubbles.indexOf(el);
      if (myIndex > 0) {
        const prevUserBubble = bubbles[myIndex - 1];
        const prevUserText = prevUserBubble.querySelector('.msg-content').textContent;
        const prevUserIndex = myIndex - 1;
        
        // Clean DOM from prevUserBubble onwards
        while (prevUserBubble.nextSibling) {
          prevUserBubble.nextSibling.remove();
        }
        prevUserBubble.remove();
        
        // Post message to VS Code host to regenerate
        vscode.postMessage({
          type: 'editAndResend',
          index: prevUserIndex,
          text: prevUserText
        });
      }
    };
    actionsDiv.appendChild(retryBtn);

    // 2. Copy button
    const copyBtn = document.createElement('button');
    copyBtn.className = 'action-btn';
    copyBtn.title = 'Copy Response';
    copyBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    copyBtn.onclick = () => {
      let textToCopy = content;
      if (!textToCopy) {
        const textDiv = el.querySelector('.msg-content');
        textToCopy = textDiv ? textDiv.textContent : '';
      }
      navigator.clipboard.writeText(textToCopy).then(() => {
        copyBtn.style.color = 'var(--success)';
        setTimeout(() => { copyBtn.style.color = ''; }, 1500);
      });
    };
    actionsDiv.appendChild(copyBtn);

    // 3. Like button
    const likeBtn = document.createElement('button');
    likeBtn.className = 'action-btn';
    likeBtn.title = 'Like Response';
    likeBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>';
    
    // 4. Dislike button
    const dislikeBtn = document.createElement('button');
    dislikeBtn.className = 'action-btn';
    dislikeBtn.title = 'Dislike Response';
    dislikeBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/></svg>';

    likeBtn.onclick = () => {
      likeBtn.classList.toggle('active-like');
      dislikeBtn.classList.remove('active-dislike');
    };
    dislikeBtn.onclick = () => {
      dislikeBtn.classList.toggle('active-dislike');
      likeBtn.classList.remove('active-like');
    };

    actionsDiv.appendChild(likeBtn);
    actionsDiv.appendChild(dislikeBtn);
  } else if (type === 'user') {
    // 1. Edit button
    const editBtn = document.createElement('button');
    editBtn.className = 'action-btn';
    editBtn.title = 'Edit Message';
    editBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';
    editBtn.onclick = () => {
      let textToEdit = content;
      if (!textToEdit) {
        const textDiv = el.querySelector('.msg-content');
        textToEdit = textDiv ? textDiv.textContent : '';
      }

      // Build in-place edit textarea and send/cancel buttons
      const editContainer = document.createElement('div');
      editContainer.className = 'edit-container';
      editContainer.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:6px;width:100%;';
      
      const textarea = document.createElement('textarea');
      textarea.className = 'edit-textarea';
      textarea.value = textToEdit;
      textarea.style.cssText = 'width:100%;background:#15151a;color:#fff;border:1px solid #232328;border-radius:6px;padding:8px;font-size:12.5px;resize:vertical;min-height:60px;outline:none;font-family:inherit;';
      
      const btnRow = document.createElement('div');
      btnRow.style.cssText = 'display:flex;justify-content:flex-end;gap:6px;';
      
      const cancelBtn = document.createElement('button');
      cancelBtn.textContent = 'Cancel';
      cancelBtn.style.cssText = 'background:transparent;border:1px solid #232328;color:#a1a1aa;border-radius:4px;padding:4px 10px;font-size:11px;cursor:pointer;';
      cancelBtn.onclick = () => {
        editContainer.remove();
        const textDivEl = el.querySelector('.msg-content');
        if (textDivEl) textDivEl.style.display = 'block';
        actionsDiv.style.display = 'flex';
      };
      
      const saveBtn = document.createElement('button');
      saveBtn.textContent = 'Send';
      saveBtn.style.cssText = 'background:#ffffff;color:#000000;border:none;border-radius:4px;padding:4px 12px;font-size:11px;font-weight:600;cursor:pointer;';
      saveBtn.onclick = () => {
        const newText = textarea.value.trim();
        if (!newText) return;
        
        const bubbles = Array.from(chatContainer.querySelectorAll('.message.user, .message.assistant'));
        const elementIndex = bubbles.indexOf(el);
        
        // Clean DOM from this bubble onwards
        while (el.nextSibling) {
          el.nextSibling.remove();
        }
        el.remove();
        
        vscode.postMessage({
          type: 'editAndResend',
          index: elementIndex,
          text: newText
        });
      };
      
      btnRow.appendChild(cancelBtn);
      btnRow.appendChild(saveBtn);
      editContainer.appendChild(textarea);
      editContainer.appendChild(btnRow);
      el.appendChild(editContainer);
      
      const textDivEl = el.querySelector('.msg-content');
      if (textDivEl) textDivEl.style.display = 'none';
      actionsDiv.style.display = 'none';
      textarea.focus();
    };
    actionsDiv.appendChild(editBtn);

    // 2. Copy button
    const copyBtn = document.createElement('button');
    copyBtn.className = 'action-btn';
    copyBtn.title = 'Copy Message';
    copyBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    copyBtn.onclick = () => {
      let textToCopy = content;
      if (!textToCopy) {
        const textDiv = el.querySelector('.msg-content');
        textToCopy = textDiv ? textDiv.textContent : '';
      }
      navigator.clipboard.writeText(textToCopy).then(() => {
        copyBtn.style.color = 'var(--success)';
        setTimeout(() => { copyBtn.style.color = ''; }, 1500);
      });
    };
    actionsDiv.appendChild(copyBtn);

    // 3. Restore button
    const restoreBtn = document.createElement('button');
    restoreBtn.className = 'action-btn';
    restoreBtn.title = 'Restore Message Text';
    restoreBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
    restoreBtn.onclick = () => {
      let textToRestore = content;
      if (!textToRestore) {
        const textDiv = el.querySelector('.msg-content');
        textToRestore = textDiv ? textDiv.textContent : '';
      }
      const bubbles = Array.from(chatContainer.querySelectorAll('.message.user, .message.assistant'));
      const elementIndex = bubbles.indexOf(el);
      
      vscode.postMessage({
        type: 'restoreToIndex',
        index: elementIndex,
        textToRestore: textToRestore
      });
    };
    actionsDiv.appendChild(restoreBtn);
  }

  el.appendChild(actionsDiv);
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

  // Remove non-change card tool progress indicators
  function removeToolProgress() {
for (const k in toolProgressEls) {
  const el = toolProgressEls[k];
  if (el && el.parentNode) el.remove();
  delete toolProgressEls[k];
}
document.querySelectorAll('.tool-progress:not(.change-card)').forEach(el => el.remove());
  }

  function getFileBadge(filepath) {
const ext = filepath.split('.').pop().toLowerCase();
if (ext === 'js' || ext === 'jsx') {
  return '<svg viewBox="0 0 24 24" width="14" height="14" style="margin-right:8px;flex-shrink:0;border-radius:3px;vertical-align:middle;display:inline-block;"><rect width="24" height="24" fill="#f7df1e"/><text x="12" y="17" fill="#000" font-family="Arial, sans-serif" font-weight="900" font-size="11" text-anchor="middle">JS</text></svg>';
}
if (ext === 'ts' || ext === 'tsx') {
  return '<svg viewBox="0 0 24 24" width="14" height="14" style="margin-right:8px;flex-shrink:0;border-radius:3px;vertical-align:middle;display:inline-block;"><rect width="24" height="24" fill="#3178c6"/><text x="12" y="17" fill="#fff" font-family="Arial, sans-serif" font-weight="900" font-size="11" text-anchor="middle">TS</text></svg>';
}
if (ext === 'json') {
  return '<svg viewBox="0 0 24 24" width="14" height="14" style="margin-right:8px;flex-shrink:0;border-radius:3px;vertical-align:middle;display:inline-block;"><rect width="24" height="24" fill="#00c7b1"/><text x="12" y="17" fill="#1a1a20" font-family="Arial, sans-serif" font-weight="900" font-size="12" text-anchor="middle">{}</text></svg>';
}
if (ext === 'html') {
  return '<svg viewBox="0 0 24 24" width="14" height="14" style="margin-right:8px;flex-shrink:0;border-radius:3px;vertical-align:middle;display:inline-block;"><rect width="24" height="24" fill="#e34f26"/><text x="12" y="17" fill="#fff" font-family="Arial, sans-serif" font-weight="900" font-size="9" text-anchor="middle">HTML</text></svg>';
}
if (ext === 'css') {
  return '<svg viewBox="0 0 24 24" width="14" height="14" style="margin-right:8px;flex-shrink:0;border-radius:3px;vertical-align:middle;display:inline-block;"><rect width="24" height="24" fill="#1572b6"/><text x="12" y="17" fill="#fff" font-family="Arial, sans-serif" font-weight="900" font-size="9" text-anchor="middle">CSS</text></svg>';
}
return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#a1a1aa" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right:8px;flex-shrink:0;vertical-align:middle;display:inline-block;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
  }

  function renderSummaryChangeCard(changes) {
let totalAdditions = 0;
let totalDeletions = 0;
changes.forEach(c => {
  totalAdditions += c.additions || 0;
  totalDeletions += c.deletions || 0;
});

const el = document.createElement('div');
el.className = 'summary-changes-card';
el.style.cssText = 'border: 1px solid var(--border); border-radius: 8px; background: var(--surface); margin: 12px 0; overflow: hidden; font-family: var(--font-family);';

const header = document.createElement('div');
header.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; cursor: pointer; background: var(--surface2); user-select: none;';

const leftSide = document.createElement('div');
leftSide.style.cssText = 'display: flex; align-items: center; gap: 8px;';

const arrow = document.createElement('span');
arrow.className = 'toggle-arrow';
arrow.innerHTML = '&#9654;';
arrow.style.cssText = 'font-size: 8px; color: var(--text-muted); transition: transform 0.2s;';

const text = document.createElement('span');
text.style.cssText = 'font-weight: 600; font-size: 12px; color: var(--text);';
text.innerHTML = changes.length + ' ' + (changes.length > 1 ? 'files' : 'file') + ' changed ' +
  '<span style="color: var(--success); margin-left: 4px;">+' + totalAdditions + '</span>' +
  '<span style="color: var(--error); margin-left: 4px;">-' + totalDeletions + '</span>';

leftSide.appendChild(arrow);
leftSide.appendChild(text);

const rightSide = document.createElement('div');
rightSide.style.cssText = 'display: flex; align-items: center; gap: 6px;';

const reviewBtn = document.createElement('button');
reviewBtn.style.cssText = 'background: #27272a; color: #d4d4d8; border: 1px solid var(--border); border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 5px; transition: all 0.15s ease;';
reviewBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg> Review';

reviewBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const filepaths = changes.map(c => c.filepath);
  vscode.postMessage({
    type: 'openReviewFiles',
    filepaths: filepaths
  });
});

rightSide.appendChild(reviewBtn);

header.appendChild(leftSide);
header.appendChild(rightSide);
el.appendChild(header);

const listContainer = document.createElement('div');
listContainer.className = 'summary-files-list';
listContainer.style.cssText = 'display: none; padding: 10px 14px; border-top: 1px solid var(--border); background: var(--bg); flex-direction: column; gap: 8px;';

changes.forEach(c => {
  const item = document.createElement('div');
  item.style.cssText = 'display: flex; align-items: center; justify-content: space-between; font-size: 11px; padding: 6px 0; border-bottom: 1px dashed #232328;';

  const fileLeft = document.createElement('div');
  fileLeft.style.cssText = 'display: flex; align-items: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;';

  fileLeft.innerHTML = getFileBadge(c.filepath);

  const nameSpan = document.createElement('span');
  nameSpan.style.cssText = 'color: var(--text); font-weight: 500; font-family: monospace; cursor: pointer; text-decoration: underline; text-decoration-color: transparent; transition: text-decoration-color 0.15s;';
  nameSpan.title = 'Click to open file';
  nameSpan.addEventListener('mouseenter', () => { nameSpan.style.textDecorationColor = 'var(--text)'; });
  nameSpan.addEventListener('mouseleave', () => { nameSpan.style.textDecorationColor = 'transparent'; });
  nameSpan.onclick = () => {
    vscode.postMessage({
      type: 'openReviewFiles',
      filepaths: [c.filepath]
    });
  };
  const parts = c.filepath.split('/');
  nameSpan.textContent = parts.pop();
  fileLeft.appendChild(nameSpan);

  const dirSpan = document.createElement('span');
  dirSpan.style.cssText = 'color: var(--text-muted); font-size: 10px; margin-left: 8px; font-family: monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;';
  const dirPath = parts.join('/');
  dirSpan.textContent = dirPath ? '.../' + (dirPath.length > 20 ? dirPath.slice(-20) : dirPath) : '';
  fileLeft.appendChild(dirSpan);

  item.appendChild(fileLeft);

  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'file-item-actions';
  actionsDiv.style.cssText = 'display: flex; align-items: center; gap: 6px; flex-shrink: 0; margin-left: 8px;';

  const acceptBtn = document.createElement('button');
  acceptBtn.style.cssText = 'background: #1a1a20; color: var(--success); border: 1px solid #282833; border-radius: 4px; padding: 2px 6px; font-size: 10px; cursor: pointer; font-weight: 600;';
  acceptBtn.textContent = '\u2713';
  acceptBtn.onclick = (e) => {
    e.stopPropagation();
    vscode.postMessage({ type: 'acceptChange', callId: c.callId });
    actionsDiv.innerHTML = '<span style="color:var(--success);font-weight:600;font-size:10px;">\u2713 Accepted</span>';
  };

  const rejectBtn = document.createElement('button');
  rejectBtn.style.cssText = 'background: #1a1a20; color: var(--error); border: 1px solid #282833; border-radius: 4px; padding: 2px 6px; font-size: 10px; cursor: pointer; font-weight: 600;';
  rejectBtn.textContent = '\u2717';
  rejectBtn.onclick = (e) => {
    e.stopPropagation();
    vscode.postMessage({ type: 'rejectChange', callId: c.callId });
    actionsDiv.innerHTML = '<span style="color:var(--error);font-weight:600;font-size:10px;">\u2717 Rejected</span>';
  };

  actionsDiv.appendChild(acceptBtn);
  actionsDiv.appendChild(rejectBtn);
  item.appendChild(actionsDiv);

  listContainer.appendChild(item);
});

el.appendChild(listContainer);

let expanded = false;
header.addEventListener('click', () => {
  expanded = !expanded;
  listContainer.style.display = expanded ? 'flex' : 'none';
  arrow.style.transform = expanded ? 'rotate(90deg)' : 'rotate(0deg)';
});

chatContainer.appendChild(el);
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

  // Suggestions prompts clicks
  document.querySelectorAll('.suggestion-chip').forEach(chip => {
chip.addEventListener('click', () => {
  inputBox.value = chip.textContent;
  inputBox.focus();
});
  });

  // Custom Select Elements
  const customPresetSelect = document.getElementById('customPresetSelect');
  const presetTrigger = document.getElementById('presetTrigger');
  const presetOptions = customPresetSelect.querySelectorAll('.custom-option');

  presetTrigger.addEventListener('click', (e) => {
e.stopPropagation();
customPresetSelect.classList.toggle('open');
customModelSelect.classList.remove('open');
  });

  presetOptions.forEach(opt => {
opt.addEventListener('click', () => {
  presetOptions.forEach(o => o.classList.remove('selected'));
  opt.classList.add('selected');
  presetTrigger.querySelector('.trigger-text').textContent = opt.textContent;
  customPresetSelect.classList.remove('open');
  vscode.postMessage({ type: 'setMode', mode: opt.dataset.value });
});
  });

  const customModelSelect = document.getElementById('customModelSelect');
  const modelTrigger = document.getElementById('modelTrigger');
  const modelOptions = customModelSelect.querySelectorAll('.custom-option');

  modelTrigger.addEventListener('click', (e) => {
e.stopPropagation();
customModelSelect.classList.toggle('open');
customPresetSelect.classList.remove('open');
  });

  modelOptions.forEach(opt => {
opt.addEventListener('click', () => {
  modelOptions.forEach(o => o.classList.remove('selected'));
  opt.classList.add('selected');
  selectedModel = opt.dataset.value;
  modelTrigger.querySelector('.trigger-text').textContent = opt.textContent;
  customModelSelect.classList.remove('open');
});
  });

  document.addEventListener('click', () => {
customPresetSelect.classList.remove('open');
customModelSelect.classList.remove('open');
  });

  const newSessionBtn = document.getElementById('newSessionBtn');
  if (newSessionBtn) {
newSessionBtn.addEventListener('click', () => {
  vscode.postMessage({ type: 'clearChat' });
});
  }

  attachBtn.addEventListener('click', () => {
vscode.postMessage({ type: 'attachFile' });
  });

  const magicWandBtn = document.getElementById('magicWandBtn');
  if (magicWandBtn) {
magicWandBtn.addEventListener('click', () => {
  const text = inputBox.value.trim();
  if (!text || magicWandBtn.classList.contains('loading')) return;
  
  magicWandBtn.classList.add('loading');
  magicWandBtn.disabled = true;
  vscode.postMessage({ type: 'optimizePrompt', text });
});
  }

  sendBtn.addEventListener('click', sendMessage);
  cancelBtn.addEventListener('click', () => {
vscode.postMessage({ type: 'cancel' });
cancelBtn.style.display = 'none';
sendBtn.style.display = 'inline-block';
sendBtn.disabled = false;
  });

  inputBox.addEventListener('keydown', (e) => {
if (mentionState.active) {
  const items = mentionDropdown.querySelectorAll('.mention-dropdown-item');
  if (items.length > 0) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      mentionState.activeIndex = (mentionState.activeIndex + 1) % items.length;
      renderMentionDropdownActiveItem();
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      mentionState.activeIndex = (mentionState.activeIndex - 1 + items.length) % items.length;
      renderMentionDropdownActiveItem();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      selectActiveMentionItem();
      return;
    }
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeMentionDropdown();
    return;
  }
}

if (e.key === 'Enter' && !e.shiftKey) {
  e.preventDefault();
  sendMessage();
}
  });

  inputBox.addEventListener('input', (e) => {
inputBox.style.height = 'auto';
inputBox.style.height = Math.min(inputBox.scrollHeight, 120) + 'px';
checkMention(e);
  });

  inputBox.addEventListener('click', (e) => {
checkMention(e);
  });

  function checkMention(e) {
const text = inputBox.value;
const caretPos = inputBox.selectionStart;
const textBeforeCaret = text.slice(0, caretPos);
const match = textBeforeCaret.match(/@([a-zA-Z0-9_\\-\\.\\/]*)$/);

if (match) {
  const query = match[1];
  const matchIndex = textBeforeCaret.lastIndexOf('@' + query);
  
  if (!mentionState.active) {
    mentionState.active = true;
    mentionState.mode = 'menu';
    mentionState.activeIndex = 0;
    mentionState.startIndex = matchIndex;
  }
  
  mentionState.query = query;
  renderMentionDropdown();
} else {
  closeMentionDropdown();
}
  }

  function renderMentionDropdown() {
if (!mentionDropdown) return;

let html = '';

if (mentionState.mode === 'menu') {
  html += '<div class="mention-dropdown-item ' + (mentionState.activeIndex === 0 ? 'active' : '') + '" data-index="0" data-type="menu-files">' +
          '  <i class="far fa-file"></i> <span>Files</span>' +
          '</div>' +
          '<div class="mention-dropdown-item ' + (mentionState.activeIndex === 1 ? 'active' : '') + '" data-index="1" data-type="menu-dirs">' +
          '  <i class="far fa-folder"></i> <span>Directories</span>' +
          '</div>';
} else if (mentionState.mode === 'files') {
  const filtered = mentionState.files.filter(f => f.toLowerCase().includes(mentionState.query.toLowerCase()));
  if (filtered.length === 0) {
    html += '<div style="padding: 8px 12px; font-size: 11px; color: var(--text-muted);">No matching files</div>';
  } else {
    const itemsToShow = filtered.slice(0, 8);
    if (mentionState.activeIndex >= itemsToShow.length) {
      mentionState.activeIndex = 0;
    }
    itemsToShow.forEach((f, idx) => {
      html += '<div class="mention-dropdown-item ' + (mentionState.activeIndex === idx ? 'active' : '') + '" data-index="' + idx + '" data-type="file" data-value="' + f + '">' +
              '  <i class="far fa-file"></i> <span>' + f + '</span>' +
              '</div>';
    });
  }
} else if (mentionState.mode === 'directories') {
  const filtered = mentionState.directories.filter(d => d.toLowerCase().includes(mentionState.query.toLowerCase()));
  if (filtered.length === 0) {
    html += '<div style="padding: 8px 12px; font-size: 11px; color: var(--text-muted);">No matching directories</div>';
  } else {
    const itemsToShow = filtered.slice(0, 8);
    if (mentionState.activeIndex >= itemsToShow.length) {
      mentionState.activeIndex = 0;
    }
    itemsToShow.forEach((d, idx) => {
      html += '<div class="mention-dropdown-item ' + (mentionState.activeIndex === idx ? 'active' : '') + '" data-index="' + idx + '" data-type="dir" data-value="' + d + '">' +
              '  <i class="far fa-folder"></i> <span>' + d + '</span>' +
              '</div>';
    });
  }
}

mentionDropdown.innerHTML = html;
mentionDropdown.style.display = html ? 'block' : 'none';

mentionDropdown.querySelectorAll('.mention-dropdown-item').forEach(item => {
  item.onclick = (e) => {
    e.stopPropagation();
    const type = item.getAttribute('data-type');
    if (type === 'menu-files') {
      mentionState.mode = 'files';
      mentionState.query = '';
      mentionState.activeIndex = 0;
      inputBox.focus();
      renderMentionDropdown();
    } else if (type === 'menu-dirs') {
      mentionState.mode = 'directories';
      mentionState.query = '';
      mentionState.activeIndex = 0;
      inputBox.focus();
      renderMentionDropdown();
    } else {
      selectMentionItem(item.getAttribute('data-value'));
    }
  };
});
  }

  function renderMentionDropdownActiveItem() {
if (!mentionDropdown) return;
const items = mentionDropdown.querySelectorAll('.mention-dropdown-item');
items.forEach((item, idx) => {
  item.classList.toggle('active', idx === mentionState.activeIndex);
  if (idx === mentionState.activeIndex) {
    item.scrollIntoView({ block: 'nearest' });
  }
});
  }

  function selectActiveMentionItem() {
if (!mentionDropdown) return;
const activeItem = mentionDropdown.querySelector('.mention-dropdown-item.active');
if (!activeItem) return;

const type = activeItem.getAttribute('data-type');
if (type === 'menu-files') {
  mentionState.mode = 'files';
  mentionState.query = '';
  mentionState.activeIndex = 0;
  renderMentionDropdown();
} else if (type === 'menu-dirs') {
  mentionState.mode = 'directories';
  mentionState.query = '';
  mentionState.activeIndex = 0;
  renderMentionDropdown();
} else {
  selectMentionItem(activeItem.getAttribute('data-value'));
}
  }

  function selectMentionItem(value) {
const text = inputBox.value;
const caretPos = inputBox.selectionStart;
const before = text.slice(0, mentionState.startIndex);
const after = text.slice(caretPos);

inputBox.value = before + '@' + value + ' ' + after;
inputBox.focus();

const newCursorPos = mentionState.startIndex + value.length + 2;
inputBox.setSelectionRange(newCursorPos, newCursorPos);

closeMentionDropdown();
  }

  function closeMentionDropdown() {
mentionState.active = false;
if (mentionDropdown) {
  mentionDropdown.innerHTML = '';
  mentionDropdown.style.display = 'none';
}
  }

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
  sendBtn.innerHTML = '<span style="font-size: 8px;">OCR...</span>';
  sendBtn.style.opacity = '0.6';
  sendBtn.style.cursor = 'not-allowed';
} else {
  sendBtn.disabled = false;
  sendBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
  sendBtn.style.opacity = '1.0';
  sendBtn.style.cursor = 'pointer';
}
  }

  // Send message
  function sendMessage() {
sessionChanges = [];
if (attachedFiles.some(f => f.isImage && f.ocrStatus === 'processing')) return;
const text = inputBox.value.trim();
if (!text && attachedFiles.length === 0 || streaming) return;
inputBox.value = '';
inputBox.style.height = 'auto';

const currentAttachments = [...attachedFiles];
attachedFiles = [];
renderAttachments();
updateSendButtonState();

const activePreset = customPresetSelect.querySelector('.custom-option.selected')?.dataset.value || 'auto';
const activeModel = customModelSelect.querySelector('.custom-option.selected')?.dataset.value || 'pro';

vscode.postMessage({
  type: 'sendMessage',
  text,
  mode: activePreset,
  attachments: currentAttachments,
  model: activeModel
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
  ocrStatus: null
};

attachedFiles.push(attachment);
renderAttachments();
updateSendButtonState();
  }

  function addSketchAttachment(items, image, canvasWidth, canvasHeight, extraText) {
// Remove any existing sketch attachment first
attachedFiles = attachedFiles.filter(f => !f.isSketch);

const attachment = {
  name: 'sketch-' + Date.now() + '.sketch.json',
  path: 'sketch-' + Date.now() + '.sketch.json',
  content: JSON.stringify({
    version: 1,
    canvasWidth: canvasWidth || 1440,
    canvasHeight: canvasHeight || 900,
    items: items
  }, null, 2),
  isImage: false,
  isSketch: true,
  sketchImage: image,
  canvasWidth: canvasWidth || 1440,
  canvasHeight: canvasHeight || 900,
  extraText: extraText
};

attachedFiles.push(attachment);
renderAttachments();
updateSendButtonState();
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
  } else if (file.isSketch && file.sketchImage) {
    const img = document.createElement('img');
    img.src = file.sketchImage;
    img.style.cssText = 'width:16px;height:16px;object-fit:cover;border-radius:2px;';
    chip.appendChild(img);
  }

  const nameSpan = document.createElement('span');
  nameSpan.className = 'name';
  nameSpan.textContent = file.name;
  chip.appendChild(nameSpan);

  if (file.isImage) {
    if (file.ocrStatus === 'processing') {
      const statusSpan = document.createElement('span');
      statusSpan.className = 'ocr-status processing';
      statusSpan.textContent = 'OCR...';
      chip.appendChild(statusSpan);
    } else if (file.ocrStatus === 'done') {
      const statusSpan = document.createElement('span');
      statusSpan.className = 'ocr-status done';
      statusSpan.textContent = 'OCR Done';
      statusSpan.title = 'OCR Extracted Text:\\n' + file.ocrText;
      chip.appendChild(statusSpan);
    } else if (file.ocrStatus === 'error') {
      const statusSpan = document.createElement('span');
      statusSpan.className = 'ocr-status error';
      statusSpan.textContent = 'OCR Failed';
      chip.appendChild(statusSpan);
    }
  }

  const removeBtn = document.createElement('span');
  removeBtn.className = 'remove-btn';
  removeBtn.innerHTML = '&times;';
  removeBtn.onclick = () => removeAttachment(file.path);
  chip.appendChild(removeBtn);

  attachmentsContainer.appendChild(chip);
});
  }

  function escapeHtml(text) {
return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderMarkdown(text) {
if (!text) return '';
var html = escapeHtml(text);

html = html.replace(/\\x60\\x60\\x60(\\w*)\\n([\\s\\S]*?)\\x60\\x60\\x60/g, function (_, lang, code) {
  var id = 'cb_' + Math.random().toString(36).slice(2, 8);
  var langLabel = lang ? '<span class="code-lang">' + escapeHtml(lang) + '</span>' : '';
  return '<div class="code-block">' + langLabel + '<button class="copy-btn" onclick="navigator.clipboard.writeText(document.getElementById(\\x27' + id + '\\x27).textContent)">Copy</button><pre><code id="' + id + '">' + escapeHtml(code.trim()) + '</code></pre></div>';
});

html = html.replace(/\\x60([^\\x60]+)\\x60/g, '<code>$1</code>');

html = html.replace(/\\*\\*\\*([^*]+)\\*\\*\\*/g, '<strong><em>$1</em></strong>');
html = html.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
html = html.replace(/\\*([^*]+)\\*/g, '<em>$1</em>');

html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

html = html.replace(/^(?:[\\*\\-]|\u2022) (.+)$/gm, '<li>$1</li>');
html = html.replace(/(<li>.*?<\\/li>\\n?)+/g, '<ul>$&</ul>');

html = html.replace(/^\\d+\\.\\s+(.+)$/gm, '<li>$1</li>');
html = html.replace(/(<li>.*?<\\/li>\\n?)+/g, function (match) {
  if (match.indexOf('<ul>') !== -1) return match;
  return '<ol>' + match + '</ol>';
});

html = html.replace(/\\n\\n/g, '</p><p>');
html = html.replace(/\\n/g, '<br>');

const proceedRegex = /(Should I proceed(?:\\s+to\\s+implement\\s+the\\s+next\\s+part)?\\??|Kya main aage ka part implement krdu\\??)/gi;
html = html.replace(proceedRegex, '$1<br><button class="proceed-btn" style="margin-top:8px;background:var(--accent);color:#000;border:none;border-radius:4px;padding:6px 12px;cursor:pointer;font-weight:600;font-size:12px;display:inline-flex;align-items:center;gap:4px;">Proceed &rarr;</button>');

return '<p>' + html + '</p>';
  }

  function showConnectPrompt() {
const el = addMessage('assistant', '');
const textDiv = el.querySelector('div:last-child');
if (textDiv) {
  textDiv.textContent = 'Welcome to Rudra! Connect your Rudranex account to start using AI-powered coding assistance.';
}
const btn = document.createElement('button');
btn.textContent = 'Connect Account';
btn.style.cssText = 'margin-top:8px;background:var(--accent);color:#000;border:none;border-radius:4px;padding:8px 16px;cursor:pointer;font-size:13px;font-weight:600;';
btn.onclick = () => vscode.postMessage({ type: 'connectAccount' });
el.appendChild(btn);
  }

  const sessionsBtn = document.getElementById('sessionsBtn');
  const historyBtn = document.getElementById('historyBtn');
  const historyModal = document.getElementById('historyModal');
  const closeHistoryBtn = document.getElementById('closeHistoryBtn');
  const historyList = document.getElementById('historyList');
  const historySearch = document.getElementById('historySearch');

  let allSessions = [];
  let activeFilteredSessions = [];
  let currentPage = 1;
  const pageSize = 10;

  function openHistoryModal() {
if (historyModal) {
  currentPage = 1;
  historySearch.value = '';
  historyModal.classList.add('open');
  vscode.postMessage({ type: 'listSessions' });
}
  }

  function closeHistoryModal() {
if (historyModal) {
  historyModal.classList.remove('open');
}
  }

  const newSessionHeaderBtn = document.getElementById('newSessionHeaderBtn');
  if (newSessionHeaderBtn) {
newSessionHeaderBtn.addEventListener('click', () => {
  vscode.postMessage({ type: 'clearChat' });
});
  }

  const clearAllHistoryBtn = document.getElementById('clearAllHistoryBtn');
  if (clearAllHistoryBtn) {
clearAllHistoryBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  vscode.postMessage({ type: 'clearAllSessions' });
});
  }

  if (sessionsBtn) {
sessionsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  openHistoryModal();
});
  }

  if (historyBtn) {
historyBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  openHistoryModal();
});
  }

  if (closeHistoryBtn) {
closeHistoryBtn.addEventListener('click', () => {
  closeHistoryModal();
});
  }

  document.addEventListener('click', (e) => {
if (historyModal && historyModal.classList.contains('open') && !e.target.closest('.history-modal') && e.target !== historyBtn && !historyBtn.contains(e.target) && e.target !== sessionsBtn && !sessionsBtn.contains(e.target)) {
  closeHistoryModal();
}
  });

  if (historySearch) {
historySearch.addEventListener('input', () => {
  currentPage = 1;
  const query = historySearch.value.toLowerCase().trim();
  activeFilteredSessions = allSessions.filter(s => {
    const titleMatch = s.sessionId.toLowerCase().includes(query);
    const msgMatch = s.messages.some(m => m.content && m.content.toLowerCase().includes(query));
    return titleMatch || msgMatch;
  });
  renderSessionList(activeFilteredSessions);
});
  }

  if (historyList) {
historyList.addEventListener('scroll', () => {
  if (historyList.scrollTop + historyList.clientHeight >= historyList.scrollHeight - 20) {
    if (currentPage * pageSize < activeFilteredSessions.length) {
      currentPage++;
      renderSessionList(activeFilteredSessions);
    }
  }
});
  }

  function renderSessionList(sessionsData) {
historyList.innerHTML = '';
if (!sessionsData || sessionsData.length === 0) {
  historyList.innerHTML = '<div style="text-align:center;color:var(--text-muted);margin-top:20px;font-size:11px;">No saved sessions found</div>';
  return;
}

const paginated = sessionsData.slice(0, currentPage * pageSize);

paginated.forEach(s => {
  const item = document.createElement('div');
  item.className = 'session-item';
  
  let title = 'New Chat';
  const userMsg = s.messages.find(m => m.role === 'user');
  if (userMsg && userMsg.content) {
    title = userMsg.content.substring(0, 35) + (userMsg.content.length > 35 ? '...' : '');
  } else if (s.sessionId) {
    title = s.sessionId.substring(0, 18);
  }
  
  const dateStr = s.savedAt ? new Date(s.savedAt).toLocaleString() : new Date().toLocaleString();
  
  const info = document.createElement('div');
  info.className = 'session-info';
  info.onclick = () => {
    vscode.postMessage({ type: 'loadSession', sessionId: s.sessionId });
  };
  
  const titleSpan = document.createElement('span');
  titleSpan.className = 'session-title';
  titleSpan.textContent = title;
  
  const dateSpan = document.createElement('span');
  dateSpan.className = 'session-date';
  dateSpan.textContent = dateStr;
  
  info.appendChild(titleSpan);
  info.appendChild(dateSpan);
  item.appendChild(info);
  
  const delBtn = document.createElement('button');
  delBtn.className = 'session-delete-btn';
  delBtn.title = 'Delete Session';
  delBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';
  delBtn.onclick = (e) => {
    e.stopPropagation();
    vscode.postMessage({ type: 'deleteSession', sessionId: s.sessionId });
  };
  
  item.appendChild(delBtn);
  historyList.appendChild(item);
});

if (paginated.length < sessionsData.length) {
  const loader = document.createElement('div');
  loader.className = 'scroll-status';
  loader.style.cssText = 'text-align:center;color:var(--text-muted);padding:8px;font-size:10px;margin-top:4px;';
  loader.textContent = 'Scroll down to load more...';
  historyList.appendChild(loader);
}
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
      assistantMsgEl.classList.add('generating');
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
    {
      const statusEl = document.createElement('div');
      statusEl.className = 'message system-notice';
      statusEl.style.cssText = 'font-size: 11px; color: var(--text-muted); background: var(--surface2); border: 1px solid var(--border); padding: 4px 10px; border-radius: 6px; margin: 8px 0; align-self: flex-start; max-width: 90%; word-break: break-all;';
      statusEl.innerHTML = 'Using agent preset: <strong>' + msg.preset + '</strong>';
      chatContainer.appendChild(statusEl);
      chatContainer.scrollTop = chatContainer.scrollHeight;
    }
    break;

  case 'fileTree':
    mentionState.files = msg.files || [];
    const dirs = new Set();
    mentionState.files.forEach(f => {
      const parts = f.split('/');
      for (let i = 1; i < parts.length; i++) {
        dirs.add(parts.slice(0, i).join('/'));
      }
    });
    mentionState.directories = Array.from(dirs);
    if (mentionState.active) {
      renderMentionDropdown();
    }
    break;

  case 'restoreConfirmed':
    {
      const bubbles = Array.from(chatContainer.querySelectorAll('.message.user, .message.assistant'));
      const targetEl = bubbles[msg.index];
      if (targetEl) {
        while (targetEl.nextSibling) {
          targetEl.nextSibling.remove();
        }
        targetEl.remove();
      }
      inputBox.value = msg.textToRestore || '';
      inputBox.style.height = 'auto';
      inputBox.style.height = Math.min(inputBox.scrollHeight, 120) + 'px';
      inputBox.focus();
    }
    break;

  case 'toolCall':
    addToolProgress(msg.tool, msg.args, msg.callId);
    assistantMsgEl = null;
    break;

  case 'toolResult':
    if (msg.change) {
      sessionChanges.push(msg.change);
      updateToolProgress(msg.tool, true, 'done', msg.args, msg.callId);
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
    
    if (sessionChanges.length > 0) {
      renderSummaryChangeCard(sessionChanges);
    }
    
    if (msg.preset) {
      presetBadge.textContent = msg.preset;
    }
    if (assistantMsgEl) {
      assistantMsgEl.classList.remove('generating');
    }
    if (!assistantMsgEl && msg.response) {
      addMessage('assistant', msg.response);
    }
    assistantMsgEl = null;
    _rawText = '';
    break;

  case 'reviewAllConfirmed':
    {
      const isAccept = msg.action === 'accept';
      sessionChanges.forEach(change => {
        vscode.postMessage({
          type: isAccept ? 'acceptChange' : 'rejectChange',
          callId: change.callId
        });
      });

      const card = document.querySelector('.summary-changes-card');
      if (card) {
        const rightSide = card.querySelector('.summary-header > div:last-child');
        if (rightSide) {
          if (isAccept) {
            rightSide.innerHTML = '<span style="color:var(--success);font-weight:600;font-size:11px;">\u2713 Accepted</span>';
            card.style.borderLeft = '3px solid var(--success)';
          } else {
            rightSide.innerHTML = '<span style="color:var(--error);font-weight:600;font-size:11px;">\u2717 Rejected</span>';
            card.style.borderLeft = '3px solid var(--error)';
          }
        }
      }
    }
    break;

  case 'cancelled':
    removeThinking();
    removeToolProgress();
    streaming = false;
    sendBtn.style.display = 'inline-block';
    cancelBtn.style.display = 'none';
    sendBtn.disabled = false;
    if (assistantMsgEl) {
      assistantMsgEl.classList.remove('generating');
    }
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
        textDiv.textContent = 'No account connected. Please connect your Rudranex account to use Rudra.';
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
    if (assistantMsgEl) {
      assistantMsgEl.classList.remove('generating');
    }
    addMessage('assistant', 'Error: ' + msg.error);
    break;

  case 'userInfo':
    {
      pdName.textContent = msg.name;
      pdPlan.textContent = msg.plan || 'Free Trial';
      pdRole.textContent = msg.role || 'user';
      if (pdAvatar && msg.name) {
        pdAvatar.textContent = msg.name.charAt(0).toUpperCase();
      }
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
      if (pdAvatar) {
        pdAvatar.textContent = 'U';
      }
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

  case 'sketchAttached':
    addSketchAttachment(msg.items, msg.image, msg.canvasWidth, msg.canvasHeight, msg.extraText);
    break;

  case 'sessionList':
    allSessions = msg.sessions || [];
    activeFilteredSessions = [...allSessions];
    currentPage = 1;
    renderSessionList(activeFilteredSessions);
    break;

  case 'promptOptimized':
    {
      const magicWandBtn = document.getElementById('magicWandBtn');
      if (magicWandBtn) {
        magicWandBtn.classList.remove('loading');
        magicWandBtn.disabled = false;
      }
      if (msg.text) {
        inputBox.value = msg.text;
        inputBox.style.height = 'auto';
        inputBox.style.height = Math.min(inputBox.scrollHeight, 120) + 'px';
        inputBox.focus();
      }
    }
    break;

  case 'sessionLoaded':
    chatContainer.innerHTML = '';
    streaming = false;
    sendBtn.style.display = 'inline-block';
    cancelBtn.style.display = 'none';
    sendBtn.disabled = false;
    if (msg.messages && msg.messages.length > 0) {
      msg.messages.forEach(m => {
        if (m.role === 'user' || m.role === 'assistant') {
          addMessage(m.role, m.content, null, m.attachments);
        }
      });
    }
    closeHistoryModal();
    break;
}
  });

  // Request fileTree once on startup to cache it
  vscode.postMessage({ type: 'getFileTree' });
})();
</script>
</body>
</html>`;
  }
};

module.exports = { ClawChatViewProvider };
