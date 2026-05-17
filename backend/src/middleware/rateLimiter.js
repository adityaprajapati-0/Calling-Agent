const rateLimit = require('express-rate-limit');

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { error: 'rate_limit_exceeded', message: 'Too many requests, please try again later' },
});

const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.body?.phone || req.ip,
  message: { error: 'auth_rate_limit_exceeded', message: 'Too many OTP requests, please wait 10 minutes' },
  skipSuccessfulRequests: false,
});

const cloudAILimiter = (req, res, next) => {
  const plan = req.user?.plan || 'free';
  const limit = plan === 'premium' ? 200 : 20;

  const limiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `cloud_ai:${req.user?.id || req.ip}`,
    message: {
      error: 'cloud_ai_limit_exceeded',
      message: `Cloud AI escalation limit (${limit}/hour) reached. Upgrade to premium for more.`,
    },
  });

  return limiter(req, res, next);
};

const spamReportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { error: 'spam_report_limit_exceeded', message: 'Spam report limit reached for this hour' },
});

module.exports = { generalLimiter, authLimiter, cloudAILimiter, spamReportLimiter };
