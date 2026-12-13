import { listLessons } from "../../core/platform";
import { str, num, productByTitle, uuid, schoolBy, type AssistantAction } from "./kit";

/** Школа: уроки, потоки, чаты, ученики, сертификаты, продление доступа. */
export const SCHOOL_ACTIONS: AssistantAction[] = [
  {
    name: "add_lesson",
    description: "Добавить следующий урок в клуб или курс (по точному названию товара).",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, lesson_title: { type: "string" } },
      required: ["product_title", "lesson_title"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.product_title);
      const lesson = str(input.lesson_title);
      if (!title || !lesson || lesson.length > 200) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const id = (
        await ctx.db.call("append_lesson", {
          p_bot_id: ctx.botId,
          p_product_id: found.product.id,
          p_title: lesson,
        })
      )[0]?.append_lesson;
      return typeof id === "string" && id
        ? { ok: true, data: { lesson_id: id, product: found.product.title, title: lesson } }
        : { ok: false, reason: "bad_status" };
    },
  },
  {
    name: "list_streams",
    description:
      "Потоки курса (по точному названию товара-клуба): id, название, старт, конец набора, сколько учеников; и уроки с днём открытия (day — день от старта потока или от покупки, null — сразу).",
    input: {
      type: "object",
      properties: { product_title: { type: "string" } },
      required: ["product_title"],
    },
    minRole: "viewer",
    write: false,
    module: "courses",
    run: async (ctx, input) => {
      const title = str(input.product_title);
      if (!title) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const { listStreams } = await import("../../seller/streams");
      const { listLessons } = await import("../../core/platform");
      const lessons = (await listLessons(ctx.db, ctx.botId))
        .filter((l) => l.productId === found.product.id)
        .map((l) => ({ position: l.position, title: l.title, day: l.openDay }));
      return {
        ok: true,
        data: { streams: await listStreams(ctx.db, ctx.botId, found.product.id), lessons },
      };
    },
  },
  {
    name: "add_stream",
    description:
      "Завести поток курса: product_title — точное название товара-клуба, title до 80 знаков, starts_at — старт (ISO с поясом), enroll_until — конец набора (ISO) или пусто (набор до старта). Купившие в набор начинают вместе со старта. До 20 потоков. Откат удалит поток.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        title: { type: "string" },
        starts_at: { type: "string" },
        enroll_until: { type: "string" },
      },
      required: ["product_title", "title", "starts_at"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const title = str(input.title);
      const startsAt = str(input.starts_at);
      const until = str(input.enroll_until);
      const ok = (v: string | null) => v !== null && !Number.isNaN(Date.parse(v));
      if (!ptitle || !title || !ok(startsAt) || (until !== null && !ok(until)))
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { addStream } = await import("../../seller/streams");
      const r = await addStream(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        title,
        startsAt: new Date(startsAt!).toISOString(),
        enrollUntil: until ? new Date(until).toISOString() : null,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: { id: r.id } } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const id = str((e.output as { id?: unknown } | null)?.id);
      if (!id) return false;
      const { deleteStream } = await import("../../seller/streams");
      return deleteStream(ctx.db, ctx.botId, id);
    },
  },
  {
    name: "delete_stream",
    description:
      "Удалить поток курса по id (из list_streams). Его ученики переходят в следующий набор или идут от покупки. Откат вернёт поток.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, id: { type: "string" } },
      required: ["product_title", "id"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const id = str(input.id);
      if (!ptitle || !id) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { deleteStream, listStreams } = await import("../../seller/streams");
      const before = (await listStreams(ctx.db, ctx.botId, found.product.id)).find(
        (x) => x.id === id,
      );
      if (!before) return { ok: false, reason: "not_found" };
      const gone = await deleteStream(ctx.db, ctx.botId, id);
      return gone
        ? {
            ok: true,
            data: { deleted: true },
            before: {
              productId: found.product.id,
              title: before.title,
              startsAt: before.startsAt,
              enrollUntil: before.enrollUntil,
            },
          }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const b = e.before as {
        productId?: unknown;
        title?: unknown;
        startsAt?: unknown;
        enrollUntil?: unknown;
      } | null;
      const productId = str(b?.productId);
      const title = str(b?.title);
      const startsAt = str(b?.startsAt);
      if (!productId || !title || !startsAt) return false;
      const { addStream } = await import("../../seller/streams");
      const r = await addStream(ctx.db, {
        botId: ctx.botId,
        productId,
        title,
        startsAt,
        enrollUntil: str(b?.enrollUntil),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_lesson_day",
    description:
      "День открытия урока курса: product_title — точное название товара-клуба, position — номер урока, day — день от старта потока (или от покупки без потока), 0..365; 0 — сразу. Откат вернёт прежний день.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        position: { type: "integer", minimum: 1 },
        day: { type: "integer", minimum: 0, maximum: 365 },
      },
      required: ["product_title", "position", "day"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const position = num(input.position);
      const day = num(input.day);
      if (!ptitle || position === null || day === null || !Number.isInteger(day))
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listLessons } = await import("../../core/platform");
      const lesson = (await listLessons(ctx.db, ctx.botId)).find(
        (l) => l.productId === found.product.id && l.position === position,
      );
      if (!lesson) return { ok: false, reason: "not_found" };
      const { setLessonDay } = await import("../../seller/streams");
      const r = await setLessonDay(ctx.db, {
        botId: ctx.botId,
        lessonId: lesson.id,
        day,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { lesson: lesson.title, day },
            before: { lessonId: lesson.id, day: lesson.openDay },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { lessonId?: unknown; day?: unknown } | null;
      const lessonId = str(b?.lessonId);
      if (!lessonId) return false;
      const { setLessonDay } = await import("../../seller/streams");
      const r = await setLessonDay(ctx.db, {
        botId: ctx.botId,
        lessonId,
        day: typeof b?.day === "number" ? b.day : null,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_club_chat",
    description:
      "Закрытый чат клуба: product_title — точное название товара-клуба, chat_id — id группы «-100…» или @имя, пустая строка убирает чат. Бот магазина должен быть админом чата с правом приглашать и банить. Ученик с доступом получает одноразовую ссылку, после конца доступа бот убирает его из чата. Откат вернёт прежний чат.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, chat_id: { type: "string" } },
      required: ["product_title", "chat_id"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      if (!ptitle || typeof input.chat_id !== "string") return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { clubChatOf, setClubChat } = await import("../../seller/streams");
      const before = await clubChatOf(ctx.db, ctx.botId, found.product.id);
      const r = await setClubChat(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        chatId: input.chat_id.trim() || null,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { chat_id: input.chat_id.trim() || null },
            before: { productId: found.product.id, chatId: before },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; chatId?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId) return false;
      const { setClubChat } = await import("../../seller/streams");
      const r = await setClubChat(ctx.db, {
        botId: ctx.botId,
        productId,
        chatId: str(b?.chatId),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_stream_chat",
    description:
      "Свой закрытый чат потока (вместо чата клуба для учеников этого потока): product_title — точное название товара-клуба, id — поток из list_streams, chat_id — «-100…» или @имя, пустая строка убирает. Откат вернёт прежний чат.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        id: { type: "string" },
        chat_id: { type: "string" },
      },
      required: ["product_title", "id", "chat_id"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const id = str(input.id);
      if (!ptitle || !id || typeof input.chat_id !== "string")
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listStreams, setStreamChat } = await import("../../seller/streams");
      const stream = (await listStreams(ctx.db, ctx.botId, found.product.id)).find(
        (x) => x.id === id,
      );
      if (!stream) return { ok: false, reason: "not_found" };
      const r = await setStreamChat(ctx.db, {
        botId: ctx.botId,
        streamId: id,
        chatId: input.chat_id.trim() || null,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { stream: stream.title, chat_id: input.chat_id.trim() || null },
            before: { streamId: id, chatId: stream.chatId },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { streamId?: unknown; chatId?: unknown } | null;
      const streamId = str(b?.streamId);
      if (!streamId) return false;
      const { setStreamChat } = await import("../../seller/streams");
      const r = await setStreamChat(ctx.db, {
        botId: ctx.botId,
        streamId,
        chatId: str(b?.chatId),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_lesson_content",
    description:
      "Текст и ссылка урока курса: product_title — точное название товара-клуба, position — номер урока, body — текст до 4000 знаков, link — https-ссылка на видео или документ; пустая строка убирает. Ученик видит их в кабинете, когда урок открылся. Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        position: { type: "integer", minimum: 1 },
        body: { type: "string" },
        link: { type: "string" },
      },
      required: ["product_title", "position"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const position = num(input.position);
      if (!ptitle || position === null) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listLessons } = await import("../../core/platform");
      const lesson = (await listLessons(ctx.db, ctx.botId)).find(
        (l) => l.productId === found.product.id && l.position === position,
      );
      if (!lesson) return { ok: false, reason: "not_found" };
      const { setLessonContent } = await import("../../seller/streams");
      const r = await setLessonContent(ctx.db, {
        botId: ctx.botId,
        lessonId: lesson.id,
        body: input.body === undefined ? lesson.body : str(input.body),
        link: input.link === undefined ? lesson.link : str(input.link),
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { lesson: lesson.title },
            before: { lessonId: lesson.id, body: lesson.body, link: lesson.link },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { lessonId?: unknown; body?: unknown; link?: unknown } | null;
      const lessonId = str(b?.lessonId);
      if (!lessonId) return false;
      const { setLessonContent } = await import("../../seller/streams");
      const r = await setLessonContent(ctx.db, {
        botId: ctx.botId,
        lessonId,
        body: str(b?.body),
        link: str(b?.link),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_lesson_quiz",
    description:
      "Тест к уроку курса (как в v3): product_title — точное название товара-клуба, position — номер урока, questions — до 10 вопросов {text, options (2–6 вариантов), correct — номера верных вариантов с 1, один или несколько}, pass — порог в процентах (по умолчанию 70), max_attempts — сколько попыток (1–20, без него — без лимита), pause_min — пауза между попытками в минутах (1–1440). remove: true убирает тест. Ученик проходит тест в чате бота, урок засчитывает только пройденный тест. Откат вернёт прежний тест.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        position: { type: "integer", minimum: 1 },
        questions: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              options: { type: "array", items: { type: "string" }, maxItems: 6 },
              correct: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 6 },
            },
            required: ["text", "options", "correct"],
          },
        },
        pass: { type: "integer", minimum: 1, maximum: 100 },
        max_attempts: { type: "integer", minimum: 1, maximum: 20 },
        pause_min: { type: "integer", minimum: 1, maximum: 1440 },
        remove: { type: "boolean" },
      },
      required: ["product_title", "position"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const position = num(input.position);
      if (!ptitle || position === null) return { ok: false, reason: "bad_input" };
      const remove = input.remove === true;
      const questions = Array.isArray(input.questions) ? input.questions : [];
      if (!remove && questions.length === 0) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const lesson = (await listLessons(ctx.db, ctx.botId)).find(
        (l) => l.productId === found.product.id && l.position === position,
      );
      if (!lesson) return { ok: false, reason: "not_found" };
      const quiz = remove
        ? null
        : {
            questions: questions.map((q) => {
              const x = (q ?? {}) as Record<string, unknown>;
              return {
                text: str(x.text),
                options: Array.isArray(x.options) ? x.options.map((o) => str(o)) : [],
                // Помощник считает варианты с 1, тест хранит с 0.
                correct: Array.isArray(x.correct)
                  ? x.correct.map((n) => Number(n) - 1).filter((n) => Number.isInteger(n))
                  : [],
              };
            }),
            pass: num(input.pass) ?? 70,
            ...(num(input.max_attempts) !== null ? { maxAttempts: num(input.max_attempts) } : {}),
            ...(num(input.pause_min) !== null ? { pauseMin: num(input.pause_min) } : {}),
          };
      const { setLessonQuiz } = await import("../../seller/streams");
      const r = await setLessonQuiz(ctx.db, {
        botId: ctx.botId,
        lessonId: lesson.id,
        quiz,
        by: `assistant:${ctx.actor}`,
      });
      if (!r.ok)
        return {
          ok: false,
          reason: r.code === "bad_quiz" ? `bad_quiz: вопрос ${r.question ?? 1}` : r.code,
        };
      return {
        ok: true,
        data: { lesson: lesson.title, questions: r.quiz?.questions.length ?? 0 },
        before: { lessonId: lesson.id, quiz: lesson.quiz },
      };
    },
    undo: async (ctx, e) => {
      const b = e.before as { lessonId?: unknown; quiz?: unknown } | null;
      const lessonId = str(b?.lessonId);
      if (!lessonId) return false;
      const { setLessonQuiz } = await import("../../seller/streams");
      const r = await setLessonQuiz(ctx.db, {
        botId: ctx.botId,
        lessonId,
        quiz: b?.quiz ?? null,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "list_lessons",
    description: "Уроки школы: номер урока, номер товара (курса или клуба), название, позиция.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "courses",
    run: async (ctx) => ({ ok: true, data: await listLessons(ctx.db, ctx.botId) }),
  },
  {
    name: "student_card",
    description:
      "Карточка ученика по buyer_id (из buyer_card): имя, язык, сколько уроков пройдено, срок доступа, сертификат и все доступы с номерами (access_id для extend_access).",
    input: {
      type: "object",
      properties: { buyer_id: { type: "string" } },
      required: ["buyer_id"],
    },
    minRole: "viewer",
    write: false,
    module: "courses",
    run: async (ctx, input) => {
      const buyerId = uuid(input.buyer_id);
      if (!buyerId) return { ok: false, reason: "bad_input" };
      const card = (
        await ctx.db.call("student_card", { p_bot_id: ctx.botId, p_buyer_id: buyerId })
      )[0]?.student_card;
      if (!card) return { ok: false, reason: "not_found" };
      const access = await ctx.db.call("student_accesses", {
        p_bot_id: ctx.botId,
        p_buyer_id: buyerId,
      });
      return { ok: true, data: { ...(card as object), access } };
    },
  },
  {
    name: "school_action",
    description:
      "Ученик и урок (lesson_id из list_lessons): homework — сдать домашку за ученика (текст в body), reset_quiz — сбросить тест, pause_quiz — поставить тест на паузу.",
    input: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["homework", "reset_quiz", "pause_quiz"] },
        buyer_id: { type: "string" },
        lesson_id: { type: "string" },
        body: { type: "string" },
      },
      required: ["action", "buyer_id", "lesson_id"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const buyerId = uuid(input.buyer_id);
      const lessonId = uuid(input.lesson_id);
      const action = input.action;
      const body = str(input.body);
      if (!buyerId || !lessonId) return { ok: false, reason: "bad_input" };
      const base = { p_bot_id: ctx.botId, p_buyer_id: buyerId, p_lesson_id: lessonId };
      if (action === "homework") {
        if (!body || body.length > 4000) return { ok: false, reason: "bad_input" };
        // Ответ — следующий урок; после последнего его нет, это тоже «сдано».
        const next = (
          await ctx.db.call("submit_homework", { ...base, p_body: body, p_by: schoolBy(ctx) })
        )[0]?.submit_homework;
        return { ok: true, data: { submitted: true, next_lesson_id: next ?? null } };
      }
      if (action === "reset_quiz" || action === "pause_quiz") {
        await ctx.db.call(action, { ...base, p_by: schoolBy(ctx) });
        return { ok: true, data: { action } };
      }
      return { ok: false, reason: "bad_input" };
    },
  },
  {
    name: "issue_certificate",
    description:
      "Выдать сертификат ученику (buyer_id) за курс (точное название товара) на имя holder. Только когда пройдены все уроки курса; один на ученика и курс.",
    input: {
      type: "object",
      properties: {
        buyer_id: { type: "string" },
        product_title: { type: "string" },
        holder: { type: "string" },
      },
      required: ["buyer_id", "product_title", "holder"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const buyerId = uuid(input.buyer_id);
      const title = str(input.product_title);
      const holder = str(input.holder);
      if (!buyerId || !title || !holder || holder.length > 120)
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const issued = (
        await ctx.db.call("issue_certificate", {
          p_bot_id: ctx.botId,
          p_buyer_id: buyerId,
          p_product_id: found.product.id,
          p_holder: holder,
        })
      )[0]?.issue_certificate;
      if (typeof issued !== "string" || !issued) return { ok: false, reason: "bad_status" };
      // Код проверки (154): ученик получает ссылку /cert/<код> в уведомлении.
      const code = (
        await ctx.db.call("certificate_code_of", {
          p_bot_id: ctx.botId,
          p_buyer_id: buyerId,
          p_product_id: found.product.id,
        })
      )[0]?.certificate_code_of;
      return {
        ok: true,
        data: {
          holder: issued,
          product: found.product.title,
          ...(typeof code === "string" ? { code } : {}),
        },
      };
    },
  },
  {
    name: "extend_access",
    description:
      "Продлить доступ ученика (access_id из student_card) до даты ends_at (ISO, например 2026-12-31T23:59:00+05:00).",
    input: {
      type: "object",
      properties: { access_id: { type: "string" }, ends_at: { type: "string" } },
      required: ["access_id", "ends_at"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const accessId = uuid(input.access_id);
      const raw = str(input.ends_at);
      const at = raw ? new Date(raw) : null;
      if (!accessId || !at || Number.isNaN(at.getTime())) return { ok: false, reason: "bad_input" };
      const id = (
        await ctx.db.call("extend_access", {
          p_bot_id: ctx.botId,
          p_access_id: accessId,
          p_ends_at: at.toISOString(),
          p_by: schoolBy(ctx),
        })
      )[0]?.extend_access;
      return typeof id === "string" && id
        ? { ok: true, data: { access_id: id, ends_at: at.toISOString() } }
        : { ok: false, reason: "bad_status" };
    },
  },
  {
    name: "list_lives",
    description:
      "Эфиры курса (по точному названию товара-клуба): id, поток (stream_id, пусто — для всех учеников), название, начало, длительность в минутах, ссылка, запись.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" } },
      required: ["product_title"],
    },
    minRole: "viewer",
    write: false,
    module: "courses",
    run: async (ctx, input) => {
      const title = str(input.product_title);
      if (!title) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const { listLives } = await import("../../seller/lives");
      return { ok: true, data: { lives: await listLives(ctx.db, ctx.botId, found.product.id) } };
    },
  },
  {
    name: "save_live",
    description:
      "Записать эфир курса: product_title — точное название товара-клуба, id — эфир из list_lives для правки (пусто — новый), title до 200 знаков, starts_at — начало (ISO с поясом), duration_min — длительность 15–720 (пусто — 3 часа), link и recording — ссылки https (можно позже), stream_id — поток из list_streams (пусто — для всех учеников). Ученикам приходят напоминания за сутки и за час, ссылка открывается за 15 минут до начала. До 30 эфиров. Откат вернёт прежний эфир или удалит новый.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        id: { type: "string" },
        title: { type: "string" },
        starts_at: { type: "string" },
        duration_min: { type: "integer", minimum: 15, maximum: 720 },
        link: { type: "string" },
        recording: { type: "string" },
        stream_id: { type: "string" },
      },
      required: ["product_title", "title", "starts_at"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const title = str(input.title);
      const startsAt = str(input.starts_at);
      const given = str(input.id);
      const id = given ? uuid(given) : crypto.randomUUID();
      const streamId = str(input.stream_id) ? uuid(input.stream_id) : null;
      if (
        !ptitle ||
        !title ||
        !id ||
        !startsAt ||
        Number.isNaN(Date.parse(startsAt)) ||
        (str(input.stream_id) && !streamId)
      )
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listLives, saveLive } = await import("../../seller/lives");
      const before = (await listLives(ctx.db, ctx.botId, found.product.id)).find(
        (l) => l.id === id,
      );
      if (given && !before) return { ok: false, reason: "not_found" };
      const r = await saveLive(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        streamId,
        id,
        title,
        startsAt: new Date(startsAt).toISOString(),
        durationMin: num(input.duration_min),
        link: str(input.link),
        recording: str(input.recording),
        by: `assistant:${ctx.actor}`,
      });
      if (!r.ok) return { ok: false, reason: r.code };
      return {
        ok: true,
        data: { id },
        before: { productId: found.product.id, id, live: before ?? null },
      };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; id?: unknown; live?: unknown } | null;
      const productId = str(b?.productId);
      const id = str(b?.id);
      if (!productId || !id) return false;
      const { deleteLive, saveLive } = await import("../../seller/lives");
      const live = b?.live as import("../../seller/lives").CourseLive | null;
      if (!live) return deleteLive(ctx.db, ctx.botId, id);
      const r = await saveLive(ctx.db, {
        botId: ctx.botId,
        productId,
        ...live,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "delete_live",
    description:
      "Удалить эфир курса по id (из list_lives). Откат вернёт эфир с той же ссылкой и записью.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, id: { type: "string" } },
      required: ["product_title", "id"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const id = uuid(input.id);
      if (!ptitle || !id) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { deleteLive, listLives } = await import("../../seller/lives");
      const before = (await listLives(ctx.db, ctx.botId, found.product.id)).find(
        (l) => l.id === id,
      );
      if (!before) return { ok: false, reason: "not_found" };
      const gone = await deleteLive(ctx.db, ctx.botId, id);
      return gone
        ? {
            ok: true,
            data: { deleted: true },
            before: { productId: found.product.id, live: before },
          }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; live?: unknown } | null;
      const productId = str(b?.productId);
      const live = b?.live as import("../../seller/lives").CourseLive | null;
      if (!productId || !live) return false;
      const { saveLive } = await import("../../seller/lives");
      const r = await saveLive(ctx.db, {
        botId: ctx.botId,
        productId,
        ...live,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
];
