const jwt = require('jsonwebtoken');
const { query } = require('../config/database');

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'missing_token', message: 'Authorization header required' });
    }

    const token = authHeader.split(' ')[1];
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'token_expired', message: 'Access token has expired' });
      }
      return res.status(401).json({ error: 'invalid_token', message: 'Invalid access token' });
    }

    const result = await query('SELECT id, phone, plan, sensitivity, cloud_ai_on, local_only FROM users WHERE id = $1', [decoded.sub]);
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'user_not_found', message: 'User no longer exists' });
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
};

const requirePremium = (req, res, next) => {
  if (req.user.plan !== 'premium') {
    return res.status(403).json({ error: 'premium_required', message: 'This feature requires a premium plan' });
  }
  next();
};

module.exports = { authenticate, requirePremium };
