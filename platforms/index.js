// Provider registry — each module fetches a tournament's TOP CUT (final bracket,
// pools, or standings) and normalizes it into the octet:update model shape:
//
//   name             — short id ("startgg")
//   displayName      — human label
//   implemented      — true when this adapter can load a selected event
//   matches(input)   — returns true if this provider should handle the input
//   parseId(input)   — returns a tournament identifier string, or null
//   fetchTopCut(id, config, originalUrl) honors config.signal when present
//                    — returns Promise<{ tournamentName, state, startAt, format,
//                        bracketType, phaseName, standings[], sets[], groups[] }>
//                      (the normalized model — see docs/PROTOCOL.md).
//
// Order matters for `detectPlatform` — first match wins. URL-host-specific
// providers come first; add any loose bare-string providers last.
//
// start.gg is implemented. Round One and TourneyBot are placeholders.
// Check URL selection, cancellation, normalization and both pages as described
// in docs/THEMING.md before exposing another provider.

import { startgg } from './startgg.js';
import { roundone } from './roundone.js';
import { tourneybot } from './tourneybot.js';

export const PLATFORMS = [startgg, roundone, tourneybot];

export function detectPlatform(input) {
  for (const p of PLATFORMS) {
    if (p.matches(input)) return p;
  }
  return null;
}

export function listSupportedPlatforms() {
  // Recognizing a URL does not guarantee the adapter can return results.
  return PLATFORMS.filter(p => p.implemented).map((p) => ({ name: p.name, displayName: p.displayName }));
}
