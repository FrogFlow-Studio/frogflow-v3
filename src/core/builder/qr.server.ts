import qrcode from "qrcode-generator";
import { monoPng } from "@/lib/png.server";

/** QR билета картинкой PNG: Telegram принимает её как фото. Поля по 4 модуля, модуль 10 px. */
export function qrPng(text: string): Buffer {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const margin = 4;
  const cell = 10;
  const size = (n + margin * 2) * cell;
  return monoPng(size, (x, y) => {
    const cx = Math.floor(x / cell) - margin;
    const cy = Math.floor(y / cell) - margin;
    return cx >= 0 && cy >= 0 && cx < n && cy < n && qr.isDark(cy, cx);
  });
}
