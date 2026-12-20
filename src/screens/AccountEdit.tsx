import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ModalSheet } from "../components/ModalSheet";
import { CameraIcon, CheckIcon, CloseIcon, ExternalIcon, FileIcon } from "../components/Icons";
import { ListGroup, ListRow } from "../components/ListGroup";
import { Switch } from "../components/Switch";
import { M_ACCOUNT_SITE } from "../lib/account";
import { readScan, ScanRefused, type Scan } from "../lib/scanFile";
import type { Licence } from "../lib/account";
import { PmgError } from "../auth/pmg";
import type { PmgAddress } from "../api/types";
import {
  ADDRESS_TITLE,
  addressForm,
  addressToSend,
  homeChecking,
  homeProofRequired,
  verifiedHomeChanged,
  licenceToSend,
  ineToSend,
  studentToSend,
  type SendableProof,
  type StudentType,
  ouraToSend,
  phoneToSend,
  plateLook,
  plateToSend,
  smsCodeToSend,
  SMS_RESEND_S,
  type AddressForm,
  type EditableAddress,
} from "../lib/accountEdit";
import {
  phoneLocked,
  PlateTaken,
  useDeleteAddress,
  useDeleteOura,
  useDeletePhone,
  useDeletePlate,
  useSaveAddress,
  useSaveLicence,
  useRequestMpro,
  useSendDisability,
  useSendStudent,
  useSaveOura,
  useSavePhone,
  useSavePlate,
  useSendSms,
} from "../hooks/useAccountEdit";
import { usePartners } from "../hooks/useAccount";

// Each account change opens a sheet from the Profil page. Same checks as M's site (`lib/accountEdit.ts`).

/** What the Profil page can open. */
export type EditTarget =
  | { kind: "phone"; current: string | null }
  | { kind: "oura"; current: string | null }
  | { kind: "plate"; current: string | null }
  | { kind: "licence"; current: Licence | null }
  /** A discount proof from "Mes réductions"; M wants the identity validated first. */
  | { kind: "proof"; proof: SendableProof; accountId: string | null; identityOk: boolean }
  | { kind: "address"; which: EditableAddress; current: PmgAddress | null };

interface SheetProps {
  target: EditTarget | null;
  onClose: () => void;
  /** Saved: the sheet closes and the row says so; removed: it just closes. */
  onDone: (saved: boolean) => void;
}

/** One sheet for every edit; its body starts fresh each time it opens. */
export function EditSheet({ target, onClose, onDone }: SheetProps) {
  const { t } = useTranslation();
  // Keep the last target while the sheet slides away.
  const [shown, setShown] = useState(target);
  const [session, setSession] = useState(0);
  useEffect(() => {
    if (target) {
      setShown(target);
      setSession((n) => n + 1);
    }
  }, [target]);
  const title = !shown
    ? ""
    : shown.kind === "phone"
      ? t("account.phone")
      : shown.kind === "oura"
        ? t("account.edit.oura")
        : shown.kind === "plate"
          ? t("account.edit.plate")
          : shown.kind === "licence"
            ? t("account.edit.licence")
            : shown.kind === "proof"
              ? t(`account.proof.${shown.proof}`)
              : t(`account.edit.${ADDRESS_TITLE[shown.which]}`);
  return (
    <ModalSheet open={!!target} onClose={onClose} title={title} closeLabel={t("account.edit.close")}>
      {shown?.kind === "phone" && <PhoneBody key={session} current={shown.current} onDone={onDone} />}
      {shown?.kind === "oura" && <OuraBody key={session} current={shown.current} onDone={onDone} />}
      {shown?.kind === "plate" && <PlateBody key={session} current={shown.current} onDone={onDone} />}
      {shown?.kind === "licence" && <LicenceBody key={session} current={shown.current} onDone={onDone} />}
      {shown?.kind === "proof" && <ProofBody key={session} target={shown} onDone={onDone} />}
      {shown?.kind === "address" && <AddressBody key={session} which={shown.which} current={shown.current} onDone={onDone} />}
    </ModalSheet>
  );
}

// ---------- pieces ----------

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  error?: string | null;
  placeholder?: string;
  inputMode?: "text" | "tel" | "numeric";
  autoComplete?: string;
  autoFocus?: boolean;
  wide?: boolean;
  spaced?: boolean;
  maxLength?: number;
  /** Take the focus when it appears inside an open sheet (the SMS code after "Recevoir le code"). */
  focusOnMount?: boolean;
}

