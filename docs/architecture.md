# Arquitectura técnica

## Principios

1. **Local-first y sin backend:** todo el estado vive en IndexedDB; la app se sirve como estático y funciona offline.
2. **Dominio puro:** reglas pedagógicas y ajedrecísticas sin dependencias de Svelte, DOM ni motor. Se puede usar desde Node, tests o una futura CLI.
3. **Dependencias mínimas:** Svelte 5 + TypeScript estricto, chess.js, ts-fsrs y Stockfish WASM (GPL, incluido). Tablero propio; sin librerías de UI, iconos, estado global externo ni framework CSS.
4. **Fronteras de confianza:** entradas externas (PGN, JSON importado, APIs, mensajes del worker) se validan; la UI muestra errores en lugar de fingir éxito.
5. **Determinismo:** mismas entradas + mismo estado ⇒ misma planificación, mismas explicaciones, mismos tests. Sin aleatoriedad en el motor pedagógico; FSRS con fuzz desactivado.

## Capas y módulos

~~~text
src/
  main.ts, App.svelte          Arranque, navegación y layout
  app.css                      Sistema visual (tokens CSS, sin gradientes ni sombras Decorativas)
  lib/
    domain/
      types.ts                 Modelo de datos (LearnerState, Exercise, SessionPlan, ...)
      competencies.ts          Grafo de 26 competencias, validación DAG, cierre, centralidad, orden topológico
      chessTools.ts            Utilidades chess.js: FEN, SAN/UCI, ataques, piezas en peligro, mate en 1, pin/fork, validación de ejercicios
      mastery.ts               Modelo de habilidad, evidencia, reglas de etapa, prioridades
      spaced.ts                Wrapper ts-fsrs (FSRS), mapeo intento→nota, vencimiento, retención aproximada
      planner.ts               Elección de foco, bloques, presupuesto temporal, Woodpecker
      summary.ts               Resumen determinista de sesión
      feedback.ts              Pistas graduadas y feedback de acierto/fallo determinista
      diagnostic.ts            Evaluación adaptativa por áreas y parada temprana
      analysis.ts              Evaluación PGN, clasificación de errores, inferencia de competencia, ejercicios personales
      migrations.ts            Esquema versionado y migración v1→v2
      reach.ts                 Alcance de un error: medida, calibración y etiqueta
      patterns.ts              Errores que se repiten, con todas sus posiciones
      *.test.ts                Tests unitarios e integración de dominio y contenido
      testHelpers.ts           Fixtures de test
    engine/
      stockfish.ts             Cliente UCI tipado sobre Worker + parser de líneas info + EvalProvider
      client.ts                Motor para jugar, motor de análisis, estado de carga, mapeo Elo→Skill Level
      pool.ts                  Reparto de partidas entre varios motores y tiempo restante (puro)
      reachSearch.ts           Búsqueda a profundidad fija que mide el alcance de un error
    content/
      authored.ts              Ejercicios propios bilingües (reglas, visión, estrategia, juego)
      lichess.generated.json   Semilla generada y verificada (CC0)
      index.ts                 Índice BASE_EXERCISES / BASE_EXERCISE_BY_ID
    i18n/
      es.ts, en.ts             Diccionarios ES/EN (tipo Dict obliga a paridad)
      index.svelte.ts          Runa reactiva de idioma, t(), pick(), formatNumber()
    components/
      Board.svelte             Tablero accesible: grid ARIA, teclado, promoción, flechas SVG, coordenadas
      PatternList.svelte       Patrones del perfil con tablero, recorrido y entrenamiento
      EvalBar.svelte           Barra de evaluación vertical
      PlanPreview.svelte       Vista previa de plan y razones
    views/
      TrainView.svelte         Pantalla principal «Entrenar», tiempo, reanudar
      SessionView.svelte       Motor de sesión: move/choice/play, pistas, feedback, juego vs Stockfish, resumen
      DiagnosisView.svelte     Flujo de evaluación adaptativa
      ProgressView.svelte      Métricas, tabla de competencias, detalles, exportar informe
      GameReview.svelte        Revisión de una partida: tablero, barra y gráfico, lista de jugadas, teclado, recorrido de un patrón
      GamesView.svelte         Importación PGN/Lichess/Chess.com, análisis, errores, partidas
      SettingsView.svelte      Ajustes, datos, exportar/importar/borrar, metodología
    state.svelte.ts            Estado global reactivo ($state) y acciones con efectos
    db.ts                      IndexedDB (store kv, clave learner-state) con fallback localStorage
    sound.ts                   Click sintetizado opcional (WebAudio, sin assets)
  public/
    engine/                    Stockfish.js 19 lite single (js + wasm, GPL-3.0)
    manifest.webmanifest, icon.svg
