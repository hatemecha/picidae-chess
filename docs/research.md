# Investigación previa (Fase 0)

Este documento resume la investigación que fundamenta las decisiones pedagógicas de Picidae. Distingue explícitamente entre **evidencia experimental razonablemente sólida** (en contextos escolares o de laboratorio, no necesariamente en ajedrez), **hipótesis plausibles o práctica de entrenadores** y **afirmaciones comerciales no verificadas**. No se han inventado estudios; las referencias son obras y artículos reconocibles, aunque la síntesis y su aplicación al ajedrez son responsabilidad del proyecto.

## 1. Adquisición de habilidad ajedrecística y chunking

- **de Groot (1946)** y **Chase y Simon (1973)** mostraron que los maestros recuerdan mejor posiciones reales de partida tras pocos segundos, pero no posiciones aleatorias. La ventaja no es memoria fotográfica general: depende de patrones significativos (chunks) almacenados en memoria a largo plazo.
- **Gobet y Simon (1996)** propusieron la teoría de plantillas (templates): los expertos no solo reconocen piezas sueltas, sino estructuras y planes.
- **Charness, Tuffiash, Krampe, Reingold y Vasyukova (2005)** encontraron que la práctica deliberada se asocia con el nivel en ajedrez, pero que explica solo una parte de la varianza y que la relación depende de cómo se mide la práctica.
- **Campitelli y Gobet (2011)** concluyeron que la práctica deliberada es necesaria pero no suficiente: otras variables (edad de inicio, memoria de trabajo, personalidad, calidad del entrenamiento) también importan. **Burgoyne et al. (2016)** encontraron asociaciones modestas entre habilidad cognitiva y nivel ajedrecístico.

**Aplicación en Picidae.** El currículo se organiza por competencias y patrones, no por memorización de partidas. Los ejercicios incluyen posiciones nuevas del mismo patrón para distinguir reconocimiento de memoria visual. Woodpecker se aplica como repetición de conjuntos de patrones, no como promesa de cálculo perfecto. Las métricas evitan prometer Elo y separan actividad de evidencia de aprendizaje.

## 2. The Woodpecker Method

Popularizado por los maestros **Axel Smith y Hans Tikkanen** en *The Woodpecker Method* (Quality Chess, 2018). Propone resolver un conjunto de tácticas en ciclos repetidos, primero buscando precisión y después velocidad, reduciendo progresivamente el tiempo y repitiendo los fallos.

- **Clasificación:** método de entrenadores con lógica coherente con recuperación y repetición espaciada. No parece contar con ensayos controlados aleatorizados publicados y revisados por pares que demuestren superioridad frente a práctica distribuida equivalente.
- **Riesgo:** memorizar la solución de una posición concreta sin transferencia a posiciones nuevas.
- **En Picidae:** bloques Woodpecker sobre conjuntos de puzzles del mismo motivo; se registran ciclos completados y un objetivo de tiempo que decrece un 15 % por ciclo (mínimo 15 s). El objetivo no es obligatorio en modo sin presión. La evaluación de dominio exige posiciones nuevas, por lo que repetir el mismo conjunto no basta para declarar «aprendida» una competencia.

## 3. FlawChess y análisis de errores personales

**FlawChess** (flawchess.com, github.com/flawchess/flawchess, AGPL-3.0) es una plataforma open source que importa partidas de Chess.com/Lichess, analiza con Stockfish, etiqueta errores por motivos tácticos (más de 20) y genera puzzles personales a partir de los errores propios. Su entrenamiento de puzzles espacia aciertos/fallos con intervalos fijos (por ejemplo, 4 y 10 días), y añade ejercicios de «Blunder Check» y «Threat Check». También propone un motor «práctico» que combina Stockfish con Maia para modelar respuestas humanas.

**Qué se adopta como idea (sin reutilizar código):**

- Convertir errores propios en posiciones de entrenamiento personalizadas, con evidencia de reincidencia.
- Etiquetar errores por motivos y por competencias, no solo por evaluación.
- Separar errores graves de ruido y practicar la detección de amenazas antes de mover.
- No tratar toda pérdida de evaluación como error conceptual: contexto, fase y nivel importan.

**Qué se descarta o difiere:** Picidae usa FSRS en lugar de intervalos fijos; sugiere una fase de «comprobar recurso defensivo» dentro de ejercicios de defensa en vez de un modo aparte; no incorpora Maia (evita dependencias pesadas y mantiene el requisito de funcionar offline con Stockfish lite). No se ha copiado código AGPL.

## 4. Repetición espaciada y FSRS

