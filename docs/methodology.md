# Metodología y motor pedagógico

Este documento describe **exactamente** las reglas implementadas en src/lib/domain/ para que puedan auditarse, testearse y discutirse. Las constantes están en mastery.ts, planner.ts, spaced.ts, analysis.ts y diagnostic.ts. Cualquier cambio de comportamiento debe actualizar este documento y sus tests.

## 1. Grafo de competencias

26 competencias en 9 dominios (reglas, visión, táctica, cálculo, defensa, apertura, posicional, finales y gestión del tiempo). Cada una declara:

- id estable, título y descripción bilingües;
- prerrequisitos directos (DAG validado en tests, sin ciclos);
- modalidades de entrenamiento compatibles;
- gameEvidenceOnly para «Gestión del tiempo», que solo se evalúa con partidas importadas.

La **centralidad** de una competencia es el número de competencias que la tienen como prerrequisito directo o transitivo. El orden topológico determina qué concepto nuevo se introduce primero cuando hay varios disponibles.

### Estados de competencia

- **Sin empezar (unseen):** sin intentos.
- **En práctica (practicing):** hay intentos, pero no se cumple la regla de aprendida.
- **Aprendida (learned):** se cumple la regla de evidencia siguiente.
- **Consolidada (consolidated):** se cumple la regla superior.

Una competencia no se considera consolidada por memorizar una posición ni por un porcentaje de aciertos aislado.

## 2. Modelo de habilidad e incertidumbre

Cada competencia guarda una habilidad estimada θ ∈ [-3, +3] (logits), una incertidumbre σ ∈ [0.25, 1.4], precisión EWMA, tiempo medio, historial de resultados recientes, evidencias por ítem y evidencia de partidas.

- Dificultad del ítem: d = clamp((rating − 1400) / 400, −2.5, 2.6). Si el intento usó pista, la dificultad efectiva baja 0.15 (se reconoce ayuda).
- Probabilidad esperada de acierto: p = 1 / (1 + exp(−(θ − d))).
- Crédito del intento: 1 si outcome ≥ 0,75; 0,35 si se resolvió con ayuda o reintento (outcome 0,5); 0 si falló.
- Actualización bayesiana-logística determinista:
  - priorVar = σ² + min(0.25, 0.0005 × días desde la última práctica de la competencia).
  - ganancia = clamp((priorVar / (priorVar + 0.4)) × 0.9, 0.12, 0.55).
  - θ' = clamp(θ + ganancia × (crédito − p) × 1.8, −3, 3).
  - σ' = clamp(sqrt((1 − ganancia) × priorVar), 0.25, 1.4).
- Precisión: EWMA con α = 0.25. Tiempo medio: EWMA con α = 0.3 (el primero fija el valor).
- Los últimos 8 outcomes se guardan para detectar deterioro; los cálculos se redondean a 4 decimales para reproducibilidad.

Bandas de dificultad por rating: 1 < 900; 2 < 1200; 3 < 1600; 4 < 2000; 5 ≥ 2000.

### Evidencia por ítem

Para cada ejercicio dentro de la competencia se guarda:

- seen, lastOutcome, lastAt, lastUsedHint, lastMode, lastBand;
- **firstTryNoHelp**: intentos resueltos a la primera con outcome ≥ 0,75 y sin pista (cuenta todas las veces); las bandas se acumulan en noHelpBands;
- **novelFirstTryNoHelp**: igual, pero solo si el ejercicio era **nuevo** para el jugador (wasNew = sin tarjeta previa y sin estadística previa); sus bandas se acumulan en novelNoHelpBands;
- bestDelayedSuccessDays: mayor intervalo (días desde la revisión anterior) en el que el ítem se resolvió con outcome ≥ 0,75.

«Posición nueva» significa ejercicio no visto antes por el jugador. Es una aproximación débil a generalización: no garantiza transferencia a partidas reales.

### Reglas de etapa (evaluateStage)

**Aprendida** si se cumplen las tres condiciones simultáneamente:

1. Al menos **3 ítems distintos** con novelFirstTryNoHelp > 0.
2. Esos aciertos cubren al menos **2 bandas de dificultad** distintas.
3. Mejor retención comprobada ≥ **7 días** (bestDelayedSuccessDays).

**Consolidada** si además:

4. Al menos **5 ítems distintos** nuevos resueltos sin ayuda, en al menos **3 bandas**.
5. Retención comprobada ≥ **21 días**.
6. Al menos **1 evidencia positiva en partidas** (gameEvidence.positive ≥ 1).

**Deterioro (tiene prioridad sobre lo ganado):**

- si los dos últimos outcomes suman menos de 0,75 (p. ej. fallo y reintento), la etapa vuelve a **en práctica** con motivo deterioration:recent-failures;
- si el último evento de retención (revisión con intervalo ≥ 7 días) fue un fallo y es posterior al último éxito, vuelve a **en práctica** con motivo deterioration:failed-retention.

Cada cambio de etapa se registra en stageHistory con fecha y motivo. La regresión es deliberada: una competencia puede volver a practicarse.

### Evidencia en partidas

Al analizar por primera vez una partida (con lado del jugador):

- una marca **negativa** por competencia con al menos un error atribuido a esa competencia, solo si la competencia ya estaba aprendida/consolidada;
- una marca **positiva** por competencia aprendida/consolidada sin errores en esa partida, solo si el jugador realizó al menos 10 jugadas.

Reanalizar una partida no vuelve a aplicar evidencia (limitación conocida). Las marcas son por partida, no proporcionales a la gravedad. Es una señal débil y así se muestra en Progreso.

## 3. Repetición espaciada (FSRS)

- Librería: ts-fsrs 6.x con DefaultScheduler (modelo FSRS-7 por defecto), desiredRetention = 0.9, enableFuzz = false (determinismo), maximumInterval = 365 días.
- Cada ejercicio tienen una tarjeta FSRS guardada en IndexedDB (fechas ISO).
- Mapeo de intento a nota:
  - outcome < 0,5 (no resuelto) → **Again**;
  - usado con pista o outcome < 0,75 (resuelto tras fallo/ayuda) → **Hard**;
  - con reloj visible, outcome ≥ 0,75 a la primera sin pista y tiempo ≤ 60 % del esperado → **Easy**. En modo sin presión se usa **Good** independientemente de la velocidad.
  - resto → **Good**.
- Una tarjeta está «due» si dueAt ≤ ahora. El planificador incluye hasta 2 controles de retención (competencias aprendidas/consolidadas) y hasta 3 repasos de competencias en práctica, ordenados por vencimiento.
- Límite: FSRS está diseñado para tarjetas de recuerdo; usarlo para una habilidad procedimental es una hipótesis razonable. Por eso las etapas exigen posiciones nuevas y retención además del calendario FSRS. La curva de olvido mostrada es una aproximación (factor 19/81, decaimiento −0,5) con fines informativos.

