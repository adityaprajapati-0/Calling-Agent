require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const { generalLimiter } = require('./middleware/rateLimiter');
const { authenticate } = require('./middleware/auth');

const authRoutes = require('./routes/auth');
const callsRoutes = require('./routes/calls');
const spamRoutes = require('./routes/spam');
const aiRoutes = require('./routes/ai');
const usersRoutes = require('./routes/users');
const devicesRoutes = require('./routes/devices');
const subscriptionsRoutes = require('./routes/subscriptions');

const app = express();

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
    },
  },
}));

app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type'],
  credentials: true,
}));

app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: true, limit: '64kb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), version: '1.0.0' });
});

app.get('/api/v1', (req, res) => {
  res.json({ name: 'Spamify AI API', version: '1.0.0', docs: '/api/v1/docs' });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/calls', authenticate, generalLimiter, callsRoutes);
app.use('/api/v1/spam', authenticate, generalLimiter, spamRoutes);
app.use('/api/v1/ai', authenticate, generalLimiter, aiRoutes);
app.use('/api/v1/users', authenticate, generalLimiter, usersRoutes);
app.use('/api/v1/devices', authenticate, generalLimiter, devicesRoutes);
app.use('/api/v1/subscriptions', authenticate, generalLimiter, subscriptionsRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'not_found', message: `Route ${req.method} ${req.path} not found` });
});

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'internal_error', message: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message });
});

module.exports = app;
