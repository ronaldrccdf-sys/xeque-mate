const db = require('../db/database');
const gemini = require('./geminiService');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

const MEMORY_BLOCK_SIZE = parseInt(process.env.MEMORY_BLOCK_SIZE || '10');
const SHORT_TERM_WINDOW = parseInt(process.env.SHORT_TERM_WINDOW || '15');

const consolidationMutex = new Set();

async function consolidateMemory(meetingId) {
  if (consolidationMutex.has(meetingId)) return;
  consolidationMutex.add(meetingId);

  try {
    const utterances = db.prepare('SELECT * FROM utterances WHERE meeting_id = ? ORDER BY timestamp_ms ASC').all(meetingId);
    const total = utterances.length;

    // Check if we have enough utterances to form a new block
    const existingBlocks = db.prepare('SELECT COUNT(*) as count FROM memory_blocks WHERE meeting_id = ?').get(meetingId).count;
    const nextBlockIndex = existingBlocks;
    const fromIndex = nextBlockIndex * MEMORY_BLOCK_SIZE;
    const toIndex = fromIndex + MEMORY_BLOCK_SIZE;

    if (total >= toIndex) {
      const blockUtterances = utterances.slice(fromIndex, toIndex);
      const textToSummarize = blockUtterances.map(u => `${u.speaker_label}: ${u.text}`).join('\n');

      const summary = await gemini.chat(
        "Você é um assistente de memória de reuniões. Resuma este bloco de 10 falas de forma concisa, capturando os pontos principais e decisões.",
        textToSummarize
      );

      db.prepare(`
        INSERT INTO memory_blocks (id, meeting_id, block_index, summary, utterance_from, utterance_to)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(uuidv4(), meetingId, nextBlockIndex, summary, blockUtterances[0].id, blockUtterances[MEMORY_BLOCK_SIZE - 1].id);

      logger.info(`Memory: Consolidated block ${nextBlockIndex} for meeting ${meetingId}`);
    }
  } catch (error) {
    logger.error(`Memory consolidation failed: ${error.message}`);
  } finally {
    consolidationMutex.delete(meetingId);
  }
}

async function buildContext(meetingId) {
  try {
    const blocks = db.prepare('SELECT summary FROM memory_blocks WHERE meeting_id = ? ORDER BY block_index ASC').all(meetingId);
    const recent = db.prepare(`
      SELECT speaker_label, text FROM utterances 
      WHERE meeting_id = ? 
      ORDER BY timestamp_ms DESC 
      LIMIT ?
    `).all(meetingId, SHORT_TERM_WINDOW);

    let context = "=== MEMÓRIA CONSOLIDADA ===\n";
    if (blocks.length > 0) {
      context += blocks.map((b, i) => `[Bloco ${i + 1}] ${b.summary}`).join('\n');
    } else {
      context += "Nenhuma memória consolidada ainda.\n";
    }

    context += "\n\n=== FALAS RECENTES ===\n";
    if (recent.length > 0) {
      context += recent.reverse().map(u => `${u.speaker_label}: ${u.text}`).join('\n');
    } else {
      context += "Nenhuma fala recente ainda.\n";
    }

    return context;
  } catch (error) {
    logger.error(`Building context failed: ${error.message}`);
    return "Erro ao construir contexto.";
  }
}

module.exports = {
  consolidateMemory,
  buildContext
};
