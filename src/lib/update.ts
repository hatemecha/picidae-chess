let handler: (() => void) | null = null

export function setUpdateHandler(fn: () => void): void {
  handler = fn
}

/** Activates the waiting service worker and reloads once it takes control. */
export function applyUpdate(): void {
  if (handler) handler()
  else window.location.reload()
}
