<script lang="ts">
  import { BASE_EXERCISE_BY_ID } from '../content'
  import type { SessionPlan } from '../domain/types'
  import { getCompetency } from '../domain/competencies'
  import { pick, t, tn } from '../i18n/index.svelte'
  import { compDomainClass } from '../profileText'

  interface Props {
    plan: SessionPlan
    showRationale?: boolean
  }
  let { plan, showRationale = true }: Props = $props()

  function compName(id: string): string {
    if (id === 'personal' || id === 'general' || id === 'mixed') return ''
    try {
      return pick(getCompetency(id).title)
    } catch {
      return ''
    }
  }
  function mixedIds(block: SessionPlan['blocks'][number]): string[] {
    return [...new Set(block.items.map((i) => i.competencyId).filter((x): x is string => !!x))].filter((id) => compName(id))
  }
  function blockMinutes(sec: number): number {
    return Math.max(1, Math.round(sec / 60))
  }
</script>

<div class="plan">
  {#if plan.blocks.length === 0}
    <p class="subtle small">{t('train.planEmpty')}</p>
  {:else}
    <div class="plan-head row-between">
      <span class="small subtle">{t('train.planTitle')}</span>
      <span class="small subtle num">{t('train.planTotal', { minutes: blockMinutes(plan.estimatedSec) })}</span>
    </div>
    {#if plan.estimatedSec < plan.minutes * 60 * 0.75}<p class="tiny subtle">{t('train.planShort', { minutes: blockMinutes(plan.estimatedSec) })}</p>{/if}
    <ol class="plan-list">
      {#each plan.blocks as block (block.titleKey + '|' + block.competencyId)}
        <li class="plan-item">
          <div class="grow">
            <div>
              <span class="plan-block">{t(block.titleKey)}</span>
              <span class="subtle small num"> · {t('train.planBlock', { count: block.items.length, minutes: blockMinutes(block.estimatedSec) })}</span>
            </div>
            {#if block.titleKey === 'block.opening'}
              <p class="small">{pick(BASE_EXERCISE_BY_ID[block.items[0]!.exerciseId]?.prompt)}</p>
            {:else if block.type === 'mixed'}
              <div class="concepts small">
                {#each mixedIds(block) as id (id)}
                  <span class="concept {compDomainClass(id)}"><span class="dom-dot" aria-hidden="true"></span>{compName(id)}</span>
                {/each}
              </div>
            {:else if compName(block.competencyId)}
              <div class="concepts small">
                <span class="concept {compDomainClass(block.competencyId)}"><span class="dom-dot" aria-hidden="true"></span>{compName(block.competencyId)}</span>
              </div>
            {/if}
            <div class="tiny subtle reason">{t(block.reasonKey)}</div>
          </div>
        </li>
      {/each}
    </ol>
    {#if showRationale && plan.rationale.length > 0}
      <details class="rationale">
        <summary class="small subtle">{t('train.explain')}</summary>
        <ul class="rationale-list tiny subtle">
          {#each plan.rationale as r, i (i)}
            <li>
              {#if r.params && typeof r.params.competency === 'string'}
                {t(r.key, { competency: compName(String(r.params?.competency ?? '')) || String(r.params?.competency ?? '') })}
              {:else}
                {typeof r.params?.count === 'number' ? tn(r.key, r.params.count, r.params as Record<string, string | number>) : t(r.key, r.params ?? {})}
              {/if}
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  {/if}
</div>

<style>
  .plan-head {
    margin-bottom: 6px;
  }
  .plan-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .plan-item {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
  }
  .plan-item:last-child {
    border-bottom: 0;
    padding-bottom: 2px;
  }
  .plan-block {
    font-weight: 620;
  }
  .concepts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin-top: 3px;
  }
  .concept {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .reason {
    margin-top: 2px;
  }
  .rationale {
    margin-top: 10px;
    border-top: 1px solid var(--border);
    padding-top: 8px;
  }
  .rationale summary {
    cursor: pointer;
  }
  .rationale-list {
    margin: 6px 0 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
</style>
