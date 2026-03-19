const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const logger = require('../utils/logger');
const gemini = require('../services/geminiService');
const diarization = require('../services/diarizationService');
const memory = require('../services/memoryService');
const commStyle = require('../services/commStyleService');
const sseManager = require('../utils/sseManager');
const db = require('../db/database');

const storagePath = process.env.STORAGE_PATH || path.join(process.cwd(), 'data', 'audio');
const upload = multer({ dest: storagePath });

router.post('/transcript', express.json(), async (req, res, next) => {
  const { meetingId, lastSpeakerId, timestampMs, text } = req.body;

  if (!text || text.trim().length < 2) {
    return res.json({ status: 'ignored', reason: 'empty transcript' });
  }

  try {
    // 1. Diarize
    const speaker = await diarization.identifySpeaker(meetingId, text, lastSpeakerId);
    
    // 2. Sentiment (simple heuristic)
    const positiveWords = ['ótimo', 'bom', 'excelente', 'concordo', 'perfeito', 'sim'];
    const negativeWords = ['ruim', 'difícil', 'risco', 'problema', 'não', 'erro'];
    let sentiment = 'neutral';
    const lowerText = text.toLowerCase();
    if (positiveWords.some(w => lowerText.includes(w))) sentiment = 'positive';
    if (negativeWords.some(w => lowerText.includes(w))) sentiment = 'negative';

    // 3. Save utterance
    const utteranceId = uuidv4();
    db.prepare(`
      INSERT INTO utterances (id, meeting_id, participant_id, speaker_label, text, confidence, sentiment, timestamp_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(utteranceId, meetingId, speaker.id, speaker.label, text, speaker.confidence, sentiment, parseInt(timestampMs));

    const utterance = db.prepare('SELECT * FROM utterances WHERE id = ?').get(utteranceId);

    // 4. Broadcast via SSE
    sseManager.broadcast(meetingId, 'utterance', utterance);

    // 5. Background tasks (non-blocking)
    setImmediate(async () => {
      try {
        await memory.consolidateMemory(meetingId);
        if (speaker.id) {
          await commStyle.estimateCommunicationStyle(speaker.id);
          const updatedParticipant = db.prepare('SELECT * FROM participants WHERE id = ?').get(speaker.id);
          sseManager.broadcast(meetingId, 'participant', updatedParticipant);
        }
      } catch (e) {
        logger.error(`Background tasks failed: ${e.message}`);
      }
    });

    res.json(utterance);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
