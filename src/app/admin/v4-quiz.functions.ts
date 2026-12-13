import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { QUIZ_MAX_OPTIONS, QUIZ_MAX_QUESTIONS } from "@/core/quiz/pure";

/** Квиз-подбор v4 (126): модуль quiz; просмотр — любая роль, правка — от менеджера. */
export const v4ProductQuizFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("quiz", undefined, { v4: true });
  const { quizOf } = await import("@/v4/core/quiz");
  const { v4DbOf } = await import("@/v4/core/db");
  return quizOf(v4DbOf(ctx), ctx.tenant.id);
});

const option = z.object({
  label: z.string().max(40),
  tags: z.array(z.string().max(60)).max(10),
});

export const v4SaveProductQuizFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        intro: z.string().max(500),
        questions: z
          .array(
            z.object({ text: z.string().max(300), options: z.array(option).max(QUIZ_MAX_OPTIONS) }),
          )
          .max(QUIZ_MAX_QUESTIONS),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("quiz", "manager", { v4: true });
    const { setQuiz } = await import("@/v4/core/quiz");
    const { v4DbOf } = await import("@/v4/core/db");
    return setQuiz(v4DbOf(ctx), ctx.tenant.id, data);
  });
