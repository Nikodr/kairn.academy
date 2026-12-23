# Simulateur OPCO : sources

Sources de `www/assets/opco-simulator.js`. Le balisage et les styles du simulateur sont dans `www/simulateur-opco.html`.
Ce dossier n'est pas publié : seul `www/` l'est.

- Compiler : `./build.sh`, puis incrémenter `?v=` dans `www/simulateur-opco.html`.
- Tests : `src/lib/opco/tests/` et `src/lib/opco/ui/tests/` (syntaxe Vitest).
- AKTO, 11 branches dont Commerces de gros (IDCC 0573) : financement suspendu, le montant 2026 n'est affiché qu'à titre d'information. À la publication des règles 2027, mettre à jour les montants puis retirer `suspension` dans `src/lib/opco/data/opco-rules.json`.
- Le simulateur part du devis saisi par le visiteur et ne contient aucun tarif.
