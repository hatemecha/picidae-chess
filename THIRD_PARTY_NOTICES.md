# Third-party notices

Picidae se distribuye bajo GPL-3.0-or-later (ver LICENSE). Este archivo reúne los avisos de los componentes de terceros incluidos en la aplicación distribuida.

## Stockfish.js / Stockfish (GPL-3.0)

Archivos: public/engine/stockfish-19-lite-single.js y public/engine/stockfish-19-lite-single.wasm
Origen: paquete npm stockfish@19.0.2 (https://github.com/nmrugg/stockfish.js), basado en Stockfish (https://github.com/official-stockfish/Stockfish).
Licencia: GNU General Public License v3.0. El texto completo está en LICENSE. Código fuente correspondiente disponible en los repositorios citados.

## chess.js (BSD-2-Clause)

```
Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

## ts-fsrs (MIT)

```
MIT License

Copyright (c) 2026 Open Spaced Repetition

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Svelte (MIT)

```
Copyright (c) 2016-2026 [Svelte Contributors](https://github.com/sveltejs/svelte/graphs/contributors)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Chess pieces "cburnett" (GPL-2.0-or-later)

public/pieces/cburnett/*.svg — Copyright Colin M.L. Burnett. Licensed under the GNU General Public License, version 2 or (at your option) any later version. Obtained unmodified from https://github.com/lichess-org/lila/tree/master/public/piece/cburnett, whose COPYING.md attributes the set to "Colin M.L. Burnett, GPLv2+". Picidae distributes them as part of a GPL-3.0-or-later work.

public/pieces/picidae/{wN,bN}.svg and public/icon.svg — woodpecker knights, modified by the Picidae contributors from the cburnett knights above (same body, neck, base, stroke, fills and highlight; a woodpecker head with crest and bill instead of the horse head). As derivative works they are distributed under GPL-3.0-or-later, keeping Colin M.L. Burnett's attribution.

## Lichess puzzle database (CC0-1.0)

Los puzzles semilla de src/lib/content/lichess.generated.json (1.558) proceden de https://database.lichess.org/#puzzles, publicada bajo Creative Commons CC0 1.0 Universal. Cada ejercicio conserva el identificador del puzzle y la URL de la partida original en sus metadatos. Los ejercicios básicos generados en src/lib/content/drills.ts usan esas mismas posiciones.
