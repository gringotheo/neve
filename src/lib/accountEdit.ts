// The checks M's own site makes before each change (read in M's code).
// Pure: the screens call these, the hooks send what they return.
// M's data as sent: values are only trimmed or stripped the way M's site strips them.

import type { PmgAddress, PmgDrivingLicenceBody } from "../api/types";

/** Spaces, dots and dashes people type in a phone number ("06 12 34 56 78"). */
const PHONE_SEPARATORS = /[\s.\-()]/g;
// M's pattern, as is: 00 or + then 9–20 digits, or a French mobile 06 / 07.
const PHONE = /^00\d{9,20}$|^\+\d{9,20}$|^0[6-7]\d{8}$/;

/** The number to send, or null when M would refuse it. */
export function phoneToSend(input: string): string | null {
  const v = input.replace(PHONE_SEPARATORS, "");
  return PHONE.test(v) ? v : null;
}

/** M's SMS code: 6 digits (spaces typed between them are dropped). */
export function smsCodeToSend(input: string): string | null {
  const v = input.replace(/\s/g, "");
  return /^\d{6}$/.test(v) ? v : null;
}

/** Seconds "Renvoyer le code" stays locked after a send, as on M's site. */
export const SMS_RESEND_S = 30;

/** Oùra card number: 8 or 10 digits (spaces dropped). */
export function ouraToSend(input: string): string | null {
  const v = input.replace(/\s/g, "");
  return /^(?:\d{8}|\d{10})$/.test(v) ? v : null;
}

// M's pattern for French plates (new AB123CD, old 1234AB38), after its own clean-up.
const PLATE = /^(?:[A-Z]{1,2}[0-9]{2,3}[A-Z]{1,2}|[0-9]{1,4}[A-Z]{2,3}[0-9]{2})$/;

/** M's clean-up: letters and digits only, in capitals ("ab-123-cd" → "AB123CD"); null if refused. */
export function plateToSend(input: string): string | null {
  const v = input.replace(/[^A-Za-z0-9]+/g, "").toUpperCase();
  return v.length <= 10 && PLATE.test(v) ? v : null;
}

/**
 * A plate as people read it: letters and digits in capitals, a dash between each run
 * ("ab123cd" → "AB-123-CD", "1234ab38" → "1234-AB-38"). Display only: M gets `plateToSend`.
 * While typing (`typing`), a plate starting with letters follows today's format AA-123-AA, so the
 * dash shows as soon as "AB" or "AB-123" is complete. The old format
 * (digits first) has no fixed lengths: its dashes come when letters and digits switch.
 * Never while deleting, or Backspace on "AB-" would put the dash straight back.
 */
export function plateLook(input: string, typing = false): string {
  const v = input.replace(/[^A-Za-z0-9]+/g, "").toUpperCase().slice(0, 10);
  const runs = v.match(/[A-Z]+|[0-9]+/g) ?? [];
  const look = runs.join("-");
  if (!typing) return look;
  const [first, second] = runs;
  const siv = /^[A-Z]{2}$/.test(first ?? "");
  if (siv && runs.length === 1) return `${look}-`;
  if (siv && runs.length === 2 && /^[0-9]{3}$/.test(second)) return `${look}-`;
  return look;
}

/** The addresses edited on Profil (home since batch 2, with its optional proof photo). */
export type EditableAddress = "HOME" | "INVOICING" | "WORK";

/** i18n key (under account.edit) of each address's title. */
export const ADDRESS_TITLE: Record<EditableAddress, "home" | "invoicing" | "work"> = { HOME: "home", INVOICING: "invoicing", WORK: "work" };

export interface AddressForm {
  number: string;
  street: string;
  complement: string;
  postalCode: string;
  city: string;
}

export const EMPTY_ADDRESS: AddressForm = { number: "", street: "", complement: "", postalCode: "", city: "" };

/**
 * The body M's site sends (`PUT …/addresses?addressName=`), or null when a required field is
 * missing. A home address may carry its proof photo (`proof`, a data URL), as M's site sends it.
 */
export function addressToSend(form: AddressForm, current: PmgAddress | null, proof: string | null = null): PmgAddress | null {
  const t = (s: string) => s.replace(/\s+/g, " ").trim();
  const street = t(form.street);
  const postalCode = form.postalCode.replace(/\s/g, "");
  const city = t(form.city);
  // M's form: street, 5-digit postcode and town required; number and complement optional.
  if (!street || !/^\d{5}$/.test(postalCode) || !city) return null;
  return {
    addressId: current?.addressId ?? null,
    addressNumber: t(form.number),
    addressStreet: street,
    addressComplement: t(form.complement),
    addressPostalCode: postalCode,
    addressCity: city,
    addressCountry: "France",
    ...(proof ? { frontSideScan: proof, hasUploadedScans: true } : {}),
  };
}

/**
 * A home address M is checking (sent with a proof): M's site refuses a change until it's done
 * ("Votre adresse de domicile est déjà en cours de validation").
 */
export function homeChecking(a: PmgAddress | null): boolean {
  return a?.addressStatus === "AWAITING_VALIDATION" && (a.documentaryProof?.documentaryProofFiles?.length ?? 0) > 0;
}

/**
 * The services that need a home address with its proof: those whose `requiredData` lists
 * `homeAddress` in M's site code (only Citiz).
 */
export const HOME_PROOF_SERVICES = ["Citiz"] as const;

/**
 * True when the home proof must be sent: the account is in one of `HOME_PROOF_SERVICES`
 * (`/v1/partners/me` = `{serviceId: status}`). Like M's site, any status counts; unknown or
 * failed = not required (M's site then keeps it optional too).
 */