- **Cepeda, Pashler, Vul, Wixted y Rohrer (2006)** revisaron cientos de experimentos y encontraron que distribuir la práctica en el tiempo mejora la retención frente a la práctica masiva, con efectos que dependen del intervalo y del tipo de tarea.
- **FSRS (Free Spaced Repetition Scheduler)** es un algoritmo open source de programación de repasos basado en un modelo de memoria (estabilidad, dificultad y curva de olvido) entrenado con datos de repasos. La implementación usada es **ts-fsrs 6.x (MIT)**, que por defecto emplea el modelo FSRS-7 y expone revisión, previsualización y curva de olvido. Parte de su evaluación procede de benchmarks de la comunidad; la evidencia peer-reviewed independiente en aprendizaje de ajedrez es escasa.
- **En Picidae:** cada posición es una «tarjeta» FSRS. La nota se deriva del intento: fallo → Again; resuelto con pista o reintento → Hard; resuelto a la primera → Good; resuelto a la primera y rápido con reloj visible → Easy. El programador tiene retención objetivo 0,9, sin fuzz (determinismo) e intervalo máximo 365 días. Limitación: FSRS está pensado para recuerdo de tarjetas; aplicarlo a habilidad procedimental (encontrar jugadas) es una extrapolación razonable, no validada específicamente. Por eso la etapa «aprendida» exige además evidencia de retención ≥7 días y posiciones distintas.

## 5. Recuperación activa, práctica deliberada y carga cognitiva

- **Roediger y Karpicke (2006):** recordar activamente produce mejor retención a largo plazo que releer. Aplicado a ajedrez: Pedir la jugada antes de mostrar solución; no mostrar la solución tras el primer fallo.
- **Ericsson, Krampe y Tesch-Römer (1993):** la práctica deliberada requiere objetivos específicos, feedback, repetición y dificultad adecuada. **Kirschner, Sweller y Clark (2006):** la instrucción mínima guiada es menos eficaz para principiantes.
- **Sweller (1988):** la carga cognitiva extrínseca perjudica el aprendizaje. En Picidae: una tarea principal por pantalla, instrucciones breves, sin reloj por defecto, pistas graduadas, tablero protagonista, explicación en el momento, feedback inmediato y sesiones cortas.
- **Feedback:** en Picidae los errores reciben explicación determinista (consecuencia concreta, idea a revisar, jugada de referencia, variante) y el primer fallo no revela la solución: ofrece reintento o pistas graduadas (concepto → pieza → jugada). Si la explicación no puede determinarse con confianza, se muestra la variante sin inventar interpretación.

## 6. Mastery Learning de Bloom

**Bloom (1968)** propuso que casi todos los estudiantes pueden alcanzar dominio si se adapta el tiempo y se da feedback correctivo; **Kulik, Kulik y Bangert-Drowns (1990)** encontraron efectos positivos de programas de mastery learning en meta-análisis, con heterogeneidad metodológica.

**En Picidae:** el grafo de prerrequisitos y las etapas de dominio son una versión explícita y auditable. No se usa un porcentaje arbitrario de aciertos como única condición. Las reglas exactas están en docs/methodology.md. Se permite regresar de etapa ante deterioro (dos fallos recientes o control de retención fallido), coherente con la idea de dominio como estado demostrado, no permanente.

## 7. Interleaving y transferencia

- **Rohrer y Taylor (2007)** y **Birnbaum, Kornell, Bjork y Bjork (2013)** muestran ventajas de mezclar tipos de problemas frente a bloquearlos, ligadas a discriminación y recuperación. En Picidae: sesiones que mezclan repaso, errores personales, práctica del foco y aplicación; dentro de un foco se alternan posiciones de bandas y motivos del mismo grafo.
- **Barnett y Ceci (2002)** sistematizan que la transferencia lejana es difícil y debe medirse. En Picidae: las posiciones «nuevas» son ejercicios no vistos, pero siguen siendo tareas de la app; por eso existe evidencia de partidas importadas (positiva/negativa por competencia) y métricas de errores en partidas. Una sesión aislada nunca se presenta como mejora causal.

## 8. Motivación, hábitos, TDAH y accesibilidad cognitiva

- **Deci y Ryan (2000)** (teoría de autodeterminación): la motivación autónoma se sostiene con competencia percibida, autonomía y vínculo, no con recompensas externas controladoras.
- **Lally et al. (2010):** la formación de hábitos es variable y puede tardar semanas o meses; la constancia depende de contexto y repetición, no de castigos.
- **Barkley (1997)** propone un modelo de inhibición conductual y funciones ejecutivas en TDAH; la literatura de intervención (p. ej., **Evans, Owens, Wymbs y Ray, 2018**) enfatiza estructura, instrucciones breves, feedback inmediato y refuerzo consistente más que presión o castigo.
- **Decisiones de diseño:** sin rachas punitivas, monedas, rankings ni notificaciones manipulativas; una única acción «Entrenar»; duración elegible; interrupción sin penalización; recuperación de sesión; objetivo único por pantalla; pistas opcionales; modo sin presión temporal; movimiento reducido; sonido desactivado por defecto; control total de datos; explicaciones breves en lugar de muros de texto. Son adaptaciones razonables de principios de accesibilidad cognitiva, no un tratamiento clínico ni una garantía de adherencia.

