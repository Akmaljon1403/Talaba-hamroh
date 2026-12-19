import { InlineKeyboard } from 'grammy';
import { canAdmin } from '../utils/adminPermissions.js';

export function getAdminKeyboard(ctx) {
  const kb = new InlineKeyboard();
  if (canAdmin(ctx, 'dashboard.read')) kb.text('📊 Statistika', 'admin_stats');
  if (canAdmin(ctx, 'unanswered.manage')) kb.text('❓ Javobsiz savollar', 'admin_unanswered');
  if (canAdmin(ctx, 'dashboard.read') || canAdmin(ctx, 'unanswered.manage')) kb.row();

  if (canAdmin(ctx, 'content.manage')) kb.text('✏️ Ma’lumotlarni tahrirlash', 'admin_edit_data').row();
  if (canAdmin(ctx, 'feedback.manage')) kb.text('💬 Foydalanuvchi fikrlari', 'admin_feedback').row();
  if (canAdmin(ctx, 'support.manage')) kb.text('🆘 Yordam so‘rovlari', 'admin_support_inbox').row();
  if (canAdmin(ctx, 'broadcast.manage')) {
    kb.text('📢 E\'lon yuborish', 'admin_broadcast')
      .text('📬 E’lonlar holati', 'admin_broadcast_status').row();
  }
  if (canAdmin(ctx, 'admin.manage')) kb.text('🛡 Administratorlar', 'admin_manage').row();
  if (canAdmin(ctx, 'content.manage')) {
    kb.text('➕ Yangi kitob qo‘shish', 'admin_add_book')
      .text('👨‍🏫 O‘qituvchi qo‘shish', 'admin_add_teacher').row();
  }
  return kb.text('🏠 Asosiy menyu', 'menu_home');
}
