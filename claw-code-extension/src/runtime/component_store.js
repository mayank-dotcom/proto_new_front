const vscode = require('vscode');
const path = require('path');
const { MongoClient } = require('mongodb');

let client = null;
let db = null;
let componentsCollection = null;
let isConnected = false;

async function connectMongo() {
  if (isConnected && componentsCollection) return componentsCollection;

  const config = vscode.workspace.getConfiguration('claw');
  const uri = config.get('mongodbUri') || 'mongodb+srv://mayankmishra11d_db_user:WxxZRfr4a5fpCIlg@cluster0.2eylhmn.mongodb.net/?appName=Cluster0/rudra_code';

  try {
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 2000 });
    await client.connect();

    const dbName = uri.split('/').pop()?.split('?')[0] || 'rudra_code';
    db = client.db(dbName);
    componentsCollection = db.collection('components');
    isConnected = true;
    console.log('[Rudra DB] Connected to MongoDB for components.');
    return componentsCollection;
  } catch (err) {
    console.warn('[Rudra DB] MongoDB connection failed for components, using local files fallback:', err.message);
    isConnected = false;
    client = null;
    db = null;
    componentsCollection = null;
    return null;
  }
}

function getComponentsDir() {
  const baseDir = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
  return path.join(baseDir, 'rudra-assets');
}

function getComponentsFilePath() {
  return path.join(getComponentsDir(), 'components.json');
}

async function saveComponent(component) {
  const fs = require('fs');
  const col = await connectMongo();
  if (col) {
    try {
      const doc = {
        componentId: component.id,
        name: component.name,
        items: component.items,
        savedAt: Date.now(),
        savedBy: vscode.env.machineId || 'unknown',
      };
      await col.updateOne(
        { componentId: component.id },
        { $set: doc },
        { upsert: true }
      );
      console.log(`[Rudra DB] Saved component ${component.id} to MongoDB.`);
    } catch (err) {
      console.error('[Rudra DB] Failed to save component to MongoDB:', err.message);
    }
  }

  const filePath = getComponentsFilePath();
  try {
    const dir = getComponentsDir();
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    let components = [];
    if (fs.existsSync(filePath)) {
      components = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
    const existingIdx = components.findIndex(c => c.id === component.id);
    if (existingIdx >= 0) {
      components[existingIdx] = component;
    } else {
      components.push(component);
    }
    fs.writeFileSync(filePath, JSON.stringify(components, null, 2), 'utf8');
    return filePath;
  } catch (fsErr) {
    console.error('[Rudra DB] Failed to write local component file:', fsErr.message);
    return null;
  }
}

async function loadComponent(componentId) {
  const col = await connectMongo();
  if (col) {
    try {
      const data = await col.findOne({ componentId });
      if (data) {
        console.log(`[Rudra DB] Loaded component ${componentId} from MongoDB.`);
        return {
          id: data.componentId,
          name: data.name,
          items: data.items || [],
        };
      }
    } catch (err) {
      console.error('[Rudra DB] Failed to load component from MongoDB:', err.message);
    }
  }

  const fs = require('fs');
  const filePath = getComponentsFilePath();
  if (!fs.existsSync(filePath)) return null;
  try {
    const components = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return components.find(c => c.id === componentId) || null;
  } catch (e) {
    return null;
  }
}

async function listComponents({ search, sortBy } = {}) {
  const col = await connectMongo();
  if (col) {
    try {
      let query = { componentId: { $ne: 'autosave_component' } };
      if (search && search.trim()) {
        const searchRegex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        query.name = searchRegex;
      }
      let sortOption = { savedAt: -1 };
      if (sortBy === 'name') sortOption = { name: 1 };
      const results = await col.find(query).sort(sortOption).toArray();
      console.log(`[Rudra DB] Found ${results.length} components in MongoDB.`);
      return results.map(data => ({
        id: data.componentId,
        name: data.name,
        items: data.items || [],
        savedAt: data.savedAt,
        savedBy: data.savedBy,
      }));
    } catch (err) {
      console.error('[Rudra DB] Failed to list components from MongoDB:', err.message);
    }
  }

  const fs = require('fs');
  const filePath = getComponentsFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const components = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    let filtered = components.filter(c => c.id !== 'autosave_component' && c.name !== 'Canvas Auto-save');
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(c => c.name && c.name.toLowerCase().includes(q));
    }
    if (sortBy === 'name') {
      filtered.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else {
      filtered.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    }
    return filtered;
  } catch (e) {
    return [];
  }
}

async function deleteComponent(componentId) {
  let deleted = false;

  const col = await connectMongo();
  if (col) {
    try {
      const res = await col.deleteOne({ componentId });
      if (res.deletedCount > 0) {
        console.log(`[Rudra DB] Deleted component ${componentId} from MongoDB.`);
        deleted = true;
      }
    } catch (err) {
      console.error('[Rudra DB] Failed to delete component from MongoDB:', err.message);
    }
  }

  const fs = require('fs');
  const filePath = getComponentsFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const components = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const filtered = components.filter(c => c.id !== componentId);
      fs.writeFileSync(filePath, JSON.stringify(filtered, null, 2), 'utf8');
      deleted = true;
    } catch (e) {
      console.error('[Rudra DB] Failed to delete component from local file:', e.message);
    }
  }
  return deleted;
}

module.exports = {
  saveComponent,
  loadComponent,
  listComponents,
  deleteComponent,
  getComponentsDir,
};