function Field({ label, value, onChange, hint, error, placeholder, inputMode = "text", autoComplete, autoFocus, wide = true, spaced, maxLength, focusOnMount }: FieldProps) {
  const id = useId();
  const noteId = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusOnMount) input.current?.focus();
  }, [focusOnMount]);
  const note = error || hint;
  return (
    <div className="edit-field" data-wide={wide || undefined}>
      <label htmlFor={id}>{label}</label>
      <input
        ref={input}
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        type={inputMode === "tel" ? "tel" : "text"}
        autoComplete={autoComplete ?? "off"}
        autoCapitalize={inputMode === "text" ? "sentences" : "off"}
        spellCheck={false}
        maxLength={maxLength}
        data-autofocus={autoFocus || undefined}
        data-spaced={spaced || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
      />
      {note && (
        <span id={noteId} className={error ? "error-text edit-error" : "edit-hint"} role={error ? "alert" : undefined}>
          {note}
        </span>
      )}
    </div>
  );
}

/** Asks once more inside the sheet (no pop-up over the pop-up). */
function RemoveButton({ label, question, onConfirm, busy }: { label: string; question: string; onConfirm: () => void; busy: boolean }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  // The button pressed is gone: keep the keyboard in the question, on the safe answer.
  useEffect(() => {
    if (asking) cancel.current?.focus();
  }, [asking]);
  if (!asking) {
    return (
      <button type="button" className="edit-quiet" data-tone="warn" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="edit-confirm" role="group" aria-label={question}>
      <p>{question}</p>
      <div className="edit-confirm-buttons">
        <button ref={cancel} type="button" className="edit-confirm-button" onClick={() => setAsking(false)} disabled={busy}>
          {t("account.edit.cancel")}
        </button>
        <button type="button" className="edit-confirm-button" data-tone="warn" onClick={onConfirm} disabled={busy}>
          {t("account.edit.remove")}
        </button>
      </div>
    </div>
  );
}

const Failed = ({ text }: { text: string | null }) =>
  text ? (
    <p className="error-text edit-error" role="alert">
      {text}
    </p>
  ) : null;

// ---------- phone ----------

function PhoneBody({ current, onDone }: { current: string | null; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<"number" | "code">("number");
  // Set once the step has changed: the swap fades in, the sheet's first show doesn't.
  const [swapped, setSwapped] = useState(false);
  const goTo = (next: "number" | "code") => {
    setSwapped(true);
    setStep(next);
  };
  const [number, setNumber] = useState(current ?? "");
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [codeError, setCodeError] = useState(false);
  const sms = useSendSms();
  const save = useSavePhone();
  const del = useDeletePhone();
  const phone = phoneToSend(number);
  const typedBad = number.trim() !== "" && !phone;

  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  const sendCode = () => {
    if (!phone) return;
    setMessage(null);
    sms.mutate(phone, {
      onSuccess: () => {
        goTo("code");
        setCode("");
        setCodeError(false);
        setWait(SMS_RESEND_S);
      },
      onError: () => setMessage(t("account.edit.smsFailed")),
    });
  };

  if (step === "number") {
    return (
      <form
        key="number"
        className="edit-form"
        data-swapped={swapped || undefined}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          sendCode();
        }}
      >
        <Field
          label={t("account.edit.phoneLabel")}
          value={number}
          onChange={setNumber}
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          focusOnMount={swapped}
          hint={t("account.edit.phoneHint")}
          error={typedBad && number.replace(/\D/g, "").length >= 10 ? t("account.edit.phoneInvalid") : null}
        />
        <Failed text={message} />
        <button type="submit" className="primary-button" disabled={!phone || sms.isPending}>
          {t("account.edit.getCode")}
        </button>
        {current && (
          <RemoveButton
            label={t("account.edit.removePhone")}
            question={t("account.edit.confirmPhone", { value: current })}
            busy={del.isPending}
            onConfirm={() =>
              del.mutate(undefined, {
                onSuccess: () => onDone(false),
                onError: (e) => setMessage(t(phoneLocked(e) ? "account.edit.phoneLocked" : "account.edit.failedRemove")),
              })
            }
          />
        )}
      </form>
    );
  }

  const ready = smsCodeToSend(code);
  return (
    <form
      key="code"
      className="edit-form"
      data-swapped
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!ready || !phone) return;
        setMessage(null);
        setCodeError(false);
        save.mutate(
          { phone, code: ready },
          {
            onSuccess: () => onDone(true),
            onError: (err) => {
              // M's site: a refused check or a 412 on the save = wrong or expired code.
              if (err instanceof PmgError && err.status >= 400 && err.status < 500) setCodeError(true);
              else setMessage(t("account.edit.failed"));
            },
          }
        );
      }}
    >
      <p className="edit-text">
        {t("account.edit.codeSent")} <strong>{number.trim()}</strong>
      </p>
      <Field
        label={t("account.edit.codeLabel")}
        value={code}
        onChange={(v) => {
          setCode(v);
          setCodeError(false);
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        focusOnMount
        spaced
        maxLength={7}
        error={codeError ? t("account.edit.codeWrong") : null}
      />
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={!ready || save.isPending}>
        {t("account.edit.confirm")}
      </button>
      <button type="button" className="edit-quiet" disabled={wait > 0 || sms.isPending} onClick={sendCode}>
        {wait > 0 ? t("account.edit.resendIn", { s: wait }) : t("account.edit.resend")}
      </button>
      <button type="button" className="edit-quiet" onClick={() => goTo("number")}>
        {t("account.edit.changeNumber")}
      </button>
    </form>
  );
}

