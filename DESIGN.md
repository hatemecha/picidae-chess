---
name: Picidae
description: Entrenador de ajedrez adaptativo, local-first, que convierte tus propios errores en ejercicios.
colors:
  bg-dark: "#121618"
  surface-dark: "#1a1f22"
  surface-2-dark: "#222a2d"
  ink-dark: "#e7eae6"
  muted-dark: "#9ba6a1"
  border-dark: "#2a3236"
  accent-dark: "#5cc595"
  danger-dark: "#f2846f"
  amber-dark: "#e9b95c"
  info-dark: "#79b1f0"
  bg-light: "#f6f5f1"
  surface-light: "#fcfbf8"
  ink-light: "#1b211e"
  muted-light: "#5f6964"
  border-light: "#dfdcd3"
  accent-light: "#1f6a52"
  danger-light: "#a73b2a"
  amber-light: "#85600f"
  info-light: "#2c62a8"
  board-light-square: "#e9e9d9"
  board-dark-square: "#81a396"
  board-ink: "#17211c"
  legal-dot: "rgba(21, 110, 75, 0.55)"
  check-ring: "rgba(215, 67, 47, 0.8)"
  check-glow: "rgba(215, 67, 47, 0.38)"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "clamp(1.55rem, 2.6vw, 1.95rem)"
    fontWeight: 640
    lineHeight: 1.2
    letterSpacing: "-0.018em"
  headline:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.32rem"
    fontWeight: 660
    lineHeight: 1.3
  title:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 640
    lineHeight: 1.2
  lead:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.08rem"
    fontWeight: 640
    lineHeight: 1.4
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.97rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 560
  caption:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.78rem"
    fontWeight: 400
  coordinate:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "clamp(7px, 2.2cqw, 12px)"
    fontWeight: 700
rounded:
  xs: "3px"
  sm: "7px"
  md: "10px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "26px"
components:
  button-primary:
    backgroundColor: "{colors.accent-dark}"
    textColor: "#0b1712"
    rounded: "{rounded.sm}"
    padding: "9px 15px"
  button-secondary:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.sm}"
    padding: "9px 15px"
  card:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.md}"
    padding: "22px"
  chip:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.pill}"
    padding: "7px 14px"
---

# Design System: Picidae

## Overview

**Creative North Star: "El cuaderno del entrenador"**

Una herramienta sobria que se aparta para que se vea el tablero y el error. Es oscura por defecto (se usa de noche y en el móvil), con una sola gama cromática funcional y texto llano. No aspira a parecer un juego: el interés viene de ver tus propias partidas convertidas en ejercicio, no de adornos. El nombre «Picidae» es provisional, así que la identidad visual no se apoya en él.

Rechazos confirmados: gamificación (rachas, puntos, rankings), degradados decorativos y brillos, iconos de emoji o unicode, píldoras y etiquetas que no informan, tarjetas anidadas, métricas heroicas y cifras de relleno.

**Key Characteristics:**
- El color tiene significado fijo en toda la app y el texto siempre nombra ese significado.
- El tablero y las jugadas nombradas son el centro; todo lo demás es soporte.
- Cada jugada mencionada en texto es una ficha que se previsualiza en el tablero y se lee en palabras.
- Tipografía del sistema, un solo peso fuerte (640) para títulos y 400 para cuerpo.
- Plano: separación por borde y tono, sin sombras decorativas.

## Colors

Una paleta verde-grisácea y neutra donde el verde es la acción y el acierto, y los demás tonos solo aparecen con un significado.

