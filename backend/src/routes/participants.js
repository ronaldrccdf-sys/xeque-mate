const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { v4: uuidv4 } = require('uuid');

router.get('/:meetingId', (req, res) => {
  const participants = db.prepare('SELECT * FROM participants WHERE meeting_id = ?').all(req.params.meetingId);
  res.json(participants);
});

router.post('/', (req, res) => {
  const { meeting_id, name, role_hint } = req.body;
  const id = uuidv4();
  db.prepare('INSERT INTO participants (id, meeting_id, name, role_hint) VALUES (?, ?, ?, ?)')
    .run(id, meeting_id, name, role_hint);
  
  const participant = db.prepare('SELECT * FROM participants WHERE id = ?').get(id);
  res.status(201).json(participant);
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM participants WHERE id = ?').run(req.params.id);
  res.status(204).send();
});

module.exports = router;