export function homeProofRequired(partners: Record<string, unknown> | null | undefined): boolean {
  if (!partners || typeof partners !== "object") return false;
  return HOME_PROOF_SERVICES.some((id) => Object.prototype.hasOwnProperty.call(partners, id));
}

/**
 * True when a home address M has VERIFIED is being changed: M's site then refuses the change
 * without a new proof. Compared as sent (spaces folded, postcode without spaces).
 */
export function verifiedHomeChanged(current: PmgAddress | null, form: AddressForm): boolean {
  if (current?.addressStatus !== "VERIFIED") return false;
  const was = addressForm(current);
  const norm = (k: keyof AddressForm, v: string) => (k === "postalCode" ? v.replace(/\s/g, "") : v.replace(/\s+/g, " ").trim());
  return (Object.keys(was) as (keyof AddressForm)[]).some((k) => norm(k, was[k]) !== norm(k, form[k]));
}

/** The licence body M's site sends: the two photos, number / date / place empty (M reads them). */
export function licenceToSend(front: string | null, back: string | null): PmgDrivingLicenceBody | null {
  if (!front || !back) return null;
  return { licenseNumber: "", issueDate: "", issueLocation: "", hasUploadedScans: true, frontSideScan: front, backSideScan: back, status: "" };
}

/** M's limit for one proof (photo or PDF): 10 MB. */
export const SCAN_MAX_BYTES = 10_485_760;
/** Photos are made smaller before sending, like M's site does (it halves them, JPEG quality 50). */
export const SCAN_MAX_SIDE = 2000;
export const SCAN_JPEG_QUALITY = 0.5;

/** What a picked file is: a photo to shrink, a PDF sent as is, or refused (M takes only these). */
export function scanKind(type: string): "image" | "pdf" | null {
  if (type === "application/pdf") return "pdf";
  return /^image\/(png|jpe?g|bmp|gif|tiff|webp|heic|heif)$/.test(type) ? "image" : null;
}

/** The size a data URL stands for (its base64 part). */
export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

/** A photo's size once its longest side is at most SCAN_MAX_SIDE (never made larger). */
export function scaledSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, SCAN_MAX_SIDE / Math.max(w, h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/** A saved address into the form's fields. */
export function addressForm(a: PmgAddress | null): AddressForm {
  if (!a) return EMPTY_ADDRESS;
  return {
    number: a.addressNumber ?? "",
    street: a.addressStreet ?? "",
    complement: a.addressComplement ?? "",
    postalCode: a.addressPostalCode ?? "",
    city: a.addressCity ?? "",
  };
}

/** "12 rue Félix Poulat, 38000 Grenoble" (M's parts, in M's order). */
export function addressLine(a: PmgAddress | null): string | null {
  if (!a) return null;
  const c = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const street = [c(a.addressNumber), c(a.addressStreet)].filter(Boolean).join(" ");
  const town = [c(a.addressPostalCode), c(a.addressCity)].filter(Boolean).join(" ");
  const line = [street, town].filter(Boolean).join(", ");
  return line || null;
}

/** M's list → the home, billing and work address (the last of each kind, as M's site picks them). */
export function addressesOf(list: PmgAddress[] | null | undefined): Record<EditableAddress, PmgAddress | null> {
  const out: Record<EditableAddress, PmgAddress | null> = { HOME: null, INVOICING: null, WORK: null };
  for (const a of Array.isArray(list) ? list : []) {
    if (a && (a.addressName === "HOME" || a.addressName === "INVOICING" || a.addressName === "WORK")) out[a.addressName] = a;
  }
  return out;
}

// ---------- Discount proofs ----------

/** The proofs sent from "Mes réductions"; low-income fares stay on M's site. */
export type SendableProof = "student" | "cmi" | "mpro";
export const SENDABLE_PROOFS: readonly string[] = ["student", "cmi", "mpro"];

/** M's INE check: 9 digits + 2 letters, or 10 digits + 1 letter (spaces dropped, upper-cased). */
export function ineToSend(input: string): string | null {
  const v = input.replace(/\s/g, "").toUpperCase();
  return /^([0-9]{9}[A-Z]{2}|[0-9]{10}[A-Z])$/.test(v) ? v : null;
}

export type StudentType = "NO_SCHOLARSHIP" | "SCHOLARSHIP";

/** A data URL → a file, as M's site sends its compressed proofs. */
export function dataUrlToFile(dataUrl: string, name: string): File {
  const [head, b64 = ""] = dataUrl.split(",");
  const type = /^data:([^;]+)/.exec(head)?.[1] ?? "application/octet-stream";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
}

/**
 * M's student form, or null when something is missing: with an INE, `additionalData` only; without
 * one, 1–2 proof documents as `files`. The consent is asked (required here) but, as on M's site,
 * not sent.
 */
export function studentToSend(o: { type: StudentType; ine: string; consent: boolean; withIne: boolean; docs: string[] }): FormData | null {
  if (!o.consent) return null;
  const ine = o.withIne ? ineToSend(o.ine) : null;
  if (o.withIne && !ine) return null;
  if (!o.withIne && o.docs.length === 0) return null;
  const form = new FormData();
  form.append("additionalData", JSON.stringify({ type: o.type, ine }));
  if (!o.withIne)
    o.docs.forEach((d, i) => {
      const ext = d.startsWith("data:application/pdf") ? "pdf" : "jpeg";
      form.append("files", dataUrlToFile(d, `justificatif-${i + 1}.${ext}`));
    });
  return form;
}