## 4. Ciclos Woodpecker

- Los ejercicios de patrón de cada competencia se agrupan por rating en **conjuntos fijos de 5 posiciones** (`competencia#01`, `#02`…; un resto de menos de 4 se fusiona con el conjunto anterior). Con el contenido actual hay 224 conjuntos.
- Al elegir foco de una competencia con modalidad pattern, el planificador continúa el conjunto activo (si lo hay) o elige el conjunto cuyo rating medio está más cerca del rating objetivo, y crea un bloque woodpecker con hasta 5 posiciones (primero las no resueltas en la vuelta actual).
- Un ciclo termina cuando **todas** las posiciones del conjunto se han resuelto sin pista en la vuelta actual (`lastRoundOk`). Entonces se reinician las marcas, se incrementa completedCycles y el objetivo de tiempo pasa de 55 s a ×0,85 por ciclo (mínimo 15 s). Tras 3 ciclos el conjunto se da por trabajado y se pasa a otro.
- El objetivo de tiempo es una referencia suave; el modo sin presión (por defecto) no impone reloj. Exigir posiciones nuevas sin ayuda para «aprendida» evita confundir memoria visual con comprensión.

## 5. Diagnóstico inicial adaptativo

- 7 áreas: rules, vision, tactics, calculation, defense, strategy, endgame. Cada una con 2 preguntas máximo (14 en total; menos si se agota el banco) y competencias asociadas.
- El banco usa ejercicios choice/move del contenido semilla (nunca personales ni play). Se elige el ítem no usado con menor distancia |dificultad − θ_área|, con penalización de 0,35 por repetir competencia y preferencia leve por opción múltiple.
- Actualización por respuesta: θ += 0.55 × (outcome − p) × 1.8, clamp ±3. Sin modelo de aciertos al azar: es una evaluación de colocación, no un examen psicométrico.
- **Repasar lo fallado:** el resumen ofrece una sesión corta con exactamente las posiciones no resueltas (outcome 0).
- **Resultado por áreas:** el nivel se muestra por competencia solo si el área tuvo al menos 2 respuestas; con menos se dice «Aún sin datos». Una evaluación a medias se conserva en memoria y se ofrece en Entrenar.
- **Terminar antes:** con al menos una respuesta se pide confirmación; sin respuestas no se guarda nada y la invitación a la evaluación sigue en Entrenar. Desde Progreso se puede repetir.
- **Parada temprana para principiantes:** si las dos preguntas de reglas se fallan, se detiene la evaluación y se estima el resto con θ = −1.2 y σ = 1.4 (reglas θ = −1.9), marcando el área como omitida. Evita frustración.
- El usuario puede terminar antes en cualquier momento; las áreas no respondidas se estiman igual de conservadoramente.
- Estimaciones por competencia: θ compartida del área, σ = clamp(1.4 − 0.22 × respondidas_área − 0.05 × respondidas_competencia, 0.45, 1.4); evidenceCount = preguntas de esa competencia (0 en áreas omitidas). Conocimiento de reglas: unknown si 0 aciertos, solid si 2/2, basic si 1/2.
- Las estimaciones iniciales se aplican solo a competencias sin intentos previos (no sobrescriben práctica real) y ponen etapa «en práctica» si hubo evidencia.

## 6. Diagnóstico a partir de tus partidas

Es la fuente principal de adaptación cuando el jugador vincula una cuenta o importa partidas. Todo está en `src/lib/domain/profile.ts` (puro y determinista).

**Descarga.** Lichess: `/api/games/user/{usuario}?max={partidas}&perfType={ritmos}&pgnInJson=true&evals=true&clocks=true&opening=true` (NDJSON; incremental con `since`). Chess.com: archivos mensuales de los últimos 4 meses. Por defecto se piden 60 partidas de todos los ritmos; ambas cosas se cambian en Ajustes, y las partidas guardadas de un ritmo excluido no se borran pero dejan de contar en el perfil. Se descartan variantes y posiciones iniciales personalizadas. Sincronización automática al abrir la app si han pasado más de 3 h (desactivable).

**Análisis híbrido.** Si Lichess ya analizó la partida, `analysis[i]` da la evaluación (punto de vista blanco) tras la jugada i y, en las jugadas señaladas, la mejor alternativa (`best`, `variation`); en PGN se leen `[%eval]`. Esas evaluaciones se usan tal cual. Stockfish local solo evalúa posiciones sin evaluación o errores sin mejor jugada conocida. Sin evaluación previa, la partida se analiza entera en local (profundidad 10 por defecto en segundo plano).

**Errores ponderados.** Grave 3, error 2, imprecisión 1, +1 si se dejó escapar una victoria; los de confianza conceptual baja cuentan la mitad. Se agregan por competencia y por partida. Lo que probablemente era muy difícil para el nivel del jugador cuenta un 25 % (véase «Alcance de un error»).

**Señales adicionales.**

- *Apuro de tiempo:* error serio con menos de `clamp(0,1 × tiempo inicial, 10, 60)` s en el reloj → suma a «Gestión del tiempo».
- *Jugada precipitada:* error serio jugado en ≤ max(2 s, 1 % del tiempo inicial) teniendo más del 30 % del tiempo → suma a «Piezas indefensas y amenazas» (falta de comprobación) y medio punto a gestión del tiempo.
- *Derrota por tiempo:* +3 a gestión del tiempo.
- *Ventaja no convertida:* la serie de evaluación del jugador supera +300 cp desde la jugada 6 y la partida no se gana → +2 a «Técnica y conversión».
- *Apertura que sale mal:* en aperturas jugadas ≥ 3 veces con el mismo color, evaluación media tras la jugada 12 ≤ −0,8 → suma a «Principios de apertura».

**Recencia y etapas.** Las partidas nuevas pesan más: el peso de una partida se reduce a la mitad cada 10 partidas (`RECENCY_HALF_LIFE_GAMES`) y cada 120 días (`RECENCY_HALF_LIFE_DAYS`) antes de la más reciente (no antes de hoy, para que una pausa no borre el historial). Con ≥ 10 partidas analizadas se busca un **cambio de nivel**: el corte (≥ 5 partidas a cada lado) con mayor estadístico t de dos muestras sobre la gravedad de errores por partida. Cuenta como cambio si t ≥ 2,5 y las medias difieren ≥ 30 %. Si lo hay, las partidas anteriores valen además un 25 % (`BEFORE_STAGE_WEIGHT`) y las cifras que se citan en frases (reloj, conversión, aperturas) se calculan solo con la etapa actual. Si no lo hay, se comparan la mitad antigua y la reciente sin cambiar los pesos. Por competencia (gravedad ponderada por partida en cada etapa, umbral `FREQUENT_RATE` = 0,4): **corregida** si era frecuente antes (≥ 3 partidas) y ahora vale ≤ 35 % de lo anterior; **persistente** si es frecuente en las dos y ahora vale ≥ 60 %; **nueva** si es frecuente ahora (≥ 2 partidas) y antes valía ≤ 35 %. Las corregidas no se listan como necesidad y se muestran como «casi desapareció», no como demostradas.

