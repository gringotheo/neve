// A proof photo or PDF picked on the device → the data URL M's site sends (batch 2). Runs in the
// browser only; the rules are in `accountEdit.ts` (unit-tested). Nothing leaves the
// device here: the result is sent to M only when the user taps "Envoyer à M" / "Enregistrer".

import { dataUrlBytes, scaledSize, scanKind, SCAN_JPEG_QUALITY, SCAN_MAX_BYTES } from "./accountEdit";

export type ScanError = "type" | "size" | "read";

export class ScanRefused extends Error {
  readonly reason: ScanError;
  constructor(reason: ScanError) {
    super(reason);
    this.reason = reason;
  }
}

export interface Scan {
  dataUrl: string;
  kind: "image" | "pdf";
  name: string;
}

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(new ScanRefused("read"));
    r.readAsDataURL(file);
  });

async function shrink(file: File): Promise<string> {
  // Phones' photos are 12 Mpx and more: made smaller like M's site does, turned the right way up
  // (createImageBitmap applies the photo's orientation).
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ScanRefused("read");
  });
  const { w, h } = scaledSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ScanRefused("read");
  // White under a transparent PNG, or it turns black in a JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", SCAN_JPEG_QUALITY);
}

export async function readScan(file: File): Promise<Scan> {
  const kind = scanKind(file.type);
  if (!kind) throw new ScanRefused("type");
  if (kind === "pdf" && file.size > SCAN_MAX_BYTES) throw new ScanRefused("size");
  const dataUrl = kind === "pdf" ? await readAsDataUrl(file) : await shrink(file);
  if (dataUrlBytes(dataUrl) > SCAN_MAX_BYTES) throw new ScanRefused("size");
  return { dataUrl, kind, name: file.name };
}
