import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import { errorMessages, validateDraft } from './photo-draft.js';
import {
  authorizeUrl, createPhotoDraft, exchangeCode, fetchPostStatus, fetchProfile, needsPkce, randomHex
} from './tiktok.js';

const frontendDir = fileURLToPath(new URL('../../frontend', import.meta.url));

const regenerate = req => new Promise((resolve, reject) =>
  req.session.regenerate(err => (err ? reject(err) : resolve())));

export function createApp(config) {
  const { tiktok } = config;
  const app = express();
  app.disable('x-powered-by');

  app.use(express.static(frontendDir));
  app.use(session({
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: tiktok.redirectUri.startsWith('https:')
    }
  }));

  app.get('/login', (req, res) => {
    const login = {
      state: randomHex(16),
      verifier: needsPkce(tiktok.redirectUri) ? randomHex(32) : undefined
    };
    req.session.login = login;
    res.redirect(authorizeUrl(tiktok, login));
  });

  app.get('/callback/', async (req, res) => {
    const { code, state, error } = req.query;
    const login = req.session.login;
    delete req.session.login; // state і verifier одноразові

    if (!login || state !== login.state) {
      return res.status(400).type('text').send('State не збігається. Почніть вхід заново.');
    }
    if (error) {
      return res.redirect(error === 'access_denied' ? '/?login=denied' : '/?login=error');
    }
    if (typeof code !== 'string' || !code) {
      return res.status(400).type('text').send('TikTok не передав код. Почніть вхід заново.');
    }

    let tokens;
    try {
      tokens = await exchangeCode(tiktok, { code, verifier: login.verifier });
    } catch (err) {
      console.error(err.message);
      return res.redirect('/?login=error');
    }
    await regenerate(req);
    req.session.tokens = tokens;
    res.redirect('/?login=ok');
  });

  const api = handler => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { tokens } = req.session;
    if (!tokens) return res.status(401).json({ error: 'not_logged_in', message: 'Спершу ввійдіть.' });
    try {
      await handler(req, res, tokens);
    } catch (err) {
      console.error(err.message);
      if (err.unauthorized) {
        delete req.session.tokens;
        return res.status(401).json({ error: 'token_expired', message: 'Вхід завершився. Увійдіть ще раз.' });
      }
      res.status(502).json({
        error: err.code ?? 'tiktok_unavailable',
        message: errorMessages[err.code] ?? 'TikTok повернув помилку. Подробиці в терміналі сервера.'
      });
    }
  };

  app.get('/api/me', api(async (req, res, tokens) => {
    res.json({
      ...await fetchProfile(tokens.accessToken),
      canCreateDrafts: (tokens.scope ?? '').split(',').includes('video.upload')
    });
  }));

  app.post('/api/photo-drafts', express.json(), api(async (req, res, tokens) => {
    const { draft, problem } = validateDraft(req.body);
    if (problem) return res.status(400).json({ error: 'invalid_input', message: problem });
    res.status(202).json({ publishId: await createPhotoDraft(tokens.accessToken, draft) });
  }));

  app.get('/api/photo-drafts/:id', api(async (req, res, tokens) => {
    res.json(await fetchPostStatus(tokens.accessToken, req.params.id));
  }));

  return app;
}
