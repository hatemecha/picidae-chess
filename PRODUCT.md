# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Aficionados de ajedrez que juegan en Lichess o Chess.com (nivel aproximado 800–1800) y quieren mejorar con sesiones cortas de 5 a 30 minutos, a menudo desde el móvil y a veces desde el escritorio. También sirve a quien empieza de cero (rutas de principiante y evaluación rápida). Muchos no leen notación algebraica con soltura: la app debe poder entenderse sin saberla.

## Product Purpose

Entrenador de ajedrez adaptativo, gratuito, de código abierto y local-first. Convierte los errores reales de las partidas del usuario en ejercicios, los reparte con repaso espaciado (FSRS) y mide qué conceptos se dominan con evidencia. Éxito: que el usuario cometa menos errores graves en sus propias partidas, no que pase más tiempo en la app. Sin promesas de Elo.

## Positioning

Entrena con TUS errores de TUS partidas (importadas de Lichess o Chess.com), con repaso espaciado, un perfil de cómo juegas y explicaciones deterministas, todo en el navegador: sin cuenta, sin servidor, sin pagos. Stockfish corre en un Web Worker en el dispositivo.

## Operating Context

PWA offline que guarda todo en IndexedDB del dispositivo. Descarga partidas públicas directamente desde el navegador. Sesiones cortas, a menudo en el móvil, a veces con poca luz. Tema oscuro por defecto, claro y «según el sistema» disponibles.

## Capabilities and Constraints

- Idiomas: español (principal) e inglés, con paridad obligatoria de textos.
- Sin backend, sin cuentas, sin pagos, sin telemetría. Diagnóstico, plan y explicaciones sin LLM; un único uso opcional (entrenador que configura prioridades, conceptos a saltar, mezcla y pasos de la semana con la clave del propio usuario, desactivado por defecto, solo estadísticas agregadas; se mantiene al día solo con datos nuevos, se puede desactivar y quitar).
- Debe seguir funcionando: tablero accesible con teclado, Stockfish en Worker, FSRS, ciclos Woodpecker, ejercicios personales, exportar/importar/borrar datos.
- Licencia GPL-3.0-or-later; piezas cburnett (GPLv2+); puzzles de Lichess CC0.
- Nombre de la app, icono y manifiesto: provisionales (ver Brand Commitments).

## Brand Commitments

Nombre «Picidae» (familia científica de los pájaros carpinteros; alude al método Woodpecker de repetir patrones). El usuario aún no sabe si será el nombre definitivo: tratarlo como provisional. La única identidad visual ligada al nombre es el caballo con cabeza de pájaro carpintero del logo y del icono, más la opción de usarlo en el tablero (desactivada por defecto); si el nombre cambia, basta con quitar ese caballo. Tono: directo, en lenguaje llano, sin marketing. Sin gamificación (sin rachas, puntos ni rankings).

## Evidence on Hand

1558 puzzles de Lichess (CC0) en el repo con jugada de preparación del rival, ejercicios propios escritos a mano por competencia (26 competencias) y reglas breves «Para recordar». No hay testimonios, métricas de usuarios ni estudios propios: no inventarlos. La documentación (docs/methodology.md) deja explícito que no hay evidencia de que un diseño concreto garantice mejora.

## Product Principles

1. Tus errores reales son el material de entrenamiento.
2. Todo se entiende sin saber notación: cada jugada mencionada se puede ver en el tablero.
3. Honestidad sobre la mejora: se mide la práctica y se dice lo que no se puede demostrar.
4. Local y libre: nada sale del dispositivo salvo la descarga de partidas públicas que el usuario pide y, si lo activa, las estadísticas del entrenador opcional con IA.
5. Sin adornos que no informan: sin gamificación ni datos o botones de relleno.

## Accessibility & Inclusion

Tablero y controles operables con teclado; foco visible; contraste de texto ≥ 4,5:1 en ambos temas; opción de reducir animaciones; el color nunca es la única señal.
