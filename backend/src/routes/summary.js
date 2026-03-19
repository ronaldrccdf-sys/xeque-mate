const express = require('express');
const router = express.Router();
const summaryService = require('../services/summaryService');
const logger = require('../utils/logger');
const db = require('../db/database');

router.post('/:meetingId', express.json(), async (req, res, next) => {
  const { meetingId } = req.params;
  const summaryJson = req.body;

  if (!summaryJson || !summaryJson.summary) {
    return res.status(400).json({ message: 'Summary data is required' });
  }

  try {
    // Save to DB
    db.prepare('UPDATE meetings SET summary = ?, status = ?, ended_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(JSON.stringify(summaryJson), 'completed', meetingId);

    // Save action items
    if (summaryJson.action_items) {
      // Clear existing action items for this meeting to avoid duplicates
      db.prepare('DELETE FROM action_items WHERE meeting_id = ?').run(meetingId);
      
      for (const item of summaryJson.action_items) {
        db.prepare(`
          INSERT INTO action_items (id, meeting_id, who, what, due_when)
          VALUES (?, ?, ?, ?, ?)
        `).run(uuidv4(), meetingId, item.who, item.what, item.due_when);
      }
    }

    res.json(summaryJson);
  } catch (error) {
    logger.error(`Failed to save summary: ${error.message}`);
    next(error);
  }
});

router.get('/:meetingId', (req, res) => {
  const meeting = db.prepare('SELECT summary FROM meetings WHERE id = ?').get(req.params.meetingId);
  if (!meeting || !meeting.summary) return res.status(404).json({ message: 'Summary not found' });
  
  const actionItems = db.prepare('SELECT * FROM action_items WHERE meeting_id = ?').all(req.params.meetingId);
  
  res.json({ ...JSON.parse(meeting.summary), action_items: actionItems });
});

module.exports = router;
