const changes = new Map(); // callId → changeInfo
const bubbleChanges = new Map(); // bubbleIndex → [callId, ...]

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
    bubbleChanges.clear();
  }

  // Track which bubble index a change belongs to
  static linkChangeToBubble(callId, bubbleIndex) {
    if (!bubbleChanges.has(bubbleIndex)) {
      bubbleChanges.set(bubbleIndex, []);
    }
    bubbleChanges.get(bubbleIndex).push(callId);
  }

  // Get all changes for bubbles AT or AFTER a given index (to revert)
  static getChangesAfterBubble(bubbleIndex) {
    const result = [];
    for (const [idx, callIds] of bubbleChanges.entries()) {
      if (idx >= bubbleIndex) {
        for (const callId of callIds) {
          const change = changes.get(callId);
          if (change) result.push(change);
        }
      }
    }
    // Reverse so we undo newest changes first
    return result.reverse();
  }

  // Clean up bubble tracking entries at/after a given index
  static clearBubblesFrom(bubbleIndex) {
    for (const idx of bubbleChanges.keys()) {
      if (idx >= bubbleIndex) {
        const callIds = bubbleChanges.get(idx);
        for (const callId of callIds) {
          changes.delete(callId);
        }
        bubbleChanges.delete(idx);
      }
    }
  }
}

module.exports = { ChangeStore };
