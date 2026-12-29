# План: підключення TikTok Login Kit (sandbox)

## Мета

Користувач натискає «Увійти через TikTok», сервер отримує токен, а застосунок показує ім'я та аватар. Далі на цій основі підключаються інші API.

## Що вже є

- `frontend/`: статична сторінка, яка запускає авторизацію, перевіряє `state`, робить PKCE на localhost і показує команду для обміну коду.
- Перевірено з імітацією відповіді TikTok. Зі справжнім sandbox ще не перевірено.

## Припущення (змініть, якщо не так)

- Стек: Node.js 22.9+ і Express, без збірки. Якщо проєкт уже має бекенд, реалізуйте ті самі маршрути в ньому.
- Перший scope: `user.info.basic`.
- Локальна адреса: `http://localhost:3455`.

## Довідка API

| Дія | Запит |
|---|---|
| Авторизація | `GET https://www.tiktok.com/v2/auth/authorize/` |
| Обмін коду | `POST https://open.tiktokapis.com/v2/oauth/token/`, `grant_type=authorization_code` |
| Оновлення токена | та сама адреса, `grant_type=refresh_token` |
| Відкликання | `POST https://open.tiktokapis.com/v2/oauth/revoke/` |
| Профіль | `GET https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name` |

Правила, на яких легко помилитися:

- Запити до `/oauth/` мають тип `application/x-www-form-urlencoded`, не JSON і без `;charset=UTF-8` (`fetch` додає його сам, TikTok відповідає `invalid_request`).
- `redirect_uri` в обох запитах має точно збігатися із зареєстрованим.
- Для localhost (розділ Desktop) потрібен PKCE: `code_challenge` = SHA-256 від `code_verifier` у **hex**, не base64url.
- Для хостингу (розділ Web) redirect URI має бути `https`, без параметрів і `#`.
- `code` передається після URL-декодування. Express у `req.query` вже декодує його, вдруге не треба.

## Структура

```
.
├── frontend/
│   ├── index.html        лише розмітка
│   ├── css/style.css
│   └── js/app.js         логіка сторінки
├── backend/
│   ├── src/server.js     запуск
│   ├── src/app.js        маршрути Express, роздача frontend/
│   ├── src/config.js     перевірка змінних середовища
│   ├── src/tiktok.js     запити до TikTok
│   ├── test/             запуск: npm test
│   ├── package.json
│   ├── .env              не комітити
│   └── .env.example
└── .gitignore            .env, node_modules
```

Сервер роздає `frontend/` з тієї самої адреси, тому CORS не потрібен, а cookie сесії працює без додаткових налаштувань.

`backend/.env.example`:

```
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
TIKTOK_REDIRECT_URI=http://localhost:3455/callback/
TIKTOK_SCOPES=user.info.basic
SESSION_SECRET=
PORT=3455
```

## Етапи

### 1. Перевірити sandbox наявною сторінкою

- [x] Створити sandbox, додати Login Kit і scope `user.info.basic`
- [x] Додати свій акаунт у Target users
- [x] Зареєструвати в розділі Desktop `http://localhost:3455/` та `http://localhost:3455/callback/`
- [x] Натиснути Apply changes
- [x] Запустити `python3 -m http.server 3455 -d frontend` і пройти вхід

**Готово, коли:** команда зі сторінки повертає `access_token`, а запит профілю повертає `display_name`. Не переходьте далі, доки це не працює: так помилки налаштувань не сплутаються з помилками коду.

### 2. Каркас сервера

- [x] `package.json`, Express, `express-session`, запуск через `npm start` у папці `backend`
- [x] Перевірка обов'язкових змінних під час старту
- [x] `.gitignore` до першого коміту

**Готово, коли:** сервер віддає сторінку на `http://localhost:3455/`, а без `.env` зупиняється зі зрозумілою помилкою.

### 3. Вхід

- [x] `GET /login`: створити `state` і `code_verifier` через `crypto.randomBytes`, зберегти в сесії, перенаправити на TikTok
- [x] `GET /callback/`: обробити `error`, звірити `state`, обміняти код, видалити `state` і `code_verifier` із сесії
- [x] Перестворити сесію після входу
- [x] Cookie сесії: `httpOnly`, `sameSite=lax`, `secure` на https

**Готово, коли:** вхід проходить без термінала, а запит із чужим `state` отримує 400.

### 4. Профіль

- [x] `GET /api/me`: запит профілю з токеном із сесії
- [x] Показати ім'я та аватар на сторінці
- [x] Стан «не ввійшли» (401) і стан помилки

**Готово, коли:** після входу видно профіль, а токен і secret не потрапляють у браузер.

### 4а. Фото в чернетки

- [x] `POST /api/photo-drafts` і `GET /api/photo-drafts/:id`, форма на сторінці
- [ ] У порталі: Content Posting API, scope `video.upload`, підтвердження сайту з фото (URL properties)
- [ ] Перевірити зі справжнім TikTok

Фото TikTok приймає лише за публічним https-посиланням з підтвердженого сайту, без перенаправлень. JPEG або WebP, до 20 МБ. Не більше 5 неопублікованих чернеток за добу.

### 5. Життя токена

- [ ] Зберігати `access_token`, `refresh_token`, `open_id`, `scope` і час завершення, порахований з `expires_in` та `refresh_expires_in`
- [ ] Оновлювати токен до завершення строку
- [ ] Після кожного оновлення замінювати старий `refresh_token` новим
- [ ] Не запускати два оновлення для одного користувача одночасно
- [ ] `POST /logout`: відкликати токен і знищити сесію

**Готово, коли:** із штучно простроченим токеном `/api/me` усе одно повертає профіль.

### 6. Тести

- [ ] PKCE: hex, 64 символи
- [ ] `state`: відсутній, чужий, повторно використаний
- [ ] Помилка TikTok під час обміну коду
- [ ] Оновлення замінює обидва токени

Запити до TikTok у тестах підмінюються. Запуск: `node --test`.

### 7. Хостинг і production

- [ ] Розгорнути на https, секрети задати в налаштуваннях хостингу
- [ ] Зареєструвати https-адресу в розділі Web
- [ ] Замінити сховище сесій у пам'яті на базу або Redis, токени шифрувати
- [ ] Підготувати Terms of Service і Privacy Policy
- [ ] Подати застосунок на перевірку TikTok, потім замінити ключі sandbox на production

## Правила безпеки

- `client_secret` і токени: лише на сервері, не в коді, логах чи чаті.
- Якщо секрет потрапив у git, перевипустити його, а не лише видалити з файлу.

## Відкриті питання

1. Що потрібно після входу: лише профіль, список відео чи публікація? Від цього залежать scopes. Sandbox не дає публікувати публічні відео через Content Posting API.
2. Чи є вже бекенд і на якому стеку?
3. Де буде хостинг?

## Перший запит для асистента в IDE

> Прочитай PLAN.md, frontend/ та backend/. Етап 1 я вже пройшов. Етапи 1–4 готові. Реалізуй етап 5, не змінюючи правил із розділу «Довідка API». Після кожного етапу запусти перевірку з «Готово, коли» і зупинись.

## Документація

- https://developers.tiktok.com/doc/login-kit-web/
- https://developers.tiktok.com/doc/login-kit-desktop/
- https://developers.tiktok.com/doc/oauth-get-a-user-access-token
- https://developers.tiktok.com/docs/en/add-a-sandbox
