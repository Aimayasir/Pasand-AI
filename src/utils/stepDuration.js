/**
 * Parses cooking durations in recipe step text (e.g. "10 minutes", "1 hour 15 minutes",
 * "2.5 hours", "20-25 mins"). Returns total minutes (number > 0) or null if none found.
 */
export function parseStepDurationMinutes(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return null;

  let totalMinutes = 0;
  let found = false;

  // Match hours (including decimals like "2.5 hours" or "1 hr")
  const hourMatches = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr)\b/g)];
  for (const m of hourMatches) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > 0) {
      totalMinutes += val * 60;
      found = true;
    }
  }

  // Match minutes (take upper or first number in ranges like "10-15 minutes")
  const minMatches = [...s.matchAll(/(\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*(\d+(?:\.\d+)?))?\s*(?:minutes?|mins?|min)\b/g)];
  for (const m of minMatches) {
    const val = Number(m[2] || m[1]);
    if (Number.isFinite(val) && val > 0) {
      totalMinutes += val;
      found = true;
    }
  }

  if (!found || totalMinutes <= 0) return null;
  return Math.round(totalMinutes);
}

export function formatTimerSeconds(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
}
