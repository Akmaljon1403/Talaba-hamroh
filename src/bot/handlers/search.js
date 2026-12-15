import { InlineKeyboard } from 'grammy';
import { searchSubjects } from '../../db/queries/subjects.js';
import { searchDepartments } from '../../db/queries/departments.js';
import { searchRooms } from '../../db/queries/rooms.js';
import { searchTeachers } from '../../db/queries/teachers.js';
import { searchBooks } from '../../db/queries/books.js';
import { searchLocations } from '../../db/queries/locations.js';
import { logSearch, recordSectionClick } from '../../db/queries/stats.js';
import { logUnansweredQuestion } from '../../db/queries/unanswered.js';
import { escapeHtmlLimited } from '../utils/formatters.js';
import { collectSearchResults, getSafeHttpUrl } from '../utils/search.js';

export async function handleSearchPrompt(ctx) {
  recordSectionClick('search_prompt');

  const text = `🔍 <b>Tezkor Qidiruv Tizimi</b>\n\n` +
    `Istalgan so‘zni yozib yuboring:\n` +
    `• Fan nomi (masalan: <i>anatomiya, mikrobiologiya, farmakologiya</i>)\n` +
    `• Kafedra nomi (masalan: <i>gigiyena, jarrohlik, terapiya</i>)\n` +
    `• O‘qituvchi yoki mudir ismi (masalan: <i>Suyarqulova, Mahmudov, Boltaboyev</i>)\n` +
    `• Auditoriya yoki xona raqami (masalan: <i>101, 201, 310, 418</i>)\n` +
    `• Tibbiyot muassasasi (masalan: <i>Yuqumli, Farovon, Uromed</i>)\n\n` +
    `<i>Savolingizni pastdagi xabarlar qatoriga yozing:</i>`;

  const kb = new InlineKeyboard().text('🏠 Asosiy menyu', 'menu_home');

  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
    await ctx.answerCallbackQuery();
  } else {
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  }
}

