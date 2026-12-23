import jwt from 'jsonwebtoken';

export default function auth(request, response, next) {
  const authorization = request.get('Authorization');
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    return response.status(401).json({ error: 'A Bearer token is required.' });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return response.status(500).json({ error: 'JWT_SECRET is not configured.' });
  }

  let payload;
  try {
    payload = jwt.verify(match[1], secret);
  } catch {
    return response.status(401).json({ error: 'The Bearer token is invalid or expired.' });
  }

  if (typeof payload !== 'object' || typeof payload.userId !== 'string') {
    return response.status(401).json({ error: 'The Bearer token is invalid.' });
  }

  request.userId = payload.userId;
  return next();
}
