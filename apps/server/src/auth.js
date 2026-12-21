import argon2 from 'argon2';
import jwt from 'jsonwebtoken';

const TOKEN_LIFETIME = '7d';

export const hashPassword = (password) => argon2.hash(password); // argon2id by default
export const checkPassword = (hash, password) => argon2.verify(hash, password);

export function createToken(user, secret) {
  return jwt.sign({}, secret, { subject: user.id, expiresIn: TOKEN_LIFETIME, algorithm: 'HS256' });
}

// The user a request's token belongs to, or null. The role is read from the database
// each time, so it can't be faked or out of date.
async function findUser(db, secret, header = '') {
  const [scheme, token] = header.split(' ');
  let userId;
  try {
    if (scheme.toLowerCase() !== 'bearer') return null;
    userId = jwt.verify(token, secret, { algorithms: ['HS256'] }).sub;
  } catch {
    return null;
  }
  const { rows } = await db.query('SELECT id, email, name, role FROM users WHERE id = $1', [userId]);
  return rows[0] ?? null;
}

// A Fastify hook that needs a valid token and puts the user on the request.
export function requireUser(db, secret) {
  return async (request, reply) => {
    request.user = await findUser(db, secret, request.headers.authorization);
    if (!request.user) return reply.code(401).send({ error: 'Please log in' });
  };
}

// Like requireUser, but without a valid token the fan is simply not logged in.
export function optionalUser(db, secret) {
  return async (request) => {
    request.user = await findUser(db, secret, request.headers.authorization);
  };
}

// Runs after requireUser.
export async function requireAdmin(request, reply) {
  if (request.user.role !== 'admin') return reply.code(403).send({ error: 'Admins only' });
}