// ---------- Oùra card and number plate: one field, save or remove ----------

interface OneFieldProps {
  current: string | null;
  label: string;
  placeholder?: string;
  hint: string;
  invalid?: string;
  inputMode: "text" | "numeric";
  check: (v: string) => string | null;
  /** How the typed value is shown (the plate's dashes); M still gets `check`'s value. */
  look?: (v: string, typing: boolean) => string;
  removeQuestion: string;
  save: { mutate: (v: string, o: { onSuccess: () => void; onError: (e: unknown) => void }) => void; isPending: boolean };
  remove: { mutate: (v: string, o: { onSuccess: () => void; onError: () => void }) => void; isPending: boolean };
  errorOf?: (e: unknown) => string | null;
  onDone: (saved: boolean) => void;
}

function OneFieldBody({ current, label, placeholder, hint, invalid, inputMode, check, look = (v) => v, removeQuestion, save, remove, errorOf, onDone }: OneFieldProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState(look(current ?? "", false));
  const [message, setMessage] = useState<string | null>(null);
  const ready = check(value);
  const unchanged = ready !== null && ready === current;
  return (
    <form
      className="edit-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!ready || unchanged) return;
        setMessage(null);
        save.mutate(ready, { onSuccess: () => onDone(true), onError: (err) => setMessage(errorOf?.(err) ?? t("account.edit.failed")) });
      }}
    >
      <Field
        label={label}
        value={value}
        onChange={(v) => {
          // Longer = typing (dashes may be added ahead); shorter = deleting (never added back).
          setValue(look(v, v.length > value.length));
          setMessage(null);
        }}
        placeholder={placeholder}
        inputMode={inputMode}
        autoFocus
        hint={hint}
        error={invalid && value.replace(/[^A-Za-z0-9]/g, "").length >= 7 && !ready ? invalid : null}
      />
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={!ready || unchanged || save.isPending}>
        {t("account.edit.save")}
      </button>
      {current && (
        <RemoveButton
          label={t("account.edit.remove")}
          question={removeQuestion}
          busy={remove.isPending}
          onConfirm={() => remove.mutate(current, { onSuccess: () => onDone(false), onError: () => setMessage(t("account.edit.failedRemove")) })}
        />
      )}
    </form>
  );
}

