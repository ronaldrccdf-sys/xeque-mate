const logger = require('../utils/logger');
const db = require('../db/database');

async function identifySpeaker(meetingId, text, lastSpeakerId) {
  try {
    const participants = db.prepare('SELECT id, name FROM participants WHERE meeting_id = ?').all(meetingId);
    if (participants.length === 0) return { id: null, label: 'Unknown', confidence: 0 };

    let bestMatch = null;
    let maxScore = 0;

    // Heuristic 1: Mention of name
    for (const p of participants) {
      let score = 0;
      if (text.toLowerCase().includes(p.name.toLowerCase())) {
        score += 0.45;
      }

      // Heuristic 2: Recency boost
      if (p.id === lastSpeakerId) {
        score += 0.18;
      }

      if (score > maxScore) {
        maxScore = score;
        bestMatch = p;
      }
    }

    // Fallback: Round-robin or last speaker if no match
    if (!bestMatch) {
      if (lastSpeakerId) {
        const lastP = participants.find(p => p.id === lastSpeakerId);
        return { id: lastSpeakerId, label: lastP ? lastP.name : 'Unknown', confidence: 0.18 };
      }
      return { id: participants[0].id, label: participants[0].name, confidence: 0.1 };
    }

    let confidenceLabel = 'low';
    if (maxScore >= 0.75) confidenceLabel = 'high';
    else if (maxScore >= 0.45) confidenceLabel = 'medium';

    return { 
      id: bestMatch.id, 
      label: bestMatch.name, 
      confidence: maxScore,
      confidenceLabel
    };
  } catch (error) {
    logger.error(`Diarization failed: ${error.message}`);
    return { id: null, label: 'Unknown', confidence: 0 };
  }
}

module.exports = {
  identifySpeaker
};
