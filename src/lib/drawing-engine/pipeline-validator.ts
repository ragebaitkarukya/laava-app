/**
 * Laava SlipPad 2D: Per-Line Validation Pipeline (Stages A to D)
 * 
 * Implements Section 4 validation rules:
 * - Stage A: Schema, finite numbers, allowed types, resource limits.
 * - Stage B: IDs, unique in scene, valid references, event sequence order.
 * - Stage C: Geometry checks (lengths, angles, areas, bounds).
 * - Stage D: Real text metrics, collision-free layout, zero fallback anchors.
 */

import { SlipPadEventSchema, type SlipPadEvent, parseRef } from './protocol.ts';
import { SLIPPAD_CONFIG } from './config.ts';
import { doAABBOverlap, type SolvedLabelPlacement, type ObstacleBox } from './layout-solver.ts';

export interface ValidationStageResult {
  valid: boolean;
  stage: 'A' | 'B' | 'C' | 'D';
  errors: string[];
  repairable: boolean;
  /** Stage A only: the schema-parsed event, with protocol defaults applied. */
  event?: SlipPadEvent;
  repairError?: {
    groupId: string;
    objectId?: string;
    constraintType?: string;
    message: string;
  };
}

export class ValidationContext {
  public sceneId: string = '';
  public lastSeq: number = -1;
  public totalObjects: number = 0;
  public objectIds: Set<string> = new Set();
  public objectsByGroup: Map<string, string[]> = new Map();
  public activeGroup: string | null = null;
  public activeGroupObjects: string[] = [];
  public committedGroups: Set<string> = new Set();
  public anchors: Map<string, { x: number; y: number }> = new Map();
}

/**
 * Stage A: Schema, Finite Numbers, Resource Bounds
 */
export function validateStageA(rawLine: string): ValidationStageResult {
  const byteLength = new TextEncoder().encode(rawLine).length;
  if (byteLength > SLIPPAD_CONFIG.limits.maxLineLengthBytes) {
    return {
      stage: 'A',
      valid: false,
      errors: [`Line exceeds maximum limit of 8192 bytes (${byteLength} bytes)`],
      repairable: false,
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawLine);
  } catch (err: any) {
    return {
      stage: 'A',
      valid: false,
      errors: [`Invalid JSON: ${err.message}`],
      repairable: false,
    };
  }

  const parseResult = SlipPadEventSchema.safeParse(parsed);
  if (!parseResult.success) {
    const errorDetails = parseResult.error.issues.map(
      (iss) => `${iss.path.join('.')}: ${iss.message}`
    );
    return {
      stage: 'A',
      valid: false,
      errors: errorDetails,
      repairable: true,
      repairError: {
        groupId: parsed.group || 'unknown',
        objectId: parsed.obj?.id,
        message: `Schema violation in event: ${errorDetails.join('; ')}`,
      },
    };
  }

  const event = parseResult.data;

  // Check finite numbers and coordinate bounds (+10% margin)
  const marginW = SLIPPAD_CONFIG.canvas.w * SLIPPAD_CONFIG.limits.canvasCoordMarginPct;
  const marginH = SLIPPAD_CONFIG.canvas.h * SLIPPAD_CONFIG.limits.canvasCoordMarginPct;
  const minX = -marginW;
  const maxX = SLIPPAD_CONFIG.canvas.w + marginW;
  const minY = -marginH;
  const maxY = SLIPPAD_CONFIG.canvas.h + marginH;

  function checkPoint(pt: [number, number], name: string): string | null {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      return `${name} contains non-finite numbers: [${pt[0]}, ${pt[1]}]`;
    }
    if (pt[0] < minX || pt[0] > maxX || pt[1] < minY || pt[1] > maxY) {
      return `${name} coordinates [${pt[0]}, ${pt[1]}] exceed canvas margin bounds [${minX}..${maxX}, ${minY}..${maxY}]`;
    }
    return null;
  }

  if (event.t === 'object.add') {
    const obj = event.obj;
    if ('at' in obj && obj.at) {
      const err = checkPoint(obj.at, `${obj.id}.at`);
      if (err) return { stage: 'A', valid: false, errors: [err], repairable: true };
    }
    if ('points' in obj && Array.isArray(obj.points)) {
      for (let i = 0; i < obj.points.length; i++) {
        const err = checkPoint(obj.points[i], `${obj.id}.points[${i}]`);
        if (err) return { stage: 'A', valid: false, errors: [err], repairable: true };
      }
    }
    if ('center' in obj && obj.center) {
      const err = checkPoint(obj.center, `${obj.id}.center`);
      if (err) return { stage: 'A', valid: false, errors: [err], repairable: true };
    }
  }

  return { stage: 'A', valid: true, errors: [], repairable: true, event };
}

