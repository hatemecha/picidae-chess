<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { pieceSrc } from '../pieces'
  import { Chess, type Square } from 'chess.js'
  import { t } from '../i18n/index.svelte'
  import { findKing, type GameStatus } from '../domain/chessTools'
  import { reducedMotion } from '../state.svelte'

  type ArrowColor = 'green' | 'red' | 'amber' | 'blue'
  interface Arrow {
    from: string
    to: string
    color: ArrowColor
  }
  interface Props {
    fen: string
    orientation?: 'w' | 'b'
    interactive?: boolean
    arrows?: Arrow[]
    lastMove?: { from: string; to: string } | null
    /** Squares outlined to point at something (e.g. the piece a hint refers to). */
    marks?: string[]
    onMove?: (uci: string) => void
    disabled?: boolean
    showCoordinates?: boolean
    /** Illustration only (the text next to it says what matters): hidden from assistive technology. */
    presentational?: boolean
  }
  let {
    fen,
    orientation = 'w',
    interactive = true,
    arrows = [],
    lastMove = null,
    marks = [],
    onMove,
    disabled = false,
    showCoordinates = true,
    presentational = false
  }: Props = $props()

  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

  let selected = $state<string | null>(null)
  let cursor = $state<string>('e2')
  // The keyboard cursor never rests on an empty square after a position change: last move, else a piece of the side to move.
  $effect.pre(() => {
    const g = new Chess(fen)
    if (untrack(() => g.get(cursor as Square))) return
    const mine = untrack(() => orientation)
    const own = g.board().flat().find((p) => p && p.color === mine && p.type !== 'p') ?? g.board().flat().find((p) => p && p.color === mine)
    if (own) cursor = own.square
  })
  let pendingPromo = $state<{ from: string; to: string; color: 'w' | 'b' } | null>(null)
  let boardEl = $state<HTMLDivElement | null>(null)
  let drag = $state<{ from: string; color: 'w' | 'b'; type: string; x: number; y: number; moved: boolean } | null>(null)
  let lastFen = ''

  const game = $derived(new Chess(fen))
  let dropped: string | null = null

  function glide(from: string, to: string, returning = false) {
    const square = boardEl?.querySelector<HTMLElement>('[data-square="' + to + '"]')
    const image = square?.querySelector('img')
    if (!square || !image?.animate || reducedMotion()) return
    const [x, y] = center(from)
    const [u, v] = center(to)
    const size = square.getBoundingClientRect().width
    const offset = 'translate(' + (x - u) * size + 'px,' + (y - v) * size + 'px)'
    const motion = returning
      ? [{ transform: 'none' }, { transform: offset, offset: 0.46 }, { transform: 'none' }]
      : [{ transform: offset }, { transform: 'none' }]
    image.getAnimations().filter((a) => a.id === 'piece-move').forEach((a) => a.cancel())
    const animation = image.animate(motion, {
      id: 'piece-move',
      duration: returning ? 360 : 155 + Math.min(115, Math.hypot(x - u, y - v) * 24),
      easing: returning ? 'ease-in-out' : 'cubic-bezier(.22,.65,.28,1)'
    })
    image.style.zIndex = '5'
    animation.onfinish = () => { image.style.zIndex = '' }
  }

  // Animate only consecutive legal positions, never a new puzzle or a preview.
  function animateMove(previous: string, from: string, to: string) {
    if (reducedMotion()) return
    const before = new Chess(previous)
    const piece = before.get(from as Square)
    const moved = game.get(to as Square)
    if (!piece || !moved || piece.color !== moved.color || game.get(from as Square)) return
    const move = before.moves({ square: from as Square, verbose: true }).find((m) => m.after === fen && m.to === to)
    if (!move) return
    if (dropped !== from + to) glide(from, to)
    if (move.isKingsideCastle()) glide('h' + from[1], 'f' + from[1])
    if (move.isQueensideCastle()) glide('a' + from[1], 'd' + from[1])
  }

  $effect(() => {
    if (lastFen !== fen) {
      if (lastFen && lastMove) animateMove(lastFen, lastMove.from, lastMove.to)
      lastFen = fen
      selected = null
      pendingPromo = null
    }
  })

  const squares = $derived.by(() => {
    const files = orientation === 'w' ? FILES : [...FILES].reverse()
    const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
    const out: { square: string; dark: boolean; piece: { color: 'w' | 'b'; type: string } | null }[] = []
    for (const r of ranks) {
      for (const f of files) {
        const square = f + r
        const piece = game.get(square as Square)
        const fileIdx = FILES.indexOf(f)
        out.push({
          square,
          dark: (fileIdx + r) % 2 === 0,
          piece: piece ? { color: piece.color, type: piece.type } : null
        })
      }
    }
    return out
  })

  const rows = $derived([0, 1, 2, 3, 4, 5, 6, 7].map((r) => squares.slice(r * 8, r * 8 + 8)))

  const legalTargets = $derived.by(() => {
    if (!selected || !interactive || disabled) return new Map<string, { promotion?: string }>()
    const map = new Map<string, { promotion?: string }>()
    try {
      for (const m of game.moves({ square: selected as Square, verbose: true })) {
        map.set(m.to, { ...(m.promotion ? { promotion: m.promotion } : {}) })
      }
    } catch {
      /* invalid square, ignore */
    }
    return map
  })

  const checkSquare = $derived.by(() => {
    try {
      if (game.inCheck()) return findKing(fen, game.turn())
    } catch {
      return null
    }
    return null
  })

  const status = $derived.by((): GameStatus => {
    try {
      if (game.isCheckmate()) return 'checkmate'
      if (game.isStalemate()) return 'stalemate'
      if (game.isDraw()) return 'draw'
      if (game.inCheck()) return 'check'
    } catch {
      /* ignore */
    }
    return 'playing'
  })

  function center(sq: string): [number, number] {
    const f = FILES.indexOf(sq[0] ?? 'a')
    const r = Number(sq[1]) - 1
    const x = orientation === 'w' ? f + 0.5 : 7.5 - f
    const y = orientation === 'w' ? 7.5 - r : r + 0.5
    return [x, y]
  }

  const arrowShapes = $derived(arrows.map((a) => ({ ...a, shape: arrowShape(a) })))

  // Shaft plus an explicit head polygon (board units: 1 = one square), so even a
  // one-square move reads as an arrow instead of a lone arrowhead.
  function arrowShape(a: Arrow): { x1: number; y1: number; x2: number; y2: number; head: string } | null {
    if (!a.from || !a.to || a.from === a.to) return null
    const [fx, fy] = center(a.from)
    const [tx, ty] = center(a.to)
    const dx = tx - fx
    const dy = ty - fy
    const len = Math.hypot(dx, dy)
    if (len < 0.01) return null
    const ux = dx / len
    const uy = dy / len
    const tipX = tx - ux * 0.1
    const tipY = ty - uy * 0.1
    const headLen = 0.4
    const headHalf = 0.24
    const baseX = tipX - ux * headLen
    const baseY = tipY - uy * headLen
    const head = [
      [tipX, tipY],
      [baseX - uy * headHalf, baseY + ux * headHalf],
      [baseX + uy * headHalf, baseY - ux * headHalf]
    ]
      .map((p) => p[0]!.toFixed(3) + ',' + p[1]!.toFixed(3))
      .join(' ')
    return { x1: fx + ux * 0.16, y1: fy + uy * 0.16, x2: baseX + ux * 0.02, y2: baseY + uy * 0.02, head }
  }

  function pieceAria(piece: { color: 'w' | 'b'; type: string } | null, square: string): string {
    if (!piece) return t('board.empty', { square })
    return t('piece.' + piece.type + '.' + piece.color) + ', ' + square
  }

  function activate(sq: string) {
    if (!interactive || disabled || pendingPromo) return
    cursor = sq
    const piece = game.get(sq as Square)
    if (selected) {
      const moves = game.moves({ square: selected as Square, verbose: true }).filter((m) => m.to === sq)
      if (moves.length > 0) {
        if (moves.some((m) => m.promotion)) {
          const mover = game.get(selected as Square)
          pendingPromo = { from: selected, to: sq, color: mover?.color ?? game.turn() }
          return
        }
        const m = moves[0]!
        selected = null
        const previous = fen
        onMove?.(m.from + m.to)
        void tick().then(() => {
          if (fen === previous && !dropped) glide(m.to, m.from, true)
        })
        return
      }
    }
    if (piece && piece.color === game.turn()) selected = sq
    else selected = null
  }

  function choosePromotion(piece: string) {
    if (!pendingPromo) return
    const { from, to } = pendingPromo
    pendingPromo = null
    selected = null
    onMove?.(from + to + piece)
  }

  function cancelPromotion() {
    if (!pendingPromo) return
    const to = pendingPromo.from
    pendingPromo = null
    selected = null
    void focusSquare(to)
  }

  function focusFirst(node: HTMLElement) {
    node.focus()
  }

  // ---------- Pointer drag & drop (click-click and keyboard keep working) ----------
  function squareAt(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-square]')
    return el?.dataset.square ?? null
  }

  function onPointerDown(event: PointerEvent, sq: string) {
    if (!interactive || disabled || pendingPromo || event.button !== 0) return
    const piece = game.get(sq as Square)
    if (!piece || piece.color !== game.turn()) return
    const rect = boardEl?.getBoundingClientRect()
    if (!rect) return
    drag = { from: sq, color: piece.color, type: piece.type, x: event.clientX - rect.left, y: event.clientY - rect.top, moved: false }
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag) return
    const rect = boardEl?.getBoundingClientRect()
    if (!rect) return
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const moved = drag.moved || Math.hypot(x - drag.x, y - drag.y) > 6
    drag = { ...drag, x, y, moved }
    if (moved && selected !== drag.from) selected = drag.from
  }

  function onPointerUp(event: PointerEvent) {
    if (!drag) return
    const d = drag
    drag = null
    if (!d.moved) return
    const target = squareAt(event.clientX, event.clientY)
    if (target && target !== d.from) {
      selected = d.from
      dropped = d.from + target
      activate(target)
      void tick().then(() => {
        if (game.get(d.from as Square)) glide(target, d.from)
        dropped = null
      })
    }
    // Swallow the click that follows a drag.
    suppressClick = true
    setTimeout(() => (suppressClick = false), 0)
  }

  let suppressClick = false

  function onSquareClick(sq: string) {
    if (suppressClick) return
    activate(sq)
  }

  async function focusSquare(sq: string) {
    cursor = sq
    await tick()
    const el = boardEl?.querySelector<HTMLButtonElement>('[data-square="' + sq + '"]')
    el?.focus()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (pendingPromo) cancelPromotion()
      else if (selected) selected = null
      event.preventDefault()
      return
    }
    if (pendingPromo) return
    const sq = cursor
    let f = FILES.indexOf(sq[0] ?? 'a')
    let r = Number(sq[1])
    const forward = orientation === 'w' ? 1 : -1
    let handled = true
    switch (event.key) {
      case 'ArrowUp':
        r += forward
        break
      case 'ArrowDown':
        r -= forward
        break
      case 'ArrowRight':
        f += orientation === 'w' ? 1 : -1
        break
      case 'ArrowLeft':
        f -= orientation === 'w' ? 1 : -1
        break
      case 'Enter':
      case ' ':
        if (event.target === boardEl) {
          activate(sq)
          event.preventDefault()
        }
        handled = false
        break
      default:
        handled = false
    }
    if (handled) {
      event.preventDefault()
      f = Math.max(0, Math.min(7, f))
      r = Math.max(1, Math.min(8, r))
      void focusSquare(FILES[f]! + r)
    }
  }

  function squareClasses(sq: string): string {
    return [
      'square',
      sq === cursor ? 'cursor-ring' : '',
      selected === sq ? 'selected' : '',
      drag?.moved && drag.from === sq ? 'dragging-from' : '',
      lastMove?.from === sq || lastMove?.to === sq ? 'last-move' : '',
      marks.includes(sq) ? 'marked' : '',
      checkSquare === sq ? 'in-check' : ''
    ]
      .filter(Boolean)
      .join(' ')
  }
