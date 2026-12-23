import { DURATIONS_HOURS } from './config';
import type { PriceFor } from './viewmodel';

/** Durée simulée : celle du devis (toujours saisie dans le formulaire). */
export const hoursFor = (quoteHt?: number, quoteHours?: number): number[] =>
  quoteHt !== undefined && quoteHours !== undefined ? [quoteHours] : DURATIONS_HOURS;

/** Montant de la session : le devis saisi tel quel. Le simulateur ne porte aucun tarif. */
export const priceResolver = (quoteHt?: number): PriceFor => () => quoteHt;