**¿Cambio o azar?** La diferencia de errores graves por partida entre las dos etapas lleva un intervalo del 95 % por remuestreo de partidas enteras (2.000 repeticiones, semilla fija: las mismas partidas dan siempre el mismo intervalo). Si incluye el cero, el texto dice que todavía no se distingue del azar. Límite: cuando el corte se eligió por ser el más marcado, el intervalo es algo optimista.

**Necesidad.** perGame = peso ponderado por recencia / suma de pesos; score = perGame / máximo (0..1). Confianza por número efectivo de partidas (suma de pesos de las partidas donde aparece): alta si ≥ 3 con una suma total ≥ 6, media si ≥ 1,2, baja en otro caso. Se requieren ≥ 3 partidas analizadas. Las necesidades de confianza baja se muestran como «Indicio» pero **no mueven el plan**. Para el planificador, las necesidades se renormalizan solo entre competencias entrenables con ejercicios (una necesidad de reloj dominante no debe ocultar la táctica que falla).

**Observaciones.** Frases deterministas con sus números: necesidad principal, jugadas precipitadas (≥ 2), apuro de tiempo (≥ 2 y ≥ 25 % de los errores serios con reloj), derrotas por tiempo (≥ 2), conversión (≥ 3 partidas ganadoras y ≥ 30 % sin convertir), fase dominante (≥ 50 % del peso), apertura problemática.

**Ubicación por nivel.** Con ≥ 3 partidas puntuadas, el nivel es la mediana de las últimas 20 del ritmo con más peso (se prefieren ritmos lentos salvo que uno rápido tenga claramente más partidas). Chess.com se convierte a escala Lichess sumando `clamp(300 − 0,2 × (r − 1200), 100, 300)` (aproximación a comparativas públicas, no una tabla oficial). Cada competencia tiene un rating típico de dominio (`TYPICAL_RATING`); si el nivel lo supera en 200 puntos, la competencia y sus prerrequisitos se marcan como **asumidos**: cuentan como satisfechos para desbloquear el grafo, valen 0,6 en debilidad y no se introducen desde cero. Siguen entrenándose si tus partidas muestran errores en ellos.

### Alcance de un error (`src/lib/domain/reach.ts`)

Un error del que se puede aprender es uno que se podía evitar. Tras el análisis, una pasada en segundo plano busca cada error propio a profundidad fija 12 con la memoria del motor vacía (con ella llena, la mejor jugada aparecería ya a profundidad 1) y guarda dos cosas:

- **Castigo inmediato:** el rival puede dar mate en una o ganar al menos dos puntos netos en la jugada siguiente.
- **Dificultad de la mejor jugada:** combinación lineal de la profundidad desde la que la jugada y su valoración dejan de cambiar y de si es captura, jaque, mate o jugada tranquila.

La etiqueta se calcula al leer, así que cambia con el nivel del jugador (*r*): **a tu alcance** si hay castigo inmediato o la dificultad es ≤ max(min(1300, r + 100), r − 250); **muy difícil** si es ≥ max(1650, r + 250); en medio, o si la búsqueda prefiere otra jugada, no se dice nada. El número nunca se muestra.

*Calibración* (`npx tsx scripts/calibrate-reach.ts`): pesos ajustados con 1.544 puzzles de Lichess del repositorio, 457 de ellos reservados para comprobar. En la parte reservada la correlación de Spearman con el rating es 0,43 y el error medio 343 puntos (397 prediciendo siempre la media). Es poco para una posición suelta, y por eso solo se usan los extremos:

| Nivel | «A tu alcance»: puzzles de como mucho +200 | «Muy difícil»: puzzles de más de +200 |
|---|---|---|
| 1200 | 75 % (48 % en el total) | 81 % (52 % en el total) |
| 1500 | 89 % (63 %) | 76 % |
| 1800 | 87 % (79 %) | casi no se usa |

Por debajo de ~1000 «a tu alcance» sale solo del castigo inmediato. Los puzzles son tácticos: las jugadas tranquilas quedan peor estimadas.

*Uso:* lo muy difícil pesa un 25 % en las necesidades y en los patrones, no entra como ejercicio personal nuevo (los repasos ya empezados siguen) y va al final en las preguntas tras la partida de evaluación. Sin medir, todo cuenta como siempre.

### Patrones que se repiten (`src/lib/domain/patterns.ts`)

Agrupan errores por algo concreto de la posición y conservan **todas** las posiciones. Cada error serio tiene como mucho una causa, en este orden: permite mate, no ve un mate, pierde una pieza en una jugada, no ve un ataque doble, no captura material gratis (≥ 2 puntos netos). Además, sin excluir lo anterior: la misma jugada mala en la misma posición (sin contar los contadores de jugadas) y la ventaja ganadora que no acabó en victoria (un caso por partida, el que más perdió).

Mínimo 3 casos en 3 partidas; 2 partidas para la misma jugada repetida. Las imprecisiones no cuentan. Se ordenan por la probabilidad de victoria perdida por partida, ponderada por recencia y alcance. «Entrenar» crea una sesión con hasta 10 de esas posiciones, primero las que no eran muy difíciles.

### Tendencias de juego (`src/lib/domain/style.ts`)

Se leen de las partidas reales de la etapa actual y de todas las partidas de evaluación (tienen tiempos exactos y las respuestas del jugador). Son tendencias observadas, no diagnósticos psicológicos; cada una exige un mínimo de evidencia y guarda las jugadas que la muestran. Las primeras 5 jugadas propias se excluyen de las comparaciones de tiempo; «error serio» = error o error grave; «igualada» = |eval| ≤ 1,2; «ventaja/desventaja clara» = ≥ 2,5 (hasta 15).

