<script lang="ts">
  import { t } from '../i18n/index.svelte'

  interface Marker {
    ply: number
    kind: 'blunder' | 'mistake' | 'inaccuracy'
  }
  interface Props {
    /** White-POV centipawns per position (start + after each ply). */
    series: number[]
    /** Side shown as "up" (the learner). */
    side?: 'w' | 'b'
    markers?: Marker[]
    selectedPly?: number | null
    onSelect?: (ply: number) => void
  }
  let { series, side = 'w', markers = [], selectedPly = null, onSelect }: Props = $props()

  const W = 600
  const H = 120
  const CAP = 800
  const n = $derived(Math.max(2, series.length))
  const x = (i: number) => (i / (n - 1)) * W
  // Win-probability-like squashing so ±3 pawns are readable and mates do not flatten the graph.
  const y = (cp: number) => {
    const v = (side === 'w' ? cp : -cp) / CAP
    const s = Math.max(-1, Math.min(1, v))
    return H / 2 - s * (H / 2 - 6)
  }
  const path = $derived(series.map((v, i) => (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' '))
  const area = $derived(path + ' L' + W + ' ' + H / 2 + ' L0 ' + H / 2 + ' Z')
  const colors = { blunder: 'var(--danger)', mistake: 'var(--amber)', inaccuracy: 'var(--muted)' }

  function onClick(event: MouseEvent) {
    if (!onSelect) return
    const svg = event.currentTarget as HTMLElement
    const rect = svg.getBoundingClientRect()
    const rel = (event.clientX - rect.left) / rect.width
    const ply = Math.round(rel * (n - 1))
    // The position after ply p is index p; select the move that led there (p - 1 ≥ 0).
    onSelect(Math.max(0, Math.min(series.length - 2, ply - 1)))
  }
</script>

<figure class="eval-graph">
  <button type="button" class="graph-btn" aria-label={t('review.graphLabel')} onclick={onClick} disabled={!onSelect}>
  <svg viewBox="0 0 {W} {H}" aria-hidden="true">
    <rect x="0" y="0" width={W} height={H / 2} class="adv" />
    <path d={area} class="area" />
    <line x1="0" y1={H / 2} x2={W} y2={H / 2} class="mid" />
    <path d={path} class="line" />
    {#each markers as m (m.ply)}
      <circle cx={x(m.ply + 1)} cy={y(series[m.ply + 1] ?? 0)} r={m.kind === 'inaccuracy' ? 3 : 4.5} style="fill: {colors[m.kind]}" />
    {/each}
    {#if selectedPly !== null && selectedPly !== undefined}
      <line x1={x(selectedPly + 1)} y1="0" x2={x(selectedPly + 1)} y2={H} class="cursor" />
    {/if}
  </svg>
  </button>
  <figcaption class="tiny subtle">{t('review.graphCaption')}</figcaption>
</figure>

<style>
  .eval-graph {
    margin: 0;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
  .graph-btn {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    cursor: crosshair;
    border-radius: var(--radius-sm);
  }
  .graph-btn:disabled {
    cursor: default;
  }
  .adv {
    fill: var(--surface);
  }
  .area {
    fill: var(--accent-soft);
  }
  .mid {
    stroke: var(--border-strong);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .line {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.6;
    vector-effect: non-scaling-stroke;
  }
  .cursor {
    stroke: var(--ink);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    vector-effect: non-scaling-stroke;
  }
  figcaption {
    margin-top: 4px;
  }
</style>
