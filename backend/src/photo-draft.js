const MAX_PHOTOS = 35;
const MAX_TITLE = 90;
const MAX_DESCRIPTION = 4000;

const isHttpsUrl = value =>
  typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:';

export function validateDraft(body) {
  const { title = '', description = '', photos } = body ?? {};
  if (typeof title !== 'string' || title.length > MAX_TITLE) {
    return { problem: `Заголовок: не більше ${MAX_TITLE} символів.` };
  }
  if (typeof description !== 'string' || description.length > MAX_DESCRIPTION) {
    return { problem: `Опис: не більше ${MAX_DESCRIPTION} символів.` };
  }
  if (!Array.isArray(photos) || photos.length < 1 || photos.length > MAX_PHOTOS) {
    return { problem: `Додайте від 1 до ${MAX_PHOTOS} посилань на фото.` };
  }
  if (!photos.every(isHttpsUrl)) {
    return { problem: 'Кожне посилання на фото має починатися з https://.' };
  }
  return { draft: { title, description, photos } };
}

export const errorMessages = {
  scope_not_authorized: 'Немає дозволу video.upload. Увійдіть ще раз і дозвольте його.',
  url_ownership_unverified: 'Сайт із фото не підтверджено в порталі TikTok (URL properties).',
  spam_risk_too_many_pending_share: 'У вас уже 5 неопублікованих чернеток за добу. Опублікуйте або видаліть їх у TikTok.',
  app_version_check_failed: 'Оновіть застосунок TikTok на телефоні.',
  rate_limit_exceeded: 'Забагато запитів. Зачекайте хвилину.',
  invalid_param: 'TikTok не прийняв дані. Перевірте посилання й тексти.'
};