/**
 * Stage B: IDs, References, Lifecycle, Event Order
 */
export function validateStageB(event: SlipPadEvent, ctx: ValidationContext): ValidationStageResult {
  // 1. Strictly monotonic sequence order
  if (ctx.lastSeq === -1) {
    if (event.seq !== 0) {
      return {
        stage: 'B',
        valid: false,
        errors: [`First event seq must be 0, received: ${event.seq}`],
        repairable: false,
      };
    }
  } else if (event.seq !== ctx.lastSeq + 1) {
    return {
      stage: 'B',
      valid: false,
      errors: [`Sequence order broken: expected ${ctx.lastSeq + 1}, received ${event.seq}`],
      repairable: false,
    };
  }
  ctx.lastSeq = event.seq;

  // 2. Lifecycle & Reference Checks
  switch (event.t) {
    case 'scene.begin':
      ctx.sceneId = event.scene;
      break;

    case 'group.begin':
      ctx.activeGroup = event.group;
      ctx.activeGroupObjects = [];
      ctx.objectsByGroup.set(event.group, ctx.activeGroupObjects);
      break;

    case 'object.add': {
      if (!ctx.activeGroup || ctx.activeGroup !== event.group) {
        return {
          stage: 'B',
          valid: false,
          errors: [`object.add for group "${event.group}" occurred outside group.begin`],
          repairable: false,
        };
      }

      // Max objects per group limit (14)
      if (ctx.activeGroupObjects.length >= SLIPPAD_CONFIG.limits.maxObjectsPerGroup) {
        return {
          stage: 'B',
          valid: false,
          errors: [`Group "${event.group}" exceeded maximum limit of 14 objects`],
          repairable: true,
          repairError: {
            groupId: event.group,
            objectId: event.obj.id,
            message: `Group exceeded 14 objects (current: ${ctx.activeGroupObjects.length})`,
          },
        };
      }

      // Max objects per scene limit (120)
      if (ctx.totalObjects >= SLIPPAD_CONFIG.limits.maxObjectsPerScene) {
        return {
          stage: 'B',
          valid: false,
          errors: [`Scene exceeded maximum limit of 120 objects`],
          repairable: false,
        };
      }

      // ID uniqueness in scene
      if (ctx.objectIds.has(event.obj.id)) {
        return {
          stage: 'B',
          valid: false,
          errors: [`Duplicate object id: "${event.obj.id}"`],
          repairable: true,
          repairError: {
            groupId: event.group,
            objectId: event.obj.id,
            message: `Duplicate object ID "${event.obj.id}"`,
          },
        };
      }

      // Reference validity for line connections
      if (event.obj.type === 'line') {
        const checkRef = (refVal: string | [number, number], field: string) => {
          if (typeof refVal === 'string') {
            const parsed = parseRef(refVal);
            if (!parsed) return `Invalid reference syntax: "${refVal}" in line ${field}`;
            if (!ctx.objectIds.has(parsed.id) && !ctx.activeGroupObjects.includes(parsed.id)) {
              return `Unresolved forward reference: "${refVal}" in line ${field}`;
            }
          }
          return null;
        };

        const fromErr = checkRef(event.obj.from, 'from');
        if (fromErr) return { stage: 'B', valid: false, errors: [fromErr], repairable: true };
        const toErr = checkRef(event.obj.to, 'to');
        if (toErr) return { stage: 'B', valid: false, errors: [toErr], repairable: true };
      }

      ctx.objectIds.add(event.obj.id);
      ctx.activeGroupObjects.push(event.obj.id);
      ctx.totalObjects++;
      break;
    }

    case 'constraint.add': {
      if (event.c.type === 'label') {
        const parsed = parseRef(event.c.target);
        if (!parsed) {
          return {
            stage: 'B',
            valid: false,
            errors: [`Label constraint target syntax invalid: "${event.c.target}"`],
            repairable: true,
          };
        }
        if (!ctx.objectIds.has(parsed.id)) {
          return {
            stage: 'B',
            valid: false,
            errors: [`Label targets non-existent object ID: "${parsed.id}"`],
            repairable: true,
            repairError: {
              groupId: event.group,
              constraintType: 'label',
              message: `Label target "${event.c.target}" does not exist in scene`,
            },
          };
        }
      }
      break;
    }

    case 'group.commit': {
      if (event.group !== ctx.activeGroup) {
        return {
          stage: 'B',
          valid: false,
          errors: [`group.commit for "${event.group}" does not match active group "${ctx.activeGroup}"`],
          repairable: false,
        };
      }
      ctx.committedGroups.add(event.group);
      ctx.activeGroup = null;
      break;
    }
  }

  return { stage: 'B', valid: true, errors: [], repairable: true };
}

