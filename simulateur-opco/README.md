# Simulateur OPCO : sources

Sources de `www/assets/opco-simulator.js`. Le balisage et les styles du simulateur sont dans `www/simulateur-opco.html`.
Ce dossier n'est pas publié : seul `www/` l'est.

- Compiler : `./build.sh`, puis incrémenter `?v=` dans `www/simulateur-opco.html`.
- Tests : `src/lib/opco/tests/` et `src/lib/opco/ui/tests/` (syntaxe Vitest).
- Le simulateur part du devis saisi par le visiteur et ne contient aucun tarif.