export async function executeSearch(ctx, rawQuery) {
  const queryStr = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!queryStr || queryStr.length < 2) {
    await ctx.reply('⚠️ Qidiruv so‘zi kamida 2 ta belgidan iborat bo‘lishi kerak.');
    return;
  }

  // Keep successful search categories available if one query fails, but never
  // misreport a database outage as a genuine "no results" response.
  const settled = await Promise.allSettled([
    searchSubjects(queryStr),
    searchDepartments(queryStr),
    searchRooms(queryStr),
    searchTeachers(queryStr),
    searchLocations(queryStr),
    searchBooks(queryStr)
  ]);
  const { results, failureCount, allFailed } = collectSearchResults(settled);
  const [subjects, depts, rooms, teachers, bases, books] = results;

  if (allFailed) {
    console.error('[SEARCH] All search queries failed.');
    await ctx.reply('⚠️ Qidiruv xizmati vaqtincha ishlamayapti. Ma’lumotlar bazasi bilan aloqa tiklangach, qayta urinib ko‘ring.');
    return;
  }

  const totalResults = subjects.length + depts.length + rooms.length + teachers.length + bases.length + books.length;

  // Analytics are best-effort and must not block the user-facing search response.
  void logSearch(ctx.from?.id, queryStr, totalResults).catch((error) => {
    console.warn('[SEARCH] Search analytics could not be saved:', error.message);
  });

  if (totalResults === 0) {
    if (failureCount > 0) {
      await ctx.reply('⚠️ Qidiruvning ayrim bo‘limlari vaqtincha ishlamayapti. Hozircha natija topilmadi, iltimos keyinroq qayta urinib ko‘ring.');
      return;
    }

    if (ctx.from?.id) {
      void logUnansweredQuestion(ctx.from.id, queryStr).catch((error) => {
        console.warn('[SEARCH] Unanswered query could not be saved:', error.message);
      });
    }

    const notFoundText = `🔍 «<b>${escapeHtmlLimited(queryStr, 150)}</b>» bo‘yicha natija topilmadi.\n\n` +
      `💡 <b>Maslahatlar:</b>\n` +
      `• So‘zning imlosini tekshirib ko‘ring yoki qisqartirib yozing (masalan, to‘liq so‘z o‘rniga uning asosini);\n` +
      `• Dars jadvali va baholar uchun to‘g‘ridan-to‘g‘ri <a href="https://hemis.fjsti.uz">HEMIS tizimi</a>ga kiring;\n` +
      `• Rasmiy ma'lumotlar uchun institut Registrator ofisi yoki dekanatga murojaat qiling.\n\n` +
      `<i>Ushbu so‘rov adminlarga yetkazildi va ko‘rib chiqish uchun qayd etildi.</i>`;

    const kb = new InlineKeyboard()
      .text('🔄 Qaytadan qidirish', 'search_prompt')
      .text('🏠 Asosiy menyu', 'menu_home');

    await ctx.reply(notFoundText, { parse_mode: 'HTML', reply_markup: kb, link_preview_options: { is_disabled: true } });
    return;
  }

  let text = failureCount > 0
    ? '⚠️ Qidiruvning ayrim bo‘limlari vaqtincha ishlamayapti. Quyidagi natijalar to‘liq bo‘lmasligi mumkin.\n\n'
    : '';
  text += `🔍 «<b>${escapeHtmlLimited(queryStr, 150)}</b>» bo‘yicha topilgan natijalar (${totalResults} ta):\n`;
  text += '<i>Har bir bo‘limdan eng mos natijalar ko‘rsatiladi.</i>\n\n';
  const kb = new InlineKeyboard();

  if (subjects.length > 0) {
    text += `📖 <b>Fanlar (${subjects.length} ta):</b>\n`;
    subjects.slice(0, 2).forEach((s) => {
      text += `• <b>${escapeHtmlLimited(s.name, 120)}</b> (${escapeHtmlLimited(s.courses, 20)}-kurs)\n   🏛 Kafedra: <i>${escapeHtmlLimited(s.department_name, 100)}</i>\n`;
    });
    text += '\n';
  }

  if (depts.length > 0) {
    text += `🏛 <b>Kafedralar (${depts.length} ta):</b>\n`;
    depts.slice(0, 2).forEach((d) => {
      text += `• <b>${escapeHtmlLimited(d.name, 120)}</b>\n`;
      if (d.head_name) text += `   👤 Mudir: ${escapeHtmlLimited(d.head_name, 100)} (${escapeHtmlLimited(d.contact_phone || 'aloqa mavjud', 80)})\n`;
      kb.text(`🏛 ${String(d.name).substring(0, 30)}...`, `dept_detail:${d.id}`).row();
    });
    text += '\n';
  }

  if (bases.length > 0) {
    text += `🏥 <b>Tibbiyot muassasalari / Klinik bazalar (${bases.length} ta):</b>\n`;
    bases.slice(0, 2).forEach((b) => {
      text += `• <b>${escapeHtmlLimited(b.name, 120)}</b> (${escapeHtmlLimited(b.total_rooms, 20)} xona, ${escapeHtmlLimited(b.total_capacity, 20)} o'rin)\n`;
      kb.text(`🏥 ${String(b.name).substring(0, 30)}...`, `base_detail:${b.id}`).row();
    });
    text += '\n';
  }

  if (rooms.length > 0) {
    text += `🚪 <b>Auditoriyalar (${rooms.length} ta):</b>\n`;
    rooms.slice(0, 2).forEach((r) => {
      text += `• Xona <b>${escapeHtmlLimited(r.room_number, 30)}</b> — ${escapeHtmlLimited(r.base_name, 100)} (${escapeHtmlLimited(r.room_type, 60)}, ${escapeHtmlLimited(r.capacity, 20)} o'rin)\n`;
    });
    text += '\n';
  }

  if (teachers.length > 0) {
    text += `👨‍🏫 <b>O‘qituvchilar / Mudirlar (${teachers.length} ta):</b>\n`;
    teachers.slice(0, 2).forEach((t) => {
      text += `• <b>${escapeHtmlLimited(t.full_name, 120)}</b> — ${escapeHtmlLimited(t.position || "O'qituvchi", 80)}\n`;
      if (t.department_name) text += `   🏛 ${escapeHtmlLimited(t.department_name, 100)}\n`;
      if (t.official_contact) text += `   📞 ${escapeHtmlLimited(t.official_contact, 80)}\n`;
    });
    text += '\n';
  }

  if (books.length > 0) {
    text += `📚 <b>Elektron kitoblar (${books.length} ta):</b>\n`;
    books.slice(0, 1).forEach((b) => {
      const safeUrl = getSafeHttpUrl(b.file_url);
      text += `• <b>${escapeHtmlLimited(b.title, 120)}</b> (${escapeHtmlLimited(b.author || 'FJSTI ARM', 80)})\n`;
      text += safeUrl && safeUrl.length <= 150
        ? `   📥 <a href="${escapeHtmlLimited(safeUrl, 150)}">Kitob havolasi</a>\n`
        : '   ⚠️ Havola mavjud emas yoki xavfsiz URL emas.\n';
    });
    text += '\n';
  }

  kb.text('🔍 Yangi qidiruv', 'search_prompt')
    .text('🏠 Asosiy menyu', 'menu_home');

  await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb, link_preview_options: { is_disabled: true } });
}
