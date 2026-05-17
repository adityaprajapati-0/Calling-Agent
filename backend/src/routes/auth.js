const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { z } = require('zod');
const { query } = require('../config/database');
const { getClient } = require('../config/redis');
const { authLimiter } = require('../middleware/rateLimiter');
const { validate, phoneSchema } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const OTP_TTL_SECONDS = 300;
const OTP_ATTEMPT_LIMIT = 5;
const OTP_LOCKOUT_SECONDS = 900;

const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();

const sendOTP = async (phone, otp) => {
  if (process.env.NODE_ENV === 'development') {
    console.log(`[DEV] OTP for ${phone}: ${otp}`);
    return;
  }
  if (process.env.OTP_PROVIDER === 'msg91') {
    const axios = require('axios');
    await axios.post('https://api.msg91.com/api/v5/otp', {
      template_id: process.env.MSG91_TEMPLATE_ID,
      mobile: phone.replace('+', ''),
      authkey: process.env.MSG91_AUTH_KEY,
      otp,
    });
  }
};

const signTokens = (userId) => {
  const accessToken = jwt.sign({ sub: userId, type: 'access' }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_ACCESS_EXPIRY || '15m',
  });
  const refreshToken = jwt.sign({ sub: userId, type: 'refresh', jti: uuidv4() }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRY || '7d',
  });
  return { accessToken, refreshToken };
};

// POST /api/v1/auth/request-otp
router.post(
  '/request-otp',
  authLimiter,
  validate(z.object({ phone: phoneSchema })),
  async (req, res) => {
    try {
      const { phone } = req.validated;
      const redis = await getClient();

      const lockoutKey = `otp:lockout:${phone}`;
      const isLocked = await redis.get(lockoutKey);
      if (isLocked) {
        return res.status(429).json({ error: 'otp_lockout', message: 'Too many OTP attempts. Wait 15 minutes.' });
      }

      const otp = generateOTP();
      const otpKey = `otp:${phone}`;
      await redis.set(otpKey, otp, { EX: OTP_TTL_SECONDS });

      await sendOTP(phone, otp);

      res.json({ message: 'OTP sent', expires_in: OTP_TTL_SECONDS });
    } catch (err) {
      console.error('Request OTP error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// POST /api/v1/auth/verify-otp
router.post(
  '/verify-otp',
  validate(z.object({ phone: phoneSchema, otp: z.string().length(6) })),
  async (req, res) => {
    try {
      const { phone, otp } = req.validated;
      const redis = await getClient();

      const attemptsKey = `otp:attempts:${phone}`;
      const lockoutKey = `otp:lockout:${phone}`;

      const isLocked = await redis.get(lockoutKey);
      if (isLocked) {
        return res.status(429).json({ error: 'otp_lockout', message: 'Too many OTP attempts. Wait 15 minutes.' });
      }

      const storedOtp = await redis.get(`otp:${phone}`);
      if (!storedOtp || storedOtp !== otp) {
        const attempts = await redis.incr(attemptsKey);
        await redis.expire(attemptsKey, OTP_LOCKOUT_SECONDS);

        if (attempts >= OTP_ATTEMPT_LIMIT) {
          await redis.set(lockoutKey, '1', { EX: OTP_LOCKOUT_SECONDS });
          await redis.del(`otp:${phone}`);
          return res.status(429).json({ error: 'otp_lockout', message: 'Account locked for 15 minutes' });
        }

        return res.status(400).json({ error: 'invalid_otp', message: 'Invalid or expired OTP', attempts_remaining: OTP_ATTEMPT_LIMIT - attempts });
      }

      await redis.del(`otp:${phone}`);
      await redis.del(attemptsKey);

      let userResult = await query('SELECT id FROM users WHERE phone = $1', [phone]);
      let userId;
      let isNewUser = false;

      if (userResult.rows.length === 0) {
        const newUser = await query(
          'INSERT INTO users (phone) VALUES ($1) RETURNING id',
          [phone]
        );
        userId = newUser.rows[0].id;
        isNewUser = true;
      } else {
        userId = userResult.rows[0].id;
      }

      const { accessToken, refreshToken } = signTokens(userId);
      const sessionKey = `user:session:${userId}`;
      await redis.set(sessionKey, JSON.stringify({ refreshToken }), { EX: 7 * 24 * 3600 });

      res.json({ access_token: accessToken, refresh_token: refreshToken, is_new_user: isNewUser });
    } catch (err) {
      console.error('Verify OTP error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// POST /api/v1/auth/refresh
router.post('/refresh', validate(z.object({ refresh_token: z.string() })), async (req, res) => {
  try {
    const { refresh_token } = req.validated;

    let decoded;
    try {
      decoded = jwt.verify(refresh_token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'invalid_refresh_token' });
    }

    if (decoded.type !== 'refresh') {
      return res.status(401).json({ error: 'invalid_token_type' });
    }

    const redis = await getClient();
    const sessionKey = `user:session:${decoded.sub}`;
    const session = await redis.get(sessionKey);
    if (!session) {
      return res.status(401).json({ error: 'session_expired' });
    }

    const { accessToken, refreshToken } = signTokens(decoded.sub);
    await redis.set(sessionKey, JSON.stringify({ refreshToken }), { EX: 7 * 24 * 3600 });

    res.json({ access_token: accessToken, refresh_token: refreshToken });
  } catch (err) {
    console.error('Refresh error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

// DELETE /api/v1/auth/logout
router.delete('/logout', authenticate, async (req, res) => {
  try {
    const redis = await getClient();
    await redis.del(`user:session:${req.user.id}`);
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
