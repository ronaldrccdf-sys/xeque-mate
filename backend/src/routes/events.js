const express = require('express');
const router = express.Router();
const sseManager = require('../utils/sseManager');
const logger = require('../utils/logger');

router.get('/:meetingId', (req, res) => {
  const { meetingId } = req.params;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');

  sseManager.addConnection(meetingId, res);

  // Initial event
  res.write(`data: ${JSON.stringify({ type: 'connected', meetingId })}\n\n`);

  req.on('close', () => {
    logger.info(`SSE: Connection closed by client for meeting ${meetingId}`);
  });
});

module.exports = router;
