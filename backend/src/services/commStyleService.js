const db = require('../db/database');
const gemini = require('./geminiService');
const logger = require('../utils/logger');

const STYLE_DIMENSIONS = ['assertive', 'analytical', 'collaborative', 'stable'];

async function estimateCommunicationStyle(participantId) {
  try {
    const participant = db.prepare('SELECT name FROM participants WHERE id = ?').get(participantId);
    const utterances = db.prepare('SELECT text FROM utterances WHERE participant_id = ? ORDER BY timestamp_ms DESC LIMIT 10').all(participantId);
    
    if (utterances.length < 3) return null; // Need more data

    const textSample = utterances.map(u => u.text).join('\n');

    const systemInstruction = `
      Você é um especialista em análise comportamental DISC.
      Analise o estilo de comunicação de "${participant.name}" com base nestas falas recentes.
      
      CRITÉRIOS DISC:
      - D (Dominância): Direto, focado em resultados, firme, assertivo.
      - I (Influência): Entusiasta, comunicativo, persuasivo, otimista.
      - S (Estabilidade): Calmo, paciente, bom ouvinte, focado em processos.
      - C (Conformidade): Preciso, analítico, focado em dados, cauteloso.
      
      FORMATO DE RESPOSTA (JSON):
      {
        "primary": "D" | "I" | "S" | "C",
        "scores": { "D": 0-100, "I": 0-100, "S": 0-100, "C": 0-100 },
        "tip": "Dica cirúrgica de como lidar com este perfil nesta reunião."
      }
      
      Responda APENAS o JSON.
    `;

    const discJson = await gemini.chatJSON(
      systemInstruction,
      "Analise o perfil DISC deste participante."
    );

    // Save to DB
    db.prepare('UPDATE participants SET disc_profile = ? WHERE id = ?')
      .run(JSON.stringify(discJson), participantId);

    return discJson;
  } catch (error) {
    logger.error(`DISC style estimation failed: ${error.message}`);
    return null;
  }
}

module.exports = {
  estimateCommunicationStyle
};
