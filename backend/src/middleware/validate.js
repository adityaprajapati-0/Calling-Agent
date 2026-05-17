const { z } = require('zod');
const { parsePhoneNumberWithError } = require('libphonenumber-js');

const validate = (schema) => (req, res, next) => {
  try {
    req.validated = schema.parse(req.body);
    next();
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'Invalid request data',
        details: err.errors.map((e) => ({ field: e.path.join('.'), message: e.message })),
      });
    }
    next(err);
  }
};

const validatePhone = (phone) => {
  try {
    const parsed = parsePhoneNumberWithError(phone);
    return parsed.isValid() ? parsed.number : null;
  } catch {
    return null;
  }
};

const phoneSchema = z
  .string()
  .min(7)
  .max(20)
  .transform((val) => {
    const normalized = validatePhone(val);
    if (!normalized) throw new z.ZodError([{ path: ['phone'], message: 'Invalid phone number', code: 'custom' }]);
    return normalized;
  });

module.exports = { validate, validatePhone, phoneSchema };