</script>

<div
  class="board-wrap {orientation === 'b' ? 'flipped' : ''}"
  role={presentational ? undefined : 'grid'}
  aria-hidden={presentational ? 'true' : undefined}
  tabindex="-1"
  data-fen={fen}
  aria-label={t('board.label')}
  bind:this={boardEl}
  onkeydown={onKeydown}
>
  <div class="board {!interactive || disabled ? 'disabled' : ''}">
    {#each rows as row, ri (ri)}
      <div role="row" class="board-row">
        {#each row as cell (cell.square)}
          <button
            type="button"
            role="gridcell"
            class="{squareClasses(cell.square)} {cell.dark ? 'dark' : 'light'}"
            data-square={cell.square}
            tabindex={interactive && cursor === cell.square ? 0 : -1}
            aria-disabled={!interactive || disabled ? 'true' : undefined}
            aria-label={pieceAria(cell.piece, cell.square) +
              (marks.includes(cell.square) ? ', ' + t('board.marked') : '') +
              (selected === cell.square ? ', ' + t('board.selected') : '') +
              (legalTargets.has(cell.square) ? ', ' + t('board.legalMove') : '') +
              (checkSquare === cell.square ? ', ' + t('board.checked') : '')}
            aria-selected={selected === cell.square}
            onclick={() => onSquareClick(cell.square)}
            onpointerdown={(e) => onPointerDown(e, cell.square)}
            onpointermove={onPointerMove}
            onpointerup={onPointerUp}
            onpointercancel={() => (drag = null)}
            onfocus={() => (cursor = cell.square)}
          >
            {#if cell.piece}
              <img class="piece" src={pieceSrc(cell.piece.color, cell.piece.type)} alt="" draggable="false" />
            {/if}
            {#if legalTargets.has(cell.square) && !cell.piece}
              <span class="dot" aria-hidden="true"></span>
            {/if}
            {#if legalTargets.has(cell.square) && cell.piece}
              <span class="capture-ring" aria-hidden="true"></span>
            {/if}
            {#if showCoordinates && ri === 7}
              <span class="coord file" aria-hidden="true">{cell.square[0]}</span>
            {/if}
            {#if showCoordinates && row[0] === cell}
              <span class="coord rank" aria-hidden="true">{cell.square[1]}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
    <svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">
      {#each arrowShapes as a, i (i)}
        {#if a.shape}
          <g class="arrow arrow-{a.color}">
            <line x1={a.shape.x1} y1={a.shape.y1} x2={a.shape.x2} y2={a.shape.y2} stroke-width="0.17" stroke-linecap="round" />
            <polygon points={a.shape.head} />
          </g>
        {/if}
      {/each}
    </svg>
    {#if drag?.moved}
      <img
        class="drag-ghost"
        src={pieceSrc(drag.color, drag.type)}
        alt=""
        aria-hidden="true"
        style="left: {drag.x}px; top: {drag.y}px;"
      />
    {/if}
    {#if pendingPromo}
      <div class="promo-backdrop">
        <div class="promo" role="dialog" aria-modal="true" aria-label={t('board.choosePromotion')}>
          <span class="promo-title">{t('board.choosePromotion')}</span>
          <div class="promo-options">
            {#each ['q', 'r', 'b', 'n'] as p, i (p)}
              {#if i === 0}
                <button type="button" class="promo-btn" {@attach focusFirst} onclick={() => choosePromotion(p)} aria-label={t('piece.' + p + '.' + pendingPromo.color)}>
                  <img src={pieceSrc(pendingPromo.color, p)} alt="" />
                </button>
              {:else}
                <button type="button" class="promo-btn" onclick={() => choosePromotion(p)} aria-label={t('piece.' + p + '.' + pendingPromo.color)}>
                  <img src={pieceSrc(pendingPromo.color, p)} alt="" />
                </button>
              {/if}
            {/each}
          </div>
          <button type="button" class="btn btn-ghost btn-sm" onclick={cancelPromotion}>{t('common.cancel')}</button>
        </div>
      </div>
    {/if}
  </div>
</div>
<span class="sr-status" aria-live="polite">
  {status === 'check' ? t('game.over.check') : status === 'checkmate' ? t('game.over.checkmate') : status === 'stalemate' ? t('game.over.stalemate') : status === 'draw' ? t('game.over.draw') : ''}
</span>

<style>
  .board-wrap {
    width: 100%;
    max-width: 640px;
    margin-inline: auto;
  }
  .board {
    position: relative;
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    grid-template-rows: repeat(8, minmax(0, 1fr));
    width: 100%;
    aspect-ratio: 1 / 1;
    border-radius: var(--radius-sm);
    overflow: hidden;
    border: 1px solid var(--board-frame);
    container-type: inline-size;
    touch-action: none;
    user-select: none;
  }
  .board-row {
    display: contents;
  }
  .square {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    margin: 0;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    cursor: pointer;
    font: inherit;
    color: inherit;
  }
  .board.disabled .square {
    cursor: default;
  }
  .light {
    background: var(--board-light);
  }
  .dark {
    background: var(--board-dark);
  }
  /* Two tones, so the ring shows on light and dark squares in both themes. */
  .square:focus-visible {
    outline: 3px solid var(--board-dark-ink);
    outline-offset: -3px;
    box-shadow: inset 0 0 0 5px var(--board-light);
    z-index: 3;
  }
  .piece {
    width: 92%;
    height: 92%;
    position: relative;
    filter: drop-shadow(0 1px 0.5px #101b1a30);
    pointer-events: none;
    -webkit-user-drag: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .square { transition: box-shadow 120ms; }
    .dot, .capture-ring { animation: target-in 140ms ease-out; }
    .piece { transition: scale 140ms ease-out; }
    .selected .piece { scale: 1.07; }
  }
  @keyframes target-in {
    from { opacity: 0; transform: scale(.65); }
  }
  .dragging-from .piece {
    opacity: 0.35;
  }
  .drag-ghost {
    position: absolute;
    width: 13.5%;
    height: 13.5%;
    transform: translate(-50%, -55%);
    pointer-events: none;
    z-index: 6;
    filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.25));
  }
  /* A thin dark edge inside the colour keeps the marks visible on dark squares. */
  .selected {
    box-shadow: inset 0 0 0 4px var(--arrow-green), inset 0 0 0 6px color-mix(in srgb, var(--board-dark-ink) 55%, transparent);
  }
  /* A marked or selected square keeps its colour while it has the keyboard focus. */
  .selected:focus-visible {
    box-shadow: inset 0 0 0 4px var(--arrow-green), inset 0 0 0 6px var(--board-dark-ink), inset 0 0 0 8px var(--board-light);
  }
  .marked:focus-visible {
    box-shadow: inset 0 0 0 4px var(--arrow-amber), inset 0 0 0 6px var(--board-dark-ink), inset 0 0 0 8px var(--board-light);
  }
  .marked {
    box-shadow: inset 0 0 0 4px var(--arrow-amber), inset 0 0 0 6px color-mix(in srgb, var(--board-dark-ink) 55%, transparent);
  }
  .last-move {
    background-image: linear-gradient(var(--last-move), var(--last-move));
  }
  .in-check {
    background-image: radial-gradient(circle, var(--check-ring) 0%, var(--check-glow) 48%, transparent 72%);
  }
  .dot {
    position: absolute;
    width: 24%;
    height: 24%;
    border-radius: 50%;
    background: var(--legal-dot);
    box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--board-dark-ink) 45%, transparent);
    pointer-events: none;
  }
  .capture-ring {
    position: absolute;
    inset: 4%;
    border-radius: 50%;
    border: 5px solid var(--legal-dot);
    pointer-events: none;
  }
  .coord {
    position: absolute;
    z-index: 1;
    font-size: clamp(7px, 2.2cqw, 12px);
    font-weight: 700;
    line-height: 1;
    pointer-events: none;
  }
  .coord.file {
    bottom: 1px;
    right: 2px;
  }
  .coord.rank {
    top: 1px;
    left: 2px;
  }
  .coord { color: var(--board-dark-ink); }
  .arrow {
    opacity: 0.88;
  }
  .arrow polygon {
    stroke: none;
  }
  .arrow-green { stroke: var(--arrow-green); fill: var(--arrow-green); }
  .arrow-red { stroke: var(--arrow-red); fill: var(--arrow-red); }
  .arrow-blue { stroke: var(--arrow-blue); fill: var(--arrow-blue); }
  .arrow-amber { stroke: var(--arrow-amber); fill: var(--arrow-amber); }
  .arrows {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 2;
  }
  .promo-backdrop {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 5;
  }
  .promo {
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
  }
  .promo-title {
    font-size: var(--text-label);
    color: var(--muted);
  }
  .promo-options {
    display: flex;
    gap: 6px;
  }
  .promo-btn {
    width: 52px;
    height: 52px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .promo-btn:hover {
    border-color: var(--accent);
  }
  .promo-btn img {
    width: 42px;
    height: 42px;
  }
  .sr-status {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
      animation: none !important;
    }
  }
</style>
