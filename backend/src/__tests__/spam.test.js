const request = require('supertest');
const app = require('../app');

const mockAuthHeader = (userId = 'test-user-id') => {
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ sub: userId, type: 'access' }, process.env.JWT_SECRET || 'test_secret');
  return `Bearer ${token}`;
};

jest.mock('../config/database', () => ({
  query: jest.fn(),
  pool: { end: jest.fn() },
}));

jest.mock('../config/redis', () => ({
  getClient: jest.fn().mockResolvedValue({
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    ping: jest.fn().mockResolvedValue('PONG'),
  }),
  getSubscriber: jest.fn(),
  disconnect: jest.fn(),
}));

jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    req.user = { id: 'test-user-id', plan: 'free', sensitivity: 'medium' };
    next();
  },
  requirePremium: (req, res, next) => next(),
}));

const { query } = require('../config/database');

describe('GET /api/v1/spam/check', () => {
  it('returns not spam for unknown number', async () => {
    query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/v1/spam/check?number=%2B15551234567')
      .set('Authorization', mockAuthHeader());

    expect(res.status).toBe(200);
    expect(res.body.is_spam).toBe(false);
  });

  it('returns 400 if number param missing', async () => {
    const res = await request(app)
      .get('/api/v1/spam/check')
      .set('Authorization', mockAuthHeader());
    expect(res.status).toBe(400);
  });
});

describe('POST /api/v1/spam/report', () => {
  it('creates a spam report', async () => {
    query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'abc', phone_number: '+15551234567', spam_score: 0.5, report_count: 1, categories: ['scam'], auto_blocked: false }] });

    const res = await request(app)
      .post('/api/v1/spam/report')
      .set('Authorization', mockAuthHeader())
      .send({ phone_number: '+15551234567', category: 'scam', notes: 'Fake KYC call' });

    expect(res.status).toBe(201);
  });
});
