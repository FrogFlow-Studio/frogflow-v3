import { CERT_CODE_RE, certificateNo } from "@/core/courses/certificate";
import { certificateByCode, certificateRevoked } from "@/core/courses/certificate.server";
import { storefrontOpen } from "@/core/storefront/access";
import { SHOP_SLUG_RE } from "@/core/tenant/slug";
import { storefrontBase } from "@/core/tenant/custom-domain";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Certificate } from "@/core/courses/certificate";

/**
 * Проверка и файл сертификата на витрине: по коду, без входа. Магазин должен
 * быть на v2 с открытым модулем «Курсы» (правило 6), иначе «не найдено» —
 * как и для кода, которого нет. Подобрать 12-значный код перебором нельзя, но
 * запросы всё равно считаются (как у страницы курса).
 */
export async function openCertificate(
  slug: string,
  code: string,
): Promise<{ ctx: TenantContext; cert: Certificate; v4Revoked?: boolean } | null> {
  if (!SHOP_SLUG_RE.test(slug) || !CERT_CODE_RE.test(code)) return null;
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const t = await resolveTenant({ by: "slug", value: slug });
  if (!t || !storefrontOpen(t, "course")) return null;
  const ctx = tenantContext(t);
  const { takeCourse } = await import("@/core/storefront/rate-limit");
  if (!(await takeCourse(ctx, code))) return null;
  const cert = await certificateByCode(ctx, code);
  if (cert) return { ctx, cert };
  // Магазин на v4: выданные до переезда — по коду v3 выше, новые — из v4 (154).
  const { servedByV4 } = await import("@/core/tenant/directory");
  if (!servedByV4(t)) return null;
  const v4 = await v4Certificate(ctx, code);
  return v4 ? { ctx, cert: v4.cert, v4Revoked: v4.revoked } : null;
}

async function v4Certificate(
  ctx: TenantContext,
  code: string,
): Promise<{ cert: Certificate; revoked: boolean } | null> {
  const { postgrestV4Db } = await import("@/v4/core/db");
  const rows = await postgrestV4Db(ctx.db).call("certificate_by_code", {
    p_bot_id: ctx.tenant.id,
    p_code: code,
  });
  const r = rows[0]?.certificate_by_code as Record<string, unknown> | null | undefined;
  if (!r) return null;
  return {
    cert: {
      code,
      no: Number(r.no ?? 0),
      orderItemId: "",
      student: String(r.student ?? "").slice(0, 120),
      course: String(r.course ?? "").slice(0, 200),
      issuedAt: String(r.issued_at ?? ""),
    },
    revoked: r.revoked === true,
  };
}

/** Возврат или отмена покупки отзывает сертификат: «действителен» ему не показываем. */
export async function openValidCertificate(slug: string, code: string) {
  const found = await openCertificate(slug, code);
  if (!found) return null;
  const { v4Revoked, ...rest } = found;
  return {
    ...rest,
    revoked: v4Revoked ?? (await certificateRevoked(found.ctx, found.cert)),
  };
}

export type CertificateView = {
  student: string;
  course: string;
  issuedAt: string;
  no: string;
  shop: string;
  pdfPath: string;
  revoked: boolean;
};

export async function certificateView(slug: string, code: string): Promise<CertificateView | null> {
  const found = await openValidCertificate(slug, code);
  if (!found) return null;
  return {
    revoked: found.revoked,
    student: found.cert.student,
    course: found.cert.course,
    issuedAt: found.cert.issuedAt,
    no: certificateNo(found.cert.no),
    shop: found.ctx.tenant.name,
    pdfPath: `/s/${encodeURIComponent(slug)}/cert/${code}/pdf`,
  };
}

export async function certificateResponse(slug: string, code: string): Promise<Response> {
  const found = await openValidCertificate(slug, code);
  if (!found) return new Response("Not found", { status: 404 });
  if (found.revoked) return new Response("Revoked", { status: 410 });
  const { ctx, cert } = found;
  const { certificatePdf } = await import("@/core/courses/certificate-pdf.server");
  const pdf = await certificatePdf(cert, {
    locale: ctx.tenant.settings.default_locale ?? "ru",
    timezone: ctx.timezone,
    shop: ctx.tenant.name,
    url: `${storefrontBase(ctx.tenant, ctx.appUrl)}/cert/${cert.code}`,
  });
  return new Response(pdf as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="certificate-${certificateNo(cert.no)}.pdf"`,
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
    },
  });
}
