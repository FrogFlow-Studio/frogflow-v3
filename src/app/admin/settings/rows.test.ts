import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTINGS_REGISTRY } from "./registry";
import { SETTINGS_PAGE_ORDER, rowItems, rowLayout, type RowItem } from "./rows";

const item = (id: string, theme: RowItem["theme"], wide = false, recent = false): RowItem => ({
  id,
  theme,
  wide,
  recent,
});

describe("ряды карточек настроек", () => {
  it("порядок на странице совпадает с карточками реестра", () => {
    const page = readFileSync("src/routes/admin._authed.settings.tsx", "utf8");
    const onPage = [...page.matchAll(/<SettingsSection id="([^"]+)"/g)].map((m) => m[1]);
    expect(onPage).toEqual([...SETTINGS_PAGE_ORDER]);
    const cards = SETTINGS_REGISTRY.filter((e) => !e.to).map((e) => e.id);
    expect([...SETTINGS_PAGE_ORDER].sort()).toEqual(cards.sort());
  });

  it("большая карточка на всю ширину, короткие — парой, одинокая тоже на всю", () => {
    const { span } = rowLayout([
      item("a", "payment"),
      item("b", "payment"),
      item("prodamus", "payment", true),
      item("c", "payment"),
    ]);
    expect(span.get("a")).toBe(1);
    expect(span.get("b")).toBe(1);
    expect(span.get("prodamus")).toBe(2);
    expect(span.get("c")).toBe(2);
  });

  it("короткая перед большой не остаётся одна слева", () => {
    const { span } = rowLayout([item("smart-search", "shop"), item("prodamus", "payment", true)]);
    expect(span.get("smart-search")).toBe(2);
    expect(span.get("prodamus")).toBe(2);
  });

  it("темы не делят ряд: «Продамус» не садится рядом с «Умным поиском»", () => {
    const { span, order } = rowLayout([
      item("weekly", "shop"),
      item("smart-search", "shop"),
      item("stars", "payment"),
      item("prodamus", "payment", true),
    ]);
    expect(span.get("weekly")).toBe(1);
    expect(span.get("smart-search")).toBe(1);
    expect(span.get("prodamus")).toBe(2);
    expect(span.get("stars")).toBe(2);
    expect(order.get("smart-search")).toBeLessThan(order.get("prodamus")!);
    expect(order.get("weekly")).toBeLessThan(order.get("stars")!);
  });

  it("недавно изменённая короткая встаёт первой в своей теме и пара не рвётся", () => {
    const { span, order } = rowLayout([
      item("a", "shop"),
      item("b", "shop"),
      item("c", "shop", false, true),
    ]);
    expect(order.get("c")).toBeLessThan(order.get("a")!);
    expect(span.get("c")).toBe(1);
    expect(span.get("a")).toBe(1);
    expect(span.get("b")).toBe(2);
  });

  it("живой набор: Продамус на всю ширину, тема оплаты без дыры", () => {
    const shown = new Set([
      "fulfillment",
      "zones",
      "min-order",
      "prodamus",
      "pay-remind",
      "smart-search",
      "weekly",
    ]);
    const { span } = rowLayout(rowItems(shown, new Set()));
    expect(span.get("prodamus")).toBe(2);
    expect(span.get("fulfillment")).toBe(1);
    expect(span.get("min-order")).toBe(1);
    expect(span.get("zones")).toBe(2);
    expect(span.get("pay-remind")).toBe(2);
    expect(span.get("smart-search")).toBe(1);
    expect(span.get("weekly")).toBe(1);
    expect(span.has("telegram")).toBe(false);
  });
});
