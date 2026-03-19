const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Trust proxy for express-rate-limit to work behind Nginx
app.set('trust proxy', 1);

// Security
app.use(helmet({
  contentSecurityPolicy: false, // Disable for Vite dev
}));
app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120, // Limit each IP to 120 requests per windowMs
  message: 'Too many requests from this IP, please try again after a minute',
  validate: {
    xForwardedForHeader: false,
    forwardedHeader: false
  }
});
app.use('/api/', limiter);

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files (storage)
const storagePath = process.env.STORAGE_PATH || path.join(process.cwd(), 'data', 'audio');
app.use('/storage', express.static(storagePath));

// Routes
const meetingsRouter = require('./routes/meetings');
const participantsRouter = require('./routes/participants');
const audioRouter = require('./routes/audio');
const insightsRouter = require('./routes/insights');
const chatRouter = require('./routes/chat');
const summaryRouter = require('./routes/summary');
const eventsRouter = require('./routes/events');

app.use('/api/meetings', meetingsRouter);
app.use('/api/participants', participantsRouter);
app.use('/api/audio', audioRouter);
app.use('/api/insights', insightsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/summary', summaryRouter);
app.use('/api/events', eventsRouter);

// Error handling
app.use(errorHandler);

module.exports = app;
