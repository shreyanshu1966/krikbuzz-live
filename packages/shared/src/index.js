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

// How many balls an admin wants bowled. An empty body means one.
export const simulateSchema = z.object({ balls: z.int().min(1).max(60).default(1) });

// "since" arrives as text in the URL. Missing means "from the start".
// The maximum is the largest value a Postgres integer column can hold.
export const sinceSchema = z.coerce.number().int().min(0).max(2147483647).default(0);

// A guess at the runs in one over. The buckets match BUCKETS in the engine.
export const predictionSchema = z.object({
  innings: z.int().min(1).max(2),
  over: z.int().min(1).max(20),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

// Control characters such as new lines become spaces, so a message is always one line.
export const chatSchema = z.object({
  text: z.string().transform((text) => text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).pipe(z.string().min(1, 'Type a message').max(280)),
});

// "since" for chat ids; 0 means the latest messages.
export const chatSinceSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0);

// A fan's question for "Ask the match": one line, like a chat message.
export const askSchema = z.object({
  question: z.string().transform((text) => text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).pipe(z.string().min(1, 'Type a question').max(200)),
});

// Push services run by the browser makers. The server only ever sends to these, so a fan can't
// make it post to any other address (such as one inside our own network).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export const isPushHost = (host) => PUSH_HOSTS.some((pattern) => pattern.test(host));
const hostOf = (url) => URL.canParse(url) ? new URL(url).hostname : '';

// What the browser's pushManager.subscribe() gives, as JSON.
const base64url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).max(200);
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000).refine((url) => isPushHost(hostOf(url)), 'not a known push service'),
  keys: z.object({ p256dh: base64url, auth: base64url }),
});
export const pushEndpointSchema = z.object({ endpoint: z.string().max(1000) });
