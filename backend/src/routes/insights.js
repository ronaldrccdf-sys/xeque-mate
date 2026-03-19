const express = require('express');
const router = express.Router();
const insightService = require('../services/insightService');
const logger = require('../utils/logger');

router.get('/stream/:meetingId/:role', async (req, res) => {
  const { meetingId, role } = req.params;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const fullText = await insightService.generateInsights(meetingId, role, (token) => {
      res.write(`data: ${JSON.stringify({ delta: token })}\n\n`);
    });

    res.write(`data: ${JSON.stringify({ done: true, full: fullText })}\n\n`);
    res.end();
  } catch (error) {
    logger.error(`Insight stream failed: ${error.message}`);
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
  }
});

module.exports = router;
