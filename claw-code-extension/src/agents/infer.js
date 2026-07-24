const { Preset } = require('./presets');

function inferPresetFromPrompt(prompt, hasAttachedImages = false) {
  if (!prompt && !hasAttachedImages) return Preset.None;

  const p = prompt ? prompt.trim().toLowerCase() : '';
  if (!p && hasAttachedImages) {
    // If user only sent images without text, assume they want feature extraction
    return Preset.FeatureExtraction;
  }
  if (!p) return Preset.None;

  const featureExtractionHits = [
    'extract', 'feature', 'extraction', 'analyse', 'analysis', 'manifest',
    'architecture', 'dissect', 'schema', 'structure', 'map',
    // Hinglish / Hindi
    'nikal', 'extract karo', 'analysis karo', 'analyse karo', 'dissect karo',
  ];
  if (featureExtractionHits.some(k => p.includes(k))) {
    return Preset.FeatureExtraction;
  }

  const browserHits = [
    'browser', 'playwright', 'navigate', 'screenshot', 'e2e', 'testing',
    'test flow', 'interact', 'click', 'scroll', 'evaluate', 'toast', 'selector',
    // Hinglish / Hindi
    'site kholo', 'screenshot lo', 'browser chalao'
  ];
  if (browserHits.some(k => p.includes(k))) {
    return Preset.Browser;
  }

  const frontendHits = [
    'frontend', 'ui', 'ux', 'design', 'style', 'css', 'html', 'theme', 'look',
    'aesthetics', 'animation', 'gradient', 'page', 'screen', 'font', 'card',
    'flexbox', 'grid', 'glassmorphism', 'hover', 'transition', 'responsive',
    'sketch', 'draw', 'drawing', 'canvas', 'layout', 'prototype', 'landing',
    'button', 'input', 'navbar', 'header', 'footer', 'sidebar', 'modal',
    'tailwind', 'bootstrap', 'material', 'component', 'dashboard', 'login',
    'signup', 'form', 'table', 'chart', 'menu', 'dropdown', 'carousel',
    'screenshot', 'reference', 'mockup', 'wireframe', 'visual',
    // Hinglish / Hindi
    'sajao', 'rang', 'color', 'sunder', 'acha dikhe', 'design karo', 'aesthetics',
    'ui banao', 'ui banaye', 'font badlo', 'background badlo',
    'sketch banao', 'draw karo', 'design banao', 'page banao',
    'aise dikhe', 'jaisa dikhe', 'yeh dekho', 'image dekho',
  ];
  if (frontendHits.some(k => p.includes(k))) {
    // If frontend keywords AND images attached, do feature extraction first
    if (hasAttachedImages) {
      return Preset.FeatureExtraction;
    }
    return Preset.Frontend;
  }

  const auditHits = [
    'audit', 'security', 'secure', 'vuln', 'vulnerability',
    'threat', 'review', 'pentest',
    'danger', 'suspicious', 'safe',
    'опасн', 'безопас', 'уязв', 'аудит', 'ревью',
  ];
  if (auditHits.some(k => p.includes(k))) {
    return Preset.Audit;
  }

  const implementHits = [
    'implement', 'add', 'build', 'create', 'change', 'update',
    'refactor', 'optimize', 'fix', 'bug', 'feature',
    'write', 'make', 'code', 'generate', 'develop',
    'run', 'start', 'execute', 'launch', 'dev', 'serve',
    'configure', 'setup', 'set up', 'database', 'backend', 'api', 'server', 'routes', 'route', 'storage', 'integration',
    'сделай', 'сделать', 'добав', 'передел', 'измен',
    'обнов', 'рефактор', 'оптимиз', 'почин', 'исправ', 'баг', 'фича',
    // Hinglish
    'likh', 'karo', 'kare', 'banao', 'banaye', 'bna', 'bnna', 'bana', 'banade', 'banado',
    'badal', 'badlo', 'hatao', 'hata de', 'hata do', 'hatake',
    'likh do', 'likh de', 'daal do', 'dal do',
    'dale', 'dalo', 'thik karo', 'naya', 'nayi',
    'edit karo', 'copy karo', 'bana de',
    'chal', 'chala', 'chalao', 'chala de', 'chala do',
    'khol', 'kholo', 'khol de', 'khol do',
  ];
  if (implementHits.some(k => p.includes(k))) {
    return Preset.Implement;
  }

  const explainHits = [
    'explain', 'why', 'how', 'what is', 'help me understand',
    'describe', 'tell me about', 'what does', 'how does',
    'объясни', 'объяснить', 'почему', 'как', 'что такое', 'разъясни',
    // Hinglish
    'kya hai', 'kaise', 'kyu', 'samjhao', 'samjhaye',
    'batao', 'bataye', 'meaning', 'matlab',
  ];
  if (explainHits.some(k => p.includes(k))) {
    return Preset.Explain;
  }

  return Preset.None;
}

module.exports = { inferPresetFromPrompt };
