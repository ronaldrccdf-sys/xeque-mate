const logger = require('./logger');

class SSEManager {
  constructor() {
    this.connections = new Map(); // meetingId -> Set<res>
  }

  addConnection(meetingId, res) {
    if (!this.connections.has(meetingId)) {
      this.connections.set(meetingId, new Set());
    }
    this.connections.get(meetingId).add(res);
    logger.info(`SSE: New connection for meeting ${meetingId}. Total: ${this.connections.get(meetingId).size}`);

    res.on('close', () => {
      this.removeConnection(meetingId, res);
    });
  }

  removeConnection(meetingId, res) {
    const clients = this.connections.get(meetingId);
    if (clients) {
      clients.delete(res);
      logger.info(`SSE: Connection closed for meeting ${meetingId}. Remaining: ${clients.size}`);
      if (clients.size === 0) {
        this.connections.delete(meetingId);
      }
    }
  }

  broadcast(meetingId, event, data) {
    const clients = this.connections.get(meetingId);
    if (!clients) return;

    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    clients.forEach(res => {
      res.write(payload);
    });
  }

  heartbeat() {
    this.connections.forEach((clients, meetingId) => {
      clients.forEach(res => {
        res.write(': heartbeat\n\n');
      });
    });
  }
}

const sseManager = new SSEManager();

// Send heartbeat every 25s to keep connections alive
setInterval(() => {
  sseManager.heartbeat();
}, 25000);

module.exports = sseManager;
