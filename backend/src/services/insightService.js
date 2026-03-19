const gemini = require('./geminiService');
const memory = require('./memoryService');
const db = require('../db/database');
const { v4: uuidv4 } = require('uuid');
const logger = require('../utils/logger');

const ROLE_PROMPTS = {
  consultoria: "Foco em aconselhamento jurídico, prevenção de riscos, conformidade e estruturação de negócios.",
  contencioso: "Foco em estratégia processual, provas, argumentos de defesa/ataque e riscos de sucumbência.",
  teses: "Foco em doutrina, jurisprudência, teses jurídicas inovadoras e argumentação acadêmica/técnica."
};

async function generateInsights(meetingId, role, onToken) {
  try {
    const context = await memory.buildContext(meetingId);
    const rolePrompt = ROLE_PROMPTS[role] || ROLE_PROMPTS.consultoria;

    const systemInstruction = `
      Você é um assistente de insights em tempo real para reuniões corporativas (MeetIQ v2).
      Sua persona é focada no papel: ${role}. ${rolePrompt}
      
      CONTEXTO DA REUNIÃO:
      ${context}
      
      INSTRUÇÕES:
      Forneça insights estratégicos imediatos sobre o que falar agora, riscos, objeções, oportunidades e próximos passos.
      Responda SEMPRE em JSON estruturado com os campos: 
      { "what_to_say": "...", "risk": "...", "objection": "...", "opportunity": "...", "next_step": "..." }
      
      IMPORTANTE: Se estiver em modo streaming, envie apenas o conteúdo textual que será acumulado em JSON.
    `;

    const fullText = await gemini.chatStream(
      systemInstruction,
      "Gere insights atualizados com base no contexto recente da reunião.",
      onToken
    );

    // Save to DB (parse JSON if possible)
    try {
      const contentJson = JSON.parse(fullText);
      db.prepare(`
        INSERT INTO insights (id, meeting_id, type, content, role)
        VALUES (?, ?, ?, ?, ?)
      `).run(uuidv4(), meetingId, 'real-time', JSON.stringify(contentJson), role);
    } catch (e) {
      logger.warn(`Failed to parse insight JSON: ${e.message}`);
    }

    return fullText;
  } catch (error) {
    logger.error(`Insight generation failed: ${error.message}`);
    throw error;
  }
}

module.exports = {
  generateInsights
};
