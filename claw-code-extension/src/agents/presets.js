const Preset = Object.freeze({
  None: 'none',
  Audit: 'audit',
  Explain: 'explain',
  Implement: 'implement',
});

function getLabel(preset) {
  const labels = {
    [Preset.None]: null,
    [Preset.Audit]: 'audit',
    [Preset.Explain]: 'explain',
    [Preset.Implement]: 'implement',
  };
  return labels[preset] || null;
}

function getExtraSystemPrompt(preset) {
  const prompts = {
    [Preset.None]: null,
    [Preset.Audit]:
      'Preset: audit — prioritize security, correctness, and suspicious patterns; cite file paths and evidence; prefer read-only investigation.',
    [Preset.Explain]:
      'Preset: explain — teach clearly; define terms; ground claims in repository content; avoid unnecessary jargon.',
    [Preset.Implement]:
      'Preset: implement — YOU MUST use write_file/edit_file tools to apply changes. Do NOT output modified code in your response text. Read the file, call edit_file/write_file, then confirm the change was applied. You CAN write and modify files in the workspace. You ALSO have bash/powershell access: use it to run build commands, install dependencies, run code to verify fixes, and check error output.',
  };
  return prompts[preset] || null;
}

function getDefaultPermission(preset) {
  const permissions = {
    [Preset.None]: 'read-only',
    [Preset.Audit]: 'read-only',
    [Preset.Explain]: 'read-only',
    [Preset.Implement]: 'workspace-write',
  };
  return permissions[preset] || 'read-only';
}

function fromString(s) {
  if (!s) return Preset.None;
  const map = {
    '': Preset.None,
    none: Preset.None,
    audit: Preset.Audit,
    explain: Preset.Explain,
    implement: Preset.Implement,
    fix: Preset.Implement,
  };
  return map[s.trim().toLowerCase()] || Preset.None;
}

module.exports = {
  Preset,
  getLabel,
  getExtraSystemPrompt,
  getDefaultPermission,
  fromString,
};
