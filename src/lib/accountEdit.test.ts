import { describe, expect, it } from "vitest";
import { addressesOf, addressForm, addressLine, addressToSend, dataUrlBytes, EMPTY_ADDRESS, homeChecking, homeProofRequired, ineToSend, licenceToSend, ouraToSend, phoneToSend, plateLook, plateToSend, scaledSize, scanKind, smsCodeToSend, studentToSend, verifiedHomeChanged } from "./accountEdit";

describe("phoneToSend (M's pattern)", () => {
  it("keeps French mobiles, typed with spaces, dots or dashes", () => {
    expect(phoneToSend("06 12 34 56 78")).toBe("0612345678");
    expect(phoneToSend("07.12.34.56.78")).toBe("0712345678");
    expect(phoneToSend("06-12-34-56-78")).toBe("0612345678");
  });
  it("keeps international numbers with + or 00", () => {
    expect(phoneToSend("+33 6 12 34 56 78")).toBe("+33612345678");
    expect(phoneToSend("0041791234567")).toBe("0041791234567");
  });
  it("refuses what M refuses: landlines, too short, letters", () => {
    expect(phoneToSend("04 76 00 00 00")).toBeNull();
    expect(phoneToSend("06 12 34")).toBeNull();
    expect(phoneToSend("06 12 34 56 7a")).toBeNull();
    expect(phoneToSend("")).toBeNull();
  });
});

describe("smsCodeToSend", () => {
  it("takes 6 digits, spaces dropped", () => {
    expect(smsCodeToSend("482 913")).toBe("482913");
    expect(smsCodeToSend("48291")).toBeNull();
    expect(smsCodeToSend("48291a")).toBeNull();
  });
});

describe("ouraToSend", () => {
  it("takes 8 or 10 digits only", () => {
    expect(ouraToSend("1234 5678")).toBe("12345678");
    expect(ouraToSend("1234567890")).toBe("1234567890");
    expect(ouraToSend("123456789")).toBeNull();
    expect(ouraToSend("12345678901")).toBeNull();
  });
});

describe("plateToSend (M's clean-up + pattern)", () => {
  it("strips dashes and spaces, upper-cases", () => {
    expect(plateToSend("ab-123-cd")).toBe("AB123CD");
    expect(plateToSend("AB 123 CD")).toBe("AB123CD");
  });
  it("takes the old format", () => {
    expect(plateToSend("1234 AB 38")).toBe("1234AB38");
  });
  it("refuses what M refuses", () => {
    expect(plateToSend("ABC")).toBeNull();
    expect(plateToSend("")).toBeNull();
    expect(plateToSend("AB-1234567-CD")).toBeNull();
  });
});

describe("plateLook (dashes added as you type)", () => {
  it("puts a dash between letters and digits, in capitals", () => {
    expect(plateLook("ab123cd")).toBe("AB-123-CD");
    expect(plateLook("AB-123-CD")).toBe("AB-123-CD");
    expect(plateLook("1234ab38")).toBe("1234-AB-38");
    expect(plateLook("ab1")).toBe("AB-1");
    expect(plateLook("ab-")).toBe("AB");
    expect(plateLook("")).toBe("");
  });
  it("while typing today's format, the dash shows once AB or AB-123 is complete", () => {
    expect(plateLook("a", true)).toBe("A");
    expect(plateLook("ab", true)).toBe("AB-");
    expect(plateLook("AB-12", true)).toBe("AB-12");
    expect(plateLook("AB-123", true)).toBe("AB-123-");
    expect(plateLook("AB-123-C", true)).toBe("AB-123-C");
    expect(plateLook("AB-123-CD", true)).toBe("AB-123-CD");
  });
  it("the old format (digits first) gets its dashes when the kind switches", () => {
    expect(plateLook("12", true)).toBe("12");
    expect(plateLook("1234A", true)).toBe("1234-A");
    expect(plateLook("1234AB3", true)).toBe("1234-AB-3");
  });
  it("keeps what M gets unchanged", () => {
    expect(plateToSend(plateLook("ab123cd"))).toBe("AB123CD");
    expect(plateToSend(plateLook("ab-123-", true))).toBeNull();
  });
});

