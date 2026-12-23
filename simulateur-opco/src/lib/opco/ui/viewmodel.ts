import type { EstimateResult, ScenarioResult } from '../types';
import { formatEuroHt, formatHours, formatRangeHt, pluralize } from './format';
import { withBonus, type BonusInfo } from './bonus';
import type { NoFundingInfo } from './no-funding';
import type { GenericEstimate } from './generic';

export interface ScenarioView {
  hours: number;
  title: string;
  amount: string;
  context: string;
  perParticipant?: string;
  /** Montant de la formation (par session) moins la prise en charge maximale, si le prix est connu. */
  estimatedRemaining?: string;
  /** Bonus cumulable (sous condition) : montant, prise en charge totale avec le bonus et reste à charge. */
  bonus?: { label: string; amount: string; total: string; remaining?: string; condition: string };
  limit: string;
  quote?: { covered: string; remaining: string; fullyCovered: boolean };
}

export type ResultView =
  | {
      kind: 'estimated';
      opcoLabel: string;
      scheme: string;
      scenarios: ScenarioView[];
      notes: string[];
      sourceUrl: string;
      verifiedAt: string;
      bonus?: BonusInfo;
    }
  | {
      kind: 'to_confirm';
      opcoLabel: string;
      message: string;
      /** Financement suspendu par l'OPCO : les montants de l'ancien barème ne sont donnés que pour information. */
      suspended?: { title: string; sourceLabel: string; sourceUrl: string; verifiedAt: string; past: { label: string; amount: string; detail: string }[] };
    };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Reste à charge d'une session : son montant moins la prise en charge, jamais négatif. */
export const remainingAfterCoverage = (priceHt: number, coverageHt: number): number =>
  round2(priceHt - Math.min(priceHt, coverageHt));

function limitSentence(s: ScenarioResult): string {
  const annual = s.annualCeilingHt;
  if (s.limitedBy === 'daily') {
    return `Limité par le plafond journalier des formations intra-entreprise (${formatEuroHt(s.maxCoverageHt)} pour ${formatHours(s.hours)} h).`;
  }
  if (s.hourlyCeilingHt === undefined) {
    return `Plafond annuel de ${formatEuroHt(annual ?? s.maxCoverageHt)} par entreprise, quel que soit le nombre de participants ni la durée de la formation.`;
  }
  if (s.limitedBy === 'annual') {
    return `Limité par le budget annuel de l'entreprise (${formatEuroHt(annual ?? s.maxCoverageHt)} par an). Le plafond horaire seul aurait donné ${formatEuroHt(s.hourlyCeilingHt)}.`;
  }
  const rate = round2(s.hourlyCeilingHt / ((s.hourlyCapHours ?? s.hours) * s.participants));
  const maxHours = s.hourlyCapHours === undefined ? '' : `, dans la limite de ${formatHours(s.hourlyCapHours)} h`;
  return `Limité par le plafond horaire de ${formatEuroHt(rate)} par heure et par stagiaire${maxHours}.`;
}

export type PriceFor = (hours: number) => number | undefined;

export function buildScenarioView(s: ScenarioResult, priceFor?: PriceFor, bonus?: BonusInfo | null): ScenarioView {
  const view: ScenarioView = {
    hours: s.hours,
    title: `Formation de ${formatHours(s.hours)} h`,
    amount: formatEuroHt(s.maxCoverageHt),
    context: `pour ${pluralize(s.participants, 'participant', 'participants')} par session`,
    limit: limitSentence(s),
  };
  const price = priceFor?.(s.hours);
  if (price !== undefined) view.estimatedRemaining = formatEuroHt(remainingAfterCoverage(price, s.maxCoverageHt));
  if (bonus) {
    const withIt = withBonus(s.maxCoverageHt, bonus, price);
    view.bonus = {
      label: bonus.label,
      amount: formatEuroHt(bonus.amountHt),
      total: formatEuroHt(withIt.totalHt),
      remaining: withIt.remainingHt === undefined ? undefined : formatEuroHt(withIt.remainingHt),
      condition: bonus.condition,
    };
  }
  if (s.hourlyCeilingHt !== undefined && s.limitedBy === 'hourly' && s.participants > 1) {
    view.perParticipant = `Soit ${formatEuroHt(round2(s.hourlyCeilingHt / s.participants))} par participant.`;
  }
  if (s.coveredHt !== undefined && s.remainingHt !== undefined) {
    view.quote = {
      covered: formatEuroHt(s.coveredHt),
      remaining: formatEuroHt(s.remainingHt),
      fullyCovered: s.remainingHt === 0,
    };
  }
  return view;
}

