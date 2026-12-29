import { createHash, randomBytes } from 'node:crypto';

const AUTH_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const USER_URL = 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name';
const PHOTO_URL = 'https://open.tiktokapis.com/v2/post/publish/content/init/';
const STATUS_URL = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/';

export const randomHex = bytes => randomBytes(bytes).toString('hex');

// TikTok очікує hex, а не стандартний для PKCE base64url
export const codeChallenge = verifier =>
  createHash('sha256').update(verifier).digest('hex');

// PKCE потрібен для localhost (розділ Desktop у порталі), але не для Web
export const needsPkce = redirectUri =>
  ['localhost', '127.0.0.1'].includes(new URL(redirectUri).hostname);

export function authorizeUrl({ clientKey, scopes, redirectUri }, { state, verifier }) {
  const params = new URLSearchParams({
    client_key: clientKey,
    response_type: 'code',
    scope: scopes,
    redirect_uri: redirectUri,
    state
  });
  if (verifier) {
    params.set('code_challenge', codeChallenge(verifier));
    params.set('code_challenge_method', 'S256');
  }
  return `${AUTH_URL}?${params}`;
}

export async function exchangeCode({ clientKey, clientSecret, redirectUri }, { code, verifier }) {
  const body = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri
  });
  if (verifier) body.set('code_verifier', verifier);

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    // Тип задано явно: fetch додає ";charset=UTF-8", а TikTok тоді відповідає invalid_request
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10_000)
  });
  const data = await res.json().catch(() => ({}));
  // TikTok може повернути помилку і зі статусом 200
  if (!res.ok || data.error || !data.access_token) {
    throw new Error(
      `TikTok не видав токен: ${data.error ?? `HTTP ${res.status}`} ` +
      `${data.error_description ?? ''} (log_id: ${data.log_id ?? 'немає'})`
    );
  }
  const now = Date.now();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    openId: data.open_id,
    scope: data.scope,
    expiresAt: now + data.expires_in * 1000,
    refreshExpiresAt: now + data.refresh_expires_in * 1000
  };
}

async function callApi(url, accessToken, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body && { 'Content-Type': 'application/json; charset=UTF-8' })
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000)
  });
  const { data, error } = await res.json().catch(() => ({}));
  // В успішній відповіді теж є error, але з кодом "ok"
  if (!res.ok || (error && error.code !== 'ok') || !data) {
    const err = new Error(
      `Помилка TikTok API: ${error?.code ?? `HTTP ${res.status}`} ` +
      `${error?.message ?? ''} (log_id: ${error?.log_id ?? 'немає'})`
    );
    err.code = error?.code;
    // scope_not_authorized теж має статус 401, але сам токен при цьому дійсний
    err.unauthorized = err.code === 'access_token_invalid' ||
      (res.status === 401 && err.code !== 'scope_not_authorized');
    throw err;
  }
  return data;
}

export async function fetchProfile(accessToken) {
  const { user } = await callApi(USER_URL, accessToken);
  return { displayName: user?.display_name, avatarUrl: user?.avatar_url };
}

// Фото TikTok приймає лише за посиланням (PULL_FROM_URL), не файлом
export async function createPhotoDraft(accessToken, { title, description, photos }) {
  const data = await callApi(PHOTO_URL, accessToken, {
    post_info: { title, description },
    source_info: { source: 'PULL_FROM_URL', photo_images: photos, photo_cover_index: 0 },
    post_mode: 'MEDIA_UPLOAD',
    media_type: 'PHOTO'
  });
  return data.publish_id;
}

export async function fetchPostStatus(accessToken, publishId) {
  const data = await callApi(STATUS_URL, accessToken, { publish_id: publishId });
  return { status: data.status, failReason: data.fail_reason };
}
