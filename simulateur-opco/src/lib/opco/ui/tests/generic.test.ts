import { describe, expect, it } from 'vitest';
import { formatRangeHt } from '../format';
import { genericEstimate } from '../generic';
import { isSearchable } from '../idcc-search';
import { buildGenericView, summarizeDisplayed } from '../viewmodel';
import { estimate } from '../../engine';

const plain = (s: string) => s.replace(/[\s  ]+/g, ' ');
const base = { participants: 1, durationsHours: [7, 14] };

describe('fourchette générique', () => {
  it('va du plus bas au plus haut des barèmes relevés (moins de 11 salariés)', () => {
    const g = genericEstimate({ ...base, sizeBand: 'lt11' });
    expect(g?.sources).toEqual(['Afdas', 'Atlas, branche BET']);
    expect(g?.scenarios.map((s) => [s.lowHt, s.highHt])).toEqual([
      [280, 2500],
      [560, 2500],
    ]);
  });

  it('tient compte du nombre de participants et du plafond annuel', () => {
    const g = genericEstimate({ participants: 3, durationsHours: [14], sizeBand: '11-49' });
    expect(g?.scenarios[0]).toMatchObject({ lowHt: 1680, highHt: 3000 });
  });

  it('calcule la couverture et le reste à charge en fourchette quand il y a un devis', () => {
    const g = genericEstimate({ ...base, durationsHours: [14], sizeBand: 'lt11', quoteHt: 1490 });
    expect(g?.scenarios[0]).toMatchObject({
      coveredLowHt: 560,
      coveredHighHt: 1490,
      remainingLowHt: 0,
      remainingHighHt: 930,
    });
  });

  it("n'invente rien sans au moins deux barèmes applicables", () => {
    expect(genericEstimate({ ...base, sizeBand: '50-299' })).toBeNull(); // seul Atlas BET est chiffré
    expect(genericEstimate({ ...base, sizeBand: '300+' })).toBeNull();
  });

  it('formate les bornes et résume ce qui est affiché', () => {
    expect(plain(formatRangeHt(280, 2500))).toBe('280 € à 2 500 € HT');
    expect(plain(formatRangeHt(2500, 2500))).toBe('2 500 € HT');

    const g = genericEstimate({ ...base, sizeBand: 'lt11', quoteHt: 1490 });
    const view = buildGenericView(g!);
    expect(plain(view.scenarios[1].amount)).toBe('560 € à 2 500 € HT');
    expect(plain(view.scenarios[1].quote?.remaining ?? '')).toBe('0 € à 930 € HT');

    const result = estimate({ ...base, opco: 'atlas', sizeBand: 'lt11' });
    expect(plain(summarizeDisplayed(result, g))).toBe(
      'Estimation générique (branch_not_covered) : 7 h : 280 € à 2 500 € HT | 14 h : 560 € à 2 500 € HT',
    );
  });
});

describe('recherche de convention', () => {
  it('exige un numéro de 2 chiffres ou un nom de 3 lettres', () => {
    expect(isSearchable('1')).toBe(false);
    expect(isSearchable('43')).toBe(true);
    expect(isSearchable('sy')).toBe(false);
    expect(isSearchable('syntec')).toBe(true);
  });
});

describe('recherche locale de convention', () => {
  const titles = {
    '1486': ["Bureaux d'études techniques, cabinets d'ingénieurs-conseils et sociétés de conseils", 'BET, SYNTEC'],
    '0787': ["Personnel des cabinets d'experts-comptables et de commissaires aux comptes"],
    '2121': ['Édition'],
  };

  it('trouve par nom, par alias et sans tenir compte des accents', async () => {
    const { matchConventions } = await import('../idcc-search');
    expect(matchConventions(titles, 'syntec')[0]).toMatchObject({ idcc: '1486', opco: 'Atlas' });
    expect(matchConventions(titles, 'experts comptables')[0].idcc).toBe('0787');
    expect(matchConventions(titles, 'edition')[0].idcc).toBe('2121');
  });

  it('trouve par numéro, même sans intitulé connu', async () => {
    const { matchConventions } = await import('../idcc-search');
    expect(matchConventions(titles, '1486')[0]).toMatchObject({ idcc: '1486', opco: 'Atlas' });
    const sansTitre = matchConventions({}, '0054');
    expect(sansTitre[0]?.idcc).toBe('0054');
    expect(sansTitre[0]?.title).toBeUndefined();
  });
});

