const gemini = require('./geminiService');
const db = require('../db/database');
const logger = require('../utils/logger');

async function generateExecutiveSummary(meetingId) {
  try {
    const meeting = db.prepare('SELECT title, platform, role FROM meetings WHERE id = ?').get(meetingId);
    const utterances = db.prepare('SELECT speaker_label, text FROM utterances WHERE meeting_id = ? ORDER BY timestamp_ms ASC').all(meetingId);
    const transcript = utterances.map(u => `${u.speaker_label}: ${u.text}`).join('\n');

    const systemInstruction = `
      Você é um assistente executivo sênior.
      Gere um resumo executivo estruturado para a reunião: "${meeting.title}".
      
      TRANSCRICAO COMPLETA:
      ${transcript}
      
      FORMATO DE RESPOSTA (JSON):
      {
        "summary": "Resumo geral em 3-4 parágrafos.",
        "decisions": ["Decisão 1", "Decisão 2"],
        "action_items": [
          { "who": "Nome", "what": "O que fazer", "due_when": "Prazo estimado" }
        ],
        "risks": ["Risco 1", "Risco 2"],
        "next_steps": ["Próximo passo 1", "Próximo passo 2"],
        "tone": "Profissional/Colaborativo/Tensionado/etc."
      }
      
      Responda APENAS o JSON.
    `;

    const summaryJson = await gemini.chatJSON(
      systemInstruction,
      "Gere o resumo executivo final desta reunião."
    );

    // Save to DB
    db.prepare('UPDATE meetings SET summary = ?, status = ?, ended_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(JSON.stringify(summaryJson), 'completed', meetingId);

    // Save action items
    if (summaryJson.action_items) {
      for (const item of summaryJson.action_items) {
        db.prepare(`
          INSERT INTO action_items (id, meeting_id, who, what, due_when)
          VALUES (?, ?, ?, ?, ?)
        `).run(require('uuid').v4(), meetingId, item.who, item.what, item.due_when);
      }
    }

    return summaryJson;
  } catch (error) {
    logger.error(`Summary generation failed: ${error.message}`);
    throw error;
  }
}

module.exports = {
  generateExecutiveSummary
};
