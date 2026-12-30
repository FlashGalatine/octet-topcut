// Each renderer receives a detached stage and the octet:update payload.
// The page, controls and provider also validate format names. See docs/THEMING.md
// before extending the three supported views.

import { render as bracket } from './bracket.js';
import { render as grid } from './grid.js';
import { render as list } from './list.js';

export const FORMATS = { bracket, grid, list };

// Resolve the format to render: an explicit override (URL ?format=) wins, else
// the model's own format; anything unrecognized falls back to the list.
export function pickFormat(model, override) {
  const f = String(override || (model && model.format) || 'list').toLowerCase();
  return (f === 'bracket' || f === 'grid' || f === 'list') ? f : 'list';
}