describe('page résultat', () => {
  it("ne répète pas la mention « montants HT, sous réserve » déjà présente sous le résultat", async () => {
    const { buildResultView } = await import('../viewmodel');
    const view = buildResultView(estimate({ ...base, opco: 'afdas', sizeBand: 'lt11' }));
    if (view.kind !== 'estimated') throw new Error('attendu : estimated');
    expect(view.notes.some((n) => /^montants ht, sous réserve/i.test(n))).toBe(false);
  });

  it("signale que la borne haute ne dépend pas de la durée quand c'est un plafond annuel", () => {
    const g = genericEstimate({ ...base, sizeBand: 'lt11' });
    expect(buildGenericView(g!).sameHigh).toBe(true);
  });
});

describe('envoi du lead vers Brevo', () => {
  it('construit un payload complet : toutes les clés présentes, vides ou null si absentes', async () => {
    const { buildLeadPayload, toBrevoFields } = await import('../leads');
    const result = estimate({ ...base, opco: 'afdas', sizeBand: 'lt11' });
    const payload = buildLeadPayload({
      firstName: 'Léa',
      email: 'lea@exemple.fr',
      companyName: 'EXEMPLE SAS',
      opco: 'afdas',
      sizeBand: 'lt11',
      participants: 1,
      result,
      generic: null,
      turnstileToken: 'tok',
    });
    expect(payload).toMatchObject({
      opco: 'Afdas',
      sizeBand: 'Moins de 11 salariés',
      siren: '',
      idcc: '',
      quoteHt: null,
      coverage7hHt: 280,
      coverage14hHt: 560,
      resultType: 'Chiffré',
    });
    const fields = toBrevoFields(payload);
    expect(fields).toMatchObject({
      EMAIL: 'lea@exemple.fr',
      PRENOM: 'Léa',
      ENTREPRISE: 'EXEMPLE SAS',
      DEVIS_HT: '',
      PEC_7H_HT: '280',
      PEC_14H_HT: '560',
      PARTICIPANTS: '1',
      TYPE_RESULTAT: 'Chiffré',
      email_address_check: '',
    });
    expect(Object.values(fields).every((value) => typeof value === 'string')).toBe(true);
  });

  it('distingue chiffré, fourchette générique et à confirmer, sans plafond chiffré hors barème', async () => {
    const { buildLeadPayload } = await import('../leads');
    const common = { firstName: 'A', email: 'a@b.fr', companyName: 'X', opco: 'atlas' as const, sizeBand: 'lt11' as const, participants: 1, turnstileToken: 't' };
    const result = estimate({ ...base, opco: 'atlas', sizeBand: 'lt11' });
    const generic = genericEstimate({ ...base, sizeBand: 'lt11' });
    const withGeneric = buildLeadPayload({ ...common, result, generic });
    expect(withGeneric).toMatchObject({ resultType: 'Fourchette générique', coverage7hHt: null, coverage14hHt: null });
    expect(withGeneric.resultSummary).toContain('Estimation générique');
    expect(buildLeadPayload({ ...common, result, generic: null }).resultType).toBe('À confirmer');
  });
});

