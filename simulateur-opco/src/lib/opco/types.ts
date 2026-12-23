export type SizeBand = "lt11" | "11-49" | "50-299" | "300+";

export type OpcoId =
  | "afdas"
  | "atlas"
  | "akto"
  | "constructys"
  | "ocapiat"
  | "opco2i"
  | "opcoep"
  | "opcomobilites"
  | "opcosante"
  | "opcommerce"
  | "uniformation";

export interface EstimateInput {
  opco: OpcoId;
  sizeBand: SizeBand;
  /** Convention collective de l'entreprise (nécessaire pour les OPCO au barème par branche, ex. Atlas). */
  idcc?: string;
  participants: number;
  /**
   * Modalité de la formation. Certains barèmes plafonnent l'intra-entreprise à la journée (ex. AKTO).
   * Non renseignée : le plafond journalier intra s'applique, par prudence.
   */
  format?: "inter" | "intra";
  /** Durées simulées, en heures (ex. [7, 14]). */
  durationsHours: number[];
  /** Montant HT d'un devis, si le prospect le connaît. Total pour tous les participants. */
  quoteHt?: number;
}

export type LimitingFactor = "hourly" | "daily" | "annual" | "quote";

export interface ScenarioResult {
  hours: number;
  participants: number;
  /** Plafond théorique de prise en charge pour ce scénario (HT). */
  maxCoverageHt: number;
  /** Plafond horaire cumulé (par stagiaire × heures × participants), s'il existe. */
  hourlyCeilingHt?: number;
  /** Heures retenues pour le plafond horaire, si le barème les limite en dessous de la durée simulée. */
  hourlyCapHours?: number;
  /** Plafond journalier intra-entreprise cumulé (journées de 7 h), s'il s'applique. */
  dailyCeilingHt?: number;
  /** Plafond annuel par entreprise, s'il existe. */
  annualCeilingHt?: number;
  /** Ce qui borne le plafond : le barème horaire, le plafond journalier intra ou le budget annuel. */
  limitedBy: Exclude<LimitingFactor, "quote">;
  /** Renseignés uniquement si un devis a été saisi. */
  coveredHt?: number;
  remainingHt?: number;
}

export type EstimateStatus = "estimated" | "to_confirm";

export type ToConfirmReason =
  | "opco_not_covered"
  | "branch_not_covered"
  | "size_not_covered"
  /** L'OPCO a suspendu le financement : aucun montant mobilisable, seulement l'ancien barème à titre d'information. */
  | "funding_suspended"
  | "invalid_input";

export type EstimateResult =
  | {
      status: "estimated";
      opco: OpcoId;
      opcoLabel: string;
      scheme: string;
      scenarios: ScenarioResult[];
      notes: string[];
      sourceUrl: string;
      verifiedAt: string;
    }
  | {
      status: "to_confirm";
      reason: ToConfirmReason;
      opco: OpcoId;
      opcoLabel: string;
      message: string;
      /** Source officielle et date de vérification, quand la raison en a une (ex. suspension). */
      sourceUrl?: string;
      verifiedAt?: string;
      /** Suspension : titre à afficher et ce que donnait le dernier barème, à titre d'information uniquement. */
      suspension?: {
        title: string;
        rulesYear: number;
        /** Le plan conventionnel de la branche prend le relais : les montants sont alors ceux de ce plan. */
        conventionalPlan: boolean;
        /** Vide si aucun barème n'est publié. */
        scenarios: ScenarioResult[];
      };
    };

export interface CompanyInfo {
  siren: string;
  siret: string;
  name: string;
  /** Codes IDCC déclarés au registre (peut être vide). */
  idcc: string[];
  /** Code région INSEE, ex. "11". */
  region?: string;
  /** Tranche d'effectif INSEE brute (ex. "NN", "12"). */
  insee: string | null;
  /** Bande déduite sans ambiguïté, sinon undefined (l'utilisateur doit confirmer). */
  sizeBand?: SizeBand;
}
