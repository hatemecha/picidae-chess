# Cómo contribuir a Picidae

Gracias por querer mejorar el proyecto. Picidae prioriza **corrección pedagógica, accesibilidad, privacidad y simplicidad** por encima de añadir funcionalidades.

## Entorno y comprobaciones

Requisitos: Node.js 22+ y npm.

~~~bash
npm install
npm run check          # svelte-check + TypeScript estricto
npm test               # Vitest (dominio, motor pedagógico, contenido)
npx playwright install chromium
npm run test:e2e       # Playwright (escritorio, motor, móvil)
npm run build          # build de producción + service worker
npm audit --omit=dev   # dependencias de producción
~~~

Para cambios en ejercicios o en el verificador:

~~~bash
STOCKFISH_PATH=/ruta/a/stockfish npm run exercises:verify -- --depth 10
~~~

El binario nativo de Stockfish no se versiona. Se puede obtener desde https://github.com/official-stockfish/Stockfish/releases (licencia GPL-3.0).

## Reglas del proyecto

- **Sin backend ni telemetría.** Todo funciona local-first. Las llamadas externas solo pueden ser APIs públicas invocadas por acción explícita del usuario (Lichess, Chess.com) y deben degradar a un mensaje claro.
- **El dominio no depende de la interfaz.** Reglas pedagógicas, selección de ejercicios y clasificación de errores viven en src/lib/domain/ como funciones puras y deterministas, con tests.
- **No hay LLM obligatorio.** Las explicaciones deben ser verificables o declararse como inciertas. No inventar interpretaciones cuando no hay confianza.
- **Sin gamificación manipulativa.** Nada de rachas punitivas, monedas, rankings, recompensas artificiales ni animaciones gratuitas.
- **Accesibilidad.** Cualquier cambio de interfaz debe conservar teclado, foco visible, etiquetas ARIA, contraste y diseño responsive. El tablero es un grid con roving tabindex.
- **i18n.** Todo texto visible debe existir en español e inglés (src/lib/i18n/es.ts y en.ts). El tipo Dict obliga a mantener ambos diccionarios sincronizados.
- **Límites de confianza.** Las APIs externas y los PGN se tratan como datos no confiables: validar, cancelar peticiones y mostrar errores sin romper la sesión.

## Contenido y ejercicios

- No se distribuyen libros, cursos, bases ni ejercicios con derechos de autor sin autorización.
- Los puzzles nuevos deben proceder de fuentes con licencia compatible (preferiblemente Lichess puzzle database, CC0) o ser creados por el contribuyente y publicados bajo GPL-3.0-or-later.
- Todo ejercicio debe ser bilingüe, tener solución legal validada con chess.js y ser verificado con Stockfish nativo antes de entrar en el conjunto semilla.
- Las posiciones estratégicas deben declarar todas las respuestas razonables aceptadas y justificar por qué lo son; no se acepta una única jugada como "la mejor" en posiciones tranquilas sin margen.
- Evitar duplicados por FEN y ejercicios ambiguos. Una posición táctica con solución concreta no debe marcarse como estrategia multicriterio ni al revés.
- Al regenerar puzzles desde Lichess, mantener el identificador, URL original y atribución CC0 en los metadatos.

## Flujo recomendado

1. Abre una rama pequeña y describe el problema o mejora.
2. Escribe o actualiza tests que capturen el comportamiento (unitario para dominio, E2E para flujos de usuario).
3. Mantén los cambios acotados: no mezclar refactorizaciones amplias con correcciones puntuales.
4. Ejecuta las comprobaciones indicadas y adjunta resultados reales.
5. En el PR explica decisiones, fundamentos pedagógicos y limitaciones. Si cambias constantes del motor pedagógico, actualiza docs/methodology.md y sus tests.

## Privacidad y secretos

No incluir datos personales, credenciales, tokens ni partidas privadas en issues, tests o capturas. Los datos de ejemplo deben ser ficticios.

## Licencia de contribuciones

Al contribuir aceptas que tu aportación se distribuya bajo GPL-3.0-or-later, salvo que se indique otra licencia compatible en un archivo de contenido concreto. El motor Stockfish empaquetado conserva su GPL-3.0.