describe('reste à charge estimé', () => {
  const price = (hours: number) => ({ 7: 3000, 14: 6000 })[hours as 7 | 14];

  it('barème chiffré : montant de la session moins la prise en charge maximale', async () => {
    const { buildResultView } = await import('../viewmodel');
    const atlas = buildResultView(estimate({ ...base, opco: 'atlas', sizeBand: 'lt11', idcc: '1486' }), price);
    if (atlas.kind !== 'estimated') throw new Error('attendu : estimated');
    expect(atlas.scenarios.map((s) => plain(s.estimatedRemaining ?? ''))).toEqual(['500 € HT', '3 500 € HT']);

    const afdas = buildResultView(estimate({ ...base, opco: 'afdas', sizeBand: 'lt11' }), price);
    if (afdas.kind !== 'estimated') throw new Error('attendu : estimated');
    expect(afdas.scenarios.map((s) => plain(s.estimatedRemaining ?? ''))).toEqual(['2 720 € HT', '5 440 € HT']);
    expect(afdas.scenarios[0].context).toContain('par session');
  });

  it('jamais négatif quand la prise en charge dépasse le prix', async () => {
    const { buildResultView } = await import('../viewmodel');
    const view = buildResultView(estimate({ ...base, opco: 'atlas', sizeBand: '50-299', idcc: '1486' }), () => 1000);
    if (view.kind !== 'estimated') throw new Error('attendu : estimated');
    expect(plain(view.scenarios[0].estimatedRemaining ?? '')).toBe('0 € HT');
  });

  it('fourchette générique : reste à charge en fourchette', () => {
    const view = buildGenericView(genericEstimate({ ...base, sizeBand: 'lt11' })!, price);
    expect(view.scenarios.map((s) => plain(s.estimatedRemaining ?? ''))).toEqual(['500 € à 2 720 € HT', '3 500 € à 5 440 € HT']);
  });

  it('sans prix connu, pas de ligne', async () => {
    const { buildResultView } = await import('../viewmodel');
    const view = buildResultView(estimate({ ...base, opco: 'afdas', sizeBand: 'lt11' }));
    if (view.kind !== 'estimated') throw new Error('attendu : estimated');
    expect(view.scenarios[0].estimatedRemaining).toBeUndefined();
  });
});

describe('reste à charge dans le lead', () => {
  it('ne calcule aucun reste à charge sans devis : le simulateur ne porte aucun tarif', async () => {
    const { buildLeadPayload } = await import('../leads');
    const common = { firstName: 'A', email: 'a@b.fr', companyName: 'X', sizeBand: 'lt11' as const, participants: 2, turnstileToken: 't' };

    const atlas = buildLeadPayload({ ...common, opco: 'atlas', idcc: '1486', result: estimate({ ...base, opco: 'atlas', sizeBand: 'lt11', idcc: '1486' }), generic: null });
    expect(atlas).toMatchObject({ coverage7hHt: 2500, remaining7hHt: null, coverage14hHt: 2500, remaining14hHt: null, otherCoverageHt: 2000 });
    expect(plain(atlas.resultSummary)).not.toContain('reste à charge estimé');

    const noScale = estimate({ ...base, opco: 'atlas', sizeBand: 'lt11' });
    const generic = buildLeadPayload({ ...common, opco: 'atlas', result: noScale, generic: genericEstimate({ ...base, sizeBand: 'lt11' }) });
    expect(generic).toMatchObject({ remaining7hHt: null, remaining14hHt: null, resultType: 'Fourchette générique' });
    expect(plain(generic.resultSummary)).not.toContain('reste à charge estimé');
  });
});

