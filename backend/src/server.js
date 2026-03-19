const app = require('./app');
const logger = require('./utils/logger');
const db = require('./db/database');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3001;

// Ensure storage directory exists
const storagePath = process.env.STORAGE_PATH || path.join(process.cwd(), 'data', 'audio');
if (!fs.existsSync(storagePath)) {
  fs.mkdirSync(storagePath, { recursive: true });
}

const server = app.listen(PORT, '0.0.0.0', () => {
  logger.info(`MeetIQ v2 Backend running on http://localhost:${PORT}`);
});

// Graceful shutdown
const shutdown = () => {
  logger.info('Shutting down server...');
  server.close(() => {
    logger.info('Server closed.');
    db.close();
    logger.info('Database closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
