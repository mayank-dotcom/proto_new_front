const { TranscriptStore } = require('./transcript');
const { StoredSession, saveSession, loadSession, getSessionsDir } = require('./session_store');
const { UsageSummary, TurnResult, PermissionDenial } = require('./models');

class QueryEngineConfig {
  constructor(opts = {}) {
    this.maxTurns = opts.maxTurns || 25;
    this.maxBudgetTokens = opts.maxBudgetTokens || 0;
    this.compactAfterTurns = opts.compactAfterTurns || 100;
  }
}

class QueryEnginePort {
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
    return new QueryEnginePort(config);
  }

  static fromSavedSession(sessionId, config) {
    const stored = loadSession(sessionId);
    if (!stored) return null;
    const engine = new QueryEnginePort(config);
    engine.sessionId = stored.sessionId;
    engine.mutableMessages = [...stored.messages];
    engine.totalUsage = new UsageSummary(stored.inputTokens, stored.outputTokens);
    engine.turnCount = stored.messages.length;
    return engine;
  }

  async submitMessage(prompt, matches, toolResults) {
    if (this.turnCount >= this.config.maxTurns) {
      return new TurnResult(prompt, '', [], this.permissionDenials, this.totalUsage, 'max_turns');
    }

    this.turnCount++;
    this.mutableMessages.push(prompt);
    this.transcriptStore.append({ type: 'turn_start', turn: this.turnCount, prompt });

    for (const match of (matches || [])) {
      this.transcriptStore.append({ type: match.kind + '_match', name: match.name, score: match.score });
    }

    for (const denial of (this.permissionDenials || [])) {
      this.transcriptStore.append({ type: 'permission_denial', toolName: denial.toolName, reason: denial.reason });
    }

    if (this.totalUsage.outputTokens > 0) {
      const estimatedInput = prompt.length / 4;
      const estimatedOutput = 0;
      this.totalUsage.addTurn(estimatedInput, estimatedOutput);
    }

    if (this.config.maxBudgetTokens > 0 && this.totalUsage.inputTokens > this.config.maxBudgetTokens) {
      return new TurnResult(prompt, '', [], this.permissionDenials, this.totalUsage, 'budget_exhausted');
    }

    this.compactMessagesIfNeeded();

    return new TurnResult(prompt, '', matches || [], this.permissionDenials, this.totalUsage, 'completed');
  }

  *streamSubmitMessage(prompt, matches) {
    this.transcriptStore.append({ type: 'message_start', sessionId: this.sessionId, prompt });
    yield { type: 'message_start', sessionId: this.sessionId, prompt };

    const matchedCommands = (matches || []).filter(m => m.kind === 'command');
    const matchedTools = (matches || []).filter(m => m.kind === 'tool');
    if (matchedCommands.length > 0) {
      yield { type: 'command_match', commands: matchedCommands.map(m => ({ name: m.name, score: m.score })) };
    }
    if (matchedTools.length > 0) {
      yield { type: 'tool_match', tools: matchedTools.map(m => ({ name: m.name, score: m.score })) };
    }

    for (const match of (matches || [])) {
      this.transcriptStore.append({ type: match.kind + '_match', name: match.name });
    }

    for (const denial of (this.permissionDenials || [])) {
      this.transcriptStore.append({ type: 'permission_denial', toolName: denial.toolName, reason: denial.reason });
      yield { type: 'permission_denial', toolName: denial.toolName, reason: denial.reason, status: 'blocked' };
    }

    yield { type: 'message_delta', text: '' };

    const stopReason = this.turnCount >= this.config.maxTurns ? 'max_turns_reached' : 'completed';
    this.transcriptStore.append({
      type: 'message_stop', usage: this.totalUsage,
      turnCount: this.turnCount, stop_reason: stopReason,
      transcript_size: this.transcriptStore.length,
    });
    yield {
      type: 'message_stop',
      usage: { input_tokens: this.totalUsage.inputTokens, output_tokens: this.totalUsage.outputTokens },
      stop_reason: stopReason,
      transcript_size: this.transcriptStore.length,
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
}

module.exports = {
  QueryEngineConfig,
  QueryEnginePort,
};
