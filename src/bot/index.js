import { Bot } from 'grammy';
import { config } from '../config/env.js';
import { authMiddleware } from './middlewares/auth.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { getActiveWorkflowStates, deleteWorkflowState } from '../db/queries/workflowStates.js';

import { handleStart, handleHelp, handleCancel } from './handlers/start.js';
import {
  handleAbout,
  handleAboutLeadership,
  handleAboutFaculties,
  handleAboutContacts,
  handleAboutLinks
} from './handlers/about.js';
import {
  handleLocations,
  handleBasesPagination,
  handleBaseDetail
} from './handlers/locations.js';
import {
  handleTeachers,
  handleDepartmentsPagination,
  handleDepartmentDetail
} from './handlers/teachers.js';
import {
  handleSchedule,
  handleCourseSchedule,
  handleScheduleDetail
} from './handlers/schedule.js';
import {
  handleLibrary,
  handleLibraryCourse
} from './handlers/library.js';
import {
  handleServices,
  handleServiceDetail
} from './handlers/services.js';
import {
  handleSearchPrompt,
  executeSearch
} from './handlers/search.js';
import {
  handleFeedbackPrompt,
  processFeedbackMessage
} from './handlers/feedback.js';
import {
  handleAdminPanel,
  handleAdminStats,
  handleAdminUnanswered,
  handleAdminResolveUq,
  handleAdminFeedback,
  handleAdminMarkFeedback,
  handleAdminBroadcastPrompt,
  handleAdminBroadcastStatus,
  handleAdminCancelBroadcast,
  handleAdminManage,
  handleAdminRolePrompt,
  handleAdminAuditLog,
  handleAdminAddBookPrompt,
  handleAdminAddTeacherPrompt,
  processAdminInput
} from './handlers/admin.js';
import {
  handleAdminEditData,
  handleAdminEditList,
  handleAdminEditRecord,
  handleAdminEditField,
  handleAdminEditCancel,
  processAdminEditInput
} from './handlers/adminEdit.js';
import {
  handleSupportPrompt,
  handleAdminSupportInbox,
  handleSupportView,
  handleSupportReply,
  handleSupportClose,
  processSupportMessage,
  cancelSupportMode
} from './handlers/support.js';

