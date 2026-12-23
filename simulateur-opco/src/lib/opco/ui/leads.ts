import type { EstimateResult, OpcoId, SizeBand } from '../types';
import { CONSENT_VERSION, DURATIONS_HOURS, leadsEndpoint } from './config';
import type { GenericEstimate } from './generic';
import { opcoLabel, sizeLabel } from './options';
import { priceResolver } from './pricing';
import { bonusFor } from './bonus';
import { noFundingForResult } from './no-funding';
import { remainingAfterCoverage, summarizeDisplayed } from './viewmodel';

export type ResultType = 'Chiffré' | 'Fourchette générique' | 'À confirmer' | 'Aucun financement PDC';

/**
 * Données d'une simulation, envoyées au formulaire Brevo sous forme d'attributs de contact (voir toBrevoFields).
 * Toutes les clés sont toujours présentes (chaîne vide ou null si non renseigné).
 */
export interface LeadPayload {
  source: 'kairn.academy/simulateur-opco';
  consentVersion: string;
  firstName: string;
  email: string;
  companyName: string;
  siren: string;
  opco: string;
  sizeBand: string;
  idcc: string;
  participants: number;
  quoteHt: number | null;
  coverage7hHt: number | null;
  coverage14hHt: number | null;
  remaining7hHt: number | null;
  remaining14hHt: number | null;
  quoteCoverageHt: number | null;
  quoteRemainingHt: number | null;
  /** Autre prise en charge (bonus Transition écologique, sous condition) : montant HT par an et par entreprise. */
  otherCoverageHt: number | null;
  resultType: ResultType;
  resultSummary: string;
  turnstileToken: string;
}

export interface LeadInput {
  firstName: string;
  email: string;
  companyName: string;
  siren?: string;
  opco: OpcoId;
  sizeBand: SizeBand;
  idcc?: string;
  participants: number;
  quoteHt?: number;
  result: EstimateResult;
  generic: GenericEstimate | null;
  turnstileToken: string;
}

function resultTypeOf(input: LeadInput): ResultType {
  if (input.result.status === 'estimated') return 'Chiffré';
  // Une suspension réutilise ce type (valeur déjà connue de Brevo) ; le résumé précise qu'il s'agit d'une suspension.
  if (input.result.reason === 'funding_suspended' || noFundingForResult(input, input.result)) return 'Aucun financement PDC';
  return input.generic ? 'Fourchette générique' : 'À confirmer';
}

/** Plafond chiffré pour une durée, seulement si un barème officiel a été appliqué. */
function coverageFor(result: EstimateResult, hours: number): number | null {
  if (result.status !== 'estimated') return null;
  return result.scenarios.find((s) => s.hours === hours)?.maxCoverageHt ?? null;
}

/** Reste à charge estimé d'une session, seulement quand un barème officiel a été appliqué. */
function remainingFor(result: EstimateResult, hours: number, quoteHt?: number, otherCoverageHt = 0): number | null {
  const coverage = coverageFor(result, hours);
  const price = priceResolver(quoteHt)(hours);
  return coverage === null || price === undefined ? null : remainingAfterCoverage(price, coverage + otherCoverageHt);
}

/**
 * Avec un devis : ce que l'OPCO couvre sur ce devis (plafond appliqué) et le reste à charge.
 * Pour une fourchette générique, on enregistre le cas le plus prudent : prise en charge basse et reste à charge haut
 * (le "Type de résultat" indique qu'il s'agit d'une fourchette).
 */
function quoteAmounts(input: LeadInput, otherCoverageHt = 0): { covered: number | null; remaining: number | null } {
  if (input.quoteHt === undefined) return { covered: null, remaining: null };
  if (input.result.status === 'estimated') {
    const scenario = input.result.scenarios[0];
    if (scenario?.coveredHt === undefined || scenario.remainingHt === undefined) return { covered: null, remaining: null };
    return { covered: scenario.coveredHt, remaining: otherCoverageHt ? remainingAfterCoverage(input.quoteHt, scenario.maxCoverageHt + otherCoverageHt) : scenario.remainingHt };
  }
  const generic = input.generic?.scenarios[0];
  return { covered: generic?.coveredLowHt ?? null, remaining: generic?.remainingHighHt ?? null };
}