function OuraBody({ current, onDone }: { current: string | null; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const save = useSaveOura();
  const del = useDeleteOura();
  return (
    <OneFieldBody
      current={current}
      label={t("account.edit.ouraLabel")}
      placeholder={t("account.edit.ouraPlaceholder")}
      hint={t("account.edit.ouraHint")}
      inputMode="numeric"
      check={ouraToSend}
      removeQuestion={t("account.edit.confirmOura", { value: current ?? "" })}
      save={save}
      remove={{ mutate: (_v, o) => del.mutate(undefined, o), isPending: del.isPending }}
      onDone={onDone}
    />
  );
}

function PlateBody({ current, onDone }: { current: string | null; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const save = useSavePlate();
  const del = useDeletePlate();
  return (
    <OneFieldBody
      current={current}
      label={t("account.edit.plateLabel")}
      hint={t("account.edit.plateHint")}
      invalid={t("account.edit.plateInvalid")}
      inputMode="text"
      check={plateToSend}
      look={(v, typing) => plateLook(v, typing)}
      removeQuestion={t("account.edit.confirmPlate", { value: plateLook(current ?? "") })}
      save={save}
      remove={del}
      errorOf={(e) => (e instanceof PlateTaken ? t("account.edit.plateTaken") : null)}
      onDone={onDone}
    />
  );
}

// ---------- addresses ----------

function AddressBody({ which, current, onDone }: { which: EditableAddress; current: PmgAddress | null; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const [form, setForm] = useState<AddressForm>(() => addressForm(current));
  const [message, setMessage] = useState<string | null>(null);
  const [proof, setProof] = useState<Scan | null>(null);
  const save = useSaveAddress();
  const del = useDeleteAddress();
  const partners = usePartners();
  // A subscribed service needs the proof (Citiz), and so does changing a home address M has
  // verified: no save without one, as on M's site.
  const forCitiz = which === "HOME" && homeProofRequired(partners.data);
  const forVerified = which === "HOME" && verifiedHomeChanged(current, form);
  const proofRequired = forCitiz || forVerified;
  const body = proofRequired && !proof ? null : addressToSend(form, current, proof?.dataUrl ?? null);
  // M is checking the proof sent with this home address: no change until it's done (as M's site).
  if (which === "HOME" && homeChecking(current)) return <Checking text={t("account.edit.homeChecking")} />;
  const set = (k: keyof AddressForm) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setMessage(null);
  };
  const id = current?.addressId;
  const row = (children: ReactNode) => <div className="edit-row">{children}</div>;
  return (
    <form
      className="edit-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!body) return;
        setMessage(null);
        save.mutate({ kind: which, address: body }, { onSuccess: () => onDone(true), onError: () => setMessage(t("account.edit.failed")) });
      }}
    >
      {row(
        <>
          <Field label={t("account.edit.number")} value={form.number} onChange={set("number")} wide={false} autoComplete="off" />
          <Field label={t("account.edit.street")} value={form.street} onChange={set("street")} autoComplete="address-line1" autoFocus />
        </>
      )}
      <Field
        label={t("account.edit.complement")}
        value={form.complement}
        onChange={set("complement")}
        placeholder={t("account.edit.complementPlaceholder")}
        autoComplete="address-line2"
      />
      {row(
        <>
          <Field
            label={t("account.edit.postalCode")}
            value={form.postalCode}
            onChange={set("postalCode")}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            wide={false}
          />
          <Field label={t("account.edit.city")} value={form.city} onChange={set("city")} autoComplete="address-level2" />
        </>
      )}
      {which === "HOME" && (
        <div className="scan-group">
          <span className="scan-group-label">
            {t("account.edit.homeProof")} <span className="scan-optional">{t(forCitiz ? "account.edit.required" : forVerified ? "account.edit.requiredVerified" : "account.edit.optional")}</span>
          </span>
          <ScanTile label={t("account.edit.homeProofAdd")} name={t("account.edit.homeProof")} scan={proof} onScan={setProof} onError={setMessage} wide />
        </div>
      )}
      <p className="edit-hint">{t("account.edit.addressHint")}</p>
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={!body || save.isPending}>
        {t("account.edit.save")}
      </button>
      {id !== null && id !== undefined && (
        <RemoveButton
          label={t("account.edit.removeAddress")}
          question={t("account.edit.confirmAddress")}
          busy={del.isPending}
          onConfirm={() => del.mutate(String(id), { onSuccess: () => onDone(false), onError: () => setMessage(t("account.edit.failedRemove")) })}
        />
      )}
    </form>
  );
}

// ---------- proof photos (batch 2: licence, home address) ----------

/**
 * One proof: empty = a dashed tile opening the phone's own picker (camera, photos, files); filled
 * = the photo (or a PDF's icon), ✓, and ✕ to take it away. Read and shrunk on the device
 * (`readScan`); sent to M only with the form.
 */
