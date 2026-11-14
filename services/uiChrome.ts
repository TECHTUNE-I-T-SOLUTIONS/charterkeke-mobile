/**
 * Lets a screen ask the rider layout to hide its bottom navigation while
 * something full-bleed is on top of it (e.g. the inline map picker), without
 * threading props through the router.
 *
 * Module-level store instead of context on purpose: the bottom navigation is
 * rendered by `app/rider/_layout.tsx`, which is not an ancestor React context
 * the booking screen can write to.
 */

type Listener = (hidden: boolean) => void;

let hidden = false;
const listeners = new Set<Listener>();

export function setRiderBottomNavHidden(next: boolean): void {
  const value = Boolean(next);
  if (hidden === value) return;
  hidden = value;
  listeners.forEach((listener) => {
    try {
      listener(value);
    } catch (error) {
      console.warn('[uiChrome] bottom nav listener failed:', error);
    }
  });
}

export function isRiderBottomNavHidden(): boolean {
  return hidden;
}

export function subscribeRiderBottomNavHidden(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Always clear the flag when the owning screen unmounts. */
export function resetRiderBottomNav(): void {
  setRiderBottomNavHidden(false);
}