| Tendencia | Regla | Mínimo |
|---|---|---|
| Impulsivo | errores serios jugados en ≤ max(2 s, 35 % de la mediana de la partida) con > 30 % del reloj; ≥ 40 % de los errores y ≥ 1,4 × la proporción de jugadas así de rápidas | 4 errores, 60 jugadas con tiempo |
| Apuro de tiempo | ≥ 35 % de los errores serios con reloj en apuro | 3 errores |
| Error en cadena | tasa de errores serios en las 6 jugadas tras el primero ≥ 1,6 × la del resto de la partida (≤ 0,7 × → punto fuerte) | 5 partidas, 30 jugadas |
| Tras perder | gravedad media en partidas empezadas < 1 h después de una derrota ≥ 1,4 × y +1 frente a las demás | 4 y 4 partidas |
| Ceguera ante amenazas | ≥ 40 % de los errores serios con defensa omitida o en amenazas/defensa | 5 errores |
| Capturas sin comprobar | ≥ 35 % de los errores serios son capturas y ≥ 1,5 × la tasa de capturas | 5 errores |
| Relajarse ganando / precipitarse perdiendo | tasa de errores serios con ventaja (o desventaja) clara ≥ 1,5 × la de posiciones igualadas | 40 y 40 jugadas, 3 errores |
| Abandonos prematuros | abandonos con evaluación final > −3 | 2 partidas |
| Rey en el centro / dama temprana | sin enroque en 12 jugadas en ≥ 40 % de las partidas (y ≥ 2 errores así) / dama en las 4 primeras en ≥ 35 % | 6 partidas de ≥ 15 jugadas |
| Irregular | ≥ 30 % de partidas limpias y ≥ 30 % con ≥ 2 errores graves | 8 partidas |
| Lo que dijiste | la causa más repetida en las preguntas tras las partidas de evaluación | 2 respuestas |

Puntos fuertes: recuperarse de los errores, convertir ventajas (≥ 75 % de ≥ 4) y salvar posiciones malas (≥ 35 % de ≥ 4). Las tendencias de riesgo con competencias asociadas suman peso en el planificador (0,4 con confianza media, 0,6 alta; se toma el máximo con la necesidad de partidas) y añaden su motivo a «¿Por qué esta sesión?». Durante la sesión se muestra una rutina breve para la tendencia de mayor riesgo (impulsivo, amenazas o capturas), y tras un fallo un recordatorio si hay errores en cadena.

### Partida de evaluación: preguntas y resumen

Al terminar, se pregunta por los errores serios más costosos (hasta 3, en orden de partida): «¿Qué pasó?» con cinco causas (no vi lo del rival, jugué rápido, calculé mal, sin plan, quise ganar material), «No lo sé» o saltar. La respuesta se guarda en la partida y alimenta «Lo que dijiste». El resumen muestra el tiempo de cada jugada (errores serios en rojo) y solo frases respaldadas por la partida: ritmo mediano, errores rápidos (≤ 0,6 × la mediana) o lentos (≥ 1,5 ×), aceleración tras el primer error, ventaja desaprovechada (≥ +3) y la causa más repetida.

### Siguiente paso recomendado (`src/lib/domain/home.ts`)

Por orden: terminar la sesión o la partida a medias; tras una derrota de hace < 2 h, si hay errores en cadena o tras perder, una sesión corta; si nunca jugaste una partida de evaluación, jugarla; si el plan trae errores de tus partidas, entrenar; si hace > 14 días de la última partida de evaluación, otra; si no, entrenar.

### Informe escrito opcional (`src/lib/coachLlm.ts`)

Desactivado por defecto. Un modelo de lenguaje redacta el perfil como un informe de entrenador, de dos formas: **copiar y pegar** (por defecto al activarlo; Picidae copia instrucciones y datos, el usuario los pega en la IA que ya use, por ejemplo OpenCode con una suscripción Go, y pega la respuesta; la app no se conecta a nada) o **llamada directa** con una clave de API propia: **OpenCode Console** (pago por consumo, `/inference/openai/v1/chat/completions`; como no acepta llamadas del navegador, va por un reenvío del servidor local de Vite en `/opencode-api`, que solo existe con `npm run dev` y `npm run preview`, y que quita origen, referer y cookies), Anthropic, o un proveedor compatible con OpenAI que acepte llamadas desde el navegador, como OpenRouter. **OpenCode Go** (suscripción; no gasta saldo de Console) va por otro reenvío, `/opencode-go-api` → `/inference/go/openai/v1/chat/completions`, con la cabecera `x-opencode-session` que Go pide (un id por informe) y el agente de usuario `picidae-chess/0.1`; su lista de modelos (`/inference/go/v1/models`) contiene solo los del plan. Go está pensado sobre todo para agentes de programación, y Ajustes lo dice. Si Console responde 402, el mensaje sugiere Go. Tras una partida de evaluación, el resumen ofrece pedir el plan en el momento. Solo se envían estadísticas agregadas: cifras, conceptos, tendencias, nombres de apertura y causas declaradas. Nunca usuarios, rivales, enlaces, identificadores ni PGN; Ajustes muestra el JSON exacto. La clave se guarda solo en el dispositivo y se excluye de la exportación. Ajustes lista los modelos de chat de la cuenta con su precio (OpenCode Console: `/inference/openai/v1/models`, que sí acepta el navegador; se omiten los gratuitos, restringidos a clientes de OpenCode).

**Plan de la IA** (`src/lib/domain/coachPlan.ts`, `src/lib/coachRun.svelte.ts`). La IA no repite el perfil, que el jugador ya ve: configura el entrenamiento. La respuesta es un JSON con:
- `why`: 2 o 3 frases sobre qué cambia respecto al plan en vigor y por qué;
- 1 a 3 conceptos foco (solo ids de `availableConcepts`, cada uno con su motivo);
- `skip`: hasta 8 conceptos que ya domina y dejan de ocupar tiempo;
- `mix`: cuánto de cada sesión va a sus propios errores (`less`/`normal`/`more`) y a conceptos nuevos (`none`/`less`/`normal`/`more`);
- una rutina para antes de cada jugada y otra para después de un error;
- la duración de sesión (5, 15, 30 o 60);
- 7 pasos con acciones de la app (entrenamiento, partida de evaluación, repasar partidas, descanso).

Los datos que recibe incluyen, además del perfil, el estado de cada concepto entrenado (`conceptProgress`: etapa, intentos, precisión) y, si hay plan en vigor, `currentPlan`: foco, conceptos saltados, mezcla, pasos hechos y lo ocurrido desde que se aplicó (sesiones, partidas, cambios de etapa). Así cada plan parte del anterior. Todo se valida: conceptos o acciones desconocidas se descartan, un concepto no puede estar a la vez en foco y en `skip`, los textos se acotan y un plan sin foco o sin rutina se ignora. Respuestas del formato anterior (`{report, plan}`) se siguen leyendo.

**Aplicación.** Con «Mantener el plan al día automáticamente» (activado por defecto al configurar un proveedor directo), un plan válido entra en vigor al llegar; si está desactivado, queda como propuesta con «Aplicar al entrenamiento». En vigor:
- los conceptos foco toman peso 0,9 / 0,75 / 0,6 (el máximo con la necesidad calculada);
- los saltados salen del foco, de la práctica intercalada, de los avances de conceptos nuevos y de los repasos vencidos (no de los controles de retención ni de los errores propios);
- la mezcla multiplica los errores propios por sesión (×0,5 / ×1 / ×1,6; entre 1 y 9) y los conceptos nuevos (`none` impide introducir un concepto nuevo como foco salvo que no quede otra cosa, y quita los avances);
- la rutina sustituye a la de las tendencias y la duración por defecto pasa a la del plan.

