<script lang="ts">
  import { app } from '../state.svelte'
  import { linkAccount, sync, type AccountKind } from '../sync.svelte'
  import { t } from '../i18n/index.svelte'

  interface Props {
    /** Larger, onboarding-style layout. */
    prominent?: boolean
  }
  let { prominent = false }: Props = $props()

  // Offer the platform that is not linked yet.
  let kind = $state<AccountKind>(app.learner.settings.accounts.lichess && !app.learner.settings.accounts.chesscom ? 'chesscom' : 'lichess')
  let username = $state('')
  let localError = $state<string | null>(null)
  const busy = $derived(sync.phase !== 'idle')
  const inputId = $derived('account-user-' + (prominent ? 'p' : 's'))

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    localError = null
    const u = username.trim()
    if (!u) {
      localError = 'sync.error.invalidUser'
      return
    }
    try {
      await linkAccount(kind, u)
      username = ''
    } catch {
      localError = sync.error ?? 'sync.error.network'
    }
  }
</script>

<form class="account-form {prominent ? 'prominent' : ''}" onsubmit={submit}>
  <div class="segmented" role="radiogroup" aria-label={t('account.platform')}>
    <button type="button" role="radio" aria-checked={kind === 'lichess'} class={kind === 'lichess' ? 'on' : ''} onclick={() => (kind = 'lichess')}>Lichess</button>
    <button type="button" role="radio" aria-checked={kind === 'chesscom'} class={kind === 'chesscom' ? 'on' : ''} onclick={() => (kind = 'chesscom')}>Chess.com</button>
  </div>
  <div class="account-row">
    <label class="sr-only" for={inputId}>{t('account.username')}</label>
    <input
      id={inputId}
      class="input"
      type="text"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      placeholder={prominent ? t('account.usernamePlaceholder') : t('account.usernameShort')}
      bind:value={username}
      disabled={busy}
    />
    <button class="btn btn-primary {prominent ? 'btn-lg' : ''}" type="submit" disabled={busy}>
      {sync.phase === 'checking' ? t('account.checking') : t('account.analyze')}
    </button>
  </div>
  {#if localError}
    <p class="small error-text" role="alert">{t(localError)}</p>
  {/if}
  <p class="tiny subtle">{t('account.privacy')}</p>
  {#if app.learner.settings.accounts[kind]}
    <p class="tiny subtle">{t('account.alreadyLinked', { user: app.learner.settings.accounts[kind] ?? '' })}</p>
  {/if}
</form>

<style>
  .account-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .segmented {
    display: inline-flex;
    align-self: flex-start;
    border: 1px solid color-mix(in srgb, var(--muted) 80%, var(--bg));
    border-radius: 999px;
    padding: 3px;
    background: var(--surface);
  }
  .segmented button {
    border: 0;
    background: none;
    border-radius: 999px;
    padding: 6px 14px;
    font-weight: 560;
    font-size: var(--text-label);
    color: var(--muted);
  }
  .segmented button.on {
    background: var(--ink);
    color: var(--surface);
  }
  .account-row {
    display: flex;
    gap: 8px;
  }
  .account-row .input {
    flex: 1;
    min-width: 0;
  }
  .prominent { gap: 12px; }
  .prominent .segmented {
    align-self: stretch;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .prominent .segmented button { flex: 1; border-radius: 5px; min-height: 38px; }
  .prominent .segmented button.on { background: var(--surface); color: var(--accent); box-shadow: 0 1px 3px #0002; }
  .prominent .account-row { flex-direction: column; gap: 12px; }
  .prominent .account-row .input {
    min-height: 48px;
    font-size: var(--text-body);
  }
  .error-text {
    color: var(--danger);
  }
  @media (max-width: 480px) {
    .account-row {
      flex-direction: column;
    }
  }
</style>