scripts/
  select-puzzles.mjs           Streaming de la base Lichess (zstdcat) y selección balanceada determinista
  build-content.mjs            Transformación Lichess → Exercise bilingüe (FEN tras jugada previa, SAN, temas)
  verify-exercises.ts          Validación estructural + verificación con Stockfish nativo
  stockfish-native.mjs         Cliente UCI nativo para scripts
e2e/app.spec.ts                Flujos E2E (sesión, diagnóstico, teclado, motor, análisis, APIs simuladas, ajustes, móvil)
vite.config.ts                 Svelte + service worker generado + configuración Vitest
~~~

### Dirección de dependencias

~~~text
views/components → state.svelte.ts → domain + content + engine + db
domain            → (chess.js, ts-fsrs) — nunca Svelte, DOM, engine ni db
state             → domain, content, db, i18n
engine/stockfish  → Web Worker (solo navegador; EvalProvider permite fakes en tests)
~~~

## Estado y flujo de datos

### LearnerState (v3)

- settings: idioma, tema (oscuro por defecto, claro o sistema), minutos por defecto, noPressure, coordinates, reducedMotion, engineDepth, bulkDepth (análisis en segundo plano), speeds (ritmos que cuentan), syncGames (partidas por descarga), autoSync, sound y cuentas vinculadas (usuario público de Lichess/Chess.com; nunca credenciales).
- competencies: por id, habilidad/incertidumbre, intentos, precisión, tiempo medio, evidencias por ítem, retención, evidencia de partidas, etapa e historial.
- cards: tarjeta FSRS serializada por id de ejercicio.
- exerciseStats: contadores por ejercicio (vistas, sin ayuda, mejor tiempo).
- woodpecker: estado por conjunto de patrón (ciclo, objetivo de tiempo, fallos por ítem).
- history: hasta 300 sesiones (bloques e intentos).
- games: partidas importadas (PGN limpio sin comentarios, metadatos: ritmo, Elo, apertura, terminación, serie de relojes, serie de evaluación, origen del análisis) con errores analizados. Las evaluaciones precalculadas de Lichess se guardan solo hasta analizar la partida.
- sync: última sincronización y cursor incremental por cuenta.
- placement: nivel estimado y competencias asumidas (se recalcula al añadir partidas).
- personalExercises: ejercicios derivados de errores.
- diagnostic: últimas estimaciones iniciales.
- activeSession: plan, cursor, intentos parciales y tiempos para reanudar.

### Persistencia

- IndexedDB: base picidae v1, store kv, clave learner-state, guardada en un sobre con savedAt. Si existen copia en IndexedDB y en localStorage (fallback), se carga la más reciente. Si la conexión a IndexedDB se cierra, se reabre.
- Guardado: debounce de 300 ms en cambios de ajustes/sesiones no críticas; **await persistNow()** tras cada intento (antes de mostrar el siguiente estado) y al finalizar sesión para evitar pérdida por recarga. Si falla, se muestra un banner de error.
- Migraciones: CURRENT_VERSION = 3. migrateLearnerState valida y sanea cualquier JSON (tipos, rangos, entradas corruptas descartadas), rellena campos ausentes, migra v1→v2 (retención, bandas, woodpecker, personales) y v2→v3 (ajustes de cuentas y sincronización, metadatos de partidas) y **lanza error si la versión es más nueva**, para no sobrescribir datos desconocidos. La UI muestra el error y dirige a Ajustes para exportar/borrar.
- Exportar: JSON con { app, exportedAt, state }. Importar: acepta ese envoltorio o un LearnerState directo; valida/migra y reemplaza el estado. Borrar todo: limpia IndexedDB/localStorage y reinicia el estado.

