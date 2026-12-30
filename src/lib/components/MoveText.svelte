<script lang="ts">
  import { chipLabel, moveWords, type MoveRef } from '../domain/moves'
  import { app } from '../state.svelte'
  import { pieceSrc } from '../pieces'

  interface Props {
    /** Text with {m0}, {m1}… placeholders. */
    text: string
    moves: MoveRef[]
    /** Called with the move under the pointer or focus (null when it leaves). */
    onPreview?: (move: MoveRef | null) => void
    /** Called on click/Enter: keeps the move on the board until clicked again. */
    onPin?: (move: MoveRef) => void
    pinned?: MoveRef | null
    /** Moves already reachable with Tab elsewhere (e.g. in the task line): not a second tab stop. */
    skipTab?: MoveRef[]
    /** No board to preview on: the chip is shown as text, not as a button. */
    plain?: boolean
  }
  let { text, moves, onPreview, onPin, pinned = null, skipTab = [], plain = false }: Props = $props()
  const repeated = (m: MoveRef) => skipTab.some((o) => o.uci === m.uci && o.fenBefore === m.fenBefore)

  const parts = $derived(
    text.split(/(\{m\d+\})/).map((p) => {
      const m = /^\{m(\d+)\}$/.exec(p)
      return m ? { move: moves[Number(m[1])] ?? null, text: '' } : { move: null, text: p }
    })
  )
  const lang = $derived(app.learner.settings.lang)
</script>

{#each parts as part, i (i)}{#if part.move && plain}<span class="move-chip tone-{part.move.tone} plain" title={moveWords(part.move, lang)}><img src={pieceSrc(part.move.color, part.move.piece)} alt="" aria-hidden="true" /><span class="sr-only">{moveWords(part.move, lang)}</span><span aria-hidden="true">{chipLabel(part.move, lang)}</span></span>{:else if part.move}<button
      type="button"
      tabindex={repeated(part.move) ? -1 : undefined}
      class="move-chip tone-{part.move.tone}"
      title={moveWords(part.move, lang)}
      aria-label={moveWords(part.move, lang)}
      aria-pressed={pinned ? pinned.uci === part.move.uci && pinned.fenBefore === part.move.fenBefore : undefined}
      onpointerenter={(e) => { if (e.pointerType === 'mouse') onPreview?.(part.move) }}
      onpointerleave={(e) => { if (e.pointerType === 'mouse') onPreview?.(null) }}
      onfocus={() => onPreview?.(part.move)}
      onblur={() => onPreview?.(null)}
      onclick={() => part.move && onPin?.(part.move)}
    ><img src={pieceSrc(part.move.color, part.move.piece)} alt="" aria-hidden="true" /><span>{chipLabel(part.move, lang)}</span></button>{:else}{part.text}{/if}{/each}

<style>
  /* The label's baseline is the chip's baseline, so the chip sits on the line like a word. */
  .move-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 1px;
    vertical-align: baseline;
    margin: 0 1px;
    padding: 1px 6px 1px 2px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--chip-line, var(--border-strong));
    background: var(--chip-bg, var(--surface-2));
    color: var(--ink);
    font-weight: 650;
    font-size: 0.95em;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    position: relative;
  }
  /* Same look, but a taller hit area (WCAG 2.5.8). */
  .move-chip::after {
    content: '';
    position: absolute;
    inset: -3px 0;
  }
  /* Pieces sit on a light square so black pieces stay visible on the dark theme. */
  .move-chip img {
    align-self: center;
    width: 1.15em;
    height: 1.15em;
    margin: 0 3px 0 0;
    padding: 1px;
    border-radius: var(--radius-xs);
    background: var(--board-light);
    flex: none;
  }
  .move-chip.plain {
    cursor: default;
  }
  .move-chip.plain::after {
    content: none;
  }
  @media (pointer: coarse) {
    .move-chip::after {
      inset: -10px 0;
    }
  }
  .move-chip:not(.plain):hover,
  .move-chip[aria-pressed='true'] {
    border-color: var(--chip-strong, var(--ink));
  }
  .tone-best {
    --chip-line: var(--accent-line);
    --chip-bg: var(--accent-soft);
    --chip-strong: var(--accent);
  }
  .tone-mine {
    --chip-line: var(--danger-line);
    --chip-bg: var(--danger-soft);
    --chip-strong: var(--danger);
  }
  .tone-reply {
    --chip-line: var(--info-line);
    --chip-bg: var(--info-soft);
    --chip-strong: var(--info);
  }
</style>