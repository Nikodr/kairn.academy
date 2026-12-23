const env = import.meta.env;

/** Organisme qui dispense et facture les formations (seul certifié Qualiopi). */
export const PROVIDER = {
  name: 'The Green Compagnon',
  qualiopiNumber: '770211-1',
  qualiopiCategory: 'actions de formation',
};

/** Mention de certification, à afficher partout où l'on dit que The Green Compagnon dispense et facture. */
export const QUALIOPI_TEXT = `certifié Qualiopi (n° ${PROVIDER.qualiopiNumber}) au titre de la catégorie « ${PROVIDER.qualiopiCategory} »`;

/**
 * Formulaire Brevo intégré qui reçoit les leads : son attribut « action » (https://xxxx.sibforms.com/serve/...).
 * Lu d'abord sur la page (attribut data-brevo-url de #opco-sim), pour qu'un site statique le règle sans recompiler,
 * sinon à la compilation (PUBLIC_OPCO_BREVO_URL). L'URL est publique : elle permet seulement d'ajouter un contact.
 */
export function leadsEndpoint(): string {
  const fromPage = typeof document === 'undefined' ? '' : document.getElementById('opco-sim')?.dataset.brevoUrl ?? '';
  return fromPage || (env.PUBLIC_OPCO_BREVO_URL ?? '');
}

/**
 * Vérification anti-robot Cloudflare Turnstile, facultative : sans clé, le parcours n'en affiche pas.
 * Brevo ne vérifie pas le jeton ; il filtre les robots avec son champ piège (email_address_check).
 * Clé de test publique de Cloudflare (réussit toujours), utilisée uniquement en développement.
 */
const TURNSTILE_DEV_TEST_KEY = '1x00000000000000000000AA';
export const TURNSTILE_SITE_KEY: string =
  env.PUBLIC_TURNSTILE_SITE_KEY ?? (env.DEV ? TURNSTILE_DEV_TEST_KEY : '');

/** Durées dont la prise en charge a son propre champ dans le formulaire Brevo (PEC_7H_HT, PEC_14H_HT). */
export const DURATIONS_HOURS = [7, 14];

/** Une session accueille au plus 12 personnes : le montant de la formation est par session. */
export const MAX_PARTICIPANTS_PER_SESSION = 12;

/** À faire valider par TGC (responsable du traitement) : doit être identique dans la politique de confidentialité. */
export const RETENTION_YEARS = 3;

/** À incrémenter à chaque changement du texte de consentement, pour savoir à quelle version chaque personne a consenti. */
export const CONSENT_VERSION = '2026-10-09';

export const CONTACT_EMAIL = 'nicolas@kairn.academy';
export const CONTACT_PATH = '/contact';
export const PRIVACY_PATH = '/confidentialite';
