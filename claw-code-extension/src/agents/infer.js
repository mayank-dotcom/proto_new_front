const { Preset } = require('./presets');

function inferPresetFromPrompt(prompt) {
  if (!prompt) return Preset.None;

  const p = prompt.trim().toLowerCase();
  if (!p) return Preset.None;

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
    'сделай', 'сделать', 'добав', 'передел', 'измен',
    'обнов', 'рефактор', 'оптимиз', 'почин', 'исправ', 'баг', 'фича',
    // Hinglish
    'likh', 'karo', 'kare', 'banao', 'banaye',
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