export function buildLeadPayload(input: LeadInput): LeadPayload {
  const bonus = bonusFor(input);
  const other = bonus?.amountHt ?? 0;
  const quote = quoteAmounts(input, other);
  const [short, long] = DURATIONS_HOURS;
  return {
    source: 'kairn.academy/simulateur-opco',
    consentVersion: CONSENT_VERSION,
    firstName: input.firstName,
    email: input.email,
    companyName: input.companyName,
    siren: input.siren ?? '',
    opco: opcoLabel(input.opco),
    sizeBand: sizeLabel(input.sizeBand),
    idcc: input.idcc ?? '',
    participants: input.participants,
    quoteHt: input.quoteHt ?? null,
    coverage7hHt: coverageFor(input.result, short),
    coverage14hHt: coverageFor(input.result, long),
    remaining7hHt: remainingFor(input.result, short, input.quoteHt, other),
    remaining14hHt: remainingFor(input.result, long, input.quoteHt, other),
    quoteCoverageHt: quote.covered,
    quoteRemainingHt: quote.remaining,
    otherCoverageHt: bonus?.amountHt ?? null,
    resultType: resultTypeOf(input),
    resultSummary: summarizeDisplayed(input.result, input.generic, priceResolver(input.quoteHt), input.quoteHt, bonus, noFundingForResult(input, input.result)),
    turnstileToken: input.turnstileToken,
  };
}

const TIMEOUT_MS = 15_000;

/** Longueur maximale d'un champ texte accepté par un formulaire Brevo (constaté le 27/10/2026). */
export const BREVO_TEXT_MAX = 500;

/**
 * Champs du formulaire Brevo. Brevo lit chaque champ par son nom : chaque attribut doit exister dans le compte
 * et figurer en champ caché dans le formulaire (EMAIL et PRENOM y sont des champs visibles ou cachés, au choix).
 * Les montants sont en € HT ; une valeur absente reste vide, sans valeur par défaut inventée.
 */
export function toBrevoFields(payload: LeadPayload): Record<string, string> {
  const text = (value: string | number | null) => (value === null ? '' : String(value));
  // Un formulaire Brevo refuse un champ texte de plus de 500 caractères : le résumé est tronqué,
  // les montants restent complets dans leurs propres champs.
  const short = (value: string) => (value.length <= BREVO_TEXT_MAX ? value : `${value.slice(0, BREVO_TEXT_MAX - 1)}…`);
  return {
    EMAIL: payload.email,
    PRENOM: payload.firstName,
    ENTREPRISE: payload.companyName,
    SIREN: payload.siren,
    OPCO: payload.opco,
    EFFECTIF: payload.sizeBand,
    IDCC: payload.idcc,
    PARTICIPANTS: text(payload.participants),
    DEVIS_HT: text(payload.quoteHt),
    PEC_7H_HT: text(payload.coverage7hHt),
    PEC_14H_HT: text(payload.coverage14hHt),
    RESTE_7H_HT: text(payload.remaining7hHt),
    RESTE_14H_HT: text(payload.remaining14hHt),
    PEC_DEVIS_HT: text(payload.quoteCoverageHt),
    RESTE_DEVIS_HT: text(payload.quoteRemainingHt),
    AUTRE_PEC_HT: text(payload.otherCoverageHt),
    TYPE_RESULTAT: payload.resultType,
    RESUME_SIMULATION: short(payload.resultSummary),
    CONSENTEMENT_VERSION: payload.consentVersion,
    // Champs techniques du formulaire Brevo : piège à robots (doit rester vide) et langue.
    email_address_check: '',
    locale: 'fr',
  };
}

/**
 * Envoie le lead au formulaire Brevo, comme le script officiel de Brevo : ?isAjax=1 et réponse JSON
 * { success, errors }. Un refus de Brevo (email invalide, champ manquant) est donc détecté, pas seulement
 * un échec réseau.
 */
export async function sendLead(payload: LeadPayload): Promise<void> {
  const endpoint = leadsEndpoint();
  if (!endpoint) {
    if (import.meta.env.DEV) {
      console.info('[simulateur-opco] URL du formulaire Brevo absente : lead non envoyé (mode développement).', payload);
      return;
    }
    throw new Error("Le service d'enregistrement n'est pas configuré.");
  }
  const body = new FormData();
  for (const [key, value] of Object.entries(toBrevoFields(payload))) body.append(key, value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const separator = endpoint.includes('?') ? '&' : '?';
    const response = await fetch(`${endpoint}${separator}isAjax=1`, { method: 'POST', body, signal: controller.signal });
    const json = (await response.json()) as { success?: boolean; errors?: unknown };
    if (!json.success) throw new Error(`Brevo a refusé le lead : ${JSON.stringify(json.errors ?? json)}`);
  } finally {
    clearTimeout(timer);
  }
}
