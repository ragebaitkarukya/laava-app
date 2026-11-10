/**
 * Repairs for mistakes models make that change nothing about a drawing's
 * meaning, so the line can be kept instead of dropped (a dropped shape also
 * breaks every line and label that points at it). Anything that would change
 * geometry or structure is left for validation to reject.
 *
 * - an unknown `role` (colour only) becomes "primary"
 * - ids and id references written in camelCase are lower-cased, consistently
 *   everywhere an id can appear, so references still match
 */

import { RoleSchema } from './protocol.ts';

type Fields = Record<string, unknown>;

const ROLES = new Set<string>(RoleSchema.options);
/** Object fields that hold an id reference ("box", "box.e", "box@0.5"). */
const REF_FIELDS = ['from', 'to', 'vertex'] as const;

export function repairModelLine(line: Fields): { fields: Fields; repairs: string[] } {
  const repairs: string[] = [];
  const fields: Fields = { ...line };

  const obj = fields.obj;
  if (isRecord(obj)) {
    const next: Fields = { ...obj };
    if (typeof next.role === 'string' && !ROLES.has(next.role)) {
      repairs.push(`role "${next.role}" -> "primary"`);
      next.role = 'primary';
    }
    next.id = lowerId(next.id, repairs);
    for (const key of REF_FIELDS) next[key] = lowerRef(next[key], repairs);
    fields.obj = next;
  }

  if (Array.isArray(fields.ids)) fields.ids = fields.ids.map((id) => lowerId(id, repairs));
  if (isRecord(fields.c)) fields.c = { ...fields.c, target: lowerRef(fields.c.target, repairs) };

  return { fields, repairs };
}

function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function lowerId(value: unknown, repairs: string[]): unknown {
  if (typeof value !== 'string' || value === value.toLowerCase()) return value;
  repairs.push(`id "${value}" -> "${value.toLowerCase()}"`);
  return value.toLowerCase();
}

/** Lower-cases only the id part of a reference; anchor suffixes are already lower case. */
function lowerRef(value: unknown, repairs: string[]): unknown {
  if (typeof value !== 'string') return value;
  const match = value.match(/^([^.@]+)(.*)$/);
  if (!match || match[1] === match[1].toLowerCase()) return value;
  return `${lowerId(match[1], repairs)}${match[2]}`;
}
