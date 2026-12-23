import rules from "./data/opco-rules.json";
import idccTable from "./data/idcc-opco.json";
import type {
  EstimateInput,
  EstimateResult,
  OpcoId,
  ScenarioResult,
  SizeBand,
} from "./types";

interface BandRule {
  annualCapPerCompany: number;
  hourlyCapPerTrainee?: number;
  /** Plafond par jour de formation pour le groupe, en intra-entreprise. */
  dailyCapIntra?: number;
  /** Nombre d'heures financées par stagiaire (plafond horaire). */
  maxHoursPerTrainee?: number;
}
type Bands = Partial<Record<SizeBand, BandRule>>;

interface AktoBranch {
  label: string;
  idcc: string[];
  sourceUrl: string;
  bands: Bands;
  notes: string[];
  outOfScopeMessage?: Partial<Record<SizeBand, string>>;
  /** Financement suspendu par l'OPCO. À retirer seulement quand AKTO rouvre les demandes. */
  suspension?: { bands: SizeBand[]; sourceUrl: string; title: string; rulesYear: number; message: string; conventionalPlan?: boolean };
}

const HOURS_PER_DAY = 7;

const verifiedLabels: Record<string, string> = {
  afdas: rules.opcos.afdas.label,
  atlas: rules.opcos.atlas.label,
  akto: rules.opcos.akto.label,
};

function opcoLabel(opco: OpcoId): string {
  return (
    verifiedLabels[opco] ??
    (rules.labels as Record<string, string>)[opco] ??
    opco
  );
}