describe('devis saisi avec son nombre d\'heures', () => {
  it('ne simule que la durée du devis et prend son montant exact comme prix de la session', async () => {
    const { hoursFor, priceResolver } = await import('../pricing');
    expect(hoursFor()).toEqual([7, 14]);
    expect(hoursFor(4800, 21)).toEqual([21]);
    expect(priceResolver()(7)).toBeUndefined();
    expect(priceResolver(4800)(21)).toBe(4800);
  });

  it('Atlas BET sur un devis de 4 800 € / 21 h : un seul scénario, reste à charge sur le devis', async () => {
    const { hoursFor, priceResolver } = await import('../pricing');
    const { buildResultView } = await import('../viewmodel');
    const result = estimate({ opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, durationsHours: hoursFor(4800, 21), quoteHt: 4800 });
    const view = buildResultView(result, priceResolver(4800));
    if (view.kind !== 'estimated') throw new Error('attendu : estimated');
    expect(view.scenarios).toHaveLength(1);
    expect(view.scenarios[0].title).toBe('Formation de 21 h');
    expect(plain(view.scenarios[0].amount)).toBe('2 500 € HT');
    expect(plain(view.scenarios[0].estimatedRemaining ?? '')).toBe('2 300 € HT');
  });

  it('heures décimales lisibles et fourchette sur une seule durée', async () => {
    const { formatHours } = await import('../format');
    expect(formatHours(10.5)).toBe('10,5');
    const g = genericEstimate({ participants: 1, durationsHours: [21], sizeBand: 'lt11', quoteHt: 4800 });
    expect(g?.scenarios).toHaveLength(1);
    expect(g?.scenarios[0]).toMatchObject({ hours: 21, lowHt: 840, highHt: 2500, remainingLowHt: 2300, remainingHighHt: 3960 });
  });

  it('le lead enregistre le reste à charge du devis, et seulement pour 7 h ou 14 h', async () => {
    const { buildLeadPayload } = await import('../leads');
    const { hoursFor } = await import('../pricing');
    const common = { firstName: 'A', email: 'a@b.fr', companyName: 'X', opco: 'atlas' as const, sizeBand: 'lt11' as const, idcc: '1486', participants: 1, quoteHt: 4800, generic: null, turnstileToken: 't' };
    const r14 = estimate({ opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, durationsHours: hoursFor(4800, 14), quoteHt: 4800 });
    expect(buildLeadPayload({ ...common, result: r14 })).toMatchObject({ coverage14hHt: 2500, remaining14hHt: 300, coverage7hHt: null, remaining7hHt: null, quoteHt: 4800 });
    const r21 = estimate({ opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, durationsHours: hoursFor(4800, 21), quoteHt: 4800 });
    const payload = buildLeadPayload({ ...common, result: r21 });
    expect(payload).toMatchObject({ coverage7hHt: null, coverage14hHt: null, remaining7hHt: null, remaining14hHt: null });
    expect(plain(payload.resultSummary)).toBe('Devis 4 800 € HT sur 21 h : prise en charge 2 500 € HT (plafond annuel de 2 500 € HT), reste à charge 2 300 € HT hors bonus ; Autre prise en charge : bonus « Transition écologique » de 2 000 € HT (sous condition d\'un module d\'IA durable), prise en charge totale jusqu\'à 4 500 € HT, reste à charge total 300 € HT');
  });
});

describe('lead avec devis : prise en charge et reste à charge sur le devis', () => {
  const common = { firstName: 'A', email: 'a@b.fr', companyName: 'X', opco: 'atlas' as const, sizeBand: 'lt11' as const, participants: 1, generic: null, turnstileToken: 't' };

  it('renseigne le montant couvert et le reste à charge du devis (plafond appliqué)', async () => {
    const { buildLeadPayload } = await import('../leads');
    const big = estimate({ opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, durationsHours: [21], quoteHt: 4800 });
    expect(buildLeadPayload({ ...common, idcc: '1486', quoteHt: 4800, result: big })).toMatchObject({ quoteHt: 4800, quoteCoverageHt: 2500, quoteRemainingHt: 300, otherCoverageHt: 2000 });

    const small = estimate({ opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, durationsHours: [14], quoteHt: 1490 });
    expect(buildLeadPayload({ ...common, idcc: '1486', quoteHt: 1490, result: small })).toMatchObject({ quoteCoverageHt: 1490, quoteRemainingHt: 0 });
  });

  it('reste vide sans devis, et prudent (bornes basse / haute) pour une fourchette générique', async () => {
    const { buildLeadPayload } = await import('../leads');
    const catalog = estimate({ ...base, opco: 'atlas', sizeBand: 'lt11', idcc: '1486' });
    expect(buildLeadPayload({ ...common, idcc: '1486', result: catalog })).toMatchObject({ quoteHt: null, quoteCoverageHt: null, quoteRemainingHt: null });

    const noScale = estimate({ opco: 'atlas', sizeBand: 'lt11', participants: 1, durationsHours: [14], quoteHt: 4800 });
    const generic = genericEstimate({ participants: 1, durationsHours: [14], sizeBand: 'lt11', quoteHt: 4800 });
    // fourchette générique : cas le plus prudent (prise en charge basse, reste à charge haut)
    expect(buildLeadPayload({ ...common, quoteHt: 4800, result: noScale, generic })).toMatchObject({ quoteHt: 4800, quoteCoverageHt: 560, quoteRemainingHt: 4240, resultType: 'Fourchette générique' });
  });
});

