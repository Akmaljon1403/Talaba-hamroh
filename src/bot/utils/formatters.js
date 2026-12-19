import { getSafeHttpUrl } from './search.js';

// Telegram HTML message formatting utilities

export function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function escapeHtmlLimited(value, maxOutputLength) {
  const raw = String(value ?? '');
  let output = '';
  for (const character of raw) {
    const escaped = escapeHtml(character);
    if (output.length + escaped.length > maxOutputLength) {
      return output + '…';
    }
    output += escaped;
  }
  return output;
}

export function formatDepartmentCard(dept) {
  let text = `🏛 <b>${escapeHtmlLimited(dept.name, 120)}</b>\n`;
  text += `📚 Daraja: <i>${dept.level === 'magistratura' ? 'Magistratura' : 'Bakalavriat'}</i>\n`;
  if (dept.head_name) {
    text += `👤 <b>Kafedra mudiri:</b> ${escapeHtmlLimited(dept.head_name, 100)}\n`;
  }
  if (dept.contact_phone) {
    text += `📞 <b>Mas'ul telefon:</b> ${escapeHtmlLimited(dept.contact_phone, 80)}\n`;
  }
  if (dept.location_notes) {
    text += `📍 <b>Joylashuv:</b> ${escapeHtmlLimited(dept.location_notes, 150)}\n`;
  }

  if (dept.subjects && dept.subjects.length > 0) {
    text += `\n📖 <b>Biriktirilgan fanlar (${dept.subjects.length} ta):</b>\n`;
    dept.subjects.slice(0, 8).forEach((s, idx) => {
      text += `${idx + 1}. ${escapeHtmlLimited(s.name, 120)} (<i>${escapeHtmlLimited(s.courses, 20)}-kurs, ${escapeHtmlLimited(s.semesters, 20)}-semestr</i>)\n`;
    });
    if (dept.subjects.length > 8) {
      text += `<i>...va yana ${dept.subjects.length - 8} ta fan.</i>\n`;
    }
  }

  text += `\n🔗 <i>Manba: FJSTI O'quv-uslubiy boshqarma rasmiy buyrug'i</i>`;
  return text;
}

export function formatClinicalBaseCard(base) {
  let text = `🏥 <b>${escapeHtmlLimited(base.name, 120)}</b>\n\n`;
  if (base.department_name) {
    text += `📌 <b>Biriktirilgan kafedra:</b> ${escapeHtmlLimited(base.department_name, 100)}\n`;
  }
  if (base.head_name) {
    text += `👤 <b>Mas'ul / Mudir:</b> ${escapeHtmlLimited(base.head_name, 100)}\n`;
  }
  if (base.contact_phone) {
    text += `📞 <b>Bog'lanish:</b> ${escapeHtmlLimited(base.contact_phone, 80)}\n`;
  }
  if (base.address) {
    text += `📍 <b>Manzil:</b> ${escapeHtmlLimited(base.address, 150)}\n`;
  }
  text += `🚪 <b>Xonalar soni:</b> ${base.total_rooms || (base.rooms ? base.rooms.length : 0)} ta\n`;
  text += `👥 <b>Umumiy sig'imi:</b> ${base.total_capacity || 0} nafar talaba\n`;

  if (base.rooms && base.rooms.length > 0) {
    text += `\n📋 <b>Mavjud auditoriyalar:</b>\n`;
    base.rooms.slice(0, 10).forEach((r, idx) => {
      text += `• Xona <b>${escapeHtmlLimited(r.room_number, 30)}</b> — ${escapeHtmlLimited(r.room_type, 60)} (${r.capacity} o'rin)\n`;
    });
    if (base.rooms.length > 10) {
      text += `<i>Yana ${base.rooms.length - 10} ta xona mavjud.</i>\n`;
    }
  }

  text += `\n🔗 <i>Manba: FJSTI O'quv auditoriyalar fondi rasmiy hujjati</i>`;
  return text;
}

