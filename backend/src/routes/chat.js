const express = require('express');
const router = express.Router();
const gemini = require('../services/geminiService');
const memory = require('../services/memoryService');
const db = require('../db/database');
const logger = require('../utils/logger');

router.get('/stream/:meetingId', async (req, res) => {
  const { meetingId } = req.params;
  const userMessage = req.query.message;

  if (!userMessage) return res.status(400).json({ message: 'Message is required' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const context = await memory.buildContext(meetingId);
    const participants = db.prepare('SELECT name, role_hint, comm_style FROM participants WHERE meeting_id = ?').all(meetingId);
    const meeting = db.prepare('SELECT title, platform FROM meetings WHERE id = ?').get(meetingId);

    const systemInstruction = `
      Você é o MeetIQ v2, um copiloto de IA para reuniões corporativas.
      Sua missão é ajudar o usuário com perguntas contextuais sobre a reunião atual.
      
      PLATAFORMA: ${meeting.platform}
      REUNIÃO: ${meeting.title}
      PARTICIPANTES: ${JSON.stringify(participants)}
      
      CONTEXTO DA REUNIÃO:
      ${context}
      
      INSTRUÇÕES:
      1. Responda de forma concisa, profissional e útil.
      2. Máximo 250 palavras.
      3. Responda sempre em Português do Brasil.
      4. Se não souber algo, admita com base no contexto disponível.
    `;

    const fullText = await gemini.chatStream(
      systemInstruction,
      userMessage,
      (token) => {
        res.write(`data: ${JSON.stringify({ delta: token })}\n\n`);
      }
    );

    res.write(`data: ${JSON.stringify({ done: true, full: fullText })}\n\n`);
    res.end();
  } catch (error) {
    logger.error(`Chat stream failed: ${error.message}`);
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
  }
});

module.exports = router;
