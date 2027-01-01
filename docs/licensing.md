# Licencias y cumplimiento

## Resumen del proyecto

Picidae se distribuye bajo **GPL-3.0-or-later** (texto completo en LICENSE). La elección es deliberada: la aplicación distribuida enlaza/ejecuta Stockfish, que es GPL-3.0. Distribuir el conjunto bajo GPL-3.0 respeta esas obligaciones y mantiene el proyecto open source.

## Componentes y obligaciones

| Componente | Versión / origen | Licencia | Uso en Picidae | Obligaciones |
| --- | --- | --- | --- | --- |
| Picidae | este repositorio | GPL-3.0-or-later | Código propio | Entregar licencia y código fuente; permitir modificación y redistribución; sin restricciones adicionales |
| Stockfish.js / Stockfish | stockfish@19.0.2 (nmrugg/stockfish.js), bin/stockfish-19-lite-single.{js,wasm} | GPL-3.0 | Archivos sin modificar en public/engine/, ejecutados en un Web Worker | Incluir licencia (LICENSE), aviso de autoría y ofrecer el código fuente correspondiente (repositorios enlazados en public/engine/README.txt) |
| chess.js | 1.4.0 | BSD-2-Clause | Reglas, generación y validación de jugadas | Conservar aviso de copyright y texto de licencia (THIRD_PARTY_NOTICES.md) |
| ts-fsrs | 6.0.1 | MIT | Planificación FSRS | Conservar aviso de copyright y licencia |
| Svelte | 5.63 | MIT | Compilado en el bundle | Conservar aviso |
| Piezas cburnett | Colin M.L. Burnett, vía lichess-org/lila public/piece/cburnett | GPLv2-or-later | 12 SVG sin modificar en public/pieces/cburnett/ | Conservar autoría y licencia (public/pieces/cburnett/README.txt, THIRD_PARTY_NOTICES.md); compatibles con distribuir el conjunto bajo GPL-3.0-or-later |
| Piezas actuales y marca | Picidae | GPL-3.0-or-later | public/pieces/classic/*.svg, public/pieces/picidae/*.svg, public/icon.svg | Gráficos vectoriales propios |
| Lichess puzzle database | database.lichess.org/#puzzles | CC0-1.0 | 1.558 puzzles semilla y ~150 ejercicios básicos derivados de sus posiciones | Sin obligación legal de atribución; se documenta autoría y enlace por transparencia |
| Vite, Vitest, Playwright, svelte-check, TypeScript, tsx, Testing Library | devDependencies | MIT / Apache-2.0 / BSD | No se distribuyen en producción | Solo afectan al entorno de desarrollo |

Los textos de licencia de chess.js, ts-fsrs y Svelte están reproducidos en THIRD_PARTY_NOTICES.md.

## Stockfish y el worker

El paquete npm stockfish@19.0.2 incluye el binario JavaScript/WASM bajo GPL-3.0. Se copian sin modificar los archivos lite-single (1,8 MB de WASM) a public/engine/. La aplicación los carga mediante new Worker('/engine/stockfish-19-lite-single.js'), lo que evita bloquear el hilo principal y mantiene una interfaz estrecha de mensajes UCI. Legalmente, el conjunto distribuido sigue siendo un trabajo combinado con GPL-3.0; por eso el proyecto completo se licencia como GPL-3.0-or-later y se acompaña del texto de licencia, avisos y enlaces al código fuente de Stockfish y stockfish.js. Quien redistribuya un build de Picidae debe conservar LICENSE, public/engine/README.txt y THIRD_PARTY_NOTICES.md, y ofrecer el código fuente de la versión distribuida.

No se enlaza Stockfish desde un CDN externo: va incluido en dist/engine/ para funcionar offline y cumplir la distribución de fuente/licencia.

## FlawChess y otros proyectos open source

FlawChess (github.com/flawchess/flawchess, AGPL-3.0) se ha estudiado como referencia de producto: qué problemas resuelve (puzzles personales a partir de errores, prácticas de comprobación de amenazas y blunders, etiquetado por motivos) y cómo estructura su análisis. **No se ha reutilizado código**: Picidae es una implementación independiente con stack y arquitectura distintos, por lo que no hereda obligaciones AGPL de FlawChess. Si en el futuro se reutilizara código AGPL, habría que revisar la compatibilidad y la licencia global antes de integrarlo.

Cerno (github.com/pablosaez21/cerno, AGPL-3.0) se estudió con el mismo criterio. De ahí vienen solo ideas de producto: separar los errores humanos de las jugadas de motor, patrones con todas sus posiciones, una revisión cómoda y el análisis en paralelo. **No se ha copiado código, textos ni su biblioteca de ejercicios**, y la dificultad se estima de otra forma (Stockfish a profundidad fija, no Maia). De los motores Julia (github.com/anandh8x/julia, MIT) y Regicide (github.com/Adolanium/regicide, MIT) tampoco se ha copiado código.

Lichess (lila, AGPL-3.0) no se reutiliza como código. Se consume su API pública y su base de puzzles CC0. El único recurso que procede de su repositorio es el juego de piezas cburnett, que **no** está bajo la AGPL de lila sino bajo GPLv2+ de su autor (así lo indica el COPYING.md de lila); se redistribuye sin modificar con su aviso. No se copian sonidos, fuentes ni otros recursos.

## Datos y contenido

- La base de puzzles de Lichess es CC0-1.0 (la propia web de database.lichess.org declara que sus exportaciones están bajo Creative Commons CC0: "Use them for research, commercial purpose, publication, anything you like").
- Selección determinista y verificación: scripts/select-puzzles.mjs y scripts/build-content.mjs transforman el CSV original: el FEN se toma **después** de la jugada de preparación rival y la solución es Moves.slice(1). Los puzzles conservan id, URL de partida y temas.
- Los ejercicios propios (reglas, visión, estrategia y finales jugables) son autoría del proyecto y se publican bajo GPL-3.0-or-later.
- No se descargan libros, cursos, bases privadas ni ejercicios con copyright. No se asume compatibilidad de licencias sin revisarla.

## Marcas y nombres

Stockfish es el nombre del motor open source; Lichess y Chess.com son marcas de sus respectivos titulares. Picidae no está afiliado ni patrocinado por ellos. Los nombres se usan solo para describir interoperabilidad.

## Checklist antes de publicar un build

1. Incluir LICENSE (GPL-3.0), THIRD_PARTY_NOTICES.md, public/engine/README.txt y public/pieces/cburnett/README.txt.
2. Verificar que public/engine/ contiene los dos archivos sin modificar y que dist/engine/ los copia.
3. Ejecutar npm run check, npm test, npm run test:e2e y, si se tocaron ejercicios, npm run exercises:verify.
4. Confirmar que no se han añadido datos personales, secretos ni contenido con copyright.
5. Si se añade una dependencia nueva, revisar su licencia, añadirla a este documento y a THIRD_PARTY_NOTICES.md si se distribuye en el bundle.