«Quitar el plan de IA» restaura la duración anterior y desactiva las actualizaciones automáticas.

**Capa determinista entre dos planes.** Sin llamar a la IA, el plan se mantiene al día:
- un concepto foco ya consolidado o corregido en partidas (y sin necesidad ≥ 0,2) deja de pesar y se muestra como «ya superado»;
- uno aprendido pesa la mitad;
- un concepto saltado vuelve al entrenamiento si sus partidas muestran necesidad ≥ 0,2, y se marca como «vuelve».

**Semana por pasos, no por calendario.** Los 7 pasos se recorren en orden cada vez que el jugador vuelve, entrene a diario o cuando pueda. Terminar una sesión completa el siguiente paso de entrenamiento, una partida de evaluación analizada el de evaluación, y abrir un error de una partida o una sesión de repaso el de repaso. La actividad completa el primer paso pendiente de ese tipo entre los dos siguientes, y los descansos anteriores a él cuentan como tomados. Un descanso también cuenta como tomado si pasa un día entero sin entrenar tras el último paso. El inicio recomienda el paso actual hasta que algo del plan se hace ese día. Si el paso es un entrenamiento con minutos, el inicio preselecciona esa duración.

**Actualización automática** (`refreshReason`, decidida con datos locales al cambiar de pantalla, al guardar una partida o al terminar una sesión, nunca durante una sincronización):
- primer plan, cuando ya hay partidas analizadas o 2 sesiones;
- una partida de evaluación nueva, o todos los pasos hechos: en cuanto pasan 10 minutos desde el intento anterior;
- un plan de más de 10 días, ≥ 5 partidas nuevas analizadas, ≥ 4 sesiones o ≥ 3 cambios de etapa: como mucho una vez cada 20 h.

Tras un fallo (clave, saldo, red) espera 20 h; siempre se puede pedir a mano con «Actualizar ahora». La respuesta llega por *streaming* y la barra de progreso sigue los caracteres recibidos (unos 2.200 en una respuesta típica). OpenCode devuelve el coste en el último evento.

El diagnóstico (necesidades, tendencias, etapas) sigue siendo determinista: la IA solo elige entre opciones ya calculadas.

## 7. Prioridad y elección de foco

Para cada competencia entrenable:

- debilidad = 1 − nivel de etapa (unseen 0, asumida 0.6, practicing 0.35, learned 0.75, consolidated 1);
- impacto = 1 + 0.12 × centralidad;
- dueCount = ejercicios de la competencia con tarjeta vencida;
- necesidad = peso normalizado de tus partidas (0..1, §6);
- puntuación = debilidad × impacto + 0.08 × min(dueCount, 5) + **1.2 × necesidad**, redondeada a 4 decimales. Orden determinista: puntuación descendente y luego id.

Una competencia es elegible si todos sus prerrequisitos están en marcha o asumidos y existe al menos un ejercicio semilla.

Elección de foco (chooseFocus):

1. Compiten en la misma puntuación las competencias en práctica que «necesitan trabajo» y las que tienen necesidad en partidas ≥ 0,35 (salvo consolidadas). Gana la de mayor puntuación; el motivo mostrado es «tus partidas» o «en práctica».
2. Si no, la primera competencia sin empezar y no asumida en orden topológico (currículo).
3. Si no, la de mayor puntuación (mantenimiento).

El plan expone la prioridad, la necesidad y el motivo en «¿Por qué esta sesión?».

## 8. Construcción de sesión y presupuesto de tiempo

Entrada: minutos (3..120), estado, banco semilla + personales y necesidades de partidas. Salida determinista: bloques con ítems y segundos estimados.

Duración esperada por ejercicio (expectedDurationSec): choice 22 s; play/conversion 180 s; rules/vision 26 s; strategy 80 s; defense 70 s; calculation 110 s; pattern 32 + 7×banda s; resto 60 s.

**Rating objetivo.** Para cada competencia: 1400 + 400 × habilidad + 100. Sin intentos, la habilidad inicial sale del diagnóstico o de la ubicación por nivel ((nivel − 1400) / 400).

Candidatos (se eligen por peso descendente mientras quepan en minutos×60 s; nunca se supera el total):

| Bloque | Candidatos | Peso |
| --- | --- | --- |
| personal | hasta clamp(min/6, 2, 6) errores propios sin tarjeta o vencidos, primero los de la competencia con más necesidad y luego por pérdida | 100 − 4i |
| retention / review | tarjetas vencidas, escaladas con clamp(min/10, 1, 4) | 86 / 82 decreciente |
| learn (foco nuevo) | ~40 % de la sesión con la modalidad primaria (2–10 ítems): los más fáciles sin estimación de nivel; con estimación, alrededor del objetivo − 250 | 96 − 2i |
| woodpecker | hasta 5 posiciones del conjunto activo (§4) | alto |
| practice / strategy / play | del foco: primero fallos y no vistos por cercanía al objetivo | 89–94 |
| application | 1 posición nueva del foco en una banda aún no superada | 58–70 |
| mixed | práctica intercalada: hasta 5 competencias secundarias (en marcha, asumidas o con necesidad), hasta 6 ítems cada una, alternando competencias; sin necesidad, no se proponen ítems más de 450 puntos por debajo del objetivo | 68 − 6·ronda |
| learn (siguientes conceptos) | si el foco es nuevo: 2–3 conceptos siguientes del currículo, clamp(min/3, 3, 8) ítems cada uno | 50 decreciente |

Se presentan primero los errores personales y la línea de apertura elegida. Siguen review, retention, learn, woodpecker, practice, strategy, play, application, mixed y los conceptos siguientes. La práctica intercalada se apoya en la evidencia sobre interleaving: obliga a reconocer qué idea aplica en lugar de repetir la misma.

Ejemplos (contenido actual, sesión de 15 min): un principiante sin datos recibe ~8 min de reglas (movimiento, jaque y visión del tablero) porque el currículo aún no desbloquea más; el plan es más corto que lo pedido en lugar de rellenar con contenido inadecuado. Un jugador de ~1100 recibe ~15 min: amenazas, práctica intercalada de varias competencias y un primer contacto con patrones de mate. Un jugador con necesidad detectada en el ataque doble recibe ese foco, sus propios errores primero y práctica intercalada del resto.

## 9. Resumen de sesión

Al finalizar se construye un SessionRecord (inicio, fin, bloques, intentos) y un resumen determinista:

- **Trabajado:** por competencia, intentos, resueltos (outcome > 0, es decir, también con pista o tras un fallo), sin resolver (outcome 0) y resueltos con pista (los que se resolvieron tras pedir ayuda; lo no resuelto se cuenta aparte). La frase de cierre separa tres grupos: sin ayuda (outcome 1 sin pista), con ayuda y sin resolver.
- **Señales de mejora:** controles de retención superados (intervalo ≥ 7 días) o, si no, posiciones nuevas resueltas sin ayuda.
- **Necesita refuerzo:** competencias con fallos o pistas.
- **Próximo objetivo:** chooseFocus sobre el estado actualizado.

La interfaz muestra además la nota: «una sesión aislada no demuestra mejora».

## 10. Análisis de partidas y clasificación de errores

### Evaluación

- Se reutilizan las evaluaciones de Lichess o del PGN cuando existen (§6); el resto de posiciones se evalúan con Stockfish local (12 por defecto al reanalizar a mano, 10 en segundo plano) y se convierten a punto de vista de las blancas. Las posiciones terminales (mate, ahogado, tablas) tienen evaluación fija: mate ±10000, tablas 0.
- Se considera error solo si la jugada jugada difiere de la mejor (o la PV empieza con otra). No se ejecuta MultiPV en producción: una jugada alternativa casi equivalente puede no aparecer como mejor, pero la tolerancia por probabilidad evita falsos positivos.

### Clasificación por pérdida de probabilidad de victoria

Fórmula logística (Lichess): wp(cp) = 1 / (1 + exp(−0.00368208 × cp)). Se calcula desde el punto de vista del jugador que mueve antes y después.

- wpLoss = max(0, wp_antes − wp_después); cpLoss = max(0, cp_antes − cp_después) (informativo).
- Si wpLoss < 0.05 → sin error.
- Si la posición ya estaba perdida (wp_antes ≤ 0.2) → sin error (evita ruido en posiciones decididas).
- Si antes y después están en la misma banda de resultado distinta de tablas (win ≥ 0.8, loss ≤ 0.2) → sin error: la jugada no cambió el resultado esperado.
- Severidad: inaccuracy ≥ 0.05; mistake ≥ 0.10; blunder ≥ 0.20. Si la banda no cambia y la severidad sería blunder, se rebaja a mistake.
- missedWin = cp_antes ≥ +250 y wpLoss ≥ 0.12 y cp_después < +150.
- missedDefense = cp_antes ≤ −100 y wpLoss ≥ 0.12.

Las bandas y umbrales son una heurística de filtrado, no una teoría del error humano. En partidas muy tácticas o con profundidad baja la evaluación del motor puede variar; por eso el concepto se muestra como probable.

### Mapeo heurístico a competencias (inferencia)

Determinista y explícito; nunca se presenta como certeza:

1. Si la mejor jugada es mate o jaque mate con rey en la última fila → tactics.backrank; otro mate → tactics.mate-patterns.
2. Si la mejor jugada crea un ataque doble (la pieza que mueve ataca ≥ 2 objetivos de valor ≥ 3 o da jaque) → tactics.fork.
3. Si crea una clavada (raya con exactamente una pieza rival entre la pieza que mueve y su rey) → tactics.pin.
4. Si la jugada jugada permite al rival dar mate en 1 → vision.threats (no vio la amenaza directa; tema allowedMate).
5. Si la jugada jugada deja piezas propias atacadas y sin defensa suficiente → vision.threats (fuera de finales).
6. En final (material total ≤ 26, con valores p=1, n=b=3, r=5, q=9): ventaja del que mueve ≥ +100 → endgame.technique; ≤ −100 → endgame.defense; si no → endgame.basics.
7. Si el que mueve estaba peor (≤ −80 cp) → defense.defend.
8. Si es apertura (ply < 20), evaluación casi igualada (|cp| < 150) y no hay temas forzantes → opening.principles con confianza baja.
9. Resto → calculation.candidates con confianza baja (no se inventa un concepto único).

Confianza: high si se detectó algún tema concreto en los pasos 1–7; low en los casos 8–9. La interfaz añade «clasificación automática dudosa; revisa la variante» cuando es low.

### Explicación determinista

Cada error guarda:

- jugada, número, lado, fase, severidad, missedWin, missedDefense;
- reloj restante, tiempo empleado y si fue en apuro de tiempo (cuando el PGN trae `[%clk]`);
- evaluación antes/después desde el punto de vista del jugador;
- mejor jugada en SAN, PV;
- explicación bilingüe construida con plantilla: gravedad + porcentaje de probabilidad perdida; aviso de ocasión ganadora o defensa omitida; consecuencia directa si la jugada permite mate inmediato o captura material clara (búsqueda determinista de mate en 1 y de captura ventajosa); mejor jugada; concepto probable; aviso de baja confianza; variante de referencia en SAN.

Ninguna explicación de jugada usa un LLM. Si no hay consecuencia simple detectable, no se inventa: se muestra la variante.

### Conversión a ejercicio personal

- Un ejercicio por error del lado analizado (si se indicó lado) con id personal-{gameId}-{ply}.
- FEN = posición antes del error; lado = color del jugador; solución = mejor jugada + hasta 2 plies de la PV si son legales; sin alternativas (solución táctica concreta).
- Rating proxy = la dificultad medida en «Alcance de un error», entre 900 y 2100; hasta que se mide, clamp(1000 + cpLoss/4, 900, 2100); modalidad conversion en final, defense si missedDefense, calculation si inaccuracy, pattern en el resto. Es una etiqueta de dificultad aproximada, no un Elo.
- Se deduplican por id y se eliminan al borrar o reanalizar la partida (junto con sus tarjetas y estadísticas).

## 11. Feedback en sesión