describe('résumé du lead quand le devis donne une fourchette générique', () => {
  it('Atlas sans IDCC, 11 à 49 salariés, 8 participants, devis 4 800 € sur 14 h', async () => {
    const { buildLeadPayload } = await import('../leads');
    const durations = [14];
    const result = estimate({ opco: 'atlas', sizeBand: '11-49', participants: 8, durationsHours: durations, quoteHt: 4800 });
    const generic = genericEstimate({ sizeBand: '11-49', participants: 8, durationsHours: durations, quoteHt: 4800 });
    const payload = buildLeadPayload({
      firstName: 'A', email: 'a@b.fr', companyName: 'OPENCLIMAT', opco: 'atlas', sizeBand: '11-49', participants: 8, quoteHt: 4800, result, generic, turnstileToken: 't',
    });
    expect(payload).toMatchObject({ resultType: 'Fourchette générique', quoteHt: 4800, quoteCoverageHt: 1800, quoteRemainingHt: 3000 });
    expect(plain(payload.resultSummary)).toBe(
      'Estimation générique (branch_not_covered) : Devis 4 800 € HT sur 14 h : prise en charge 1 800 € à 3 000 € HT, reste à charge 1 800 € à 3 000 € HT',
    );
  });
});

describe('autre prise en charge (bonus Transition écologique) dans le lead', () => {
  const common = { firstName: 'A', email: 'a@b.fr', companyName: 'X', participants: 4, turnstileToken: 't' };

  it('50 à 299 salariés : 3 000 € HT, reste à charge total diminué', async () => {
    const { buildLeadPayload } = await import('../leads');
    const result = estimate({ opco: 'atlas', sizeBand: '50-299', idcc: '1486', participants: 4, durationsHours: [7, 14] });
    const p = buildLeadPayload({ ...common, opco: 'atlas', sizeBand: '50-299', idcc: '1486', result, generic: null });
    expect(p).toMatchObject({ coverage7hHt: 4000, remaining7hHt: null, coverage14hHt: 4000, remaining14hHt: null, otherCoverageHt: 3000 });
  });

  it('300 salariés et plus : montant du bonus renseigné, sans reste à charge chiffré', async () => {
    const { buildLeadPayload } = await import('../leads');
    const result = estimate({ opco: 'atlas', sizeBand: '300+', idcc: '1486', participants: 4, durationsHours: [7, 14] });
    const p = buildLeadPayload({ ...common, opco: 'atlas', sizeBand: '300+', idcc: '1486', result, generic: null });
    expect(p).toMatchObject({ resultType: 'Aucun financement PDC', otherCoverageHt: 4500, remaining7hHt: null, remaining14hHt: null });
  });

  it('autre OPCO ou autre convention : champ vide, résultats inchangés', async () => {
    const { buildLeadPayload, toBrevoFields } = await import('../leads');
    const result = estimate({ opco: 'afdas', sizeBand: '11-49', participants: 4, durationsHours: [7] });
    const p = buildLeadPayload({ ...common, opco: 'afdas', sizeBand: '11-49', result, generic: null });
    expect(p.otherCoverageHt).toBeNull();
    expect(toBrevoFields(p).AUTRE_PEC_HT).toBe('');
  });

  it('tronque le résumé à la limite de Brevo (500 caractères), sans toucher aux montants', async () => {
    const { buildLeadPayload, toBrevoFields, BREVO_TEXT_MAX } = await import('../leads');
    const result = estimate({ opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, durationsHours: [7, 14, 21] });
    const p = buildLeadPayload({ ...common, opco: 'atlas', sizeBand: 'lt11', idcc: '1486', participants: 1, result, generic: null });
    expect(p.resultSummary.length).toBeGreaterThan(BREVO_TEXT_MAX);
    const fields = toBrevoFields(p);
    expect(fields.RESUME_SIMULATION).toHaveLength(BREVO_TEXT_MAX);
    expect(fields.RESUME_SIMULATION.endsWith('…')).toBe(true);
    expect(fields.AUTRE_PEC_HT).toBe('2000');
  });
});

