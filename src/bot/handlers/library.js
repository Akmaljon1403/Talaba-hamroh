import { InlineKeyboard } from 'grammy';
import { getBooksByCoursePage, searchBooks } from '../../db/queries/books.js';
import { formatBookCard, formatLibraryBookListItem } from '../utils/formatters.js';
import { recordSectionClick } from '../../db/queries/stats.js';

export async function handleLibrary(ctx) {
  recordSectionClick('library_main');

  const text = `📚 <b>FJSTI Axborot-Resurs Markazi (ARM) va Elektron Kutubxona</b>\n\n` +
    `Institut talabalari uchun darsliklar, o‘quv qo‘llanmalar va xalqaro tibbiy adabiyotlar bazasi.\n\n` +
    `• <b>Rasmiy ARM portali:</b> https://library.fjsti.uz\n` +
    `• <b>Elektron fond:</b> http://e-library.fjsti.uz\n\n` +
    `<i>Kitoblarni kurs bo‘yicha ko‘rish yoki qidirish uchun tanlang:</i>`;

  const kb = new InlineKeyboard()
    .text('1-kurs kitoblari', 'lib_course:1').text('2-kurs kitoblari', 'lib_course:2').row()
    .text('3-kurs kitoblari', 'lib_course:3').text('4-kurs kitoblari', 'lib_course:4').row()
    .text('5-kurs kitoblari', 'lib_course:5').text('6-kurs kitoblari', 'lib_course:6').row()
    .text('🔍 Kitob nomini qidirish', 'search_book_prompt').row()
    .text('🌐 ARM Portaliga o‘tish', 'about_links').row()
    .text('🏠 Asosiy menyu', 'menu_home');

  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb, link_preview_options: { is_disabled: true } });
    await ctx.answerCallbackQuery();
  } else {
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb, link_preview_options: { is_disabled: true } });
  }
}

export async function handleLibraryCourse(ctx, course, requestedPage = 1) {
  const pageData = await getBooksByCoursePage(course, requestedPage);
  const { books, total, page, totalPages } = pageData;
  if (!books.length) {
    const text = `📚 <b>${course}-kurs kitoblari:</b>\n\nHozircha ushbu kurs uchun botga yuklangan kitoblar ro‘yxati yangilanmoqda. Rasmiy portal orqali to‘liq fonddan foydalanishingiz mumkin: https://library.fjsti.uz`;
    const kb = new InlineKeyboard()
      .text('⬅️ Orqaga', 'library_main')
      .text('🏠 Asosiy menyu', 'menu_home');
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb, link_preview_options: { is_disabled: true } });
    await ctx.answerCallbackQuery();
    return;
  }

  let text = `📚 <b>${course}-kurs bo‘yicha mavjud adabiyotlar (${total} ta):</b>\n`;
  if (totalPages > 1) text += `<i>${page}/${totalPages}-sahifa</i>\n`;
  text += '\n';
  const kb = new InlineKeyboard();

  books.forEach((book, index) => {
    text += formatLibraryBookListItem(book, index);
  });

  if (totalPages > 1) {
    const navigation = [];
    if (page > 1) navigation.push({ text: '⬅️ Oldingi', callback_data: `lib_course:${course}:${page - 1}` });
    navigation.push({ text: `${page}/${totalPages}`, callback_data: 'noop' });
    if (page < totalPages) navigation.push({ text: 'Keyingi ➡️', callback_data: `lib_course:${course}:${page + 1}` });
    kb.row(...navigation);
  }
  kb.row().text('⬅️ Kursni almashtirish', 'library_main')
    .text('🏠 Asosiy menyu', 'menu_home');

  await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb, link_preview_options: { is_disabled: true } });
  await ctx.answerCallbackQuery();
}
