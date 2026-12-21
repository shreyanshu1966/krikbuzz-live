import { z } from 'zod';

// Rules for data that crosses the network. The server uses them to reject bad input.

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(50),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase(),
  password: z.string().max(128),
});