function ScanTile({
  label,
  name,
  scan,
  onScan,
  onError,
  wide,
}: {
  /** The empty tile's word ("Recto", "Ajouter"). */
  label: string;
  /** What the photo is, for "Retirer la photo …". */
  name: string;
  scan: Scan | null;
  onScan: (s: Scan | null) => void;
  onError: (message: string | null) => void;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  if (scan) {
    return (
      <div className="scan-tile" data-filled data-wide={wide || undefined}>
        {scan.kind === "image" ? (
          <img className="scan-preview" src={scan.dataUrl} alt="" />
        ) : (
          <span className="scan-pdf" aria-hidden="true">
            <FileIcon size={28} />
          </span>
        )}
        <span className="scan-name">
          {label}
          <CheckIcon size={16} />
        </span>
        <button
          type="button"
          className="scan-remove"
          aria-label={t("account.edit.scanRemove", { name: name.toLocaleLowerCase("fr") })}
          onClick={() => {
            onScan(null);
            onError(null);
          }}
        >
          <span>
            <CloseIcon size={16} />
          </span>
        </button>
      </div>
    );
  }
  return (
    <label className="scan-tile" data-wide={wide || undefined} data-reading={reading || undefined}>
      <input
        ref={input}
        className="scan-input"
        type="file"
        accept="image/*,application/pdf"
        disabled={reading}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          onError(null);
          setReading(true);
          try {
            onScan(await readScan(file));
          } catch (err) {
            const why = err instanceof ScanRefused ? err.reason : "read";
            onError(t(why === "type" ? "account.edit.scanType" : why === "size" ? "account.edit.scanSize" : "account.edit.scanRead"));
          } finally {
            setReading(false);
          }
        }}
      />
      <CameraIcon size={22} />
      <span className="scan-name">{reading ? t("account.edit.scanReading") : label}</span>
      <span className="scan-sub">{t("account.edit.scanSub")}</span>
    </label>
  );
}

/** Read-only while M checks a proof (licence, home address): M's site refuses a change then. */
function Checking({ text }: { text: string }) {
  return (
    <div className="edit-form">
      <p className="edit-text">{text}</p>
    </div>
  );
}

function LicenceBody({ current, onDone }: { current: Licence | null; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const labelId = useId();
  const [front, setFront] = useState<Scan | null>(null);
  const [back, setBack] = useState<Scan | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const save = useSaveLicence();
  if (current?.state === "checking") return <Checking text={t("account.edit.licenceChecking")} />;
  const body = licenceToSend(front?.dataUrl ?? null, back?.dataUrl ?? null);
  return (
    <form
      className="edit-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!body) return;
        setMessage(null);
        save.mutate(body, { onSuccess: () => onDone(true), onError: () => setMessage(t("account.edit.failedSend")) });
      }}
    >
      <div className="scan-group" role="group" aria-labelledby={labelId}>
        <span className="scan-group-label" id={labelId}>
          {t("account.edit.licencePhotos")}
        </span>
        <div className="scan-pair">
          <ScanTile label={t("account.edit.front")} name={t("account.edit.front")} scan={front} onScan={setFront} onError={setMessage} />
          <ScanTile label={t("account.edit.back")} name={t("account.edit.back")} scan={back} onScan={setBack} onError={setMessage} />
        </div>
      </div>
      <p className="edit-hint">{t("account.edit.licenceHint")}</p>
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={!body || save.isPending}>
        {t("account.edit.send")}
      </button>
    </form>
  );
}

// ---------- discount proofs ----------

function ProofBody({ target, onDone }: { target: Extract<EditTarget, { kind: "proof" }>; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  // M's site opens the identity form first: that one stays on M's site.
  if (!target.identityOk || !target.accountId)
    return (
      <div className="edit-form">
        <p className="edit-text">{t("account.edit.identityFirst")}</p>
        <a className="account-external" href={`${M_ACCOUNT_SITE}/account`} target="_blank" rel="noopener noreferrer">
          {t("account.editOnM")}
          <ExternalIcon size={16} />
        </a>
      </div>
    );
  if (target.proof === "cmi") return <DisabilityBody accountId={target.accountId} onDone={onDone} />;
  if (target.proof === "mpro") return <MproBody accountId={target.accountId} onDone={onDone} />;
  return <StudentBody accountId={target.accountId} onDone={onDone} />;
}

function DisabilityBody({ accountId, onDone }: { accountId: string; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const labelId = useId();
  const [front, setFront] = useState<Scan | null>(null);
  const [back, setBack] = useState<Scan | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const send = useSendDisability();
  const ready = front && back;
  return (
    <form
      className="edit-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!front || !back) return;
        setMessage(null);
        send.mutate(
          { accountId, front: front.dataUrl, back: back.dataUrl },
          { onSuccess: () => onDone(true), onError: () => setMessage(t("account.edit.failedSend")) }
        );
      }}
    >
      <div className="scan-group" role="group" aria-labelledby={labelId}>
        <span className="scan-group-label" id={labelId}>
          {t("account.edit.cmiPhotos")}
        </span>
        <div className="scan-pair">
          <ScanTile label={t("account.edit.front")} name={t("account.edit.front")} scan={front} onScan={setFront} onError={setMessage} />
          <ScanTile label={t("account.edit.back")} name={t("account.edit.back")} scan={back} onScan={setBack} onError={setMessage} />
        </div>
      </div>
      <p className="edit-hint">{t("account.edit.licenceHint")}</p>
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={!ready || send.isPending}>
        {t("account.edit.send")}
      </button>
    </form>
  );
}