## 9. Proyectos open source y activos reutilizables

| Proyecto / activo | Licencia | Decisión |
| --- | --- | --- |
| Stockfish / stockfish.js (WASM) | GPL-3.0 | Se usa sin modificar en Web Worker, incluido en el build, con licencia y avisos |
| chess.js | BSD-2-Clause | Se usa para reglas, FEN, SAN/UCI, jaque/mate/ahogado, ataques |
| ts-fsrs | MIT | Se usa para FSRS |
| Svelte, Vite, Vitest, Playwright | MIT / Apache-2.0 | Stack y pruebas |
| Lichess puzzle database | CC0-1.0 | Fuente de 1.558 puzzles semilla verificados |
| APIs Lichess / Chess.com | términos públicos | Importación opcional de partidas desde el navegador |
| FlawChess | AGPL-3.0 | Solo inspiración de producto; sin reutilización de código |
| Lichess (lila) | AGPL-3.0 | No se reutiliza código; solo se redistribuyen las piezas cburnett, que son GPLv2+ de su autor (no AGPL) |
| Lichess API | Pública, sin clave | Descarga de partidas del usuario con evaluaciones y relojes, desde el navegador |
| Libros/cursos de ajedrez | copyright | No se descargan ni distribuyen |

## 10. Afirmaciones que evitamos

- «Woodpecker duplica tu Elo en X días»: no hay evidencia controlada que lo respalde.
- «FSRS garantiza retención del 90 %»: es un objetivo del algoritmo, no una garantía individual.
- «La práctica deliberada explica toda la experticia»: la literatura muestra que es necesaria pero no suficiente.
- «El número de puzzles resueltos mide aprendizaje»: medimos retención, posiciones nuevas y transferencia, con límites explícitos.
- «La clasificación automática de errores identifica siempre el concepto»: es heurística y se marca como probable cuando corresponde.

## Referencias principales

- Barnett, S. M., & Ceci, S. J. (2002). When and where do we apply what we learn? A taxonomy for far transfer. *Psychological Bulletin, 128*(4), 612–637.
- Birnbaum, M. S., Kornell, N., Bjork, E. L., & Bjork, R. A. (2013). Why interleaving enhances inductive learning. *Memory & Cognition, 41*, 392–402.
- Bloom, B. S. (1968). Learning for mastery. *Evaluation Comment, 1*(2).
- Burgoyne, A. P., Sala, G., Gobet, F., Macnamara, B. N., Campitelli, G., & Hambrick, D. Z. (2016). The relationship between cognitive ability and chess skill: A comprehensive meta-analysis. *Intelligence, 59*, 72–83.
- Campitelli, G., & Gobet, F. (2011). Deliberate practice: Necessary but not sufficient. *Current Directions in Psychological Science, 20*(5), 280–285.
- Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. *Psychological Bulletin, 132*(3), 354–380.
- Charness, N., Tuffiash, M., Krampe, R., Reingold, E., & Vasyukova, E. (2005). The role of deliberate practice in chess expertise. *Applied Cognitive Psychology, 19*(2), 151–165.
- Chase, W. G., & Simon, H. A. (1973). Perception in chess. *Cognitive Psychology, 4*(1), 55–81.
- de Groot, A. D. (1946). *Het denken van den schaker*. (Trad. ing. *Thought and Choice in Chess*, 1965).
- Deci, E. L., & Ryan, R. M. (2000). The «what» and «why» of goal pursuits. *Psychological Inquiry, 11*(4), 227–268.
- Ericsson, K. A., Krampe, R. T., & Tesch-Römer, C. (1993). The role of deliberate practice in the acquisition of expert performance. *Psychological Review, 100*(3), 363–406.
- Evans, S. W., Owens, J. S., Wymbs, B. T., & Ray, A. R. (2018). Evidence-based psychosocial treatments for children and adolescents with ADHD. *Journal of Clinical Child & Adolescent Psychology, 47*(2), 157–198.
- Gobet, F., & Simon, H. A. (1996). Templates in chess memory. *Cognitive Psychology, 31*(1), 1–40.
- Kirschner, P. A., Sweller, J., & Clark, R. E. (2006). Why minimal guidance during instruction does not work. *Educational Psychologist, 41*(2), 75–86.
- Kulik, C.-L. C., Kulik, J. A., & Bangert-Drowns, R. L. (1990). Effectiveness of mastery learning programs: A meta-analysis. *Review of Educational Research, 60*(2), 265–299.
- Lally, P., van Jaarsveld, C. H. M., Potts, H. W. W., & Wardle, J. (2010). How are habits formed. *European Journal of Social Psychology, 40*(6), 998–1009.
- Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning. *Psychological Science, 17*(3), 249–255.
- Rohrer, D., & Taylor, K. (2007). The shuffling of mathematics problems improves learning. *Instructional Science, 35*, 481–498.
- Smith, A., & Tikkanen, H. (2018). *The Woodpecker Method*. Quality Chess.
- Sweller, J. (1988). Cognitive load during problem solving. *Cognitive Science, 12*(2), 257–285.
- Ye, J. et al. (open source). FSRS y documentación de ts-fsrs: https://github.com/open-spaced-repetition/ts-fsrs
- FlawChess: https://github.com/flawchess/flawchess (AGPL-3.0)
- Lichess puzzle database: https://database.lichess.org/#puzzles (CC0-1.0)

