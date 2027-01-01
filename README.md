# Picidae

**Entrenador de ajedrez adaptativo, minimalista, gratuito y local-first.**

**[Abrir Picidae](https://hatemecha.github.io/picidae-chess/)**: funciona en el navegador, sin registro; tus datos quedan en tu dispositivo.

Picidae no es una colección de puzzles ni un catálogo de cursos: es un entrenador personal que decide qué practicar, con qué dificultad y durante cuántos minutos, a partir de la evidencia acumulada sobre tus competencias. Funciona en el navegador, guarda todo en tu dispositivo y no necesita registro, backend ni servicios de pago.

> Objetivo explícito: que juegues mejor fuera de la aplicación. El éxito no se mide por el tiempo dentro de la app y no se garantiza un Elo concreto. Ver [docs/methodology.md](docs/methodology.md) para reglas, evidencia y límites.

## Estado actual (v0.1.0)

Funcionalidades implementadas y cubiertas por tests:

- **Empieza por tu juego real.** Indicas tu usuario de Lichess o Chess.com y Picidae descarga tus últimas 60 partidas públicas (en Ajustes eliges cuántas y de qué ritmos) desde el navegador, reutiliza el análisis que Lichess ya tenga (sin motor) y analiza el resto con Stockfish local en segundo plano. Con eso construye un **diagnóstico**: necesidades por competencia con nivel de confianza, errores por fase, errores con poco tiempo o jugadas precipitadas, derrotas por tiempo, ventajas no convertidas, aperturas en las que sales peor y tendencia. Ese diagnóstico **reordena el plan** (foco, ejercicios personales y práctica intercalada) y se actualiza solo al abrir la app (como mucho cada 3 horas).
- **Ubicación por nivel.** Con al menos 3 partidas puntuadas se estima tu nivel (mediana de las últimas 20 en el ritmo más jugado) y no se te hace empezar por «cómo se mueve el caballo»: las competencias básicas típicamente dominadas a ese nivel se dan por conocidas, salvo que tus errores digan lo contrario.
- **Inicio con una sola cosa que hacer ahora**: el siguiente paso recomendado, su motivo y un botón. Las otras opciones quedan al lado y el detalle del plan se pliega. Lo que quedó a medias se continúa desde el mismo sitio.
- **Errores a tu alcance**: cada error se mide para separar lo que podías ver de lo que era muy difícil para tu nivel; lo segundo apenas cuenta en el entrenamiento.
- **Patrones con pruebas**: lo que se repite en tus partidas (mates permitidos, piezas perdidas, ataques dobles no vistos, la misma jugada mala…), con todas sus posiciones para recorrerlas seguidas o entrenarlas.
- **Entrenamiento diario** con selector de tiempo (5/15/30/60 y personalizado) y vista previa explicable de la sesión.
- **Partida de evaluación** contra Stockfish con ambos colores, sin interrupciones (pausar y terminar antes son acciones discretas). Al terminar, en la misma pantalla: preguntas sobre tus jugadas clave («¿qué pasó?»), tiempo de cada jugada y observaciones de la partida, y práctica de los errores.
- **Perfil de jugador**: las partidas recientes pesan más; detecta cambios de nivel y compara antes y ahora (casi desapareció, persiste, nuevo) y avisa si la diferencia puede ser azar. Tendencias de juego con evidencia (fallar al ir rápido, errores en cadena, jugar peor tras perder, no ver amenazas, capturas sin comprobar, relajarse ganando, abandonos prematuros, hábitos de apertura…) que reajustan el plan y añaden una rutina breve en la sesión.
- **Entrenador con IA (opcional, desactivado por defecto)**: no repite tu perfil; configura el entrenamiento (prioridades, conceptos que ya dominas y dejan de ocupar tiempo, cuánto de cada sesión va a tus errores y a conceptos nuevos, rutina y siete pasos que se siguen en orden aunque no entrenes a diario). Se mantiene al día solo cuando hay datos nuevos (partida de evaluación, pasos terminados, partidas o sesiones nuevas), con una barra de progreso mientras escribe; se puede desactivar o quitar. el selector muestra los modelos de tu cuenta con su precio. Formas de conectarlo: copias instrucciones y datos a la IA que ya uses (por ejemplo OpenCode) y pegas la respuesta, o llamas directamente con tu propia clave de API (OpenCode Go con tu suscripción u OpenCode Console, a través del servidor local de Vite; Anthropic u otro proveedor compatible con OpenAI). Solo van estadísticas agregadas, nunca usuarios, rivales ni partidas.
- **Repertorio y corrección** con nueve variantes breves seleccionadas según el color y las aperturas de tus partidas. Los errores propios, las preguntas falladas y las variantes que cuestan vuelven sin la ayuda inicial.
- **Evaluación inicial adaptativa** opcional e interrumpible (reglas, visión, táctica, cálculo, defensa, estrategia, finales) que estima competencias y se actualiza con cada sesión.
- **Grafo de 26 competencias** con prerrequisitos, centralidad e historial de etapas (sin empezar → en práctica → aprendida → consolidada).
- **Motor pedagógico determinista** (carpeta src/lib/domain/): modelo de habilidad tipo IRT logístico, incertidumbre, reglas explícitas de dominio, detección de deterioro y planificador de sesiones con presupuesto de tiempo.
- **Repetición espaciada con FSRS** (ts-fsrs, modelo por defecto de la librería) por posición, con dificultad y graduación derivadas del intento (fallo / ayuda / sólido / rápido).
- **Ciclos Woodpecker** sobre conjuntos fijos de 5 posiciones del mismo patrón y rating similar (224 conjuntos), con registro de ciclos y objetivo de tiempo decreciente (sin presión temporal por defecto).
- **Unos 1.740 ejercicios**: 1.558 puzzles de la base pública de Lichess (CC0) seleccionados por competencia y banda de rating y verificados con Stockfish nativo, 36 ejercicios propios (reglas, visión, estrategia con varias respuestas aceptables y finales jugables contra el motor) y ~150 ejercicios básicos generados de forma determinista a partir de esas posiciones (contar jugadas legales, jaque/mate/ahogado, pieza atacada e indefensa), cuyas respuestas calcula chess.js. El contenido se carga de forma diferida (166 KB gzip).
- **Modalidades integradas en un único flujo**: reconocimiento de patrones, cálculo, defensa, estrategia con múltiples soluciones, finales/conversión jugando contra Stockfish y corrección de errores personales.
- **Análisis híbrido de partidas**: evaluaciones de Lichess (`evals=true`) o comentarios `[%eval]` del PGN cuando existen; Stockfish WebAssembly en un Web Worker solo para lo que falta. Clasificación por pérdida de probabilidad de victoria, relojes `[%clk]` (apuro de tiempo y jugadas precipitadas), mapeo heurístico a competencias, explicaciones deterministas ES/EN y conversión automática en ejercicios personales.
- **Revisión de partidas** en su propia pantalla: todas las jugadas, barra y gráfico de evaluación, qué pasó y cuál era la mejor línea, teclado (← → jugadas, ↑ ↓ errores), controles al alcance del pulgar en el móvil, girar el tablero y copiar el PGN. Al volver, la lista sigue donde estaba.
- **Importación** por cuenta (Lichess y Chess.com, APIs públicas oficiales, desde el navegador) o pegando PGN. La API de Lichess se comprobó manualmente contra una cuenta pública real; los tests automáticos usan respuestas simuladas con el formato real.
- **Sesión que se explica sola:** barra de progreso por bloques, con qué color juegas, última jugada del rival marcada, una instrucción siempre visible y feedback de una o dos frases con flechas (rojo: tu jugada; azul: respuesta del rival; verde: la mejor). Cada jugada mencionada es una ficha con el icono de la pieza: al pasar el ratón (o enfocarla) se ve en el tablero y se lee en palabras. Tras resolver, «La solución paso a paso» recorre la línea completa, y una regla breve «Para recordar» por concepto se repite cada vez que vuelve. La revisión de partidas usa las mismas fichas.
- **Vistas** sobrias (Inicio, Sesión activa, Partida de evaluación, Perfil, Partidas y errores, Ajustes), con tablero propio accesible por teclado, arrastre y lector de pantalla (piezas SVG propias; caballos con forma de pájaro carpintero, opcionales en Ajustes), tema oscuro por defecto (claro o según el sistema), un color estable por familia de conceptos, i18n español/inglés y diseño responsive.
- **Persistencia local** en IndexedDB con migraciones versionadas y validadas, exportación/importación JSON, borrado completo y PWA offline (service worker generado en build, con aviso de nueva versión).
- **Calidad**: TypeScript estricto, 149 tests unitarios/integración con Vitest, 24 tests E2E con Playwright (incluidos vinculación de cuenta simulada, motor real en worker, teclado y móvil), validación de todos los ejercicios con chess.js y verificación con Stockfish nativo (1.574 de 1.577 posiciones de jugada; las 3 discrepantes se excluyen en el build).

Limitaciones conocidas y decisiones honestas:

- Las etapas de dominio son reglas explícitas y auditables, no una predicción de Elo.
- La clasificación de errores y competencias es heurística y determinista; cuando no hay confianza se indica en la interfaz.
- «Gestión del tiempo» solo se evalúa con partidas importadas; no hay reloj ni entrenador de reloj propio. Si es tu necesidad principal, se muestra como observación y el plan entrena lo siguiente.
- La ubicación por nivel y la conversión Chess.com→Lichess son heurísticas documentadas, no tablas oficiales.
- Las partidas sin análisis de Lichess se analizan en el dispositivo (profundidad 10 por defecto en segundo plano): 60 partidas pueden tardar bastante en un móvil, que usa un solo motor.
- El alcance de un error es una estimación con error amplio: solo se etiquetan los casos claros.
- Las APIs de Lichess y Chess.com pueden limitar peticiones o cambiar; PGN siempre funciona.
- Ninguna herramienta puede garantizar que alguien llegue a jugar muy bien ni en cuánto tiempo. Picidae intenta que cada minuto se dedique a lo que tus partidas muestran que más te cuesta, y mide si esos errores bajan.
- Las explicaciones, el diagnóstico y el plan son deterministas. El único uso de un LLM es el entrenador opcional, que elige entre opciones ya calculadas (qué priorizar, qué saltar, la mezcla y los pasos de la semana).
- Las tendencias de juego son heurísticas con umbrales documentados (docs/methodology.md), no diagnósticos psicológicos.

## Inicio rápido

Requisitos: Node.js 22 o superior y npm.

~~~bash
npm install
npm run dev        # desarrollo en http://localhost:5173
npm run build      # producción estática en dist/
npm run preview    # sirve dist/ en http://localhost:4173
npm run check      # svelte-check + TypeScript estricto
npm test           # Vitest (149 tests)
npm run test:e2e   # Playwright (requiere: npx playwright install chromium)
~~~

Verificación de contenido con Stockfish nativo (opcional, para cambios en ejercicios):

~~~bash
STOCKFISH_PATH=/ruta/a/stockfish npm run exercises:verify -- --depth 10
~~~

Regenerar el conjunto semilla desde la base pública de Lichess (requiere descargar el CSV comprimido, ~300 MB):

~~~bash
mkdir -p data/cache
curl -L -o data/cache/lichess_db_puzzle.csv.zst https://database.lichess.org/lichess_db_puzzle.csv.zst
npm run exercises:select   # selección determinista -> data/cache/selected-puzzles.json
npm run exercises:build    # -> src/lib/content/lichess.generated.json
~~~

## Arquitectura en una vista

~~~text
src/lib/
  domain/        Dominio puro y testeable: competencias, mastery, planner, FSRS, análisis, diagnóstico, feedback, resumen
  engine/        Cliente UCI de Stockfish (Web Worker) + provider inyectable
  content/       Ejercicios semilla verificados (Lichess CC0 + propios bilingües)
  i18n/          Diccionarios ES/EN y helper reactivo
  components/    Tablero accesible, gráfico de evaluación, vinculación de cuenta, resumen de perfil, vista previa de sesión
  views/         Train, Session, Diagnosis, Progress, Games, Settings
  state.svelte.ts  Estado de aplicación y acciones (persistencia, sesiones, partidas, datos)
  sync.svelte.ts   Vinculación de cuentas, descarga de partidas y cola de análisis en segundo plano
  db.ts          IndexedDB con fallback a localStorage
public/engine/   Stockfish.js 19 lite single (GPL-3.0, sin modificar)
public/pieces/   Piezas SVG cburnett (Colin M.L. Burnett, GPLv2+, sin modificar) y juego propio en classic/ y picidae/
scripts/         Selección/construcción/verificación de contenido y cliente Stockfish nativo
docs/            Metodología, arquitectura, investigación y licencias
e2e/             Tests Playwright
~~~

Separación estricta: el dominio no importa Svelte ni el motor; el tablero no conoce el motor pedagógico; la persistencia no conoce reglas de negocio. Detalle completo en [docs/architecture.md](docs/architecture.md).

## Metodología (resumen)

Toda decisión pedagógica está en código puro y documentada con sus constantes en [docs/methodology.md](docs/methodology.md). Ideas centrales:

- **Competencia ≠ posición memorizada.** Aprendida exige resolver al menos 3 posiciones nuevas sin ayuda, en 2 bandas de dificultad, y conservar al menos una tras ≥7 días. Consolidada exige 5 nuevas en 3 bandas, retención ≥21 días y evidencia positiva en partidas. Fallos recientes o un control de retención fallido degradan la etapa.
- **Tus partidas mandan.** Los errores de tus partidas se ponderan por gravedad y por partida y se convierten en una «necesidad» por competencia; esa necesidad entra en la misma puntuación de prioridad que la debilidad en los ejercicios. Las necesidades de confianza baja no mueven el plan.
- **Selección de foco.** Se priorizan competencias con prerrequisitos en marcha, más débiles y más centrales en el grafo; primero se consolida lo que está en práctica y se introduce un concepto nuevo cuando el anterior es sólido, siguiendo el orden topológico del currículo.
- **Sesión automática.** Presupuesto en segundos por ejercicio; bloques de repaso/control de retención, errores personales, concepto nuevo o práctica (incluido ciclo Woodpecker), aplicación en posición desconocida, estrategia o juego guiado, todo recortado de forma determinista al tiempo disponible.
- **Evidencia, no tiempo.** Progreso mide posiciones nuevas sin ayuda, retención real, errores graves por partida y evidencia en partidas, con aviso explícito de que una sesión o una correlación no demuestran causalidad.

## Privacidad y datos

- Todo se guarda en IndexedDB en tu navegador. No hay backend, analítica ni telemetría.
- Si activas el entrenador con IA, en cada plan (pedido a mano o automático) se envían a tu proveedor estadísticas agregadas del perfil (puedes ver el JSON exacto en Ajustes). La clave de API queda en el dispositivo y no se exporta.
- Las APIs de Lichess/Chess.com solo se consultan si vinculas un usuario (y, con la sincronización automática activada, al abrir la app como mucho cada 3 horas). La petición sale de tu navegador y solo pide partidas públicas; puedes desvincular en cualquier momento.
- Puedes **exportar** todo en JSON, **importarlo** en otro dispositivo y **borrarlo** por completo desde Ajustes.
- El service worker cachea la aplicación para uso offline; el motor Stockfish y los ejercicios van incluidos en el build (sin CDNs).

## Licencias

- Código de Picidae: **GPL-3.0-or-later** (ver [LICENSE](LICENSE)).
- Stockfish.js/Stockfish (WASM en public/engine/): **GPL-3.0**.
- Puzzles semilla: **Lichess puzzle database, CC0-1.0**.
- Las piezas activas y la marca son gráficos propios del proyecto. También se conservan las piezas originales **cburnett, Colin M.L. Burnett, GPLv2+**, sin modificar.
- Dependencias: chess.js (BSD-2-Clause), ts-fsrs (MIT), Svelte (MIT); herramientas Vite/Vitest/Playwright.
- Atribuciones y textos completos: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) y [docs/licensing.md](docs/licensing.md).