describe("addresses", () => {
  const work = { addressId: 7, addressName: "WORK", addressNumber: "12", addressStreet: "rue Félix Poulat", addressComplement: "", addressPostalCode: "38000", addressCity: "Grenoble", addressCountry: "France" };

  it("sends M's body, keeping the id of the address it replaces", () => {
    const form = { number: " 12 ", street: "rue  Félix Poulat", complement: "", postalCode: "38 000", city: "Grenoble" };
    expect(addressToSend(form, work)).toEqual({
      addressId: 7,
      addressNumber: "12",
      addressStreet: "rue Félix Poulat",
      addressComplement: "",
      addressPostalCode: "38000",
      addressCity: "Grenoble",
      addressCountry: "France",
    });
    expect(addressToSend(form, null)?.addressId).toBeNull();
  });

  it("needs a street, a 5-digit postcode and a town, like M's form", () => {
    const ok = { ...EMPTY_ADDRESS, street: "rue X", postalCode: "38000", city: "Grenoble" };
    expect(addressToSend(ok, null)).not.toBeNull();
    expect(addressToSend({ ...ok, street: " " }, null)).toBeNull();
    expect(addressToSend({ ...ok, postalCode: "3800" }, null)).toBeNull();
    expect(addressToSend({ ...ok, city: "" }, null)).toBeNull();
  });

  it("reads one line and the form back", () => {
    expect(addressLine(work)).toBe("12 rue Félix Poulat, 38000 Grenoble");
    expect(addressLine({ addressStreet: "Place X" })).toBe("Place X");
    expect(addressLine(null)).toBeNull();
    expect(addressForm(work).street).toBe("rue Félix Poulat");
  });

  it("picks the home, billing and work address (home since batch 2)", () => {
    const list = [{ addressName: "HOME", addressStreet: "a" }, work, { addressName: "INVOICING", addressStreet: "b" }];
    const got = addressesOf(list);
    expect(got.HOME?.addressStreet).toBe("a");
    expect(got.WORK?.addressId).toBe(7);
    expect(got.INVOICING?.addressStreet).toBe("b");
    expect(addressesOf(null)).toEqual({ HOME: null, INVOICING: null, WORK: null });
  });
});

describe("batch 2: home proof, licence, scans", () => {
  const form = { number: "8", street: "rue Lesdiguières", complement: "", postalCode: "38000", city: "Grenoble" };
  it("sends a home address with its proof only when one is picked", () => {
    expect(addressToSend(form, null)).not.toHaveProperty("frontSideScan");
    expect(addressToSend(form, null, "data:image/jpeg;base64,AAAA")).toMatchObject({ frontSideScan: "data:image/jpeg;base64,AAAA", hasUploadedScans: true });
  });
  it("a home address with a proof under check can't be changed (M's rule)", () => {
    expect(homeChecking({ addressStatus: "AWAITING_VALIDATION", documentaryProof: { documentaryProofFiles: [{}] } })).toBe(true);
    expect(homeChecking({ addressStatus: "AWAITING_VALIDATION", documentaryProof: { documentaryProofFiles: [] } })).toBe(false);
    expect(homeChecking({ addressStatus: "VERIFIED" })).toBe(false);
    expect(homeChecking(null)).toBe(false);
  });
  it("sends the licence as M's site does: both photos, number / date / place empty", () => {
    expect(licenceToSend("data:a", null)).toBeNull();
    expect(licenceToSend(null, "data:b")).toBeNull();
    expect(licenceToSend("data:a", "data:b")).toEqual({
      licenseNumber: "",
      issueDate: "",
      issueLocation: "",
      hasUploadedScans: true,
      frontSideScan: "data:a",
      backSideScan: "data:b",
      status: "",
    });
  });
  it("takes photos and PDFs only", () => {
    expect(scanKind("image/jpeg")).toBe("image");
    expect(scanKind("image/png")).toBe("image");
    expect(scanKind("image/heic")).toBe("image");
    expect(scanKind("application/pdf")).toBe("pdf");
    expect(scanKind("image/svg+xml")).toBeNull();
    expect(scanKind("text/plain")).toBeNull();
    expect(scanKind("")).toBeNull();
  });
  it("measures a data URL and shrinks a big photo to 2000 px, never enlarges", () => {
    expect(dataUrlBytes("data:image/jpeg;base64,QUJD")).toBe(3);
    expect(dataUrlBytes("data:x;base64,QUI=")).toBe(2);
    expect(scaledSize(4032, 3024)).toEqual({ w: 2000, h: 1500 });
    expect(scaledSize(3024, 4032)).toEqual({ w: 1500, h: 2000 });
    expect(scaledSize(800, 600)).toEqual({ w: 800, h: 600 });
  });
});