## De la primera captura a la siguiente decisión

La sesión inicial pedía contestar preguntas antes de enseñar a mover. El primer fallo en una pregunta de opciones no explicaba qué mirar. El reloj mezclaba la primera respuesta con los reintentos, las pausas y la lectura de la solución. Son observaciones de la interfaz y el código. No medimos aburrimiento, atención ni causas psicológicas.

- **Enseñar antes de evaluar.** [Fritz et al.](https://pubmed.ncbi.nlm.nih.gov/17616915/) estudiaron recuperación espaciada de nombres en preescolares. [Los autores de *Retrieval Practice Promotes Pictorial Learning*](https://pubmed.ncbi.nlm.nih.gov/31313643/) estudiaron aprendizaje de imágenes a los 6–7 años. El alcance es memoria de material concreto. Probar una captura con apoyo visual y después cambiar la posición es una hipótesis de diseño. La segunda captura mide aplicación cercana y todavía permite explorar destinos legales.
- **Accesibilidad.** [W3C COGA](https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p07-step-instructions/) recomienda pasos breves ilustrados junto a la tarea. Los [CDC](https://www.cdc.gov/adhd/treatment/classroom.html) mencionan claridad, descansos y feedback positivo en el aula, con evidencia limitada sobre adaptaciones particulares. Usamos una consigna, piezas reconocibles, ayuda voluntaria y salida sin penalización. Un lector incipiente puede necesitar acompañamiento. Estas elecciones requieren pruebas de usabilidad con personas diversas.
- **Interpretar el reloj.** [Speed and quality of complex strategic decisions](https://pmc.ncbi.nlm.nih.gov/articles/PMC13187726/) analiza decisiones de ajedrecistas y factores como complejidad y presión. Una asociación entre tiempo y calidad no permite prescribir velocidad ni etiquetar a quien responde rápido como impulsivo. Una demora puede incluir lectura, exploración, tiempo motor o una interrupción. Importan el contexto y el relato voluntario de quien juega.
- **Reutilización.** [FlawChess](https://github.com/flawchess/flawchess) (AGPL-3.0) inspira volver a una decisión concreta. [Chessground](https://github.com/lichess-org/chessground) (GPL-3.0+) ofrece marcas, flechas y destinos que el tablero local ya admite junto con el teclado. [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) (MIT) ya agenda el repaso exacto. Se conserva esa implementación y se usa chess.js para verificar capturas propias. No se incorpora código ni contenido externo.

### Cómo comprobar si sirve

Comparar la ruta anterior y la guiada con asignación aleatoria por persona, igual presupuesto de práctica y nivel inicial comparable. Reservar posiciones inéditas **fuera** del material de práctica. Medir como resultado principal los aciertos al primer intento sin ayuda a los siete días. Informar también abandonos, ayudas, errores repetidos y, por separado, errores por oportunidad en partidas posteriores con ritmo y oposición comparables. Registrar denominadores e intervalos de confianza y analizar por grupo asignado, incluyendo sensibilidad a ausencias. El tiempo en la app no es una medida de éxito. Una comparación antes/después se confunde con práctica externa y selección de partidas.

Antes de estudiar resultados, observar si la persona encuentra la pieza, entiende la captura, puede explicar su elección y sabe detenerse. En pruebas con menores, obtener consentimiento del responsable y asentimiento del niño, permitir retirarse y evitar recoger diagnósticos. Este protocolo no se ha ejecutado.

### Repertorio y decisiones reales

[lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) publica nombres y secuencias con dedicación CC0. Su recomendación de identificar posiciones permite tratar transposiciones. Para esta primera versión escribimos nueve ejemplos con objetivos propios y coincidencia por orden de jugadas. No se copió la base ni se presenta una variante como única continuación correcta. La comprobación nativa analiza también las respuestas rivales de esas líneas con Stockfish, profundidad mínima 14, ocho variantes y tolerancia de 50 centipeones frente a la primera. La verificación de las capturas didácticas exige una única captura legal del peón, dado que esa es la consigna incluso si el motor preferiría otra jugada.