No se ha copiado código de FlawChess (AGPL-3.0); solo se han estudiado ideas de producto y se ha reimplementado todo. No se distribuyen libros, cursos ni ejercicios con copyright.

## Documentación

- [Investigación previa y evidencia](docs/research.md)
- [Metodología y reglas del motor pedagógico](docs/methodology.md)
- [Arquitectura técnica](docs/architecture.md)
- [Licencias y cumplimiento](docs/licensing.md)
- [Cómo contribuir](CONTRIBUTING.md)

## English summary

Picidae is a free, open-source, local-first adaptive chess trainer (Svelte 5 + TypeScript + Stockfish WASM in a Web Worker + IndexedDB + FSRS). Link a public Lichess or Chess.com username and it downloads your recent games in the browser, reuses Lichess server analysis where available, analyses the rest locally, builds a diagnosis of what costs you points (by concept, phase, clock and conversion) and reorders the training plan around it. It builds a deterministic, explainable session from a 26-competency prerequisite graph, evidence-based mastery rules, spaced repetition, Woodpecker pattern cycles and personal game-error exercises. It also weighs recent games more, detects changes of level, reads playing tendencies (fast mistakes, chains of mistakes, tilt after losses, missed threats…) and asks about key moves after an assessment game. No account, backend or telemetry; an optional written report can be generated with the learner's own LLM API key, sending aggregated statistics only. Licensed GPL-3.0-or-later; seed puzzles from the Lichess puzzle database (CC0). See the Spanish docs for full methodology, architecture and licensing details.
