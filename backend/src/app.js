import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';

const frontendDir = fileURLToPath(new URL('../../frontend', import.meta.url));

export function createApp(config) {
  const app = express();
  app.disable('x-powered-by');

  app.use(express.static(frontendDir));
  app.use(session({
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax' }
  }));

  return app;
}
