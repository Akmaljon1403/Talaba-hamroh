import { InlineKeyboard } from 'grammy';
import { query } from '../../db/pool.js';
import {
  enqueueSupportMessage,
  closeSupportConversationAndQueueNotification
} from '../../db/queries/supportOutbox.js';
import { getMainKeyboard, getCancelKeyboard } from '../keyboards/main.js';
import { canAdmin } from '../utils/adminPermissions.js';
import { listActiveAdminIds } from '../../db/queries/admins.js';
import {
  setWorkflowState,
  getWorkflowState,
  deleteWorkflowState
} from '../../db/queries/workflowStates.js';

const SUPPORT_MAX_LENGTH = 2500;
const ADMIN_REPLY_MAX_LENGTH = 3500;

export function escapeSupportHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeSupportHtmlLimited(value, maxOutputLength = 450) {
  const raw = String(value ?? '');
  let output = '';
  for (const character of raw) {
    const escaped = escapeSupportHtml(character);
    if (output.length + escaped.length > maxOutputLength) return output + '…';
    output += escaped;
  }
  return output;
}

export function sanitizeSupportMessage(rawValue, maxLength = SUPPORT_MAX_LENGTH) {
  if (typeof rawValue !== 'string') {
    throw new Error('Faqat matnli xabar yuboring.');
  }
  const value = rawValue.trim();
  if (!value) throw new Error('Xabar bo‘sh bo‘lmasligi kerak.');
  if (value.length > maxLength) {
    throw new Error(`Xabar ${maxLength} ta belgidan oshmasligi kerak.`);
  }
  return value;
}

