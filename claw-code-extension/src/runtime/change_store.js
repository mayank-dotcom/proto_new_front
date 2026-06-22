const changes = new Map();

class ChangeStore {
  static addChange(callId, info) {
    changes.set(callId, { ...info, status: 'pending' });
  }

  static getChange(callId) {
    return changes.get(callId);
  }

  static getAllChanges() {
    return Array.from(changes.values());
  }

  static acceptChange(callId) {
    const change = changes.get(callId);
    if (change) change.status = 'accepted';
  }

  static rejectChange(callId) {
    const change = changes.get(callId);
    if (change) {
      change.status = 'rejected';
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
}

module.exports = { ChangeStore };
