import { InlineKeyboard } from 'grammy';
import { getAdminKeyboard } from '../keyboards/admin.js';
import { getDashboardStats } from '../../db/queries/stats.js';
import { getUnansweredQuestions, resolveUnansweredQuestion } from '../../db/queries/unanswered.js';
import { getRecentFeedback, markFeedbackReviewed } from '../../db/queries/feedback.js';
import { createBroadcastJob, getRecentBroadcastJobs, cancelBroadcastJob } from '../../db/queries/broadcastJobs.js';
import { setWorkflowState, deleteWorkflowState } from '../../db/queries/workflowStates.js';
import { addBook } from '../../db/queries/books.js';
import { addTeacher } from '../../db/queries/teachers.js';
import { getAllDepartments } from '../../db/queries/departments.js';
import { escapeHtml } from '../utils/formatters.js';
import { canAdmin } from '../utils/adminPermissions.js';
import { listManagedAdmins, grantAdminRole, revokeAdminRole } from '../../db/queries/admins.js';
import { getRecentAdminAuditEvents } from '../../db/queries/adminAudit.js';

export async function handleAdminPanel(ctx) {
  if (ctx.from?.id && ctx.isAdmin) {
    await deleteWorkflowState(ctx.from.id);
  }

  if (!ctx.isAdmin) {
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery('Sizda admin ruxsati yo‘q.');
    } else {
      await ctx.reply('⛔️ Ushbu bo‘lim faqat bot administratorlari uchun mo‘ljallangan.');
    }
    return;
  }

  const text = `⚙️ <b>Bot Ma'muriyati Boshqaruv Paneli</b>\n\n` +
    `Farg‘ona jamoat salomatligi tibbiyot instituti «Talaba Hamrohi» botining ichki boshqaruv xizmatiga xush kelibsiz.\n\n` +
    `<i>Quyidagi amallardan birini tanlang:</i>`;

  const kb = getAdminKeyboard(ctx);

  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
    await ctx.answerCallbackQuery();
  } else {
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  }
}