function getUserName(user) {
  return [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || 'Talaba';
}

async function findOpenConversation(userId) {
  const result = await query(
    "SELECT * FROM support_conversations WHERE user_id = $1 AND status = 'open' ORDER BY id DESC LIMIT 1",
    [userId]
  );
  return result.rows[0] || null;
}

async function getConversation(conversationId) {
  const result = await query('SELECT * FROM support_conversations WHERE id = $1 LIMIT 1', [conversationId]);
  return result.rows[0] || null;
}

async function getOrCreateConversation(ctx) {
  const userId = ctx.from.id;
  const existing = await findOpenConversation(userId);
  if (existing) return { conversation: existing, created: false };

  const firstName = ctx.from.first_name || '';
  const lastName = ctx.from.last_name || null;
  const username = ctx.from.username || null;
  try {
    const inserted = await query(
      `INSERT INTO support_conversations (user_id, first_name, last_name, username)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [userId, firstName, lastName, username]
    );
    return { conversation: inserted.rows[0], created: true };
  } catch (error) {
    // A second rapid message may race with the unique open-conversation index.
    if (error.code === '23505') {
      const conversation = await findOpenConversation(userId);
      if (conversation) return { conversation, created: false };
    }
    throw error;
  }
}

function supportKeyboard(conversationId) {
  return {
    inline_keyboard: [
      [
        { text: '↩️ Javob yozish', callback_data: `support_reply:${conversationId}` },
        { text: '✅ Suhbatni yopish', callback_data: `support_close:${conversationId}` }
      ],
      [{ text: '📂 Suhbatni ochish', callback_data: `support_view:${conversationId}` }]
    ]
  };
}

async function getStudentDetails(conversation) {
  const result = await query(
    `SELECT u.course, u.group_name, f.name AS faculty_name
       FROM users u
       LEFT JOIN faculties f ON f.id = u.faculty_id
      WHERE u.id = $1 LIMIT 1`,
    [conversation.user_id]
  );
  return result.rows[0] || {};
}

function buildStudentProfile(conversation, details = {}) {
  const name = getUserName(conversation);
  const username = conversation.username ? '@' + conversation.username : 'username ko‘rsatilmagan';
  const lines = [
    '👤 <b>Talaba ma’lumotlari</b>',
    `Ism: ${escapeSupportHtmlLimited(name, 100)}`,
    `Username: ${escapeSupportHtmlLimited(username, 80)}`,
    `Telegram ID: <code>${conversation.user_id}</code>`
  ];
  if (details.faculty_name) lines.push(`Fakultet: ${escapeSupportHtmlLimited(details.faculty_name, 120)}`);
  if (details.course) lines.push(`Kurs: ${escapeSupportHtmlLimited(details.course, 20)}`);
  if (details.group_name) lines.push(`Guruh: ${escapeSupportHtmlLimited(details.group_name, 60)}`);
  return lines.join('\n');
}

function buildStudentProfileText(conversation, details = {}) {
  const name = getUserName(conversation);
  const username = conversation.username ? '@' + conversation.username : 'username ko‘rsatilmagan';
  const lines = [
    '👤 Talaba ma’lumotlari',
    `Ism: ${name}`,
    `Username: ${username}`,
    `Telegram ID: ${conversation.user_id}`
  ];
  if (details.faculty_name) lines.push(`Fakultet: ${details.faculty_name}`);
  if (details.course) lines.push(`Kurs: ${details.course}`);
  if (details.group_name) lines.push(`Guruh: ${details.group_name}`);
  return lines.join('\n');
}

async function buildAdminDeliveries(conversation, messageText, isNew = false, adminIds = null) {
  const allAdminIds = adminIds || await listActiveAdminIds();
  if (!allAdminIds.length) return [];

  const details = await getStudentDetails(conversation);
  const profile = buildStudentProfileText(conversation, details);
  const title = isNew
    ? `🆘 Yangi yordam so‘rovi #${conversation.id}`
    : `💬 Yordam suhbatida yangi xabar #${conversation.id}`;
  const body = `${title}\n\n${profile}\n\nTalaba xabari:\n${messageText}`;
  const assignedAdminId = conversation.assigned_admin_id
    ? Number(conversation.assigned_admin_id)
    : null;
  const primaryIds = assignedAdminId ? [assignedAdminId] : allAdminIds;
  const fallbackIds = assignedAdminId
    ? allAdminIds.filter((adminId) => Number(adminId) !== assignedAdminId)
    : [];

  return primaryIds.map((recipientId) => ({
    recipientId,
    messageText: body,
    replyMarkup: supportKeyboard(conversation.id),
    fallbackRecipientIds: fallbackIds
  }));
}

export async function handleSupportPrompt(ctx) {
  const userId = ctx.from?.id;
  if (!userId) return;

  if (ctx.isAdmin) {
    await ctx.reply('Bu tugma talabalar uchun. Yangi murojaatlarni ⚙️ Admin boshqaruvi → 🆘 Yordam so‘rovlari bo‘limidan ko‘rishingiz mumkin.');
    return;
  }

  const activeAdminIds = await listActiveAdminIds();
  if (!activeAdminIds.length) {
    await ctx.reply('Hozirda administratorlar sozlanmagan. Iltimos, keyinroq qayta urinib ko‘ring.');
    return;
  }

  try {
    const existing = await findOpenConversation(userId);
    await deleteWorkflowState(userId);
    await setWorkflowState(userId, { scope: 'support', mode: 'user' });
    const text = existing
      ? `🆘 <b>Administrator bilan suhbatingiz ochiq (#${existing.id}).</b>\n\nXabaringizni yozing — bot uni administratorga yetkazadi. Suhbatni davom ettirish yoki undan chiqish uchun shu yerdan foydalanishingiz mumkin.\n\n🔒 Administrator siz haqingizdagi ma’lumotlarni (ism, username va Telegram ID) ko‘radi. Uning shaxsiy akkaunti va Telegram IDsi sizga ko‘rsatilmaydi.\n\nBekor qilish: /cancel`
      : '🆘 <b>Administratordan yordam so‘rash</b>\n\nSavolingiz yoki muammoingizni bitta xabar qilib yozing. Bot uni administratorlarga yetkazadi. Suhbat davomida javoblarni shu bot orqali olasiz.\n\n🔒 Administrator siz haqingizdagi ma’lumotlarni (ism, username va Telegram ID) ko‘radi. Administratorning shaxsiy akkaunti va Telegram IDsi sizga ko‘rsatilmaydi.\n\nXabarni yuboring. Bekor qilish: /cancel';
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: getCancelKeyboard() });
  } catch (error) {
    console.error('[SUPPORT] Prompt failed:', error.message);
    await ctx.reply('Yordam bo‘limini ochishda xatolik yuz berdi. Iltimos, qayta urinib ko‘ring.');
  }
}

export async function handleAdminSupportInbox(ctx) {
  if (!canAdmin(ctx, 'support.manage')) {
    if (ctx.callbackQuery) await ctx.answerCallbackQuery('Bu bo‘lim faqat adminlar uchun.', { show_alert: true });
    return;
  }

  const result = await query(
    `SELECT id, user_id, first_name, last_name, username, updated_at
       FROM support_conversations
      WHERE status = 'open'
      ORDER BY updated_at DESC, id DESC
      LIMIT 15`
  );
  const keyboard = new InlineKeyboard();
  let text = '🆘 <b>Ochiq yordam so‘rovlari</b>\n\n';

  if (!result.rows.length) {
    text += 'Hozircha ochiq yordam so‘rovlari yo‘q.';
  } else {
    text += 'Ko‘rish yoki javob berish uchun suhbatni tanlang:\n';
    for (const row of result.rows) {
      const name = getUserName(row);
      text += `\n• #${row.id} — ${escapeSupportHtml(name)}`;
      keyboard.text(`#${row.id} · ${name.slice(0, 20)}`, `support_view:${row.id}`).row();
    }
  }
  keyboard.text('⬅️ Admin paneli', 'admin_panel');

  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: keyboard });
    await ctx.answerCallbackQuery();
  } else {
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: keyboard });
  }
}

