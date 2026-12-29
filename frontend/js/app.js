const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return sessionStorage.getItem('tt_' + k) || ''; } catch { return ''; } },
  set(k, v) { try { sessionStorage.setItem('tt_' + k, v); return true; } catch { return false; } },
  del(k) { try { sessionStorage.removeItem('tt_' + k); } catch {} }
};
const redirectUri = location.origin + location.pathname;
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const usable = location.protocol === 'https:' || (isLocal && location.port);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));

if (usable) {
  $('uri').textContent = redirectUri;
  $('mode').textContent = isLocal
    ? 'Режим Desktop (localhost, з PKCE): реєструйте адресу в розділі Desktop.'
    : 'Режим Web (https): реєструйте адресу в розділі Web.';
} else {
  $('uri').textContent = 'Недоступно для ' + location.protocol + '//' + location.host;
  $('mode').textContent = 'Відкрийте сторінку через https або http://localhost:3455/, а не подвійним кліком по файлу.';
  $('mode').className = 'bad';
  $('go').disabled = true;
}
$('key').value = store.get('key');
$('scope').value = store.get('scope') || 'user.info.basic';

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const key = $('key').value.trim();
  const scope = $('scope').value.replace(/\s/g, '');
  const state = random(16);
  const params = new URLSearchParams({
    client_key: key, response_type: 'code', scope, redirect_uri: redirectUri, state
  });
  store.set('key', key);
  store.set('scope', scope);
  store.del('verifier');
  if (!store.set('state', state)) {
    alert('Браузер блокує sessionStorage. Дозвольте його для цієї сторінки.');
    return;
  }
  if (isLocal) {
    const verifier = random(32);
    store.set('verifier', verifier);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    // TikTok очікує hex, а не стандартний для PKCE base64url
    params.set('code_challenge', hex(new Uint8Array(hash)));
    params.set('code_challenge_method', 'S256');
  }
  location.assign('https://www.tiktok.com/v2/auth/authorize/?' + params);
});

function showCommands(code) {
  const fields = {
    client_key: store.get('key'), code,
    grant_type: 'authorization_code', redirect_uri: redirectUri
  };
  const verifier = store.get('verifier');
  if (verifier) fields.code_verifier = verifier;
  // Значення потрапляють у команду терміналу, тому лапки й керівні символи заборонені
  if (Object.values(fields).some(v => !/^[\x21-\x26\x28-\x7e]+$/.test(v))) {
    $('status').textContent = 'У параметрах є неочікувані символи, команду не створено.';
    $('status').className = 'bad';
    return;
  }
  const tokenUrl = 'https://open.tiktokapis.com/v2/oauth/token/';
  const userUrl = 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name';
  const entries = Object.entries(fields);
  const commands = {
    bash: [
      "printf 'Client secret: '; read -rs TT_SECRET; echo; \\\ncurl -sS -X POST '" + tokenUrl + "' \\\n" +
        entries.map(([k, v]) => "  --data-urlencode '" + k + '=' + v + "' \\\n").join('') +
        '  --data-urlencode "client_secret=$TT_SECRET"',
      "curl -sS '" + userUrl + "' \\\n  -H 'Authorization: Bearer ACCESS_TOKEN'"
    ],
    ps: [
      "$ttSecret = Read-Host 'Client secret'; Invoke-RestMethod -Method Post -Uri '" + tokenUrl + "' -Body @{ " +
        entries.map(([k, v]) => k + " = '" + v + "'").join('; ') + '; client_secret = $ttSecret } | ConvertTo-Json',
      "Invoke-RestMethod -Uri '" + userUrl + "' -Headers @{ Authorization = 'Bearer ACCESS_TOKEN' } | ConvertTo-Json -Depth 5"
    ]
  };
  const show = shell => {
    [$('tokenCmd').textContent, $('userCmd').textContent] = commands[shell];
    for (const s of ['bash', 'ps']) $(s).setAttribute('aria-pressed', s === shell);
  };
  $('bash').onclick = () => show('bash');
  $('ps').onclick = () => show('ps');
  show(/Win/.test(navigator.userAgent) ? 'ps' : 'bash');
  $('next').hidden = false;
}