export function buildResultView(result: EstimateResult, priceFor?: PriceFor, bonus?: BonusInfo | null): ResultView {
  if (result.status === 'to_confirm') {
    const { opcoLabel, message, suspension, sourceUrl, verifiedAt } = result;
    if (!suspension || !sourceUrl || !verifiedAt) return { kind: 'to_confirm', opcoLabel, message };
    const past = suspension.scenarios.map((s) => ({
      label: `Montant ${suspension.conventionalPlan ? 'plan conventionnel' : 'financement'} ${suspension.rulesYear} à titre d'information : `,
      amount: formatEuroHt(s.maxCoverageHt),
      detail:
        `Formation de ${formatHours(s.hours)} h, ${pluralize(s.participants, 'participant', 'participants')} par session. ${limitSentence(s)}` +
        (s.limitedBy !== 'annual' && s.annualCeilingHt !== undefined ? ` Budget annuel : ${formatEuroHt(s.annualCeilingHt)} par entreprise.` : ''),
    }));
    const sourceLabel = suspension.conventionalPlan ? `règles de prise en charge ${opcoLabel} de votre branche` : `annonce de suspension ${opcoLabel}`;
    return { kind: 'to_confirm', opcoLabel, message, suspended: { title: suspension.title, sourceLabel, sourceUrl, verifiedAt, past } };
  }
  // Le dépôt avant le début de la formation est obligatoire : on l'ajoute si le barème ne le dit pas déjà.
  // La mention « montants HT, sous réserve… » figure déjà sous le résultat : pas de doublon dans la liste.
  const kept = result.notes.filter((n) => !/^montants ht, sous réserve/i.test(n));
  const notes = kept.some((n) => /avant le début/i.test(n))
    ? kept
    : [...kept, 'Le dossier de prise en charge doit être déposé avant le début de la formation.'];
  return {
    kind: 'estimated',
    opcoLabel: result.opcoLabel,
    scheme: result.scheme,
    scenarios: result.scenarios.map((s) => buildScenarioView(s, priceFor, bonus)),
    bonus: bonus ?? undefined,
    notes,
    sourceUrl: result.sourceUrl,
    verifiedAt: result.verifiedAt,
  };
}

const CAP_LABELS = { hourly: 'horaire', daily: 'journalier', annual: 'annuel' } as const;

/** Résumé en une ligne du résultat affiché, pour l'enregistrement du lead. */
export function summarizeResult(
  result: EstimateResult,
  priceFor?: PriceFor,
  quoteHt?: number,
  bonus?: BonusInfo | null,
  noFunding?: NoFundingInfo | null,
): string {
  if (result.status === 'to_confirm') {
    if (result.suspension) {
      const past = result.suspension.scenarios.map((s) => `${formatHours(s.hours)} h : ${formatEuroHt(s.maxCoverageHt)}`).join(' | ');
      const relay = result.suspension.conventionalPlan;
      const base = `Financement PDC suspendu par ${result.opcoLabel}${relay ? ' (relais possible : plan conventionnel)' : ''}.`;
      return past ? `${base} Montant ${relay ? 'plan conventionnel ' : ''}${result.suspension.rulesYear} à titre d'information : ${past}` : `${base} Aucun montant publié`;
    }
    const base = noFunding
      ? `Pas de financement PDC ${result.opcoLabel} (${noFunding.label} : PDC réservé aux entreprises de moins de ${noFunding.publicBelow} salariés)`
      : `Barème à confirmer (${result.reason})`;
    return bonus ? `${base} ; Autre prise en charge : bonus « Transition écologique » de ${formatEuroHt(bonus.amountHt)} par an (sous condition d'un module d'IA durable)` : base;
  }
  return result.scenarios
    .map((s) => {
      const bonusPart = bonus ? bonusSummary(s.maxCoverageHt, bonus, quoteHt ?? priceFor?.(s.hours)) : '';
      if (quoteHt !== undefined && s.coveredHt !== undefined && s.remainingHt !== undefined) {
        const cap = `plafond ${CAP_LABELS[s.limitedBy]} de ${formatEuroHt(s.maxCoverageHt)}`;
        return `Devis ${formatEuroHt(quoteHt)} sur ${formatHours(s.hours)} h : prise en charge ${formatEuroHt(s.coveredHt)} (${cap}), reste à charge ${formatEuroHt(s.remainingHt)}${bonus ? ' hors bonus' : ''}${bonusPart}`;
      }
      const price = s.coveredHt === undefined ? priceFor?.(s.hours) : undefined;
      const remaining = price !== undefined ? `, reste à charge estimé ${formatEuroHt(remainingAfterCoverage(price, s.maxCoverageHt))}${bonus ? ' hors bonus' : ''}` : '';
      const base = `${s.hours} h : jusqu'à ${formatEuroHt(s.maxCoverageHt)} (plafond ${CAP_LABELS[s.limitedBy]})${remaining}`;
      return `${s.coveredHt !== undefined && s.remainingHt !== undefined ? `${base}, pris en charge ${formatEuroHt(s.coveredHt)}, reste à charge ${formatEuroHt(s.remainingHt)}` : base}${bonusPart}`;
    })
    .join(' | ');
}

