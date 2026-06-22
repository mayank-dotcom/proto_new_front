class TokenUsage {
  constructor({ promptTokens = 0, completionTokens = 0, model = 'gpt-4o' } = {}) {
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

  static estimateCost(promptTokens, completionTokens, model = 'gpt-4o') {
    const rates = {
      'gpt-4o': { prompt: 2.50 / 1e6, completion: 10.00 / 1e6 },
      'gpt-4o-mini': { prompt: 0.15 / 1e6, completion: 0.60 / 1e6 },
      'gpt-4-turbo': { prompt: 10.00 / 1e6, completion: 30.00 / 1e6 },
      'gpt-3.5-turbo': { prompt: 0.50 / 1e6, completion: 1.50 / 1e6 },
      default: { prompt: 3.00 / 1e6, completion: 15.00 / 1e6 },
    };
    const r = rates[model] || rates.default;
    return promptTokens * r.prompt + completionTokens * r.completion;
  }

  static count(text) {
    if (!text) return 0;
    if (typeof text === 'string') {
      return Math.ceil(text.length / 4);
    }
    if (Array.isArray(text)) {
      return text.reduce((sum, part) => {
        if (part.type === 'text') return sum + Math.ceil(part.text.length / 4);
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
      if (typeof content === 'string') {
        promptTokens += TokenUsage.count(content);
      } else if (Array.isArray(content)) {
        promptTokens += TokenUsage.count(content);
      }
      if (msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          const args = typeof tc.function?.arguments === 'string' ? tc.function.arguments : '';
          promptTokens += TokenUsage.count(tc.function?.name || '') + TokenUsage.count(args);
        }
      }
      if (msg.tool_call_id) {
        promptTokens += TokenUsage.count(msg.tool_call_id) + TokenUsage.count(msg.content || '');
      }
    }
    return promptTokens;
  }

  addCompletion(text) {
    this.completionTokens += TokenUsage.count(text);
  }

  addPrompt(text) {
    this.promptTokens += TokenUsage.count(text);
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
      model: this.model,
    };
  }
}

class CostTracker {
  constructor() {
    this._sessionUsage = new Map();
  }

  trackTokens(sessionId, messages, completion, model = 'gpt-4o') {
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
}

const _globalCostTracker = new CostTracker();

function getCostTracker() {
  return _globalCostTracker;
}

module.exports = {
  TokenUsage,
  CostTracker,
  getCostTracker,
};
