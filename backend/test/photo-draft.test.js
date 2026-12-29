import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';

const realFetch = globalThis.fetch;
const ok = data => ({ status: 200, body: { data, error: { code: 'ok' } } });
let server, base, cookie, reply, calls = [];

before(async () => {
  globalThis.fetch = async (url, init) => {
    if (url.includes('/oauth/token/')) {
      return Response.json({ access_token: 'act.x', scope: 'user.info.basic,video.upload', expires_in: 1, refresh_expires_in: 1 });
    }
    calls.push({ url, init, body: JSON.parse(init.body) });
    return Response.json(reply.body, { status: reply.status });
  };
  server = createApp({
    sessionSecret: 'test',
    tiktok: { clientKey: 'k', clientSecret: 's', scopes: 'x', redirectUri: 'http://localhost:3455/callback/' }
  }).listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
  const opts = c => ({ redirect: 'manual', headers: c ? { cookie: c } : {} });
  const first = await realFetch(`${base}/login`, opts());
  const state = new URL(first.headers.get('location')).searchParams.get('state');
  const done = await realFetch(`${base}/callback/?code=x&state=${state}`, opts(first.headers.get('set-cookie').split(';')[0]));
  cookie = done.headers.get('set-cookie').split(';')[0];
});
after(() => { globalThis.fetch = realFetch; server.close(); });

const post = (body, headers = { cookie }) => realFetch(`${base}/api/photo-drafts`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body)
});
const photos = ['https://example.com/1.jpg', 'https://example.com/2.jpg'];

test('надсилає фото саме як чернетку', async () => {
  reply = ok({ publish_id: 'p_pub_url~v2.1' });
  const res = await post({ title: 'Т', description: 'О', photos });
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { publishId: 'p_pub_url~v2.1' });
  assert.deepEqual(calls.at(-1).body, {
    post_info: { title: 'Т', description: 'О' },
    source_info: { source: 'PULL_FROM_URL', photo_images: photos, photo_cover_index: 0 },
    post_mode: 'MEDIA_UPLOAD',
    media_type: 'PHOTO'
  });
});

test('стан чернетки', async () => {
  reply = ok({ status: 'SEND_TO_USER_INBOX' });
  const res = await realFetch(`${base}/api/photo-drafts/${encodeURIComponent('p_pub_url~v2.1')}`, { headers: { cookie } });
  assert.equal((await res.json()).status, 'SEND_TO_USER_INBOX');
  assert.deepEqual(calls.at(-1).body, { publish_id: 'p_pub_url~v2.1' });
});

test('неправильні дані та запит без входу не доходять до TikTok', async () => {
  const count = calls.length;
  for (const bad of [{}, { photos: [] }, { photos: ['http://a.com/1.jpg'] }, { photos: Array(36).fill(photos[0]) }, { photos, title: 'x'.repeat(91) }]) {
    assert.equal((await post(bad)).status, 400);
  }
  assert.equal((await post({ photos }, {})).status, 401);
  assert.equal(calls.length, count);
});

test('помилка дозволу не скидає вхід', async t => {
  t.mock.method(console, 'error', () => {});
  reply = { status: 401, body: { error: { code: 'scope_not_authorized' } } };
  const res = await post({ photos });
  assert.equal(res.status, 502);
  assert.match((await res.json()).message, /video\.upload/);
  reply = ok({ publish_id: 'p' });
  assert.equal((await post({ photos })).status, 202);
});