describe("discount proofs", () => {
  it("checks the INE as M does (9 digits + 2 letters, or 10 + 1), upper-cased", () => {
    expect(ineToSend("123456789ab")).toBe("123456789AB");
    expect(ineToSend("1234567890 a")).toBe("1234567890A");
    expect(ineToSend("12345678AB")).toBeNull();
    expect(ineToSend("")).toBeNull();
  });
  it("student form: consent required; INE or at least one document", () => {
    const base = { type: "NO_SCHOLARSHIP" as const, ine: "123456789AB", consent: true, withIne: true, docs: [] };
    expect(studentToSend({ ...base, consent: false })).toBeNull();
    expect(studentToSend({ ...base, ine: "12" })).toBeNull();
    expect(studentToSend({ ...base, withIne: false })).toBeNull();
    const withIne = studentToSend(base)!;
    expect(JSON.parse(String(withIne.get("additionalData")))).toEqual({ type: "NO_SCHOLARSHIP", ine: "123456789AB" });
    const docs = studentToSend({ ...base, withIne: false, docs: ["data:image/jpeg;base64,QUJD"] })!;
    const f = docs.get("files") as File;
    expect([f.name, f.type, f.size]).toEqual(["justificatif-1.jpeg", "image/jpeg", 3]);
  });
});


describe("homeProofRequired", () => {
  it("only when Citiz is in /v1/partners/me, whatever its status (as M's site)", () => {
    expect(homeProofRequired({ Citiz: "ACTIVE" })).toBe(true);
    expect(homeProofRequired({ Citiz: "AWAITING_MDM_VALIDATION" })).toBe(true);
    expect(homeProofRequired({ Effia: "ACTIVE", Ecov: "ACTIVE" })).toBe(false);
    expect(homeProofRequired({})).toBe(false);
    expect(homeProofRequired(undefined)).toBe(false);
    expect(homeProofRequired(null)).toBe(false);
  });
});

describe("verifiedHomeChanged", () => {
  const home = { addressStatus: "VERIFIED", addressNumber: "12", addressStreet: "rue Lesdiguières", addressPostalCode: "38000", addressCity: "Grenoble" };
  it("a VERIFIED home address changed needs a new proof; same address (spaces aside) doesn't", () => {
    expect(verifiedHomeChanged(home, addressForm(home))).toBe(false);
    expect(verifiedHomeChanged(home, { ...addressForm(home), street: " rue  Lesdiguières ", postalCode: "38 000" })).toBe(false);
    expect(verifiedHomeChanged(home, { ...addressForm(home), number: "14" })).toBe(true);
    expect(verifiedHomeChanged(home, { ...addressForm(home), complement: "Bât. B" })).toBe(true);
  });
  it("not VERIFIED (or none yet): no rule", () => {
    expect(verifiedHomeChanged({ ...home, addressStatus: "AWAITING_VALIDATION" }, EMPTY_ADDRESS)).toBe(false);
    expect(verifiedHomeChanged({ ...home, addressStatus: undefined }, EMPTY_ADDRESS)).toBe(false);
    expect(verifiedHomeChanged(null, EMPTY_ADDRESS)).toBe(false);
  });
});