describe('branches Atlas banque / assurance / finance et absence de PDC à 50 salariés et plus', () => {
  const base = { participants: 5, durationsHours: [7, 14] };

  it('chiffre le plafond annuel des branches relevées (moins de 50 salariés)', () => {
    const banque = estimate({ ...base, opco: 'atlas', sizeBand: '11-49', idcc: '2120' });
    expect(banque.status).toBe('estimated');
    if (banque.status === 'estimated') expect(banque.scenarios.map((s) => s.maxCoverageHt)).toEqual([5600, 5600]);
    const assur = estimate({ ...base, opco: 'atlas', sizeBand: 'lt11', idcc: '1672' });
    if (assur.status === 'estimated') expect(assur.scenarios[0].maxCoverageHt).toBe(9000);
    const credit = estimate({ ...base, opco: 'atlas', sizeBand: 'lt11', idcc: '1468' });
    if (credit.status === 'estimated') expect(credit.scenarios[0].maxCoverageHt).toBe(1500);
  });

  it('50 salariés et plus : « pas de financement PDC », pas « barème à confirmer »', async () => {
    const { noFundingFor, noFundingForResult } = await import('../no-funding');
    const { buildLeadPayload } = await import('../leads');
    const input = { opco: 'atlas' as const, idcc: '2120', sizeBand: '50-299' as const };
    const result = estimate({ ...base, ...input });
    expect(result.status).toBe('to_confirm');
    expect(noFundingForResult(input, result)?.publicBelow).toBe(50);
    expect(noFundingFor({ ...input, sizeBand: '11-49' })).toBeNull();

    const payload = buildLeadPayload({ firstName: 'A', email: 'a@b.fr', companyName: 'X', participants: 5, turnstileToken: 't', ...input, result, generic: null });
    expect(payload.resultType).toBe('Aucun financement PDC');
    expect(plain(payload.resultSummary)).toContain('Pas de financement PDC Atlas (Banque : PDC réservé aux entreprises de moins de 50 salariés)');
    expect(payload).toMatchObject({ coverage7hHt: null, remaining7hHt: null, otherCoverageHt: null });
  });

  it('BET : PDC jusqu\'à 299 salariés, aucun à 300 et plus (le bonus reste affiché)', async () => {
    const { noFundingFor } = await import('../no-funding');
    const { buildLeadPayload } = await import('../leads');
    expect(noFundingFor({ opco: 'atlas', idcc: '1486', sizeBand: '50-299' })).toBeNull();
    const input = { opco: 'atlas' as const, idcc: '1486', sizeBand: '300+' as const };
    const result = estimate({ ...base, ...input });
    const payload = buildLeadPayload({ firstName: 'A', email: 'a@b.fr', companyName: 'X', participants: 5, turnstileToken: 't', ...input, result, generic: null });
    expect(payload).toMatchObject({ resultType: 'Aucun financement PDC', otherCoverageHt: 4500 });
    expect(plain(payload.resultSummary)).toMatch(/Pas de financement PDC Atlas \(.*moins de 300 salariés\).*Autre prise en charge : bonus/);
  });

  it('ne conclut jamais « pas de financement » quand la fiche couvre la taille ou n\'est pas relevée', async () => {
    const { noFundingFor } = await import('../no-funding');
    // Courtage (2247) et agents généraux (2335) : « tous les salariés ; toutes les entreprises ».
    expect(noFundingFor({ opco: 'atlas', idcc: '2247', sizeBand: '50-299' })).toBeNull();
    expect(noFundingFor({ opco: 'atlas', idcc: '2335', sizeBand: '300+' })).toBeNull();
    // Banque populaire (3210) : fiche non relevée ; autre OPCO ; sans IDCC.
    expect(noFundingFor({ opco: 'atlas', idcc: '3210', sizeBand: '50-299' })).toBeNull();
    expect(noFundingFor({ opco: 'afdas', idcc: '2120', sizeBand: '50-299' })).toBeNull();
    expect(noFundingFor({ opco: 'atlas', sizeBand: '50-299' })).toBeNull();
  });
});

