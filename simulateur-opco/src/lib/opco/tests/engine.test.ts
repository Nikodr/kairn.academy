import { describe, expect, it } from "vitest";
import { computeScenario, estimate, opcoFromIdcc } from "../engine";
import rules from "../data/opco-rules.json";
import { normalizeCompany, sizeBandFromInsee } from "../registry";

const base = { participants: 1, durationsHours: [7, 14] };

describe("Afdas 2026", () => {
  it("applique le plafond horaire de 40 €/h par stagiaire (moins de 11 salariés)", () => {
    const r = estimate({ ...base, opco: "afdas", sizeBand: "lt11" });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios.map((s) => s.maxCoverageHt)).toEqual([280, 560]);
    expect(r.scenarios.every((s) => s.limitedBy === "hourly")).toBe(true);
  });

  it("multiplie par le nombre de participants mais borne par le plafond annuel", () => {
    // 14 h × 40 € × 3 = 1 680 € > 1 100 € de plafond annuel (moins de 11)
    const r = estimate({ opco: "afdas", sizeBand: "lt11", participants: 3, durationsHours: [14] });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].hourlyCeilingHt).toBe(1680);
    expect(r.scenarios[0].maxCoverageHt).toBe(1100);
    expect(r.scenarios[0].limitedBy).toBe("annual");
  });

  it("utilise 1 800 € de plafond annuel pour 11 à 49 salariés", () => {
    const r = estimate({ opco: "afdas", sizeBand: "11-49", participants: 5, durationsHours: [14] });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].maxCoverageHt).toBe(1800);
  });

  it("calcule le reste à charge quand un devis est saisi", () => {
    const r = estimate({ ...base, opco: "afdas", sizeBand: "lt11", durationsHours: [14], quoteHt: 1490 });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].coveredHt).toBe(560);
    expect(r.scenarios[0].remainingHt).toBe(930);
  });

  it("ne prend pas en charge plus que le devis", () => {
    const r = estimate({ ...base, opco: "afdas", sizeBand: "lt11", durationsHours: [14], quoteHt: 300 });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].coveredHt).toBe(300);
    expect(r.scenarios[0].remainingHt).toBe(0);
  });
});

describe("Atlas 2026, branche BET (IDCC 1486)", () => {
  it("applique le plafond annuel seul (sans plafond horaire)", () => {
    const r = estimate({ ...base, opco: "atlas", sizeBand: "lt11", idcc: "1486" });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios.map((s) => s.maxCoverageHt)).toEqual([2500, 2500]);
    expect(r.scenarios[0].hourlyCeilingHt).toBeUndefined();
    expect(r.scenarios[0].limitedBy).toBe("annual");
  });

  it("utilise 3 000 € pour 11 à 49 salariés", () => {
    const r = estimate({ ...base, opco: "atlas", sizeBand: "11-49", idcc: "1486" });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].maxCoverageHt).toBe(3000);
  });

  it("couvre entièrement un devis de 1 490 € HT", () => {
    const r = estimate({ ...base, opco: "atlas", sizeBand: "lt11", idcc: "1486", durationsHours: [14], quoteHt: 1490 });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].coveredHt).toBe(1490);
    expect(r.scenarios[0].remainingHt).toBe(0);
  });

  it("utilise 4 000 € pour 50 à 299 salariés", () => {
    const r = estimate({ ...base, opco: "atlas", sizeBand: "50-299", idcc: "1486", quoteHt: 1490, durationsHours: [14] });
    if (r.status !== "estimated") throw new Error("attendu : estimated");
    expect(r.scenarios[0].maxCoverageHt).toBe(4000);
    expect(r.scenarios[0].remainingHt).toBe(0);
  });

  it("renvoie « à confirmer » si la branche n'est pas chiffrée", () => {
    const r = estimate({ ...base, opco: "atlas", sizeBand: "lt11", idcc: "3210" });
    expect(r).toMatchObject({ status: "to_confirm", reason: "branch_not_covered" });
  });

  it("renvoie « à confirmer » sans IDCC", () => {
    const r = estimate({ ...base, opco: "atlas", sizeBand: "lt11" });
    expect(r).toMatchObject({ status: "to_confirm", reason: "branch_not_covered" });
  });
});