export function createBot(token = config.botToken) {
  if (!token) {
    throw new Error('Telegram bot tokeni ko\'rsatilmagan.');
  }

  // Bound Telegram API requests so a stalled HTTP request cannot leave handlers pending indefinitely.
  // Long polling uses a 30-second getUpdates wait, so keep the client timeout above that value.
  const bot = new Bot(token, { client: { timeoutSeconds: 45 } });

  // Log response timing for user-facing sends without logging message text, tokens, or user data.
  bot.api.config.use(async (previous, method, payload, signal) => {
    const shouldTrace = method === 'sendMessage' || method === 'answerCallbackQuery';
    const startedAt = Date.now();

    if (shouldTrace) {
      console.info(`[TELEGRAM API] begin method=${method}`);
    }

    try {
      const result = await previous(method, payload, signal);
      if (shouldTrace) {
        console.info(`[TELEGRAM API] success method=${method} elapsed_ms=${Date.now() - startedAt}`);
      }
      return result;
    } catch (error) {
      console.error(
        `[TELEGRAM API] failure method=${method} elapsed_ms=${Date.now() - startedAt} code=${error?.error_code || 'network_or_unknown'} error=${error?.description || error?.message || String(error)}`
      );
      throw error;
    }
  });

  // Global error handler
  bot.catch(errorHandler);

  // Diagnostic middleware: log update arrival without logging message contents or user data.
  bot.use(async (ctx, next) => {
    const update = ctx.update;
    const updateType = update.message
      ? (update.message.text !== undefined ? 'message:text' : 'message:other')
      : update.callback_query
        ? 'callback_query'
        : update.edited_message
          ? 'edited_message'
          : update.inline_query
            ? 'inline_query'
            : Object.keys(update).find((key) => key !== 'update_id') || 'unknown';

    console.info(`[UPDATE RECEIVED] update_id=${update.update_id} type=${updateType}`);
    await next();
  });

  // Auth & tracking middleware
  bot.use(authMiddleware);

  // Load all active text-entry modes in one query instead of querying each handler separately.
  bot.use(async (ctx, next) => {
    if (ctx.from?.id && ctx.message?.text !== undefined) {
      ctx.workflowStates = await getActiveWorkflowStates(ctx.from.id);
      const menuNavigation = new Set([
        '🏛 Institut haqida',
        '📍 Manzil va xonalar',
        '👨‍🏫 O‘qituvchilar',
        '📚 Elektron kutubxona',
        '📅 O‘quv jadvali',
        '💡 Talaba xizmatlari',
        '🔍 Qidiruv',
        '✍️ Fikr bildirish',
        '🆘 Administratordan yordam',
        '⚙️ Admin boshqaruvi'
      ]);
      if (menuNavigation.has(ctx.message.text)) {
        await deleteWorkflowState(ctx.from.id);
        ctx.workflowStates = {};
      }
    }
    await next();
  });

  // Commands
  bot.command('start', async (ctx) => {
    if (ctx.from?.id) await deleteWorkflowState(ctx.from.id);
    await handleStart(ctx);
  });
  bot.command('help', handleHelp);
  bot.command('cancel', async (ctx) => {
    if (await processAdminInput(ctx)) return;
    if (await processAdminEditInput(ctx)) return;
    if (await cancelSupportMode(ctx)) return;
    if (await processFeedbackMessage(ctx)) return;
    await handleCancel(ctx);
  });
  bot.command('admin', handleAdminPanel);

  // Main menu text handlers
  bot.hears('🏛 Institut haqida', handleAbout);
  bot.hears('📍 Manzil va xonalar', handleLocations);
  bot.hears('👨‍🏫 O‘qituvchilar', handleTeachers);
  bot.hears('📚 Elektron kutubxona', handleLibrary);
  bot.hears('📅 O‘quv jadvali', handleSchedule);
  bot.hears('💡 Talaba xizmatlari', handleServices);
  bot.hears('🔍 Qidiruv', handleSearchPrompt);
  bot.hears('✍️ Fikr bildirish', handleFeedbackPrompt);
  bot.hears('🆘 Administratordan yordam', handleSupportPrompt);
  bot.hears('⚙️ Admin boshqaruvi', handleAdminPanel);
  bot.hears('❌ Bekor qilish', async (ctx) => {
    if (await processAdminInput(ctx)) return;
    if (await processAdminEditInput(ctx)) return;
    if (await cancelSupportMode(ctx)) return;
    if (await processFeedbackMessage(ctx)) return;
    await handleCancel(ctx);
  });

  // Inline callback query routers
  bot.callbackQuery('menu_home', async (ctx) => {
    if (ctx.from?.id) await deleteWorkflowState(ctx.from.id);
    await ctx.answerCallbackQuery();
    await handleStart(ctx);
  });

  bot.callbackQuery('noop', async (ctx) => {
    await ctx.answerCallbackQuery();
  });

  // About callbacks
  bot.callbackQuery('about_main', handleAbout);
  bot.callbackQuery('about_leadership', handleAboutLeadership);
  bot.callbackQuery('about_faculties', handleAboutFaculties);
  bot.callbackQuery('about_contacts', handleAboutContacts);
  bot.callbackQuery('about_links', handleAboutLinks);

  // Locations callbacks
  bot.callbackQuery('locations_main', handleLocations);
  bot.callbackQuery(/^bases:page:(\d+)$/, async (ctx) => {
    const page = parseInt(ctx.match[1], 10);
    await handleBasesPagination(ctx, page);
  });
  bot.callbackQuery(/^base_detail:(\d+)$/, async (ctx) => {
    const baseId = parseInt(ctx.match[1], 10);
    await handleBaseDetail(ctx, baseId);
  });
  bot.callbackQuery('search_room_prompt', handleSearchPrompt);

  // Teachers callbacks
  bot.callbackQuery('teachers_main', handleTeachers);
  bot.callbackQuery(/^depts:([a-z]+):page:(\d+)$/, async (ctx) => {
    const level = ctx.match[1];
    const page = parseInt(ctx.match[2], 10);
    await handleDepartmentsPagination(ctx, level, page);
  });
  bot.callbackQuery(/^dept_detail:(\d+)$/, async (ctx) => {
    const deptId = parseInt(ctx.match[1], 10);
    await handleDepartmentDetail(ctx, deptId);
  });
  bot.callbackQuery('search_teacher_prompt', handleSearchPrompt);

  // Schedule callbacks
  bot.callbackQuery('schedule_main', handleSchedule);
  bot.callbackQuery(/^sched_course:(\d+)$/, async (ctx) => {
    const course = parseInt(ctx.match[1], 10);
    await handleCourseSchedule(ctx, course);
  });
  bot.callbackQuery(/^sched_detail:(\d+)$/, async (ctx) => {
    const calId = parseInt(ctx.match[1], 10);
    await handleScheduleDetail(ctx, calId);
  });

  // Library callbacks
  bot.callbackQuery('library_main', handleLibrary);
  bot.callbackQuery(/^lib_course:(\d+)(?::(\d+))?$/, async (ctx) => {
    const course = parseInt(ctx.match[1], 10);
    const page = ctx.match[2] ? parseInt(ctx.match[2], 10) : 1;
    await handleLibraryCourse(ctx, course, page);
  });
  bot.callbackQuery('search_book_prompt', handleSearchPrompt);

  // Services callbacks
  bot.callbackQuery('services_main', handleServices);
  bot.callbackQuery(/^service_detail:([a-z_]+)$/, async (ctx) => {
    const cat = ctx.match[1];
    await handleServiceDetail(ctx, cat);
  });

  // Search callback
  bot.callbackQuery('search_prompt', handleSearchPrompt);

  // Admin callbacks
  bot.callbackQuery('admin_panel', handleAdminPanel);
  bot.callbackQuery('admin_stats', handleAdminStats);
  bot.callbackQuery('admin_unanswered', handleAdminUnanswered);
  bot.callbackQuery(/^admin_resolve_uq:(\d+)$/, async (ctx) => {
    const uqId = parseInt(ctx.match[1], 10);
    await handleAdminResolveUq(ctx, uqId);
  });
  bot.callbackQuery('admin_feedback', handleAdminFeedback);
  bot.callbackQuery(/^admin_mark_feedback:(\d+)$/, async (ctx) => {
    const feedbackId = parseInt(ctx.match[1], 10);
    await handleAdminMarkFeedback(ctx, feedbackId);
  });
  bot.callbackQuery('admin_broadcast', handleAdminBroadcastPrompt);
  bot.callbackQuery('admin_broadcast_status', handleAdminBroadcastStatus);
  bot.callbackQuery('admin_manage', handleAdminManage);
  bot.callbackQuery('admin_audit_log', handleAdminAuditLog);
  bot.callbackQuery('admin_role_add', (ctx) => handleAdminRolePrompt(ctx, 'add'));
  bot.callbackQuery('admin_role_remove', (ctx) => handleAdminRolePrompt(ctx, 'remove'));
  bot.callbackQuery(/^admin_broadcast_cancel:(\d+)$/, async (ctx) => {
    await handleAdminCancelBroadcast(ctx, Number(ctx.match[1]));
  });
  bot.callbackQuery('admin_add_book', handleAdminAddBookPrompt);
  bot.callbackQuery('admin_add_teacher', handleAdminAddTeacherPrompt);
  bot.callbackQuery('admin_support_inbox', handleAdminSupportInbox);
  bot.callbackQuery(/^support_view:(\d+)$/, async (ctx) => {
    await handleSupportView(ctx, parseInt(ctx.match[1], 10));
  });
  bot.callbackQuery(/^support_reply:(\d+)$/, async (ctx) => {
    await handleSupportReply(ctx, parseInt(ctx.match[1], 10));
  });
  bot.callbackQuery(/^support_close:(\d+)$/, async (ctx) => {
    await handleSupportClose(ctx, parseInt(ctx.match[1], 10));
  });
  bot.callbackQuery('admin_edit_data', handleAdminEditData);
  bot.callbackQuery(/^admin_edit_list:([a-z]+):(\d+)$/, async (ctx) => {
    await handleAdminEditList(ctx, ctx.match[1], parseInt(ctx.match[2], 10));
  });
  bot.callbackQuery(/^admin_edit_item:([a-z]+):(\d+)$/, async (ctx) => {
    await handleAdminEditRecord(ctx, ctx.match[1], parseInt(ctx.match[2], 10));
  });
  bot.callbackQuery(/^admin_edit_field:([a-z]+):(\d+):([a-z_]+)$/, async (ctx) => {
    await handleAdminEditField(ctx, ctx.match[1], parseInt(ctx.match[2], 10), ctx.match[3]);
  });
  bot.callbackQuery('admin_edit_cancel', handleAdminEditCancel);

  // Generic text message handler
  bot.on('message:text', async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;

    // Administrator text-entry workflows are persisted and mutually exclusive with support reply mode.
    const adminInputHandled = await processAdminInput(ctx);
    if (adminInputHandled) return;

    // Resolve an active administrator data-edit field before support or search.
    const adminEditHandled = await processAdminEditInput(ctx);
    if (adminEditHandled) return;

    const supportHandled = await processSupportMessage(ctx);
    if (supportHandled) return;

    // Feedback input state is persisted in PostgreSQL and expires automatically.
    const feedbackHandled = await processFeedbackMessage(ctx);
    if (feedbackHandled) return;

    // Default: treat as search query!
    await executeSearch(ctx, ctx.message.text);
  });

  return bot;
}