export function formatCalendarCard(item) {
  let text = `📅 <b>${escapeHtmlLimited(item.direction_name, 150)} (${item.course}-kurs)</b>\n\n`;
  text += `🔹 Nazariy ta'lim: <b>${item.theory_weeks}</b> hafta\n`;
  text += `🔹 Attestatsiyalar: <b>${item.attestation_weeks}</b> hafta\n`;
  text += `🔹 Malakaviy amaliyot: <b>${item.internship_weeks}</b> hafta\n`;
  if (item.credit_intro_weeks > 0) {
    text += `🔹 Kredit tizimiga kirish: <b>${item.credit_intro_weeks}</b> hafta\n`;
  }
  if (item.state_exam_weeks > 0) {
    text += `🔹 Yakuniy Davlat attestatsiyasi: <b>${item.state_exam_weeks}</b> hafta\n`;
  }
  text += `🔹 Ta'til haftalari: <b>${item.vacation_weeks}</b> hafta\n`;
  if (item.gpa_weeks > 0) {
    text += `🔹 GPA hisoblash: <b>${item.gpa_weeks}</b> hafta\n`;
  }
  text += `\n📊 <b>Jami o'quv yili haftalari:</b> ${item.total_weeks} hafta\n`;
  text += `\n🔗 <i>Manba: FJSTI Rektorati tomonidan tasdiqlangan O'quv jarayoni jadvali</i>`;
  return text;
}

export function formatTeacherCard(teacher) {
  let text = `👨‍🏫 <b>${escapeHtmlLimited(teacher.full_name, 120)}</b>\n`;
  if (teacher.position) {
    text += `💼 <b>Lavozimi:</b> ${escapeHtmlLimited(teacher.position, 100)}\n`;
  }
  if (teacher.department_name) {
    text += `🏛 <b>Kafedrasi:</b> ${escapeHtmlLimited(teacher.department_name, 120)}\n`;
  }
  if (teacher.official_contact) {
    text += `📞 <b>Rasmiy aloqa:</b> ${escapeHtmlLimited(teacher.official_contact, 100)}\n`;
  }
  if (teacher.source) {
    text += `\n🔗 <i>Manba: ${escapeHtmlLimited(teacher.source, 100)}</i>`;
  }
  return text;
}

export function formatBookCard(book) {
  let text = `📖 <b>${escapeHtmlLimited(book.title, 180)}</b>\n`;
  if (book.author) {
    text += `✍️ <b>Muallif:</b> ${escapeHtmlLimited(book.author, 120)}\n`;
  }
  if (book.subject_name) {
    text += `📚 <b>Fan:</b> ${escapeHtmlLimited(book.subject_name, 120)}\n`;
  }
  if (book.course) {
    text += `🎓 <b>Kurs:</b> ${book.course}-kurs\n`;
  }
  const safeUrl = getSafeHttpUrl(book.file_url);
  if (safeUrl && escapeHtml(safeUrl).length <= 1000) {
    text += `\n📥 <a href="${escapeHtml(safeUrl)}">Kitobni o'qish / yuklab olish</a>\n`;
  } else {
    text += '\n⚠️ Kitob havolasi mavjud emas yoki ko‘rsatish uchun juda uzun.\n';
  }
  text += `\n🔗 <i>Manba: ${escapeHtmlLimited(book.source || 'FJSTI ARM', 120)}</i>`;
  return text;
}

export function formatServiceCard(service) {
  const title = escapeHtmlLimited(service.title, 180);
  const rawContent = String(service.content ?? '');
  const content = escapeHtmlLimited(rawContent, 1900);
  const contentWasTruncated = escapeHtml(rawContent).length > 1900;
  let text = `📌 <b>${title}</b>\n\n${content}\n\n`;
  if (contentWasTruncated) {
    text += '<i>Matnning qolgan qismi hajm cheklovi sabab ko‘rsatilmagan.</i>\n';
  }
  const safeUrl = getSafeHttpUrl(service.source_url);
  if (safeUrl) {
    const escapedUrl = escapeHtml(safeUrl);
    if (escapedUrl.length <= 1000) {
      text += `🔗 <b>Rasmiy havola:</b> <a href="${escapedUrl}">Havolani ochish</a>\n`;
    }
  }
  const updatedAt = new Date(service.updated_at);
  const dateLabel = Number.isNaN(updatedAt.getTime()) ? 'Noma’lum' : updatedAt.toLocaleDateString('uz-UZ');
  text += `🕒 <i>Oxirgi yangilanish: ${escapeHtml(dateLabel)}</i>`;
  return text;
}

export function formatLibraryBookListItem(book, index) {
  const title = escapeHtmlLimited(String(book.title || 'Nomsiz kitob'), 120);
  const author = escapeHtmlLimited(String(book.author || 'FJSTI ARM'), 80);
  const safeUrl = getSafeHttpUrl(book.file_url);
  const download = !safeUrl
    ? 'Havola mavjud emas yoki xavfsiz emas'
    : safeUrl.length > 250
      ? 'Havola juda uzun, administratorga murojaat qiling'
      : `<a href="${escapeHtml(safeUrl)}">Elektron nusxa</a>`;
  return `${index + 1}. <b>${title}</b> (${author})\n   📥 ${download}\n\n`;
}