describe("AKTO 2026, branche Commerces de gros (IDCC 0573)", () => {
  const { bands } = rules.opcos.akto.branches.commerces_gros;

  it("financement suspendu sous 50 salariés → message sourcé et montant 2026 pour information", () => {
    for (const sizeBand of ["lt11", "11-49"] as const) {
      const r = estimate({ ...base, opco: "akto", sizeBand, idcc: "0573", quoteHt: 1490 });
      expect(r).toMatchObject({ status: "to_confirm", reason: "funding_suspended", opcoLabel: "AKTO" });
      expect(r).not.toHaveProperty("scenarios");
      if (r.status !== "to_confirm") throw new Error("attendu : to_confirm");
      expect(r.message).toContain("suspendu");
      expect(r.sourceUrl).toContain("akto.fr");
      expect(r.verifiedAt).toBe("2026-12-23");
      expect(r.suspension?.title).toBe("Financement AKTO suspendu en attendant le budget 2027.");
      expect(r.suspension?.rulesYear).toBe(2026);
      expect(r.suspension?.scenarios.map((s) => s.maxCoverageHt)).toEqual(sizeBand === "lt11" ? [560, 1120] : [280, 560]);
      expect(r.suspension?.scenarios[0]).not.toHaveProperty("remainingHt");
    }
  });

  it("accepte l'IDCC écrit sans zéro initial", () => {
    expect(opcoFromIdcc("0573")).toBe("akto");
    expect(opcoFromIdcc("573")).toBe("akto");
    expect(estimate({ ...base, opco: "akto", sizeBand: "lt11", idcc: "573" })).toMatchObject({
      reason: "funding_suspended",
    });
  });

  it("50 salariés et plus → hors PDC mutualisé", () => {
    for (const sizeBand of ["50-299", "300+"] as const) {
      const r = estimate({ ...base, opco: "akto", sizeBand, idcc: "0573" });
      expect(r).toMatchObject({ status: "to_confirm", reason: "size_not_covered" });
      if (r.status === "to_confirm") expect(r.message).toContain("moins de 50 salariés");
    }
  });

  it("autre branche AKTO ou IDCC absent → à confirmer", () => {
    expect(estimate({ ...base, opco: "akto", sizeBand: "lt11", idcc: "1979" })).toMatchObject({ reason: "branch_not_covered" });
    expect(estimate({ ...base, opco: "akto", sizeBand: "lt11" })).toMatchObject({ reason: "branch_not_covered" });
  });

  // Barème actuellement suspendu : testé directement pour être prêt à la réouverture.
  it("barème : 80 €/h (moins de 11) et 40 €/h (11 à 49)", () => {
    expect([7, 14].map((h) => computeScenario(h, 1, bands.lt11).maxCoverageHt)).toEqual([560, 1120]);
    expect([7, 14].map((h) => computeScenario(h, 1, bands["11-49"]).maxCoverageHt)).toEqual([280, 560]);
  });

  it("barème : l'intra est borné à la journée, pas l'inter", () => {
    // 14 h × 80 € × 3 = 3 360 € ; intra : 2 jours × 1 000 €
    expect(computeScenario(14, 3, bands.lt11)).toMatchObject({ maxCoverageHt: 2000, limitedBy: "daily" });
    expect(computeScenario(14, 3, bands.lt11, undefined, "inter")).toMatchObject({ maxCoverageHt: 3360, limitedBy: "hourly" });
    expect(computeScenario(14, 3, bands["11-49"])).toMatchObject({ maxCoverageHt: 1600, limitedBy: "daily" });
  });

  it("barème : budget annuel de 6 000 €", () => {
    expect(computeScenario(14, 10, bands.lt11, undefined, "inter")).toMatchObject({ maxCoverageHt: 6000, limitedBy: "annual" });
  });
});

