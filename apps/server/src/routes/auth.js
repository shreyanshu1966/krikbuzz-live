import { loginSchema, signupSchema } from '@krikbuzz/shared';
import { clearLoginFailures, loginWait, recordLoginFailure } from '@krikbuzz/store';
import { checkPassword, createToken, hashPassword } from '../auth.js';

const UNIQUE_VIOLATION = '23505'; // Postgres error code

export async function authRoutes(app, { db, config }) {
  // Checked when an email is unknown, so both kinds of failed login take equally long.
  const dummyHash = await hashPassword('no-such-user');

  app.post('/api/auth/signup', async (request, reply) => {
    // The schema drops unknown fields, so a "role" sent by the client is ignored.
    const { email, password, name } = signupSchema.parse(request.body);
    try {
      const { rows } = await db.query(
        `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
         RETURNING id, email, name, role`,
        [email, name, await hashPassword(password)],
      );
      return reply.code(201).send({ token: createToken(rows[0], config.jwtSecret), user: rows[0] });
    } catch (error) {
      if (error.code === UNIQUE_VIOLATION) {
        return reply.code(409).send({ error: 'This email is already registered' });
      }
      throw error;
    }
  });

  app.post('/api/auth/login', async (request, reply) => {
    const { email, password } = loginSchema.parse(request.body);
    // Checked before the (slow) password check, so a flood of guesses costs us little.
    const wait = await loginWait(db, email);
    if (wait) {
      reply.header('Retry-After', Math.ceil(wait / 1000));
      return reply.code(429).send({ error: 'Too many wrong passwords. Try again in a few minutes.', retryAfterMs: wait });
    }
    const { rows } = await db.query(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1 AND NOT demo',
      [email],
    );
    const passwordOk = await checkPassword(rows[0]?.password_hash ?? dummyHash, password);
    if (!rows[0] || !passwordOk) {
      await recordLoginFailure(db, email);
      return reply.code(401).send({ error: 'Wrong email or password' });
    }
    await clearLoginFailures(db, email);
    const { password_hash, ...user } = rows[0];
    return { token: createToken(user, config.jwtSecret), user };
  });
}
