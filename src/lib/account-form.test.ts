import { describe, expect, it } from "vitest";
import { isValidLogin, suggestLogin } from "./account-form";

/** Retour client 30/11 : « terga dounia » refusé par le serveur sans explication. Même règle que le backend. */
describe("nom d’utilisateur de connexion", () => {
  it("accepte vide, un identifiant simple ou un e-mail", () => {
    expect(isValidLogin("")).toBe(true);
    expect(isValidLogin("terga.dounia")).toBe(true);
    expect(isValidLogin("agent_caat-2")).toBe(true);
    expect(isValidLogin("terga@caat.dz")).toBe(true);
  });

  it("refuse espace, accent, trop court", () => {
    expect(isValidLogin("terga dounia")).toBe(false);
    expect(isValidLogin("dounia.é")).toBe(false);
    expect(isValidLogin("ab")).toBe(false);
  });

  it("propose une forme conforme", () => {
    expect(suggestLogin("terga dounia")).toBe("terga.dounia");
    expect(suggestLogin("  Hélène  Benali ")).toBe("helene.benali");
    expect(suggestLogin("é")).toBe("");
  });
});
