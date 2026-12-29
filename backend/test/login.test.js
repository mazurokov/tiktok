import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createApp } from '../src/app.js';
import { codeChallenge } from '../src/tiktok.js';

const realFetch = globalThis.fetch;
let server, base, tokenRequests, tokenReply, userReply;

before(async () => {
  globalThis.fetch = async (url, init) => {
    if (url.includes('/user/info/')) {
      assert.equal(init.headers.Authorization, 'Bearer act.x');
      return Response.json(userReply.body, { status: userReply.status });
    }
    tokenRequests.push({ type: new Request(url, init).headers.get('content-type'), body: init.body });
    return Response.json(tokenReply);
  };
  server = createApp({
    sessionSecret: 'test',
    tiktok: {
      clientKey: 'key', clientSecret: 'top-secret', scopes: 'user.info.basic',
      redirectUri: 'http://localhost:3455/callback/'
    }
  }).listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => { globalThis.fetch = realFetch; server.close(); });
beforeEach(() => {
  tokenRequests = [];
  tokenReply = {
    access_token: 'act.x', refresh_token: 'rft.x', open_id: 'o', scope: 'user.info.basic',
    expires_in: 86400, refresh_expires_in: 31536000
  };
});

const get = (path, cookie) =>
  realFetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const cookieOf = res => res.headers.get('set-cookie')?.split(';')[0];
async function login() {
  const res = await get('/login');
  return { cookie: cookieOf(res), params: new URL(res.headers.get('location')).searchParams };
}

test('PKCE challenge: hex, 64 символи', () => {
  assert.equal(codeChallenge('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('успішний вхід обмінює код і перестворює сесію', async () => {
  const { cookie, params } = await login();
  const res = await get(`/callback/?code=a%2A0%211&state=${params.get('state')}`, cookie);
  assert.equal(res.headers.get('location'), '/?login=ok');
  assert.notEqual(cookieOf(res), cookie);
  assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);

  const { body, type } = tokenRequests[0];
  assert.equal(type, 'application/x-www-form-urlencoded');
  assert.equal(body.get('code'), 'a*0!1');
  assert.equal(body.get('redirect_uri'), params.get('redirect_uri'));
  assert.equal(codeChallenge(body.get('code_verifier')), params.get('code_challenge'));
});

test('відсутній, чужий або повторний state отримує 400', async () => {
  const { cookie, params } = await login();
  assert.equal((await get('/callback/?code=x')).status, 400);
  assert.equal((await get(`/callback/?code=x&state=${params.get('state')}`)).status, 400);
  assert.equal((await get('/callback/?code=x&state=bad', cookie)).status, 400);
  assert.equal((await get(`/callback/?code=x&state=${params.get('state')}`, cookie)).status, 400);
  assert.equal(tokenRequests.length, 0);
});

test('відмова користувача і помилка обміну не створюють вхід', async t => {
  const log = t.mock.method(console, 'error', () => {});
  let s = await login();
  let res = await get(`/callback/?error=access_denied&state=${s.params.get('state')}`, s.cookie);
  assert.equal(res.headers.get('location'), '/?login=denied');

  tokenReply = { error: 'invalid_grant', error_description: 'expired', log_id: '1' };
  s = await login();
  res = await get(`/callback/?code=x&state=${s.params.get('state')}`, s.cookie);
  assert.equal(res.headers.get('location'), '/?login=error');
  assert.match(log.mock.calls[0].arguments[0], /invalid_grant/);
  assert.doesNotMatch(log.mock.calls[0].arguments[0], /top-secret/);
});

test('/api/me: профіль без токенів, 401 і 502', async t => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await get('/api/me')).status, 401);

  const s = await login();
  const cookie = cookieOf(await get(`/callback/?code=x&state=${s.params.get('state')}`, s.cookie));

  userReply = { status: 200, body: {
    data: { user: { open_id: 'o', display_name: 'Тест', avatar_url: 'https://a/b.jpg' } },
    error: { code: 'ok', message: '' }
  } };
  let res = await get('/api/me', cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    displayName: 'Тест', avatarUrl: 'https://a/b.jpg', canCreateDrafts: false
  });

  userReply = { status: 500, body: { error: { code: 'internal_error' } } };
  assert.equal((await get('/api/me', cookie)).status, 502);

  userReply = { status: 401, body: { error: { code: 'access_token_invalid' } } };
  assert.equal((await get('/api/me', cookie)).status, 401);
});