- **Acierto a la primera sin pista:** outcome 1. **Con pista o tras un fallo:** outcome 0,5. **Solución revelada o no resuelto:** outcome 0.
- **Pistas graduadas:** 1) idea/concepto del motivo; 2) pieza que hay que mover; 3) la solución (revela la jugada). En ejercicios de una jugada, el último paso de pistas se ofrece como botón «Ver la solución» con el aviso de que no cuenta como resuelto; no aparece como una pista más. En opciones múltiples la pista descarta una opción incorrecta, nunca da la respuesta; en juego guiado muestra la explicación conceptual.
- **Primer fallo:** una frase con la consecuencia concreta («Con a6, tu rival da mate con Qxf7#»), con tu jugada en flecha roja y la respuesta del rival en flecha azul. No se revela la jugada de referencia; se permite reintentar o pedir pista. Si no se detecta una consecuencia concreta, la frase dice que se escapa una jugada claramente mejor y qué buscar, sin dar la pista. La instrucción avisa de que, si se falla otra vez, se muestra la solución (segundo fallo = solución revelada). Con la solución revelada el tablero sigue activo para jugar la jugada que cierra el ejercicio.
- **Segundo fallo:** se añade «La mejor jugada era …» con flecha verde y hay que jugarla (o pasar) para cerrar; queda como fallida.
- **Elección múltiple:** primer fallo permite reintentar; segundo revela la respuesta correcta y explica.
- **Juego guiado contra Stockfish:** el objetivo (ganar o tablas) se comprueba por reglas; se limita el número de jugadas del jugador; el motor usa Skill Level derivado del Elo objetivo (0..20) y pocos milisegundos. Si el motor no está disponible (navegador sin Worker), el ejercicio se omite sin penalizar.

### Presentación del ejercicio y del feedback

El objetivo de la pantalla de sesión es que en todo momento se sepa qué hay que hacer y qué acaba de pasar. Reglas aplicadas (src/lib/views/SessionView.svelte, src/lib/domain/feedback.ts, src/lib/content/keyIdeas.ts):

- **Contexto antes de pensar:** se marca la última jugada del rival (casilla amarilla, la convención habitual en ajedrez), se indica con qué color juegas y la familia del concepto. En posiciones de tus partidas se dice contra quién, en qué jugada y con qué gravedad te equivocaste, y qué hizo tu rival a continuación («Con ♘f6, tu rival da jaque mate con ♕xf7#»).
- **Cada jugada nombrada es una ficha con el icono de la pieza** con la jugada escrita en palabras («captura f7, mate», «enroque corto») y no en notación algebraica, porque «R» significa rey o torre según el idioma y muchos usuarios no leen «x» ni «#». Al pasar el ratón o enfocarla con el teclado, el tablero muestra esa jugada con su flecha y un marco azul, y debajo se lee en palabras («Dama de h5 a f7, captura peón, jaque mate»). Al tocarla se queda fija hasta «Volver a la posición». Así quien no lee notación entiende cada jugada mencionada sin buscarla (contigüidad de Mayer: lo que se describe aparece junto a su descripción).
- **Una instrucción siempre visible** junto a los botones («Haz tu jugada en el tablero», «Prueba otra jugada o pide una pista», «Juega ♙g6 para seguir»).
- **Texto y tablero dicen lo mismo:** cada frase del feedback que nombra una jugada tiene su flecha, y una leyenda bajo el tablero explica solo las marcas presentes. La segunda pista resalta en ámbar la casilla de la pieza que hay que mover.
- **Feedback corto y la solución paso a paso:** una o dos frases sobre qué pasó. En puzzles de Lichess y ejercicios de tus partidas, en lugar del texto generado a partir del motor se muestra «La solución paso a paso»: la línea completa con flechas ◀ ▶ para recorrerla en el tablero. Las explicaciones escritas a mano sí se muestran siempre, porque son la lección. Esto sigue las recomendaciones de feedback formativo de Shute (2008): específico, centrado en la tarea y sin sobrecarga.
- **«Para recordar»:** al cerrar un ejercicio, dentro de la misma tarjeta de feedback, se muestra una regla breve del concepto (o del error concreto de tu partida, como «mira cada jaque que tendría tu rival»). En preguntas de reglas no se muestra, porque su explicación ya es la regla. Es la misma frase cada vez que vuelve ese concepto, en posiciones distintas, para que la regla se recupere de forma espaciada en lugar de leer un párrafo nuevo cada vez. El resumen final repite las reglas de los conceptos que más fallaste.
- **Ejemplos reales antes que cifras:** Entrenar muestra lo que más te cuesta con una posición concreta de tus partidas (tablero, tu jugada en rojo y qué hizo tu rival) y un botón que abre esa partida en ese error. Cada partida de la lista indica su error clave. Progreso resume en frases solo los datos que existen (sin cifras grandes a cero ni gráficos con cinco puntos: la tendencia aparece a partir de 10 partidas), separa «En qué estás trabajando» y «Ya dominas», y deja el mapa completo de los 26 conceptos plegado.
- **Nombres para personas, no para la metodología:** los bloques de la sesión se llaman «Tu punto débil», «Mismo tema, posición nueva» o «Repaso mezclado», y su motivo se explica en una frase («en una partida nadie te avisa de qué toca»). La profundidad del motor queda en «Avanzado».
- **Resumen de sesión en una columna:** una frase con lo resuelto y el tiempo (sin cifra gigante), lo trabajado por concepto, lo que hay que reforzar con su regla «Para recordar», lo que ya sale solo y el próximo objetivo. Las secciones sin contenido no se muestran, y la línea «La solución paso a paso» solo aparece cuando hay dos o más jugadas.
- **Datos ilegibles sin sorpresas:** si lo guardado viene de una versión más reciente, un aviso lo dice con claridad, indica la salida (Ajustes) y la app no escribe nada nuevo para no pisarlo; una prueba E2E lo comprueba.
- **Sin adornos que no informan:** nada de franjas laterales de color, etiquetas tipo píldora para la gravedad, el resultado o el estado, cifras enormes con etiqueta pequeña, pasos numerados en círculos, avisos repetidos en cada pantalla ni subtítulos de relleno; la gravedad y el estado se dicen en texto. Se revisó contra el catálogo público de patrones de antiwebslop.com/patrones-de-slop.- **Color con significado fijo:** verde = correcto / mejor jugada / acción principal; rojo = tu error; azul = respuesta o amenaza del rival; ámbar = pista. Cada familia de conceptos (táctica, visión, cálculo…) tiene un color estable en el plan, la sesión, el progreso y el diagnóstico. El color nunca es la única señal: siempre va con texto.
- **Tema oscuro por defecto** (claro o según el sistema en Ajustes). No hay evidencia de que el modo oscuro mejore el aprendizaje; con mucha luz ambiente el texto oscuro sobre claro se lee algo mejor (ventaja de polaridad positiva). Se eligió por preferencia y para sesiones con poca luz, con contraste de texto AA o superior en ambos temas.

Límite honesto: estos principios reducen carga innecesaria y hacen visible la causa de cada error, pero ninguna elección de colores o tipografía «fija» el conocimiento por sí sola. Lo que más pesa sigue siendo recuperar activamente, espaciar, corregir errores propios y jugar.

### Decisiones, aperturas y corrección dentro de la sesión

- Una partida con bando conocido y al menos una jugada propia omite las introducciones de movimiento y jaque. Es una decisión de navegación, sin otorgar dominio ni estimar Elo. La evaluación rápida omite movimiento con conocimiento básico y ambas áreas con conocimiento sólido. Conserva los identificadores fallados para repetirlos aunque se omita la introducción.
- La opción desde cero usa un presupuesto de cinco minutos. Empieza con una captura por pieza y termina con una captura en otra posición. Tras un fallo o pista, el último ejemplo guiado que costó determina la pieza del control. Si todo sale bien, se comprueba la torre. Las seis demostraciones y las variantes guiadas de apertura no suman posiciones nuevas independientes para ascender de etapa.
- El orden de los errores personales considera primero el número de partidas distintas con error en esa posición, después la necesidad del perfil y finalmente la pérdida de evaluación. La comparación conserva las primeras cuatro partes del FEN, sin los contadores. Se presenta una vez por posición en el plan inicial. Se intenta añadir una aplicación inédita de la misma competencia cuando hay material y tiempo. Una coincidencia de competencia no asegura equivalencia táctica.
- Cada partida analizada vota por la variante con el prefijo de jugadas más largo del mismo color. Pesa dos si hubo un error o un error grave en apertura, uno en otro caso. Se prioriza la variante vencida más antigua y luego una nueva del repertorio. Si ya se conocen los movimientos y no hay coincidencia, se propone una línea base. Son nueve continuaciones concretas de tres decisiones cada una. No se reconocen transposiciones ni se presupone que otra continuación sea mala. En el primer contacto se explica el objetivo de cada paso. En los repasos se retiran esas instrucciones y quedan las pistas voluntarias. Cuando queda un ejemplo estratégico disponible, se prioriza otra posición de apertura con varias respuestas aceptables. Para quien ya mueve las piezas, un bloque introductorio del foco propone como máximo tres ejercicios y los adelantos de otros conceptos, dos por tema.
- Si se falla o se necesita ayuda en una posición propia, una variante de repertorio o una pregunta fallada del diagnóstico, se agrega una vuelta al final sin mostrar el error original. Hay una sola repetición adicional por ejercicio, con tope de dos por sesión. Puede extender el tiempo estimado. Se registra como práctica, se conserva la nota FSRS de la primera vuelta y no se cuenta como control diferido. El calendario normal se ocupa de los repasos posteriores.
- Cada intento de ejercicio puede incluir tiempo activo hasta la primera jugada o respuesta enviada, número de la primera decisión incorrecta en la línea y una reflexión voluntaria. No se registra una respuesta imaginaria al revelar la solución. Se detiene el reloj de ejercicio con la pestaña oculta, el diálogo de salida, las respuestas del rival y la solución revelada. Leer o quedarse inactivo con la pestaña visible puede aumentar el tiempo. La duración de sesión sigue siendo el intervalo entre inicio y cierre.
- Progreso usa la observación más reciente de hasta seis ejercicios distintos por competencia, incluyendo la sesión activa. Excluye juego guiado, intentos antiguos sin medición y soluciones sin respuesta. Muestra mediana y denominador. Una misma reflexión en dos ejercicios activa un consejo. Dos errores después de la primera jugada activan la recomendación de anticipar la réplica. No se deducen estados mentales de la velocidad. Los umbrales son heurísticos.
- La partida de evaluación se juega contra Stockfish con el nivel estimado por partidas o una referencia de 1100 si falta. Se guardan PGN y segundos activos por turno en el dispositivo. Se puede cerrar una muestra parcial o jugar hasta el final. El análisis usa la profundidad configurada, con el motor a plena fuerza. Las partidas de evaluación alimentan ejercicios y repertorio, pero se excluyen del perfil de rendimiento externo y de la evidencia de transferencia. La revisión permite recorrer cada decisión propia. Para partidas importadas el tiempo es una estimación por diferencias de reloj, cuando hay datos. Las evaluaciones de servidor y los análisis antiguos pueden carecer de variante sugerida. Volver a analizar usa el motor local.
- Los campos nuevos son opcionales en el estado v3. El archivo completo de exportación incluye partidas, borrador, tiempos y reflexiones. Si se comparte fuera del dispositivo, incluye esos datos personales.

## 12. Métricas de progreso y límites estadísticos

Se registran y muestran: errores graves por partida (blunders + missedWin), tasas de conversión vía juego guiado, retención real (controles ≥ 7 días superados/total), posiciones nuevas sin ayuda, rendimiento por competencia, reincidencia (fallos por ítem) y evidencia en partidas. La tasa de retención divide controles superados entre controles con intervalo ≥ 7 días; no es comparable entre usuarios con distintos tiempos entre sesiones.

**Limitaciones estadísticas:**

- No hay grupo control ni aleatorización en la app: las tendencias son descriptivas y pueden deberse a práctica, selección, maduración o familiaridad con la interfaz.
- El número de intentos por competencia suele ser pequeño; las estimaciones tienen incertidumbre amplia (se muestra σ) y cambian rápido.
- El análisis de partidas usa Stockfish a profundidad limitada y un mapeo heurístico; los errores no son una medida perfecta de comprensión.
- La evidencia «positiva en partidas» depende de que el jugador importe partidas y de que la competencia esté previamente aprendida/consolidada; es sesgada por muestreo voluntario.
- Para evaluar experimentalmente el efecto del entrenamiento habría que pre-registrar resultados (p. ej. errores graves por partida en partidas no entrenadas), usar diseños cruzados o listas de espera aleatorizadas, tamaños muestrales adecuados y análisis por intención de tratar. La app registra datos suficientes para ese análisis, pero no afirma causalidad.

## 13. Validación del contenido

- Todos los ejercicios semilla pasan validateExercise (FEN válido, lado coherente, solución legal paso a paso, alternativas legales, opciones bilingües, configuración de juego válida). Test automático en content.test.ts.
- Los puzzles de Lichess se transforman correctamente: FEN tras la jugada de preparación rival y solución Moves[1..]. Se verificó con Stockfish nativo (scripts/verify-exercises.ts): 1.574 de 1.577 posiciones de jugada aceptadas; las 3 discrepantes (jMy9t, pxvQ6, XbCNm) se excluyen en scripts/build-content.mjs. Criterio con profundidad adaptada (10–16 según rating; estrategia a profundidad 14 con MultiPV 6 y tolerancia de 50 cp). Los puzzles con solución única deben coincidir con el motor o quedar a ≤ 25 cp; las estrategias aceptan solo jugadas dentro de 50 cp de la mejor y con el mejor movimiento dentro del conjunto o equivalente.
- Los hechos de los ejercicios propios de reglas y visión se comprueban con chess.js en tests (mate, ahogado, conteos de movimientos legales, captura al paso, enroque, capturas).
- Duplicados: los scripts evitan ids y FEN repetidos en la selección semilla.
- Ejercicios básicos generados (src/lib/content/drills.ts): se derivan de posiciones de puzzles CC0 de forma determinista y sus respuestas se calculan con chess.js (jugadas legales de una pieza; jaque/mate/ahogado; única pieza atacada e insuficientemente defendida, confirmando con legalidad que el rival puede capturarla). content.test.ts recalcula las respuestas.