export async function handleSupportView(ctx, conversationId) {
  if (!canAdmin(ctx, 'support.manage')) {
    if (ctx.callbackQuery) await ctx.answerCallbackQuery('Bu bo‘lim faqat adminlar uchun.', { show_alert: true });
    return;
  }
  const conversation = await getConversation(conversationId);
  if (!conversation) {
    await ctx.answerCallbackQuery('Suhbat topilmadi.', { show_alert: true });
    return;
  }

  const details = await getStudentDetails(conversation);
  const messages = await query(
    `SELECT sender_role, message_text, created_at
       FROM support_messages
      WHERE conversation_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 5`,
    [conversationId]
  );

  let text = `📂 <b>Yordam suhbati #${conversation.id}</b>\nHolat: ${conversation.status === 'open' ? '🟢 Ochiq' : '⚫ Yopilgan'}\n\n`;
  text += buildStudentProfile(conversation, details) + '\n\n<b>So‘nggi xabarlar:</b>\n';
  if (!messages.rows.length) {
    text += 'Hozircha xabar yo‘q.';
  } else {
    text += messages.rows.reverse().map((message) => {
      const role = message.sender_role === 'admin' ? '🛡 Administrator' : '👤 Talaba';
      const safeText = escapeSupportHtmlLimited(message.message_text, 450);
      return `\n<b>${role}:</b> ${safeText}`;
    }).join('\n');
  }

  const keyboard = new InlineKeyboard();
  if (conversation.status === 'open') {
    keyboard.text('↩️ Javob yozish', `support_reply:${conversation.id}`)
      .text('✅ Suhbatni yopish', `support_close:${conversation.id}`).row();
  }
  keyboard.text('⬅️ Ochiq so‘rovlar', 'admin_support_inbox').text('⚙️ Admin paneli', 'admin_panel');

  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: keyboard });
  await ctx.answerCallbackQuery();
}

export async function handleSupportReply(ctx, conversationId) {
  if (!canAdmin(ctx, 'support.manage')) {
    if (ctx.callbackQuery) await ctx.answerCallbackQuery('Bu amal faqat adminlar uchun.', { show_alert: true });
    return;
  }

  const conversation = await getConversation(conversationId);
  if (!conversation || conversation.status !== 'open') {
    await ctx.answerCallbackQuery('Bu suhbat yopilgan yoki topilmadi.', { show_alert: true });
    return;
  }
  if (conversation.assigned_admin_id && Number(conversation.assigned_admin_id) !== Number(ctx.from.id)) {
    await ctx.answerCallbackQuery('Bu suhbatga boshqa administrator javob berishni boshlagan.', { show_alert: true });
    return;
  }

  // Only one text-entry workflow is active per administrator at a time.
  await deleteWorkflowState(ctx.from.id);
  await setWorkflowState(ctx.from.id, { scope: 'support', mode: 'admin_reply', conversationId: Number(conversationId) });
  await ctx.answerCallbackQuery();
  await ctx.reply(
    `↩️ <b>#${conversationId} suhbatiga javob yozish</b>\n\nYuboradigan matningizni yozing. Talaba javobni botdan oladi; sizning shaxsiy akkauntingiz ko‘rsatilmaydi.\n\nBekor qilish: /cancel`,
    { parse_mode: 'HTML', reply_markup: getCancelKeyboard() }
  );
}

