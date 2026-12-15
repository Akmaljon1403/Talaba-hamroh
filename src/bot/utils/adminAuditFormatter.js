const LABELS = {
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

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatEvent(event) {
  const dateValue = new Date(event.created_at);
  const date = Number.isNaN(dateValue.getTime()) ? 'Sana noma’lum' : dateValue.toLocaleString('uz-UZ');
  const target = event.target_id ? `\n   Nishon: <code>${escapeHtml(event.target_id)}</code>` : '';
  const role = event.metadata?.role ? `\n   Rol: <b>${escapeHtml(event.metadata.role)}</b>` : '';
  const recipients = Number.isFinite(Number(event.metadata?.recipient_count))
    ? `\n   Qabul qiluvchilar: ${Number(event.metadata.recipient_count)}`
    : '';
  const title = event.metadata?.title ? `\n   Nomi: ${escapeHtml(event.metadata.title)}` : '';
  const entity = event.metadata?.entity ? `\n   Tur: ${escapeHtml(event.metadata.entity)}` : '';
  const field = event.metadata?.field ? `\n   Maydon: ${escapeHtml(event.metadata.field)}` : '';
  const action = LABELS[event.action] || event.action || 'Noma’lum amal';
  return `• <b>${escapeHtml(action)}</b>\n   Bajaruvchi: <code>${escapeHtml(event.actor_telegram_id)}</code>${target}${role}${recipients}${title}${entity}${field}\n   <i>${escapeHtml(date)}</i>`;
}

/**
 * Formats audit entries without slicing through Telegram HTML markup.
 * Entries are included atomically, and omitted-entry count is shown when needed.
 */
export function formatAdminAuditEvents(events, maxLength = 3900) {
  const limit = Number.isInteger(maxLength) ? Math.max(300, Math.min(maxLength, 3900)) : 3900;
  const header = '📜 <b>Administratorlar audit jurnali</b>\n\n';
  if (!Array.isArray(events) || events.length === 0) {
    return header + 'Hozircha qayd etilgan amallar yo‘q.';
  }

  const entries = events.map(formatEvent);
  const included = [];
  for (const entry of entries) {
    const candidate = header + included.concat(entry).join('\n\n');
    if (candidate.length > limit) break;
    included.push(entry);
  }

  let omitted = entries.length - included.length;
  let output = header + included.join('\n\n');
  while (omitted > 0) {
    const notice = `${included.length ? '\n\n' : ''}<i>Yana ${omitted} ta hodisa ko‘rsatilmagan. Yangiroq yozuvlar yuqorida.</i>`;
    if (output.length + notice.length <= limit) {
      output += notice;
      break;
    }
    if (!included.length) break;
    included.pop();
    omitted = entries.length - included.length;
    output = header + included.join('\n\n');
  }
  return output;
}