### Primary
- **Verde acierto** (#5cc595 oscuro, #1f6a52 claro): acción principal, jugada correcta o mejor jugada, foco visible y selección.

### Secondary
- **Rojo error** (#f2846f, #a73b2a): tu jugada equivocada, fallos, acciones destructivas.
- **Ámbar pista** (#e9b95c, #85600f): pistas y atención.
- **Azul rival** (#79b1f0, #2c62a8): respuesta o amenaza del rival, previsualización de jugada.

### Neutral
- **Fondo** (#121618, #f6f5f1) y **superficie** (#1a1f22, #fcfbf8): lienzo y tarjetas; `surface-2/3` para hundidos y controles.
- **Tinta** (#e7eae6, #1b211e) y **atenuado** (#9ba6a1, #5f6964): texto principal y secundario, siempre ≥ 4,5:1.
- **Tablero** (#e9e9d9 casilla clara, #81a396 oscura en tema oscuro; #eae7df y #89a99d en tema claro); las coordenadas usan una tinta oscura sólida (#17211c). Las jugadas legales se marcan con un punto verde translúcido con un borde oscuro fino, y el rey en jaque con un halo rojo. El foco de teclado de una casilla es un anillo de dos tonos (la tinta de las coordenadas por fuera y la casilla clara por dentro) para verse sobre cualquier casilla.
- **Familias de concepto** (`--d-*`): un tono estable por dominio (reglas, visión, táctica, cálculo, defensa, apertura, posicional, final, reloj), mostrado como punto junto al nombre.

### Named Rules
**La regla del color con nombre.** Ningún color comunica solo: el texto dice «tu jugada», «mejor jugada», «respuesta del rival». El color acompaña, no sustituye.

**La regla de la última jugada.** La casilla de la última jugada va teñida en amarillo, como ya conocen los jugadores.

## Typography

**Fuente única:** pila del sistema (`ui-sans-serif, system-ui, …`). Es una decisión provisional: cambiarla es una decisión de marca que espera al nombre definitivo. Monoespaciada solo para PGN.

Escala única de siete pasos, en tokens `--text-*` de `app.css`; no se escriben tamaños sueltos.

- **Display** (`--text-display`, 1,55–1,95 rem fluido, 640, −0,018em): un único título por pantalla.
- **Headline** (`--text-headline`, 1,32 rem, 660): el enunciado del ejercicio.
- **Title** (`--text-title`, 1,2 rem, 640): títulos de sección.
- **Lead** (`--text-lead`, 1,08 rem): subtítulos, frase de resumen, nombre del concepto principal.
- **Body** (`--text-body`, 15,5 px, 400, interlineado 1,5): texto corrido, líneas de 65 caracteres como máximo.
- **Label** (`--text-label`, 0,875 rem, 560): botones, etiquetas, texto secundario (`.small`).
- **Caption** (`--text-caption`, 0,78 rem): metadatos y notas (`.tiny`).
- **Coordinate** (fluido 8–12 px, 700): coordenadas del tablero, escalan con su ancho.

### Named Rules
**La regla de la jugada en palabras.** Las jugadas se escriben «captura f7, mate» o «enroque corto», nunca en notación algebraica en prosa ni en opciones de respuesta; la ficha lleva el icono de la pieza.

## Layout

Contenedor de 1120 px; en escritorio, rejilla de dos columnas (contenido y apoyo de 340 px) y en móvil una sola columna. Una instrucción visible junto a los botones y una sola acción principal por tarjeta. Ritmo de espaciado en múltiplos de 4 px; el contenido se agrupa con espacio, no con cajas dentro de cajas.

## Elevation & Depth

Plano. La profundidad se da con tono (`surface`, `surface-2`, `surface-3`) y bordes de 1 px; el único elemento flotante es el diálogo modal con fondo atenuado. No hay sombras decorativas.

## Shapes

Radios contenidos: 3 px (`--radius-xs`) para barras, medidores y marcas pequeñas; 7 px (`--radius-sm`) para controles, fichas de jugada y tablero; 10 px (`--radius`) para tarjetas; píldora solo para opciones de elección corta (chips de tiempo y tema).

## Components

- **Botón primario:** verde sólido con tinta oscura, 9×15 px, un solo uno por contexto. **Secundario:** superficie con borde fuerte. **Ghost** para acciones terciarias; **danger** solo para borrar o descartar y siempre con confirmación.
- **Tarjeta:** superficie con borde de 1 px y 22 px de relleno; no se anidan.
- **Piezas:** juego vectorial propio sobre una cuadrícula de 80 unidades. Base curva compartida, contorno oscuro y sombreado sutil en marfil y grafito. Los caballos opcionales y la marca usan un picamaderos de cresta roja, franja facial contrastada y pico largo.
- **Pantalla completa:** en la partida de evaluación y en las sesiones (botón o tecla F). Oculta la barra superior y la navegación; el tablero toma la altura disponible y el panel queda al lado (debajo en móvil). Salir de la vista sale de pantalla completa.
- **Partida de evaluación:** rival arriba y jugador abajo en tarjetas con material capturado; la tarjeta de quien mueve lleva borde verde. Lista de jugadas en pares, con la última resaltada. Mientras Stockfish piensa, tres puntos que suben y bajan.
- **Entradas:** resumen y propuesta de la IA aparecen con un desplazamiento corto (≤ 320 ms, escalonado); las barras de tiempo crecen desde abajo. Todo se anula con movimiento reducido.
- **Movimiento:** las jugadas consecutivas se deslizan en 155–270 ms según la distancia. El arrastre no repite el recorrido. El movimiento reducido del sistema o de la aplicación evita el desplazamiento.
- **Inicio:** sin datos, tablero de prueba y acceso al análisis en dos columnas equilibradas (en móvil, primero el acceso y las opciones sin cuenta). Con datos, una tarjeta principal con lo recomendado ahora, su motivo y un solo botón (con la duración si es entrenar); al lado, el resto de opciones como filas. El contenido del plan y los pasos del entrenador se pliegan; la cuenta vinculada ocupa una línea.
- **Perfil:** una frase de resumen, los tres patrones que más cuestan con un tablero pequeño cada uno, y antes y ahora. Forma de jugar, detalle de las partidas y conceptos van plegados; si aún no hay patrones, abiertos.
- **Revisión de partida:** en escritorio, tablero con barra de evaluación a la izquierda y explicación, jugadas y gráfico a la derecha; en móvil, tablero arriba y controles fijos abajo en lugar de la navegación. Un error tiene dos vistas, «Qué pasó» (rojo: tu jugada; azul: la respuesta) y «La mejor línea» (verde). Los errores de la lista llevan signo además de color (??, ?, ?!). El alcance se dice con palabras y como probable. «Volver» devuelve el foco al control que la abrió.
- **Rutina en sesión:** una línea breve con filete ámbar a la izquierda (atención), solo cuando el perfil detecta una tendencia de riesgo.
- **Ficha de jugada:** icono de pieza + descripción corta («captura f7, mate»), con nombre accesible completo; al pasar el puntero o enfocarla previsualiza la jugada en el tablero con marco azul; al pulsarla se fija hasta «Volver a la posición».
- **Tablero:** casillas accesibles con teclado (una sola parada de Tab, flechas y Enter), flechas rojo/verde/azul con leyenda, casilla de última jugada en amarillo y pista 2 marcada en ámbar.
- **Retroalimentación:** tarjeta con icono SVG (no unicode) y color según el resultado; la solución se recorre paso a paso.
- **Diálogo modal:** atrapa el foco, se cierra con Escape y devuelve el foco al botón que lo abrió.
- **Estados:** foco visible de 3 px; objetivos de 44 px en pantallas táctiles; movimiento reducido respeta el ajuste del sistema y el propio.

## Do's and Don'ts

### Do
- Hacer que cada texto con una jugada use la ficha y que se entienda sin notación.
- Mostrar la evidencia real y decir lo que no se puede demostrar.
- Confirmar las acciones destructivas en línea, con el foco en la opción segura.
- Mantener la paridad ES/EN de cada texto nuevo.

### Don't
- No añadir gamificación, rachas ni puntos.
- No usar color como única señal ni degradados, brillos o emoji como adorno.
- No anidar tarjetas ni inventar datos o botones de relleno.
- No escribir jugadas en notación algebraica en el texto de los ejercicios.