export async function handleSupportClose(ctx, conversationId) {
  if (!canAdmin(ctx, 'support.manage')) {
    if (ctx.callbackQuery) await ctx.answerCallbackQuery('Bu amal faqat adminlar uchun.', { show_alert: true });
    return;
  }

  try {
    const closed = await closeSupportConversationAndQueueNotification(
      conversationId,
      '✅ Administrator yordam suhbatini yakunladi. Yana yordam kerak bo‘lsa, «🆘 Administratordan yordam» tugmasini bosing.',
      ctx.from.id
    );
    if (!closed) {
      await ctx.answerCallbackQuery('Suhbat allaqachon yopilgan yoki topilmadi.', { show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery('Suhbat yopildi. Bildirishnoma yuborish navbatiga qo‘yildi.');
  } catch (error) {
    console.error('[SUPPORT] Failed to close conversation and queue notification:', error.message);
    await ctx.answerCallbackQuery('Suhbatni yopishda xatolik yuz berdi. Qayta urinib ko‘ring.', { show_alert: true });
  }
}

export async function cancelSupportMode(ctx) {
  const userId = ctx.from?.id;
  if (!userId) return false;
  const state = ctx.workflowStates ? ctx.workflowStates.support : await getWorkflowState(userId, 'support');
  if (!state || state.scope !== 'support') return false;
  await deleteWorkflowState(userId, 'support');
  const message = state.mode === 'admin_reply'
    ? 'Javob yozish bekor qilindi. Suhbat o‘z holicha ochiq qoldi.'
    : 'Yordam yozish rejimidan chiqdingiz. Murojaatingiz bo‘lsa, «🆘 Administratordan yordam» tugmasi orqali davom ettiring.';
  await ctx.reply(message, { reply_markup: getMainKeyboard(userId) });
  return true;
}

export async function processSupportMessage(ctx) {
  const userId = ctx.from?.id;
  const storedState = userId ? (ctx.workflowStates ? ctx.workflowStates.support : await getWorkflowState(userId, 'support')) : null;
  const state = storedState?.scope === 'support' ? storedState : null;
  if (!state) return false;

  const rawText = ctx.message?.text;
  if (typeof rawText !== 'string') return false;

  if (rawText.trim() === '/cancel' || rawText.trim() === '❌ Bekor qilish') {
    await cancelSupportMode(ctx);
    return true;
  }

  if (state.mode === 'admin_reply') {
    if (!canAdmin(ctx, 'support.manage')) {
      await deleteWorkflowState(userId, 'support');
      await ctx.reply('⛔️ Admin ruxsati topilmadi. Javob yozish rejimi bekor qilindi.');
      return true;
    }

    let messageText;
    try {
      messageText = sanitizeSupportMessage(rawText, ADMIN_REPLY_MAX_LENGTH);
    } catch (error) {
      await ctx.reply(error.message);
      return true;
    }

    const claim = await query(
      `UPDATE support_conversations
          SET assigned_admin_id = COALESCE(assigned_admin_id, $2), updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND status = 'open'
        RETURNING user_id, assigned_admin_id`,
      [state.conversationId, userId]
    );
    if (!claim.rowCount) {
      await deleteWorkflowState(userId, 'support');
      await ctx.reply('Bu suhbat yopilgan yoki topilmadi. Javob yozish rejimi tugatildi.');
      return true;
    }
    if (Number(claim.rows[0].assigned_admin_id) !== Number(userId)) {
      await deleteWorkflowState(userId, 'support');
      await ctx.reply('Bu suhbatga boshqa administrator javob berishni boshlagan.');
      return true;
    }

    try {
      await enqueueSupportMessage({
        conversationId: state.conversationId,
        senderRole: 'admin',
        senderId: userId,
        messageText,
        actorId: userId,
        deliveries: [{
          recipientId: claim.rows[0].user_id,
          messageText: `📩 Administrator javobi:\n\n${messageText}`,
        }]
      });
      await ctx.reply('✅ Javob saqlandi va talabaga yetkazish navbatiga qo‘yildi. Bot xabarni avtomatik yuboradi.');
    } catch (error) {
      console.error('[SUPPORT] Failed to queue administrator reply:', error.message);
      await ctx.reply('⚠️ Javobni saqlash yoki yuborish navbatiga qo‘yishda xatolik yuz berdi. Iltimos, qayta urinib ko‘ring.');
    }
    return true;
  }

  if (state.mode === 'user') {
    let messageText;
    try {
      messageText = sanitizeSupportMessage(rawText);
    } catch (error) {
      await ctx.reply(error.message);
      return true;
    }

    try {
      const activeAdminIds = await listActiveAdminIds();
      if (!activeAdminIds.length) {
        await deleteWorkflowState(userId, 'support');
        await ctx.reply('Administratorlar sozlanmagan. Keyinroq qayta urinib ko‘ring.');
        return true;
      }
      const { conversation, created } = await getOrCreateConversation(ctx);
      const deliveries = await buildAdminDeliveries(conversation, messageText, created, activeAdminIds);
      await enqueueSupportMessage({
        conversationId: conversation.id,
        senderRole: 'user',
        senderId: userId,
        messageText,
        deliveries
      });
      await ctx.reply(
        '✅ <b>Xabaringiz saqlandi va administratorlarga yetkazish navbatiga qo‘yildi.</b>\n\nJavob shu bot orqali keladi. Administratorning shaxsiy akkaunti sizga ko‘rsatilmaydi. Suhbatni davom ettirish uchun shu oynaga yozing.',
        { parse_mode: 'HTML' }
      );
    } catch (error) {
      console.error('[SUPPORT] Failed to process student message:', error.message);
      await ctx.reply('Yordam xabarini yuborishda xatolik yuz berdi. Iltimos, qayta urinib ko‘ring.');
    }
    return true;
  }

  return false;
}
