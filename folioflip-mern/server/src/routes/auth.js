import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const router = express.Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordWorkFactor = 12;
const tokenLifetime = '7d';

function getJwtSecret(response) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    response.status(500).json({ error: 'JWT_SECRET is not configured.' });
    return null;
  }

  return secret;
}

function createAuthResponse(response, status, user, secret) {
  const id = user._id.toString();
  const token = jwt.sign({ userId: id }, secret, { expiresIn: tokenLifetime });

  return response.status(status).json({
    token,
    user: {
      id,
      email: user.email,
      displayName: user.displayName,
    },
  });
}

router.post('/register', async (request, response, next) => {
  const { email, password, displayName } = request.body ?? {};
  if (
    typeof email !== 'string'
    || !emailPattern.test(email.trim())
    || typeof password !== 'string'
    || password.length === 0
    || typeof displayName !== 'string'
    || displayName.trim().length === 0
  ) {
    return response.status(400).json({ error: 'A valid email, password, and displayName are required.' });
  }

  const secret = getJwtSecret(response);
  if (!secret) {
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(password, passwordWorkFactor);
    const user = await User.create({
      email: email.trim().toLowerCase(),
      passwordHash,
      displayName: displayName.trim(),
    });

    return createAuthResponse(response, 201, user, secret);
  } catch (error) {
    if (error.code === 11000) {
      return response.status(409).json({ error: 'An account with that email already exists.' });
    }

    return next(error);
  }
});

router.post('/login', async (request, response, next) => {
  const { email, password } = request.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !password) {
    return response.status(400).json({ error: 'A valid email and password are required.' });
  }

  const secret = getJwtSecret(response);
  if (!secret) {
    return;
  }

  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return response.status(401).json({ error: 'Email or password is incorrect.' });
    }

    return createAuthResponse(response, 200, user, secret);
  } catch (error) {
    return next(error);
  }
});

export default router;
