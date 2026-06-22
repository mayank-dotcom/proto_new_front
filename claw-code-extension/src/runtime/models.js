class PortingModule {
  constructor(name, responsibility, sourceHint, status) {
    this.name = name;
    this.responsibility = responsibility;
    this.sourceHint = sourceHint || '';
    this.status = status || 'mirrored';
  }
}

class PermissionDenial {
  constructor(toolName, reason, status) {
    this.toolName = toolName;
    this.reason = reason;
    this.status = status || 'denied';
  }
}

class UsageSummary {
  constructor(inputTokens = 0, outputTokens = 0) {
    this.inputTokens = inputTokens;
    this.outputTokens = outputTokens;
  }

  addTurn(input, output) {
    this.inputTokens += input;
    this.outputTokens += output;
  }
}

class RoutedMatch {
  constructor(kind, name, sourceHint, score) {
    this.kind = kind;
    this.name = name;
    this.sourceHint = sourceHint || '';
    this.score = score;
  }
}

class TurnResult {
  constructor(prompt, output, toolCalls, permissionDenials, usage, stopReason) {
    this.prompt = prompt;
    this.output = output || '';
    this.toolCalls = toolCalls || [];
    this.permissionDenials = permissionDenials || [];
    this.usage = usage || new UsageSummary();
    this.stopReason = stopReason || 'completed';
  }
}

class RuntimeSession {
  constructor(sessionId, context, setup, history, matches, results, streamEvents) {
    this.sessionId = sessionId;
    this.context = context || null;
    this.setup = setup || null;
    this.history = history || [];
    this.matches = matches || [];
    this.results = results || [];
    this.streamEvents = streamEvents || [];
  }
}

module.exports = {
  PortingModule,
  PermissionDenial,
  UsageSummary,
  RoutedMatch,
  TurnResult,
  RuntimeSession,
};
