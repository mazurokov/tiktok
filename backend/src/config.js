const REQUIRED = [
  'TIKTOK_CLIENT_KEY',
  'TIKTOK_CLIENT_SECRET',
  'TIKTOK_REDIRECT_URI',
  'TIKTOK_SCOPES',
  'SESSION_SECRET'
];

export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter(name => !env[name]?.trim());
  if (missing.length) {
    throw new Error(
      `Не задано змінні: ${missing.join(', ')}.\n` +
      'Скопіюйте backend/.env.example у backend/.env і заповніть значення.'
    );
  }
  return {
    port: Number(env.PORT) || 3455,
    sessionSecret: env.SESSION_SECRET,
    tiktok: {
      clientKey: env.TIKTOK_CLIENT_KEY,
      clientSecret: env.TIKTOK_CLIENT_SECRET,
      redirectUri: env.TIKTOK_REDIRECT_URI,
      scopes: env.TIKTOK_SCOPES
    }
  };
}
