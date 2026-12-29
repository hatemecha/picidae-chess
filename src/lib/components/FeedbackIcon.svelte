<script lang="ts">
  let { kind }: { kind: 'correct' | 'incorrect' | 'solution' } = $props()
</script>

<span class="fb-icon" aria-hidden="true">
  {#if kind === 'correct'}
    <svg viewBox="0 0 16 16"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
  {:else if kind === 'incorrect'}
    <svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg>
  {:else}
    <svg viewBox="0 0 16 16"><path d="M3 8h9M8.5 4.5L12 8l-3.5 3.5" /></svg>
  {/if}
</span>