export async function handleAdminStats(ctx) {
  if (!canAdmin(ctx, 'dashboard.read')) return;

  const stats = await getDashboardStats();

  let text = `📊 <b>Institut Boti Statistikasi:</b>\n\n` +
    `👥 Jami ro‘yxatdan o‘tgan talabalar: <b>${stats.totalUsers}</b> nafar\n` +
    `⚡️ So‘nggi 7 kunda faol talabalar: <b>${stats.activeUsers7Days}</b> nafar\n` +
    `🔍 Jami amalga oshirilgan qidiruvlar: <b>${stats.totalSearches}</b> ta\n` +
    `❓ Yangi javobsiz savollar: <b>${stats.pendingUnanswered}</b> ta\n` +
    `💬 Yangi fikr va takliflar: <b>${stats.pendingFeedback}</b> ta\n\n`;

  if (stats.popularSearches && stats.popularSearches.length > 0) {
    text += `🔥 <b>Eng ko‘p izlangan so‘rovlar:</b>\n`;
    stats.popularSearches.forEach((s, idx) => {
      text += `${idx + 1}. «${escapeHtml(s.query)}» — ${s.count} marta\n`;
    });
    text += '\n';
  }

  if (stats.popularSections && stats.popularSections.length > 0) {
    text += `📌 <b>Eng ko‘p ochilgan bo‘limlar:</b>\n`;
    stats.popularSections.forEach((sec, idx) => {
      text += `${idx + 1}. ${escapeHtml(sec.section_key)} — ${sec.clicks_count} marta\n`;
    });
  }

  const kb = new InlineKeyboard()
    .text('⬅️ Boshqaruv paneliga', 'admin_panel')
    .text('🏠 Asosiy menyu', 'menu_home');

  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminUnanswered(ctx) {
  if (!canAdmin(ctx, 'unanswered.manage')) return;

  const items = await getUnansweredQuestions(10);
  if (!items || items.length === 0) {
    const text = `❓ <b>Javobsiz qolgan qidiruv so‘rovlari:</b>\n\nHozirda yangi javobsiz savollar yo‘q! Barcha so‘rovlar qondirilgan.`;
    const kb = new InlineKeyboard().text('⬅️ Admin panelga', 'admin_panel');
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
    await ctx.answerCallbackQuery();
    return;
  }

  let text = `❓ <b>Javobi topilmagan so‘nggi qidiruvlar (${items.length} ta):</b>\n\n`;
  const kb = new InlineKeyboard();

  items.forEach((item, idx) => {
    const dateStr = new Date(item.created_at).toLocaleDateString('uz-UZ');
    text += `${idx + 1}. «<b>${escapeHtml(item.query_text)}</b>» (${dateStr})\n`;
    kb.text(`✅ Hal qilindi #${item.id}`, `admin_resolve_uq:${item.id}`).row();
  });

  kb.text('⬅️ Admin panelga', 'admin_panel');

  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminResolveUq(ctx, uqId) {
  if (!canAdmin(ctx, 'unanswered.manage')) return;
  await resolveUnansweredQuestion(uqId, ctx.from.id);
  await ctx.answerCallbackQuery(`So‘rov #${uqId} hal qilindi deb belgilandi!`);
  await handleAdminUnanswered(ctx);
}

export async function handleAdminFeedback(ctx) {
  if (!canAdmin(ctx, 'feedback.manage')) return;

  const items = await getRecentFeedback(8);
  if (!items || items.length === 0) {
    const text = `💬 <b>Talabalar Fikr va Takliflari:</b>\n\nHozircha yangi fikrlar yo‘q.`;
    const kb = new InlineKeyboard().text('⬅️ Admin panelga', 'admin_panel');
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
    await ctx.answerCallbackQuery();
    return;
  }

  let text = `💬 <b>Foydalanuvchilardan kelgan fikrlar (${items.length} ta):</b>\n\n`;
  const kb = new InlineKeyboard();

  items.forEach((item, idx) => {
    const dateStr = new Date(item.created_at).toLocaleDateString('uz-UZ');
    const statusIcon = item.status === 'reviewed' ? '✅' : '🆕';
    text += `${idx + 1}. ${statusIcon} <b>${escapeHtml(item.user_name || 'Talaba')}:</b>\n` +
      `   «${escapeHtml(item.message)}»\n` +
      `   📅 <i>${dateStr}</i>\n\n`;

    if (item.status === 'new') {
      kb.text(`👁 O‘qildi #${item.id}`, `admin_mark_feedback:${item.id}`).row();
    }
  });

  kb.text('⬅️ Admin panelga', 'admin_panel');

  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminMarkFeedback(ctx, feedbackId) {
  if (!canAdmin(ctx, 'feedback.manage')) return;
  await markFeedbackReviewed(feedbackId, ctx.from.id);
  await ctx.answerCallbackQuery(`Fikr #${feedbackId} ko‘rib chiqildi deb belgilandi!`);
  await handleAdminFeedback(ctx);
}

export async function handleAdminBroadcastPrompt(ctx) {
  if (!canAdmin(ctx, 'broadcast.manage')) return;

  await deleteWorkflowState(ctx.from.id);
  await setWorkflowState(ctx.from.id, { scope: 'admin', action: 'broadcast' });
  const text = `📢 <b>Barcha talabalarga e'lon yuborish</b>\n\n` +
    `Yubormoqchi bo‘lgan e'lon matnini yozib yuboring.\n\n` +
    `<i>Diqqat: Ushbu xabar botning barcha foydalanuvchilariga yetkaziladi. Bekor qilish uchun /cancel deb yozing.</i>`;

  const kb = new InlineKeyboard().text('❌ Bekor qilish', 'admin_panel');
  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminBroadcastStatus(ctx) {
  if (!canAdmin(ctx, 'broadcast.manage')) return;

  const jobs = await getRecentBroadcastJobs(5);
  const statusLabels = {
    queued: 'Navbatda',
    running: 'Yuborilmoqda',
    completed: 'Yakunlandi',
    completed_with_errors: 'Xatolar bilan yakunlandi',
    cancelled: 'Bekor qilingan'
  };

  let text = '📬 <b>So‘nggi e’lonlar holati</b>\n\n';
  const kb = new InlineKeyboard();
  if (!jobs.length) {
    text += 'Hozircha e’lon yuborish vazifalari mavjud emas.';
  } else {
    for (const job of jobs) {
      const date = new Date(job.created_at).toLocaleString('uz-UZ');
      text += `🆔 <b>#${job.id}</b> — ${statusLabels[job.status] || job.status}\n`;
      text += `✅ Yetkazildi: ${job.sent_count}/${job.total_recipients}\n`;
      text += `⚠️ Xatolik: ${job.failed_count}\n`;
      if (job.cancelled_count) text += `⏹ Bekor qilingan: ${job.cancelled_count}\n`;
      if (['queued', 'running'].includes(job.status)) kb.text(`⏹ Bekor qilish #${job.id}`, `admin_broadcast_cancel:${job.id}`).row();
      text += `🕒 ${date}\n\n`;
    }
  }

  kb.text('🔄 Yangilash', 'admin_broadcast_status').row().text('⬅️ Admin panelga', 'admin_panel');

  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}


export async function handleAdminCancelBroadcast(ctx, jobId) {
  if (!canAdmin(ctx, 'broadcast.manage')) {
    await ctx.answerCallbackQuery('Sizda bu amal uchun ruxsat yo‘q.');
    return;
  }
  const result = await cancelBroadcastJob(jobId, ctx.from.id);
  await handleAdminBroadcastStatus(ctx);
}

export async function handleAdminAddBookPrompt(ctx) {
  if (!canAdmin(ctx, 'content.manage')) return;

  await deleteWorkflowState(ctx.from.id);
  await setWorkflowState(ctx.from.id, { scope: 'admin', action: 'add_book' });
  const text = `➕ <b>Yangi Kitob Qo‘shish</b>\n\n` +
    `Kitob ma'lumotlarini quyidagi formatda bitta xabarda yozib yuboring:\n\n` +
    `<code>Kitob nomi | Muallif | Kurs (1-6) | Fan nomi | Havola (URL)</code>\n\n` +
    `<b>Namuna:</b>\n` +
    `<code>Klinik Terapiya | A. Qodirov | 3 | Terapiya | https://library.fjsti.uz/terapiya.pdf</code>\n\n` +
    `<i>Bekor qilish uchun /cancel deb yozing.</i>`;

  const kb = new InlineKeyboard().text('❌ Bekor qilish', 'admin_panel');
  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminAddTeacherPrompt(ctx) {
  if (!canAdmin(ctx, 'content.manage')) return;

  await deleteWorkflowState(ctx.from.id);
  await setWorkflowState(ctx.from.id, { scope: 'admin', action: 'add_teacher' });
  const text = `👨‍🏫 <b>Yangi O‘qituvchi Qo‘shish</b>\n\n` +
    `O‘qituvchi ma'lumotlarini quyidagi formatda bitta xabarda yozib yuboring:\n\n` +
    `<code>F.I.Sh | Kafedra nomi | Lavozimi | Rasmiy telefon/aloqa</code>\n\n` +
    `<b>Namuna:</b>\n` +
    `<code>Karimov Azizbek Shavkatovich | Umumiy jarrohlik | Dotsent | 90-123-45-67</code>\n\n` +
    `<i>Bekor qilish uchun /cancel deb yozing.</i>`;

  const kb = new InlineKeyboard().text('❌ Bekor qilish', 'admin_panel');
  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminManage(ctx) {
  if (!canAdmin(ctx, 'admin.manage')) { await ctx.answerCallbackQuery('Faqat super-admin administratorlarni boshqarishi mumkin.', { show_alert: true }); return; }
  if (ctx.from?.id) await deleteWorkflowState(ctx.from.id, 'admin');
  const admins = await listManagedAdmins();
  let text = '🛡 <b>Administratorlarni boshqarish</b>\n\n';
  if (!admins.length) text += 'Hozircha bazada alohida rolga ega administratorlar yo‘q.\n';
  else text += admins.map(item => `• <code>${item.telegram_id}</code> — ${escapeHtml(item.full_name || 'Ism ko‘rsatilmagan')} (${item.role})`).join('\n') + '\n\n';
  text += 'Bootstrap super-adminlar ADMIN_TELEGRAM_IDS orqali boshqariladi va bu ro‘yxatdan o‘chirilmaydi.';
  const kb = new InlineKeyboard().text('➕ Administrator qo‘shish / rol berish', 'admin_role_add').row()
    .text('➖ Administrator vakolatini bekor qilish', 'admin_role_remove').row()
    .text('📜 Audit jurnali', 'admin_audit_log').row()
    .text('🔄 Yangilash', 'admin_manage').row().text('⬅️ Admin paneli', 'admin_panel');
  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
    await ctx.answerCallbackQuery();
  } else {
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  }
}

export async function handleAdminAuditLog(ctx) {
  if (!canAdmin(ctx, 'admin.manage')) { await ctx.answerCallbackQuery('Faqat super-admin audit jurnalini ko‘ra oladi.', { show_alert: true }); return; }
  const events = await getRecentAdminAuditEvents(20);
  const labels = {
    'broadcast.created': 'E’lon yaratildi',
    'broadcast.cancelled': 'E’lon bekor qilindi',
    'admin.role_granted': 'Administrator vakolati berildi / yangilandi',
    'admin.role_revoked': 'Administrator vakolati bekor qilindi',
    'feedback.reviewed': 'Talaba fikri ko‘rib chiqildi',
    'unanswered.resolved': 'Javobsiz so‘rov hal qilindi',
    'content.record_updated': 'Ma’lumot yozuvi tahrirlandi',
    'content.book_added': 'Elektron kitob qo‘shildi',
    'content.teacher_added': 'O‘qituvchi qo‘shildi',
    'support.reply_sent': 'Yordam suhbatiga javob yuborildi',
    'support.conversation_closed': 'Yordam suhbati yopildi'
  };
  let text = '📜 <b>Administratorlar audit jurnali</b>\\n\\n';
  if (!events.length) text += 'Hozircha qayd etilgan amallar yo‘q.';
  else {
    text += events.map(event => {
      const date = new Date(event.created_at).toLocaleString('uz-UZ');
      const target = event.target_id ? `\\n   Nishon: <code>${escapeHtml(event.target_id)}</code>` : '';
      const role = event.metadata?.role ? `\\n   Rol: <b>${escapeHtml(event.metadata.role)}</b>` : '';
      const recipients = Number.isFinite(Number(event.metadata?.recipient_count)) ? `\\n   Qabul qiluvchilar: ${Number(event.metadata.recipient_count)}` : '';
      const title = event.metadata?.title ? `\\n   Nomi: ${escapeHtml(event.metadata.title)}` : '';
      const entity = event.metadata?.entity ? `\\n   Tur: ${escapeHtml(event.metadata.entity)}` : '';
      const field = event.metadata?.field ? `\\n   Maydon: ${escapeHtml(event.metadata.field)}` : '';
      return `• <b>${escapeHtml(labels[event.action] || event.action)}</b>\\n   Bajaruvchi: <code>${event.actor_telegram_id}</code>${target}${role}${recipients}${title}${entity}${field}\\n   <i>${date}</i>`;
    }).join('\\n\\n');
  }
  const kb = new InlineKeyboard().text('⬅️ Administratorlar', 'admin_manage').text('⚙️ Admin paneli', 'admin_panel');
  await ctx.editMessageText(text.slice(0, 3900), { parse_mode: 'HTML', reply_markup: kb });
  await ctx.answerCallbackQuery();
}

export async function handleAdminRolePrompt(ctx, action) {
  if (!canAdmin(ctx, 'admin.manage')) { await ctx.answerCallbackQuery('Faqat super-admin administratorlarni boshqarishi mumkin.', { show_alert: true }); return; }
  if (!['add', 'remove'].includes(action)) return;
  await deleteWorkflowState(ctx.from.id);
  await setWorkflowState(ctx.from.id, { scope: 'admin', action: action === 'add' ? 'admin_role_add' : 'admin_role_remove' });
  const instructions = action === 'add'
    ? 'Telegram ID | rol | F.I.Sh. (ixtiyoriy)\n\nRollar: admin, moderator, viewer\nMasalan: 123456789 | moderator | Ali Valiyev'
    : 'Vakolatini bekor qilmoqchi bo‘lgan administratorning Telegram ID raqamini yuboring.';
  await ctx.editMessageText('🛡 <b>Administrator vakolatlarini boshqarish</b>\n\n' + instructions + '\n\nBekor qilish: /cancel',
    { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('❌ Bekor qilish', 'admin_manage') });
  await ctx.answerCallbackQuery();
}

export async function processAdminInput(ctx) {
  const userId = ctx.from?.id;
  if (!userId) return false;
  if (!ctx.isAdmin) {
    if (ctx.workflowStates?.admin) await deleteWorkflowState(userId, 'admin');
    return false;
  }
  const persistedState = ctx.workflowStates?.admin || null;
  const state = persistedState?.scope === 'admin' ? persistedState : null;
  if (!state) return false;
  const requiredPermission = state.action === 'broadcast' ? 'broadcast.manage' : state.action.startsWith('admin_role_') ? 'admin.manage' : 'content.manage';
  if (!canAdmin(ctx, requiredPermission)) {
    await deleteWorkflowState(userId, 'admin');
    await ctx.reply('⛔️ Ushbu amal uchun administrator vakolati yetarli emas. Jarayon bekor qilindi.');
    return true;
  }

  const text = ctx.message?.text;
  if (!text) return false;

  if (text === '/cancel' || text === '❌ Bekor qilish') {
    await deleteWorkflowState(userId, 'admin');
    await ctx.reply('Admin amali bekor qilindi.');
    await handleAdminPanel(ctx);
    return true;
  }

  if (state.action === 'admin_role_add') {
    await deleteWorkflowState(userId, 'admin');
    const parts = text.split('|').map(part => part.trim());
    if (parts.length < 2 || parts.length > 3) { await ctx.reply('Format: Telegram ID | rol | F.I.Sh. (ixtiyoriy).'); return true; }
    try {
      const result = await grantAdminRole({ actorId: userId, targetId: parts[0], role: parts[1].toLowerCase(), fullName: parts[2] || null });
      await ctx.reply(`✅ <code>${result.telegramId}</code> uchun ${result.role} vakolati berildi. Amal audit jurnaliga yozildi.`, { parse_mode: 'HTML' });
    } catch (error) { await ctx.reply('⚠️ Vakolat berilmadi: ' + escapeHtml(error.message)); }
    await handleAdminManage(ctx);
    return true;
  }

  if (state.action === 'admin_role_remove') {
    await deleteWorkflowState(userId, 'admin');
    try {
      const result = await revokeAdminRole({ actorId: userId, targetId: text.trim() });
      await ctx.reply(result.revoked ? `✅ <code>${result.telegramId}</code> administrator vakolati bekor qilindi. Amal audit jurnaliga yozildi.` : 'Bunday administrator topilmadi.', { parse_mode: 'HTML' });
    } catch (error) { await ctx.reply('⚠️ Vakolat bekor qilinmadi: ' + escapeHtml(error.message)); }
    await handleAdminManage(ctx);
    return true;
  }

  // 1. Broadcast
  if (state.action === 'broadcast') {
    await deleteWorkflowState(userId, 'admin');

    try {
      const job = await createBroadcastJob({ createdBy: userId, messageText: text });
      await ctx.reply(
        `✅ E'lon yuborish navbatga qo‘yildi.\n\n🆔 Vazifa: #${job.id}\n👥 Qabul qiluvchilar: ${job.totalRecipients}\n\nYuborish jarayoni avtomatik davom etadi. Natija bazada saqlanadi.`
      );
    } catch (error) {
      await ctx.reply(`⚠️ E'lon navbatga qo‘yilmadi: ${escapeHtml(error.message)}`);
    }

    await handleAdminPanel(ctx);
    return true;
  }

  // 2. Add Book
  if (state.action === 'add_book') {
    await deleteWorkflowState(userId, 'admin');
    const parts = text.split('|').map(s => s.trim());
    if (parts.length < 5) {
      await ctx.reply('⚠️ Format noto‘g‘ri. Kamida 5 ta qism | belgisi bilan ajratilishi kerak.');
      return true;
    }

    try {
      const newBook = await addBook({
        title: parts[0],
        author: parts[1],
        course: parseInt(parts[2], 10) || null,
        subjectName: parts[3],
        fileUrl: parts[4],
        addedBy: userId
      });
      await ctx.reply(`✅ <b>«${escapeHtml(newBook.title)}»</b> kitobi bazaga muvaffaqiyatli qo‘shildi!`, { parse_mode: 'HTML' });
    } catch (e) {
      await ctx.reply(`Xatolik: ${e.message}`);
    }
    await handleAdminPanel(ctx);
    return true;
  }

  // 3. Add Teacher
  if (state.action === 'add_teacher') {
    await deleteWorkflowState(userId, 'admin');
    const parts = text.split('|').map(s => s.trim());
    if (parts.length < 3) {
      await ctx.reply('⚠️ Format noto‘g‘ri. Kamida: F.I.Sh | Kafedra | Lavozim');
      return true;
    }

    try {
      const depts = await getAllDepartments();
      const matchDept = depts.find(d => d.name.toLowerCase().includes(parts[1].toLowerCase()));

      const newTeacher = await addTeacher({
        fullName: parts[0],
        departmentId: matchDept ? matchDept.id : null,
        position: parts[2],
        contact: parts[3] || null,
        source: 'Admin tomonidan Telegram orqali kiritildi',
        addedBy: userId
      });
      await ctx.reply(`✅ O‘qituvchi <b>${escapeHtml(newTeacher.full_name)}</b> muvaffaqiyatli qo‘shildi!`, { parse_mode: 'HTML' });
    } catch (e) {
      await ctx.reply(`Xatolik: ${e.message}`);
    }
    await handleAdminPanel(ctx);
    return true;
  }

  return false;
}