## Tema y color

- src/app.css define los tokens de los dos temas en `[data-theme='dark']` (también `:root`) y `[data-theme='light']`. index.html arranca con `data-theme="dark"` para no destellar; src/lib/theme.ts aplica la preferencia guardada y, en modo sistema, sigue `prefers-color-scheme` en vivo. El tablero y las flechas usan los mismos colores en ambos temas.
- Colores semánticos (`--accent`, `--danger`, `--info`, `--amber`) y de familia de conceptos (`--d-tactics`, …) con clases `.dom-<dominio>` + `.dom-dot`. Ver docs/methodology.md, «Presentación del ejercicio y del feedback».
- Las flechas del tablero se dibujan como trazo más cabeza poligonal (no `marker`) para que una jugada de una casilla se siga viendo como flecha.

## Sincronización de cuentas (sync.svelte.ts)

- linkAccount valida el usuario (`/api/user/{u}` o `api.chess.com/pub/player/{u}`), lo guarda y lanza syncNow. maybeAutoSync se ejecuta al arrancar si hay cuenta, autoSync está activo y han pasado más de 3 h.
- syncNow descarga partidas nuevas (Lichess NDJSON con evals y relojes; Chess.com por archivos mensuales), las añade sin duplicar (id por hash de origen+id) y deja en cola las que tienen lado conocido. Al añadir un ritmo o subir el número de partidas se borra el cursor, para volver a mirar el historial. Al terminar, measurePending mide el alcance de los errores mientras el motor está libre.
- analyzePending procesa la cola de una en una, de la más reciente a la más antigua, con el provider perezoso (`lazyProvider`): si la partida trae evaluaciones de Lichess, Stockfish ni siquiera se carga. Cada partida analizada se guarda inmediatamente, así el perfil y el plan cambian mientras sigue la cola. Se puede detener; errores 404/429/red se muestran con mensajes específicos.
- El perfil (getProfile) se memoriza por versión de partidas (app.gamesVersion) para no recalcularlo en cada render.

## Carga del contenido

Los ~1.560 puzzles viven en un JSON minificado (1,47 MB, 166 KB gzip) que se importa dinámicamente con loadContent() antes de montar la app; los arrays exportados se rellenan en el sitio para no cambiar la API de los módulos. Los ejercicios básicos generados se construyen en ese momento a partir de los puzzles.

## Motor Stockfish

- Archivo: public/engine/stockfish-19-lite-single.js + .wasm (~1,8 MB), copiados sin modificar del paquete npm stockfish@19.0.2.
- Se ejecuta en un Web Worker dedicado: new Worker('/engine/stockfish-19-lite-single.js'). El hilo principal solo intercambia cadenas UCI.
- StockfishEngine serializa operaciones en una cola (una búsqueda a la vez), envía uci/isready al inicializar, position fen + go depth/movetime, parsea info (depth, score cp/mate, pv) y bestmove.
- **Cancelación:** en análisis de partidas se pasa AbortSignal; al abortar se envía stop al motor, se espera bestmove y se rechaza con AbortError. La UI de Partidas tiene botón Cancelar; entre posiciones se comprueba la señal. No se terminan workers por cancelar; se reutiliza el mismo.
- **Concurrencia:** el motor contra el que se juega tiene su propio worker perezoso (client.ts), así una respuesta nunca espera al análisis. El análisis de partidas usa de 1 a 3 workers (pool.ts: núcleos / 2 − 1; uno en móviles o con menos de 4 GB) que toman la siguiente partida al quedar libres. Cada partida empieza con `ucinewgame` y sin caché común: el orden no cambia el resultado. Si un worker falla, su partida vuelve a la cola y la termina otro; los extra se cierran al acabar. En un equipo de 16 núcleos, 20 partidas pasaron de ~15 s con un motor a ~9 s con tres, con resultados idénticos. ensureEngine evita inicializaciones duplicadas y guarda engineStatus (idle/loading/ready/error). Si el worker falla o muere (onerror/messageerror), se rechazan las operaciones pendientes, se termina y se recrea en el siguiente intento. Cada búsqueda tiene un tiempo máximo de seguridad.
- **Análisis limpio:** antes de analizar se restablece Skill Level 20 (el juego guiado lo baja) y las líneas MultiPV se filtran por índice, para que una partida guiada no contamine el análisis.
- **Juego guiado:** setoption Skill Level (0..20) mapeado de Elo 800..2400; movetime 350–600 ms. ucinewgame antes de cada jugada del motor.
- **Límites y memoria:** lite single es monohilo y de red pequeña; profundidad por defecto 12 (configurable 6–18). Dentro de una partida las posiciones van en orden; una partida de 80 jugadas a profundidad 12 puede tardar minutos en móvil: la UI muestra progreso y permite cancelar.
- **Fallback:** si Worker no existe o falla la carga, la UI lo indica y permite omitir el ejercicio de juego sin penalización; el análisis de partidas muestra error.

