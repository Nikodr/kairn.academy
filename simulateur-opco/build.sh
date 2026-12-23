#!/bin/sh
# Compile le simulateur OPCO vers www/assets/opco-simulator.js. Ne pas modifier ce fichier compilé à la main.
# Compilé avec esbuild 0.28.1. Après compilation, incrémenter le paramètre ?v= dans www/simulateur-opco.html.
# Autre emplacement d'esbuild : ESBUILD=/chemin/vers/esbuild ./build.sh
cd "$(dirname "$0")" || exit 1
${ESBUILD:-npx esbuild@0.28.1} entry.ts --bundle --minify --format=iife --target=es2020 \
  --define:import.meta.env='{"DEV":false}' --outfile=../www/assets/opco-simulator.js