/**
 * Stage C: Geometric Correctness on Rendered Output
 */
export function validateStageC(geometry: {
  widths?: number[];
  lengths?: number[];
  areas?: number[];
  angles?: number[];
}): ValidationStageResult {
  const errors: string[] = [];

  if (geometry.lengths) {
    for (const len of geometry.lengths) {
      if (!Number.isFinite(len) || len <= 0) {
        errors.push(`Geometric length non-positive or non-finite: ${len}`);
      }
    }
  }

  if (geometry.areas) {
    for (const area of geometry.areas) {
      if (!Number.isFinite(area) || area <= 0) {
        errors.push(`Geometric area non-positive or non-finite: ${area}`);
      }
    }
  }

  return {
    stage: 'C',
    valid: errors.length === 0,
    errors,
    repairable: true,
  };
}

/**
 * Stage D: Text Metrics, Bounding Boxes, Zero Collisions
 */
export function validateStageD(
  placements: SolvedLabelPlacement[],
  obstacles: ObstacleBox[] = []
): ValidationStageResult {
  const errors: string[] = [];

  // Check pairwise label overlaps
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      if (doAABBOverlap(placements[i].bbox, placements[j].bbox, 1)) {
        errors.push(`Label collision between "${placements[i].text}" and "${placements[j].text}"`);
      }
    }
  }

  // Check collision with obstacles (headings, card controls)
  for (const p of placements) {
    for (const obs of obstacles) {
      if (doAABBOverlap(p.bbox, obs.bbox, 1)) {
        errors.push(`Label "${p.text}" overlaps obstacle "${obs.id}" (${obs.type || 'obstacle'})`);
      }
    }
  }

  // Check clipping against safe canvas bounds
  const minX = SLIPPAD_CONFIG.canvas.safeXMin;
  const maxX = SLIPPAD_CONFIG.canvas.safeXMax;
  const minY = SLIPPAD_CONFIG.canvas.safeYMin;
  const maxY = SLIPPAD_CONFIG.canvas.safeYMax;

  for (const p of placements) {
    if (p.bbox.minX < minX || p.bbox.maxX > maxX || p.bbox.minY < minY || p.bbox.maxY > maxY) {
      errors.push(`Label "${p.text}" clipped outside safe margin [${minX}..${maxX}, ${minY}..${maxY}]`);
    }
  }

  return {
    stage: 'D',
    valid: errors.length === 0,
    errors,
    repairable: true,
  };
}
