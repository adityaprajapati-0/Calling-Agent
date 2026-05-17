require('dotenv').config();
const http = require('http');
const app = require('./app');
const { testConnection: testDB } = require('./config/database');
const { getClient: getRedis } = require('./config/redis');
const { setupWebSocket } = require('./websocket/callSocket');

const PORT = process.env.PORT || 3000;

const start = async () => {
  try {
    await testDB();
    await getRedis();

    const server = http.createServer(app);
    setupWebSocket(server);

    server.listen(PORT, () => {
      console.log(`🚀 Spamify AI backend running on port ${PORT}`);
      console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`   Health: http://localhost:${PORT}/health`);
    });

    const shutdown = async (signal) => {
      console.log(`\n${signal} received — gracefully shutting down...`);
      server.close(async () => {
        const { pool } = require('./config/database');
        await pool.end();
        const { disconnect } = require('./config/redis');
        await disconnect();
        console.log('✅ Clean shutdown');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('❌ Failed to start server:', err.message);
    process.exit(1);
  }
};

start();
