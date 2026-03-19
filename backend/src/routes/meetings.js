const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { v4: uuidv4 } = require('uuid');
const logger = require('../utils/logger');

// CRUD
router.get('/', (req, res) => {
  const meetings = db.prepare('SELECT * FROM meetings ORDER BY created_at DESC').all();
  res.json(meetings);
});

router.post('/', (req, res) => {
  const { title, platform, role } = req.body;
  const id = uuidv4();
  db.prepare('INSERT INTO meetings (id, title, platform, role) VALUES (?, ?, ?, ?)')
    .run(id, title, platform, role);
  
  const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(id);
  res.status(201).json(meeting);
});

router.get('/:id', (req, res) => {
  const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(req.params.id);
  if (!meeting) return res.status(404).json({ message: 'Meeting not found' });
  
  const participants = db.prepare('SELECT * FROM participants WHERE meeting_id = ?').all(req.params.id);
  const utterances = db.prepare('SELECT * FROM utterances WHERE meeting_id = ? ORDER BY timestamp_ms ASC').all(req.params.id);
  
  res.json({ ...meeting, participants, utterances });
});

router.put('/:id/start', (req, res) => {
  db.prepare('UPDATE meetings SET status = ?, started_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run('active', req.params.id);
  res.json({ status: 'active' });
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM meetings WHERE id = ?').run(req.params.id);
  res.status(204).send();
});

module.exports = router;