const q = new URLSearchParams(location.search);
const loginMessages = {
  ok: ['ok', 'Вхід виконано, токен збережено на сервері.'],
  denied: ['bad', 'Ви не дозволили доступ у TikTok.'],
  error: ['bad', 'Не вдалося ввійти. Подробиці в терміналі сервера.']
};
if (Object.hasOwn(loginMessages, q.get('login') ?? '')) {
  const [className, text] = loginMessages[q.get('login')];
  $('loginStatus').className = className;
  $('loginStatus').textContent = text;
  $('loginStatus').hidden = false;
  history.replaceState(null, '', redirectUri);
}
if (q.has('code') || q.has('error')) {
  $('result').hidden = false;
  $('details').textContent = [...q].map(([k, v]) => k + ': ' + v).join('\n');
  const stateOk = store.get('state') && q.get('state') === store.get('state');
  const status = $('status');
  status.className = 'bad';
  if (q.has('error')) {
    status.textContent = 'TikTok повернув помилку.';
  } else if (!stateOk) {
    status.textContent = 'State не збігається. Почніть вхід заново в цій самій вкладці.';
  } else {
    status.className = 'ok';
    status.textContent = 'Код отримано, state збігається.';
    showCommands(q.get('code'));
  }
  store.del('state');
  history.replaceState(null, '', redirectUri); // прибрати код з адресного рядка
}

document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
  const label = b.textContent;
  try {
    await navigator.clipboard.writeText($(b.dataset.copy).textContent);
    b.textContent = 'Скопійовано';
  } catch {
    b.textContent = 'Не вдалося, виділіть вручну';
  }
  setTimeout(() => { b.textContent = label; }, 1500);
}));

async function loadProfile() {
  const res = await fetch('/api/me').catch(() => null);
  // 401: не ввійшли; 404: сторінку відкрито без бекенду. Лишається кнопка входу
  if (res?.status === 401 || res?.status === 404) return;
  const profile = res?.ok ? await res.json().catch(() => null) : null;
  if (!profile) {
    $('loginStatus').className = 'bad';
    $('loginStatus').textContent = 'Не вдалося завантажити профіль. Оновіть сторінку або ввійдіть ще раз.';
    $('loginStatus').hidden = false;
    return;
  }
  $('displayName').textContent = profile.displayName;
  $('avatar').hidden = !profile.avatarUrl;
  if (profile.avatarUrl) $('avatar').src = profile.avatarUrl;
  $('profile').hidden = false;
  $('loginLink').textContent = 'Увійти ще раз';
  $('draft').hidden = false;
  $('draftForm').hidden = !profile.canCreateDrafts;
  $('noDraftScope').hidden = profile.canCreateDrafts;
}
loadProfile();

function showDraftStatus(text, className = '') {
  $('draftStatus').textContent = text;
  $('draftStatus').className = className;
  $('draftStatus').hidden = false;
}

async function api(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Сервер не відповів як слід. Спробуйте ще раз.');
  return data;
}

async function waitForDraft(publishId) {
  for (let i = 0; i < 40; i++) {
    const { status, failReason } = await api('/api/photo-drafts/' + encodeURIComponent(publishId));
    if (status === 'SEND_TO_USER_INBOX' || status === 'PUBLISH_COMPLETE') {
      return showDraftStatus('Готово. Відкрийте сповіщення в застосунку TikTok, щоб завершити публікацію.', 'ok');
    }
    if (status === 'FAILED') throw new Error('TikTok не обробив фото: ' + failReason);
    await new Promise(r => setTimeout(r, 3000));
  }
  showDraftStatus('TikTok ще обробляє фото. Перевірте сповіщення в застосунку пізніше.');
}

$('draftForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('draftSend').disabled = true;
  showDraftStatus('Надсилаємо…');
  try {
    const { publishId } = await api('/api/photo-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: $('draftTitle').value.trim(),
        description: $('draftText').value.trim(),
        photos: $('draftPhotos').value.split('\n').map(s => s.trim()).filter(Boolean)
      })
    });
    showDraftStatus('TikTok завантажує фото…');
    await waitForDraft(publishId);
  } catch (err) {
    showDraftStatus(err.message, 'bad');
  }
  $('draftSend').disabled = false;
});
