const vscode = require('vscode');
const path = require('path');
const { MongoClient } = require('mongodb');

class StoredSession {
  constructor(sessionId, messages, inputTokens, outputTokens) {
    this.sessionId = sessionId;
    this.messages = messages || [];
    this.inputTokens = inputTokens || 0;
    this.outputTokens = outputTokens || 0;
  }
}

let client = null;
let db = null;
let sessionsCollection = null;
let isConnected = false;

async function connectMongo() {
  if (isConnected && sessionsCollection) return sessionsCollection;

  const config = vscode.workspace.getConfiguration('claw');
  const uri = config.get('mongodbUri') || 'mongodb+srv://mayankmishra11d_db_user:WxxZRfr4a5fpCIlg@cluster0.2eylhmn.mongodb.net/?appName=Cluster0/rudra_code';

  try {
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 2000 });
    await client.connect();

    const dbName = uri.split('/').pop()?.split('?')[0] || 'rudra_code';
    db = client.db(dbName);
    sessionsCollection = db.collection('sessions');
    isConnected = true;
    console.log('[Rudra DB] Connected to MongoDB successfully.');
    return sessionsCollection;
  } catch (err) {
    console.warn('[Rudra DB] MongoDB connection failed, using local files fallback:', err.message);
    isConnected = false;
    client = null;
    db = null;
    sessionsCollection = null;
    return null;
  }
}

function getSessionsDir() {
  const baseDir = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
  return path.join(baseDir, '.claw-sessions');
}

async function saveSession(sessionOrId, messages, directory) {
  const fs = require('fs');
  let session;
  if (typeof sessionOrId === 'string') {
    session = new StoredSession(sessionOrId, messages || []);
  } else {
    session = sessionOrId;
    directory = messages;
  }

  // 1. Try to save in MongoDB
  const col = await connectMongo();
  if (col) {
    try {
      await col.updateOne(
        { sessionId: session.sessionId },
        {
          $set: {
            sessionId: session.sessionId,
            messages: session.messages,
            inputTokens: session.inputTokens,
            outputTokens: session.outputTokens,
            savedAt: Date.now(),
          }
        },
        { upsert: true }
      );
      console.log(`[Rudra DB] Saved session ${session.sessionId} to MongoDB.`);
    } catch (err) {
      console.error('[Rudra DB] Failed to save session to MongoDB:', err.message);
    }
  }

  // 2. Fallback / Parallel Save in local file system
  const dir = directory || getSessionsDir();
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const filePath = path.join(dir, `${session.sessionId}.json`);
    const data = JSON.stringify({
      sessionId: session.sessionId,
      messages: session.messages,
      inputTokens: session.inputTokens,
      outputTokens: session.outputTokens,
      savedAt: Date.now(),
    }, null, 2);
    fs.writeFileSync(filePath, data, 'utf8');
    return filePath;
  } catch (fsErr) {
    console.error('[Rudra DB] Failed to write local session file:', fsErr.message);
    return null;
  }
}

async function loadSession(sessionId, directory) {
  // 1. Try to load from MongoDB
  const col = await connectMongo();
  if (col) {
    try {
      const data = await col.findOne({ sessionId });
      if (data) {
        console.log(`[Rudra DB] Loaded session ${sessionId} from MongoDB.`);
        return new StoredSession(data.sessionId, data.messages || [], data.inputTokens || 0, data.outputTokens || 0);
      }
    } catch (err) {
      console.error('[Rudra DB] Failed to load session from MongoDB:', err.message);
    }
  }

  // 2. Fallback: Load from local file system
  const fs = require('fs');
  const dir = directory || getSessionsDir();
  const filePath = path.join(dir, `${sessionId}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return new StoredSession(data.sessionId, data.messages || [], data.inputTokens || 0, data.outputTokens || 0);
  } catch (e) {
    return null;
  }
}

async function listSessions(directory) {
  // 1. Try to list from MongoDB
  const col = await connectMongo();
  if (col) {
    try {
      const results = await col.find({}).sort({ savedAt: -1 }).toArray();
      console.log(`[Rudra DB] Found ${results.length} sessions in MongoDB.`);
      return results.map(data => new StoredSession(data.sessionId, data.messages || [], data.inputTokens || 0, data.outputTokens || 0));
    } catch (err) {
      console.error('[Rudra DB] Failed to list sessions from MongoDB:', err.message);
    }
  }

  // 2. Fallback: List from local file system
  const fs = require('fs');
  const dir = directory || getSessionsDir();
  if (!fs.existsSync(dir)) return [];
  try {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
    const sessions = [];
    for (const f of files) {
      const sId = f.replace('.json', '');
      const s = await loadSession(sId, dir);
      if (s) sessions.push(s);
    }
    return sessions;
  } catch (e) {
    return [];
  }
}

async function deleteSession(sessionId, directory) {
  let deleted = false;

  // 1. Try to delete from MongoDB
  const col = await connectMongo();
  if (col) {
    try {
      const res = await col.deleteOne({ sessionId });
      if (res.deletedCount > 0) {
        console.log(`[Rudra DB] Deleted session ${sessionId} from MongoDB.`);
        deleted = true;
      }
    } catch (err) {
      console.error('[Rudra DB] Failed to delete session from MongoDB:', err.message);
    }
  }

  // 2. Delete from local file system
  const fs = require('fs');
  const dir = directory || getSessionsDir();
  const filePath = path.join(dir, `${sessionId}.json`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    deleted = true;
  }
  return deleted;
}

module.exports = {
  StoredSession,
  saveSession,
  loadSession,
  listSessions,
  deleteSession,
  getSessionsDir,
};