function bonusSummary(maxCoverageHt: number, bonus: BonusInfo, priceHt?: number): string {
  const withIt = withBonus(maxCoverageHt, bonus, priceHt);
  const remaining = withIt.remainingHt !== undefined ? `, reste à charge total ${formatEuroHt(withIt.remainingHt)}` : '';
  return ` ; Autre prise en charge : bonus « Transition écologique » de ${formatEuroHt(bonus.amountHt)} (sous condition d'un module d'IA durable), prise en charge totale jusqu'à ${formatEuroHt(withIt.totalHt)}${remaining}`;
}

export interface GenericScenarioView {
  hours: number;
  title: string;
  amount: string;
  context: string;
  estimatedRemaining?: string;
  quote?: { covered: string; remaining: string };
}

export function buildGenericView(generic: GenericEstimate, priceFor?: PriceFor): {
  scenarios: GenericScenarioView[];
  sources: string[];
  /** Vrai quand la borne haute ne change pas avec la durée (plafond annuel par entreprise). */
  sameHigh: boolean;
} {
  return {
    sources: generic.sources,
    sameHigh: generic.scenarios.length > 1 && generic.scenarios.every((s) => s.highHt === generic.scenarios[0].highHt),
    scenarios: generic.scenarios.map((s) => {
      const view: GenericScenarioView = {
        hours: s.hours,
        title: `Formation de ${formatHours(s.hours)} h`,
        amount: formatRangeHt(s.lowHt, s.highHt),
        context: `pour ${pluralize(s.participants, 'participant', 'participants')} par session`,
      };
      const price = priceFor?.(s.hours);
      if (price !== undefined) {
        // Meilleur cas : prise en charge haute ; pire cas : prise en charge basse.
        view.estimatedRemaining = formatRangeHt(
          remainingAfterCoverage(price, s.highHt),
          remainingAfterCoverage(price, s.lowHt),
        );
      }
      if (s.coveredLowHt !== undefined && s.coveredHighHt !== undefined && s.remainingLowHt !== undefined && s.remainingHighHt !== undefined) {
        view.quote = {
          covered: formatRangeHt(s.coveredLowHt, s.coveredHighHt),
          remaining: formatRangeHt(s.remainingLowHt, s.remainingHighHt),
        };
      }
      return view;
    }),
  };
}

/** Résumé de ce qui est réellement affiché (barème chiffré, fourchette générique ou « à confirmer »). */
export function summarizeDisplayed(
  result: EstimateResult,
  generic: GenericEstimate | null,
  priceFor?: PriceFor,
  quoteHt?: number,
  bonus?: BonusInfo | null,
  noFunding?: NoFundingInfo | null,
): string {
  if (result.status === 'to_confirm' && generic) {
    const ranges = generic.scenarios
      .map((s) => {
        if (quoteHt !== undefined && s.coveredLowHt !== undefined && s.coveredHighHt !== undefined && s.remainingLowHt !== undefined && s.remainingHighHt !== undefined) {
          return `Devis ${formatEuroHt(quoteHt)} sur ${formatHours(s.hours)} h : prise en charge ${formatRangeHt(s.coveredLowHt, s.coveredHighHt)}, reste à charge ${formatRangeHt(s.remainingLowHt, s.remainingHighHt)}`;
        }
        const price = priceFor?.(s.hours);
        const remaining =
          price !== undefined
            ? `, reste à charge estimé ${formatRangeHt(remainingAfterCoverage(price, s.highHt), remainingAfterCoverage(price, s.lowHt))}`
            : '';
        return `${s.hours} h : ${formatRangeHt(s.lowHt, s.highHt)}${remaining}`;
      })
      .join(' | ');
    return `Estimation générique (${result.reason}) : ${ranges}`;
  }
  return summarizeResult(result, priceFor, quoteHt, bonus, noFunding);
}
