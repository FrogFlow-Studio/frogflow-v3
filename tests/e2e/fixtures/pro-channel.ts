/** Канал на выбор в Pro (seed/pro-channel.ts, pro-channel.spec.ts): свой магазин у каждого проекта Playwright. */
const shop = (n: number, project: string) => ({
  id: `e2e2312c-0000-4000-8000-00000000000${n}`,
  name: `Канал Pro ${project}`,
  slug: `e2e-pro-channel-${project}`,
  login: `e2e_prochannel_${project}`,
});
export const PROCH_PASSWORD = "e2e-prochannel-pass-123";
export const PROCH_SHOPS = {
  desktop: { pro: shop(1, "desktop"), basic: shop(2, "desktop-basic") },
  phone: { pro: shop(3, "phone"), basic: shop(4, "phone-basic") },
} as const;
