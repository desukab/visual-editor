/**
 * Free/Pro entitlement seam.
 *
 * This is the single place the app decides what a user is entitled to. Phase 3
 * wires real billing (Play Billing / a license server) behind `isPro` and the
 * render quota; for now both are local, stored next to the editor state.
 *
 * The render service (render-service/) already applies the watermark when a
 * request carries `isPro: false` - the app just needs to forward this flag.
 */
const PRO_KEY = "ve:pro";
const QUOTA_KEY = "ve:renderQuota";

/** Default free-tier render quota. Pro users have no cap (null). */
export const DEFAULT_FREE_RENDER_QUOTA = 3;

export type Entitlement = {
  isPro: boolean;
  /** Remaining free renders this cycle; null when Pro (uncapped). */
  rendersRemaining: number | null;
  /** True when the user must upgrade to render any more this cycle. */
  renderedOut: boolean;
};

function readString(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeString(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.error("entitlements: failed to write", key, error);
  }
}

/** Read the current entitlement from local storage (never throws). */
export async function loadEntitlement(): Promise<Entitlement> {
  const proFlag =
    readString(PRO_KEY) === "true" ||
    (typeof window !== "undefined" &&
      (window as unknown as {VISUAL_EDITOR_PRO?: boolean}).VISUAL_EDITOR_PRO === true);
  const rawQuota = readString(QUOTA_KEY);
  const remaining = rawQuota === null ? DEFAULT_FREE_RENDER_QUOTA : Math.max(0, Number(rawQuota) || 0);
  return {
    isPro: proFlag,
    rendersRemaining: proFlag ? null : remaining,
    renderedOut: !proFlag && remaining <= 0,
  };
}

/** Consume one free render. Returns the updated entitlement. */
export async function consumeRender(): Promise<Entitlement> {
  const current = await loadEntitlement();
  if (current.isPro) return current; // Pro: uncapped.
  const remaining = (current.rendersRemaining ?? DEFAULT_FREE_RENDER_QUOTA) - 1;
  writeString(QUOTA_KEY, String(remaining));
  return {
    isPro: false,
    rendersRemaining: remaining,
    renderedOut: remaining <= 0,
  };
}

/** Set the Pro flag (the transition point real billing will drive in Phase 3). */
export async function setPro(pro: boolean): Promise<void> {
  writeString(PRO_KEY, String(pro));
  if (!pro) writeString(QUOTA_KEY, String(DEFAULT_FREE_RENDER_QUOTA));
}
