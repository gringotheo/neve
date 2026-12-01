import { describe, expect, it } from "vitest";
import { displayCase, townFromAddress } from "./displayCase";

describe("displayCase", () => {
  it("writes a name M sends all in capitals in normal case, same words", () => {
    expect(displayCase("HOCHE - CENTRE")).toBe("Hoche - Centre");
    expect(displayCase("COGNIN LES GORGES - PLACE DE L'EGLISE")).toBe("Cognin les Gorges - Place de l'Eglise");
    expect(displayCase("GRENOBLE")).toBe("Grenoble");
    expect(displayCase("BRIÉ ET ANGONNES - TAVERNOLLES")).toBe("Brié et Angonnes - Tavernolles");
    expect(displayCase("LE FONTANIL CORNILLON - PALLUEL")).toBe("Le Fontanil Cornillon - Palluel");
  });
  it("keeps codes and numbers in capitals", () => {
    expect(displayCase("CATANE P+R")).toBe("Catane P+R");
    expect(displayCase("PARKING ESRF RN85")).toBe("Parking ESRF RN85");
  });
  it("leaves any text with a lower-case letter as M sent it", () => {
    expect(displayCase("COGNIN LES GORGES - Place de L'Eglise")).toBe("COGNIN LES GORGES - Place de L'Eglise");
    expect(displayCase("Mvélo+ Campus")).toBe("Mvélo+ Campus");
    expect(displayCase("12")).toBe("12");
  });
});

describe("townFromAddress", () => {
  it("takes the town after the postcode, in both formats M sends", () => {
    expect(townFromAddress("5062B Place de l'Église 38470 COGNIN-LES-GORGES")).toBe("COGNIN-LES-GORGES");
    expect(townFromAddress("[4 places des deux alpes][38860][Les Deux Alpes]")).toBe("Les Deux Alpes");
    expect(townFromAddress("Avenue Aristide Briand, 38600 FONTAINE")).toBe("FONTAINE");
  });
  it("is null when the address doesn't end with a postcode and a town", () => {
    expect(townFromAddress("Autoroute du Dauphiné")).toBeNull();
    expect(townFromAddress(undefined)).toBeNull();
  });
});