## Análisis de partidas

1. games.ts convierte PGN, NDJSON de Lichess o JSON de Chess.com en GameRecord (metadatos, relojes `[%clk]`, evaluaciones `[%eval]` o `analysis` de Lichess).
2. analyzePgn carga el PGN con chess.js, usa las evaluaciones precalculadas cuando están completas, pide al provider solo las posiciones que faltan (o el mejor movimiento de un error sin él), convierte a punto de vista blanco y clasifica cada jugada del lado indicado. Marca analysisSource = lichess / local / hybrid.
3. Los errores se explican con plantillas bilingües; se convierten en ejercicios personales con errorToExercise y se aplican marcas de evidencia en partidas.
4. storeAnalyzedGame hace upsert por sourceId/pgn, elimina ejercicios personales/cards/stats antiguos de esa partida si se reanaliza y evita duplicados.

Las llamadas a APIs externas se hacen con fetch directo desde el navegador, con límites de cantidad (60 partidas en la primera sincronización) y manejo de errores HTTP/red. No se envían credenciales ni datos del usuario. Los tests E2E simulan las respuestas con page.route.

## Evaluación y accesibilidad

- **Tablero:** role=grid, celdas button role=gridcell con aria-label (pieza, casilla, seleccionada, movimiento legal, jaque), roving tabindex, flechas para mover foco (respetando orientación), Enter/Espacio para seleccionar/mover, diálogo de promoción con etiquetas accesibles. Flechas como SVG aria-hidden; estado de jaque/mate en región aria-live. Coordenadas opcionales.
- **Sesión:** una tarea principal; feedback en regiones aria-live; pistas por botón; foco visible; sin límites de tiempo por defecto (opcionalmente muestra tiempo transcurrido no punitivo si se desactiva noPressure); salir pausa sin penalización.
- **Navegación:** encabezado con nav semántica; páginas con un h1; botones con texto o aria-label; contraste alto (texto #1b211e sobre #f6f5f1; acento #1f5c4a sobre claro); tamaños táctiles ≥ 36px en controles principales; responsive hasta 390px sin scroll horizontal (test E2E).
- **Movimiento reducido:** opción reducedMotion (elimina retardo de respuesta rival) y media query prefers-reduced-motion en CSS.
- **Idioma:** ES por defecto; EN completo. Fechas usan formato del navegador; números con Intl.
- **Privacidad:** sin cookies, analytics ni fuentes externas; el service worker cachea solo mismo origen.

## PWA y despliegue

- vite.config.ts incluye un plugin propio (swPlugin) que tras el build enumera recursivamente dist/ y genera dist/sw.js con precache de todos los archivos (incluido engine/).
- Estrategia: navegaciones network-first con caída a /index.html cacheado; recursos de mismo origen cache-first. La versión es un hash del contenido de dist/ (un build idéntico no fuerza a descargar de nuevo el WASM). Una versión nueva queda en espera y la app muestra «Hay una versión nueva» con botón para activarla (skipWaiting por mensaje) y recargar.
- Registro del service worker solo en producción (import.meta.env.PROD).
- Despliegue: cualquier hosting estático (GitHub Pages, Netlify, Cloudflare Pages, Nginx) sirviendo dist/. Debe servirse por HTTPS (o localhost) para PWA/Worker. No requiere configuración de backend. Las rutas son relativas (`base: './'` y `asset()` para public/), así el mismo build funciona en la raíz o en una subcarpeta.
- GitHub Pages: el trabajo `pages` de CI publica cada push a main en https://hatemecha.github.io/picidae-chess/ si pasan los tests. Se compila con `VITE_STATIC_HOST=1`, que oculta los proveedores de OpenCode: necesitan el servidor local y ahí la clave iría a un host que no puede reenviarla.

## Pruebas y CI

- **Vitest (jsdom):** 10 archivos, 82 tests. Cubren parsers de PGN/Lichess/Chess.com, análisis híbrido sin motor y con motor solo para huecos, perfil (necesidades, reloj, ubicación) y foco guiado por partidas, ejercicios generados, grafo, modelo de habilidad y etapas, deterioro, planificador (foco, presupuesto, Woodpecker, revisiones, errores personales), FSRS, clasificación/inferencia/análisis PGN con provider falso, diagnóstico adaptativo, migraciones, contenido (validez, hechos de ajedrez, licencias, pools) y feedback.
- **Playwright:** 8 tests E2E: onboarding de principiante y persistencia tras recarga; diagnóstico; sesión importada resuelta solo con teclado; juego guiado con Stockfish WASM real en Worker; análisis PGN con Stockfish real, revisión y ejercicios personales; vinculación de Lichess con respuesta NDJSON simulada (con evaluaciones) que produce perfil, plan adaptado y revisión; ajustes (idioma, exportar, borrar todo); móvil 390×844 sin overflow. Antes de ejecutar: npx playwright install chromium.
- **Verificación de contenido:** npm run exercises:verify usa un binario nativo de Stockfish (variable STOCKFISH_PATH) y valida estructura y acuerdo del motor. Resultado de la última verificación: 1.597/1.597 estructura y 1.574/1.577 posiciones de jugada (las 3 discrepantes se excluyen en el build) (estrategia a profundidad 14 MultiPV 6, puzzles con profundidad 10–16 según rating, tolerancias documentadas).
- **CI (GitHub Actions):** .github/workflows/ci.yml ejecuta en Node 22: npm ci, check, vitest, build, audit de producción y Playwright (instalando Chromium). La verificación con Stockfish nativo se documenta como paso local/release porque requiere descargar el binario.

## Decisiones y alternativas descartadas

- **chessground / react-chessboard:** dependencias y estilos difíciles de integrar; se implementó un tablero propio accesible (teclado, arrastre, lector de pantalla). Las piezas son los SVG cburnett (GPLv2+): los glifos Unicode se mostraban como emoji en algunos móviles.
- **vite-plugin-pwa:** se prefirió un service worker propio generado en build (sin Workbox) para controlar el precache y evitar dependencias.
- **Zustand/Redux:** Svelte 5 runes ($state) en un módulo .svelte.ts es suficiente y más simple.
- **Backend/Postgres:** contradice local-first y privacidad; no hay cuentas ni sincronización.
- **Maia / motores neuronales en navegador:** tamaño y coste; se descarta para la primera versión.
- **MultiPV en análisis de partidas:** duplica coste; se usa heuristic tolerante y se documenta.
- **LLM para explicaciones:** no es determinista, cuesta dinero y puede inventar; solo sería una integración opcional futura.
- **CSS framework:** tokens propios (~500 líneas) para mantener estética sobria y control total.

## Limitaciones técnicas conocidas

- El bundle principal ronda 410 KB minificado (133 KB gzip); el contenido (1,47 MB, 163 KB gzip) se carga aparte y el WASM de 1,8 MB solo cuando hace falta. Vite avisa del tamaño del chunk de contenido: es un JSON de datos, no código.
- El análisis de partidas es O(n jugadas) secuencial y no usa tabla de transposición persistente; partidas muy largas son lentas.
- Las APIs de Lichess/Chess.com no están cubiertas por tests automáticos contra red real (se comprobó a mano el formato de Lichess).
- Analizar 60 partidas sin evaluación previa en un móvil puede tardar mucho; la cola es interrumpible y el plan se adapta con cada partida terminada.
- No hay sincronización multi-dispositivo más allá de exportar/importar JSON.
