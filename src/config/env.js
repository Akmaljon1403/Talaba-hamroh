import dotenv from 'dotenv';
dotenv.config();

export function parseAdminIds(rawValue = '') {
  const raw = String(rawValue ?? '');
  const entries = raw.split(',').map((value) => value.trim()).filter(Boolean);
  const ids = [];
  const errors = [];
  const seen = new Set();

  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) {
      errors.push(`ADMIN_TELEGRAM_IDS ichida noto‘g‘ri Telegram ID: "${entry}". Faqat musbat butun sonlardan foydalaning.`);
      continue;
    }

    const id = Number(entry);
    if (!Number.isSafeInteger(id) || id <= 0) {
      errors.push(`ADMIN_TELEGRAM_IDS ichidagi ID xavfsiz musbat butun son emas: "${entry}".`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`ADMIN_TELEGRAM_IDS ichida takrorlangan ID mavjud: "${entry}".`);
      continue;
    }

    seen.add(id);
    ids.push(id);
  }

  return { ids, errors };
}

const adminIdConfig = parseAdminIds(process.env.ADMIN_TELEGRAM_IDS || '');
const rawPort = process.env.PORT;
const parsedPort = rawPort === undefined || rawPort === '' ? 3000 : Number(rawPort);

export const config = {
  botToken: process.env.BOT_TOKEN || '',
  databaseUrl: process.env.DATABASE_URL || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parsedPort,
  adminIds: adminIdConfig.ids,
  adminIdErrors: adminIdConfig.errors
};

export function validateEnv() {
  const errors = [];

  if (!config.botToken.trim()) {
    errors.push('BOT_TOKEN muhit o‘zgaruvchisi topilmadi. Render Environment Variables yoki .env faylida ko‘rsating.');
  }
  if (!config.databaseUrl.trim()) {
    errors.push('DATABASE_URL muhit o‘zgaruvchisi topilmadi. Neon PostgreSQL connection string ko‘rsating.');
  }

  errors.push(...config.adminIdErrors);

  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    errors.push('PORT 1 dan 65535 gacha bo‘lgan butun son bo‘lishi kerak.');
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

export function isAdmin(telegramId) {
  const id = Number(telegramId);
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  return config.adminIds.includes(id);
}