describe('AKTO Commerces de gros (IDCC 0573) : financement suspendu', () => {
  const input = { opco: 'akto' as const, idcc: '0573', sizeBand: '11-49' as const, participants: 3, quoteHt: 1490 };
  const result = estimate({ ...input, durationsHours: [14] });

  it("affiche la suspension, sa source et le montant 2026 à titre d'information", async () => {
    const { buildResultView } = await import('../viewmodel');
    const view = buildResultView(result);
    if (view.kind !== 'to_confirm') throw new Error('attendu : to_confirm');
    expect(view.suspended?.sourceUrl).toContain('akto.fr');
    expect(view.message).toContain('suspendu');
    expect(view.message).not.toMatch(/\d\s?€/);
    expect(view.suspended?.title).toBe('Financement AKTO suspendu en attendant le budget 2027.');
    expect(view.suspended?.past).toHaveLength(1);
    const [past] = view.suspended!.past;
    // 14 h × 40 € × 3 = 1 680 €, borné à 2 jours × 800 € en intra
    expect(plain(past.label + past.amount)).toBe("Montant financement 2026 à titre d'information : 1 600 € HT");
    expect(plain(past.detail)).toContain('Budget annuel : 6 000 € HT par entreprise.');
  });

  it("enregistre un lead sans montant, avec la raison", async () => {
    const { buildLeadPayload } = await import('../leads');
    const payload = buildLeadPayload({ firstName: 'A', email: 'a@b.fr', companyName: 'X', turnstileToken: 't', ...input, result, generic: null });
    expect(payload).toMatchObject({
      opco: 'AKTO',
      resultType: 'Aucun financement PDC',
      quoteCoverageHt: null,
      quoteRemainingHt: null,
      coverage14hHt: null,
    });
    expect(plain(payload.resultSummary)).toBe("Financement PDC suspendu par AKTO. Montant 2026 à titre d'information : 14 h : 1 600 € HT");
  });
});

describe('AKTO : plan conventionnel en relais et branches sans barème publié', () => {
  const view = async (idcc: string, hours = 14) => {
    const { buildResultView } = await import('../viewmodel');
    const result = estimate({ opco: 'akto', idcc, sizeBand: '11-49', participants: 1, durationsHours: [hours] });
    const v = buildResultView(result);
    if (v.kind !== 'to_confirm' || !v.suspended) throw new Error('attendu : suspendu');
    return { ...v.suspended, summary: plain(summarizeDisplayed(result, null)) };
  };

  it('organismes de formation : montant du plan conventionnel, source de la branche', async () => {
    const v = await view('1516');
    expect(v.title).toContain('plan conventionnel');
    expect(v.sourceUrl).toContain('organisme-de-formation');
    expect(plain(v.past[0].label + v.past[0].amount)).toBe("Montant plan conventionnel 2026 à titre d'information : 840 € HT");
    expect(v.summary).toContain('relais possible : plan conventionnel');
  });

  it("services d'eau : aucun montant, puisque le barème n'est plus publié", async () => {
    const v = await view('2147');
    expect(v.title).toBe('Financement AKTO suspendu en attendant le budget 2027.');
    expect(v.past).toEqual([]);
    expect(v.summary).toBe('Financement PDC suspendu par AKTO. Aucun montant publié');
  });

  it('autoroutes : le taux affiché tient compte de la limite de 14 h', async () => {
    const v = await view('2583', 21);
    expect(plain(v.past[0].detail)).toContain('40 € HT par heure et par stagiaire, dans la limite de 14 h.');
  });
});
