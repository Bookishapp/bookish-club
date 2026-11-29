// Public project key shared with Kres Financial. Each event is tagged by the loader.
export const POSTHOG_KEY = "phc_Adk7YRhZvMTTiF9TcV75FUU9BqvvBfwYgVtCPNe8aPBu";
export function analyticsTag(base = '') {
  if (!/^phc_\w+$/.test(POSTHOG_KEY)) throw new Error('PostHog project key missing');
  return `<script src="${base}/js/posthog.js" data-key="${POSTHOG_KEY}" data-host="https://us.i.posthog.com" defer></script>`;
}