function toConfirm(
  opco: OpcoId,
  reason: Extract<EstimateResult, { status: "to_confirm" }>["reason"],
  message: string,
): EstimateResult {
  return { status: "to_confirm", reason, opco, opcoLabel: opcoLabel(opco), message };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Exportée pour les tests (barèmes suspendus) ; l'API publique est `estimate`. */
export function computeScenario(
  hours: number,
  participants: number,
  rule: BandRule,
  quoteHt?: number,
  format?: EstimateInput["format"],
): ScenarioResult {
  const paidHours = Math.min(hours, rule.maxHoursPerTrainee ?? hours);
  const hourlyCeiling =
    rule.hourlyCapPerTrainee !== undefined
      ? round2(rule.hourlyCapPerTrainee * paidHours * participants)
      : undefined;
  const annualCeiling = rule.annualCapPerCompany;
  const dailyCeiling =
    rule.dailyCapIntra !== undefined && format !== "inter"
      ? round2((rule.dailyCapIntra * hours) / HOURS_PER_DAY)
      : undefined;
  let maxCoverage = annualCeiling;
  let limitedBy: ScenarioResult["limitedBy"] = "annual";
  if (dailyCeiling !== undefined && dailyCeiling < maxCoverage) {
    maxCoverage = dailyCeiling;
    limitedBy = "daily";
  }
  if (hourlyCeiling !== undefined && hourlyCeiling < maxCoverage) {
    maxCoverage = hourlyCeiling;
    limitedBy = "hourly";
  }

  const result: ScenarioResult = {
    hours,
    participants,
    maxCoverageHt: maxCoverage,
    hourlyCeilingHt: hourlyCeiling,
    ...(paidHours < hours ? { hourlyCapHours: paidHours } : {}),
    dailyCeilingHt: dailyCeiling,
    annualCeilingHt: annualCeiling,
    limitedBy,
  };
  if (quoteHt !== undefined) {
    const covered = Math.min(quoteHt, maxCoverage);
    result.coveredHt = round2(covered);
    result.remainingHt = round2(quoteHt - covered);
  }
  return result;
}

function validate(input: EstimateInput): string | null {
  if (!Number.isInteger(input.participants) || input.participants < 1) {
    return "Le nombre de participants doit être un entier supérieur ou égal à 1.";
  }
  if (!input.durationsHours.length || input.durationsHours.some((h) => !(h > 0))) {
    return "Les durées de formation doivent être des nombres d'heures positifs.";
  }
  if (input.quoteHt !== undefined && !(input.quoteHt >= 0)) {
    return "Le montant du devis doit être positif.";
  }
  return null;
}

/** Les IDCC ont 4 chiffres dans les tables ("0573"), mais sont souvent écrits sans zéro initial ("573"). */
const normalizeIdcc = (idcc: string) => idcc.trim().padStart(4, "0");

function aktoBranchFromIdcc(idcc?: string): AktoBranch | undefined {
  if (!idcc) return undefined;
  const code = normalizeIdcc(idcc);
  return Object.values(rules.opcos.akto.branches as Record<string, AktoBranch>).find((b) =>
    b.idcc.includes(code),
  );
}

/** Branche Atlas déduite de l'IDCC (undefined si inconnue ou non chiffrée). */
export function atlasBranchFromIdcc(idcc?: string): string | undefined {
  if (!idcc) return undefined;
  const entry = (idccTable.map as Record<string, { opco?: string; atlasBranch?: string }>)[normalizeIdcc(idcc)];
  return entry?.opco === "atlas" ? entry.atlasBranch : undefined;
}

/** OPCO suggéré d'après un IDCC (undefined si la table ne le connaît pas : l'utilisateur choisit). */
export function opcoFromIdcc(idcc: string): OpcoId | undefined {
  const entry = (idccTable.map as Record<string, { opco?: string }>)[normalizeIdcc(idcc)];
  return entry?.opco as OpcoId | undefined;
}

export function estimate(input: EstimateInput): EstimateResult {
  const invalid = validate(input);
  if (invalid) return toConfirm(input.opco, "invalid_input", invalid);

  const confirmMsg = (what: string) =>
    `${what} Nous confirmons votre prise en charge avec ${opcoLabel(input.opco)} lors de l'étude de votre dossier.`;

  let bands: Bands | undefined;
  let sourceUrl: string;
  let verifiedAt: string;
  let scheme: string;
  let notes: string[];
  let outOfScope: Partial<Record<SizeBand, string>> = {};

  if (input.opco === "afdas") {
    const r = rules.opcos.afdas;
    bands = r.bands as Bands;
    sourceUrl = r.sourceUrl;
    verifiedAt = r.verifiedAt;
    scheme = r.scheme;
    notes = [...r.notes];
    outOfScope = r.outOfScopeMessage as Partial<Record<SizeBand, string>>;
  } else if (input.opco === "atlas") {
    const branchKey = atlasBranchFromIdcc(input.idcc);
    const branch = branchKey
      ? (rules.opcos.atlas.branches as unknown as Record<string, (typeof rules.opcos.atlas.branches)["bet"]>)[branchKey]
      : undefined;
    if (!branch) {
      return toConfirm(
        input.opco,
        "branch_not_covered",
        confirmMsg("Le barème d'Atlas dépend de votre branche professionnelle, que nous n'avons pas encore intégrée."),
      );
    }
    bands = branch.bands as Bands;
    sourceUrl = branch.sourceUrl;
    verifiedAt = rules.opcos.atlas.verifiedAt;
    scheme = `${rules.opcos.atlas.scheme} · ${branch.label}`;
    notes = [...branch.notes];
  } else if (input.opco === "akto") {
    const branch = aktoBranchFromIdcc(input.idcc);
    if (!branch) {
      return toConfirm(
        input.opco,
        "branch_not_covered",
        confirmMsg("Le barème d'AKTO dépend de votre branche professionnelle, que nous n'avons pas encore intégrée."),
      );
    }
    if (branch.suspension?.bands.includes(input.sizeBand)) {
      const suspendedRule = branch.bands[input.sizeBand];
      return {
        status: "to_confirm",
        reason: "funding_suspended",
        opco: input.opco,
        opcoLabel: opcoLabel(input.opco),
        message: branch.suspension.message,
        sourceUrl: branch.suspension.sourceUrl,
        verifiedAt: rules.opcos.akto.verifiedAt,
        suspension: {
          title: branch.suspension.title,
          rulesYear: branch.suspension.rulesYear,
          conventionalPlan: branch.suspension.conventionalPlan ?? false,
          // Sans le devis : un reste à charge laisserait croire que ce montant est mobilisable.
          scenarios: suspendedRule
            ? input.durationsHours.map((h) => computeScenario(h, input.participants, suspendedRule, undefined, input.format))
            : [],
        },
      };
    }
    bands = branch.bands;
    sourceUrl = branch.sourceUrl;
    verifiedAt = rules.opcos.akto.verifiedAt;
    scheme = `${rules.opcos.akto.scheme} · ${branch.label}`;
    notes = [...branch.notes];
    outOfScope = branch.outOfScopeMessage ?? {};
  } else {
    return toConfirm(
      input.opco,
      "opco_not_covered",
      confirmMsg(`Le barème de ${opcoLabel(input.opco)} n'est pas encore intégré au simulateur.`),
    );
  }

  const bandRule = bands[input.sizeBand];
  if (!bandRule) {
    return toConfirm(
      input.opco,
      "size_not_covered",
      confirmMsg(
        outOfScope[input.sizeBand] ??
          "Pour cette taille d'entreprise, les règles de prise en charge sont différentes et ne sont pas encore intégrées.",
      ),
    );
  }

  const scenarios = input.durationsHours.map((h) =>
    computeScenario(h, input.participants, bandRule, input.quoteHt, input.format),
  );

  return {
    status: "estimated",
    opco: input.opco,
    opcoLabel: opcoLabel(input.opco),
    scheme,
    scenarios,
    notes: [
      ...notes,
      "Montants HT, sous réserve de fonds disponibles. Seul l'accord écrit de votre OPCO fixe le montant pris en charge.",
    ],
    sourceUrl,
    verifiedAt,
  };
}