describe("AKTO : les dix autres branches au PDC suspendu", () => {
  // [idcc, montants 2026 pour 1 participant et 7 / 14 h, plan conventionnel en relais]
  const cases: [string, number[], boolean][] = [
    ["2149", [280, 560], false],
    ["2583", [280, 560], false],
    ["3243", [350, 700], false],
    ["8212", [280, 560], false],
    ["0158", [280, 560], false],
    ["2002", [], false], // barème retiré par AKTO
    ["2147", [], false], // barème retiré par AKTO
    ["3218", [245, 490], true],
    ["7520", [245, 490], true],
    ["1516", [420, 840], true],
    ["3043", [], true], // pas de plafond annuel publié
  ];

  it.each(cases)("IDCC %s", (idcc, amounts, conventionalPlan) => {
    expect(opcoFromIdcc(idcc)).toBe("akto");
    for (const sizeBand of ["lt11", "11-49"] as const) {
      const r = estimate({ ...base, opco: "akto", sizeBand, idcc });
      if (r.status !== "to_confirm") throw new Error("attendu : to_confirm");
      expect(r.reason).toBe("funding_suspended");
      expect(r.suspension?.scenarios.map((s) => s.maxCoverageHt)).toEqual(amounts);
      expect(r.suspension?.conventionalPlan).toBe(conventionalPlan);
      expect(r.message.includes("plan conventionnel")).toBe(conventionalPlan);
      expect(r.sourceUrl).toContain("akto.fr");
    }
    const big = estimate({ ...base, opco: "akto", sizeBand: "50-299", idcc });
    expect(big).toMatchObject({ status: "to_confirm", reason: "size_not_covered" });
    if (big.status === "to_confirm") expect(big.message.includes("plan conventionnel")).toBe(conventionalPlan);
  });

  it("un IDCC n'appartient qu'à une seule branche", () => {
    const all = Object.values(rules.opcos.akto.branches).flatMap((b) => b.idcc);
    expect(new Set(all).size).toBe(all.length);
  });

  it("plafonds annuels et journaliers propres à chaque branche", () => {
    const cap = (idcc: string, sizeBand: "lt11" | "11-49", participants: number, hours: number) => {
      const r = estimate({ opco: "akto", idcc, sizeBand, participants, durationsHours: [hours] });
      return r.status === "to_confirm" ? r.suspension?.scenarios[0] : undefined;
    };
    expect(cap("2149", "lt11", 12, 21)).toMatchObject({ maxCoverageHt: 3000, limitedBy: "annual" });
    expect(cap("2149", "11-49", 12, 14)).toMatchObject({ maxCoverageHt: 2500, limitedBy: "daily" });
    expect(cap("1516", "lt11", 12, 14)).toMatchObject({ maxCoverageHt: 4000, limitedBy: "daily" });
    // Autoroutes : 14 h financées au plus par salarié
    expect(cap("2583", "lt11", 1, 21)).toMatchObject({ maxCoverageHt: 560, hourlyCapHours: 14, limitedBy: "hourly" });
  });
});

describe("cas non couverts", () => {
  it("OPCO sans barème intégré → à confirmer", () => {
    const r = estimate({ ...base, opco: "opco2i", sizeBand: "lt11" });
    expect(r).toMatchObject({ status: "to_confirm", reason: "opco_not_covered", opcoLabel: "OPCO 2i" });
  });

  it("50 salariés et plus → à confirmer", () => {
    const afdas = estimate({ ...base, opco: "afdas", sizeBand: "50-299" });
    expect(afdas).toMatchObject({ status: "to_confirm", reason: "size_not_covered" });
    if (afdas.status === "to_confirm") expect(afdas.message).toContain("plan conventionnel");
    expect(estimate({ ...base, opco: "atlas", sizeBand: "300+", idcc: "1486" })).toMatchObject({
      status: "to_confirm",
      reason: "size_not_covered",
    });
  });

  it("entrées invalides → à confirmer", () => {
    expect(estimate({ ...base, opco: "afdas", sizeBand: "lt11", participants: 0 })).toMatchObject({
      status: "to_confirm",
      reason: "invalid_input",
    });
    expect(estimate({ ...base, opco: "afdas", sizeBand: "lt11", durationsHours: [0] })).toMatchObject({
      reason: "invalid_input",
    });
  });
});

describe("registre", () => {
  it("normalise sans conserver de données de dirigeant", () => {
    const company = normalizeCompany({
      siren: "884731514",
      nom_complet: "THE GREEN COMPAGNON",
      siege: { siret: "88473151400011", liste_idcc: ["1486"], region: "11", tranche_effectif_salarie: "NN" },
      // @ts-expect-error champ volontairement ignoré
      dirigeants: [{ nom: "X" }],
    });
    expect(company).toEqual({
      siren: "884731514",
      siret: "88473151400011",
      name: "THE GREEN COMPAGNON",
      idcc: ["1486"],
      region: "11",
      insee: "NN",
      sizeBand: undefined,
    });
  });

  it("déduit la bande d'effectif seulement sans ambiguïté", () => {
    expect(sizeBandFromInsee("02")).toBe("lt11");
    expect(sizeBandFromInsee("12")).toBe("11-49");
    expect(sizeBandFromInsee("11")).toBeUndefined(); // 10-19 : à cheval sur 11
    expect(sizeBandFromInsee("NN")).toBeUndefined();
    expect(sizeBandFromInsee("32")).toBeUndefined(); // 250-499 : à cheval sur 300
    expect(sizeBandFromInsee("22")).toBe("50-299");
  });

  it("suggère l'OPCO depuis l'IDCC connu", () => {
    expect(opcoFromIdcc("1486")).toBe("atlas");
    expect(opcoFromIdcc("9999")).toBeUndefined(); // sans convention : dépend de l'activité
    expect(opcoFromIdcc("2642")).toBe("afdas");
    expect(opcoFromIdcc("1480")).toBe("afdas");
    expect(opcoFromIdcc("0478")).toBe("atlas");
    expect(opcoFromIdcc("0787")).toBe("atlas");
  });
});