function MproBody({ accountId, onDone }: { accountId: string; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const [message, setMessage] = useState<string | null>(null);
  const send = useRequestMpro();
  return (
    <form
      className="edit-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setMessage(null);
        send.mutate(accountId, { onSuccess: () => onDone(true), onError: () => setMessage(t("account.edit.failedSend")) });
      }}
    >
      <p className="edit-text">{t("account.edit.mproText")}</p>
      <p className="edit-text">{t("account.edit.mproSpace")}</p>
      <a className="account-external" href="https://inscriptionpro.reso-m.fr/connexion" target="_blank" rel="noopener noreferrer">
        {t("account.edit.mproSpaceLink")}
        <ExternalIcon size={16} />
      </a>
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={send.isPending}>
        {t("account.edit.mproSend")}
      </button>
    </form>
  );
}

function StudentBody({ accountId, onDone }: { accountId: string; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const typeId = useId();
  const consentId = useId();
  const docsId = useId();
  const [type, setType] = useState<StudentType>("NO_SCHOLARSHIP");
  const [withIne, setWithIne] = useState(true);
  const [ine, setIne] = useState("");
  const [consent, setConsent] = useState(false);
  const [doc1, setDoc1] = useState<Scan | null>(null);
  const [doc2, setDoc2] = useState<Scan | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const send = useSendStudent();
  const docs = [doc1, doc2].filter((d): d is Scan => !!d).map((d) => d.dataUrl);
  const form = studentToSend({ type, ine, consent, withIne, docs });
  const ineBad = withIne && ine.replace(/\s/g, "").length >= 11 && !ineToSend(ine);
  return (
    <form
      className="edit-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!form) return;
        setMessage(null);
        send.mutate({ accountId, form }, { onSuccess: () => onDone(true), onError: () => setMessage(t("account.edit.failedSend")) });
      }}
    >
      <div className="scan-group">
        <span className="scan-group-label" id={typeId}>
          {t("account.edit.studentType")}
        </span>
        <ListGroup labelledBy={typeId} role="radiogroup">
          {(["NO_SCHOLARSHIP", "SCHOLARSHIP"] as const).map((v) => (
            <ListRow
              key={v}
              title={t(`account.edit.student_${v}`)}
              onClick={() => setType(v)}
              buttonProps={{ role: "radio", "aria-checked": type === v }}
              trailing={type === v ? <CheckIcon size={16} /> : undefined}
            />
          ))}
        </ListGroup>
      </div>
      {withIne ? (
        <Field
          label={t("account.edit.ineLabel")}
          value={ine}
          onChange={(v) => {
            setIne(v.toUpperCase());
            setMessage(null);
          }}
          maxLength={13}
          error={ineBad ? t("account.edit.ineInvalid") : null}
        />
      ) : (
        <div className="scan-group" role="group" aria-labelledby={docsId}>
          <span className="scan-group-label" id={docsId}>
            {t("account.edit.studentDocs")}
          </span>
          <div className="scan-pair">
            <ScanTile label={t("account.edit.doc", { n: 1 })} name={t("account.edit.doc", { n: 1 })} scan={doc1} onScan={setDoc1} onError={setMessage} />
            <ScanTile label={t("account.edit.doc", { n: 2 })} name={t("account.edit.doc", { n: 2 })} scan={doc2} onScan={setDoc2} onError={setMessage} />
          </div>
        </div>
      )}
      <div className="edit-consent">
        <span id={consentId}>{t("account.edit.studentConsent")}</span>
        <Switch checked={consent} onChange={setConsent} labelledBy={consentId} />
      </div>
      <Failed text={message} />
      <button type="submit" className="primary-button" disabled={!form || send.isPending}>
        {t("account.edit.send")}
      </button>
      <button type="button" className="edit-quiet" onClick={() => setWithIne((w) => !w)}>
        {withIne ? t("account.edit.noIne") : t("account.edit.hasIne")}
      </button>
    </form>
  );
}
