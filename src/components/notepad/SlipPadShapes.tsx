/**
 * Laava SlipPad 2D: SVG for one committed group (objects, then solved labels).
 *
 * Groups are frozen once committed, so each layer is memoised on its group
 * object and React never re-renders it while the rAF loop animates it.
 * Animated nodes carry `anim-stroke` / `anim-text` (fills: `anim-fill`, placed
 * just before their outline); the canvas discovers them in document order to
 * build the playback queue.
 */

import { memo } from 'react';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';
import { handRoundedRect, handEllipse, handPolyline, handPathD, toPathD } from '../../lib/drawing-engine/hand.ts';

/** Dots and small markers stay true circles; only circles big enough to read as drawn are traced by hand. */
const MIN_HAND_RADIUS = 6;
import type { CommittedGroup, RenderObject } from '../../lib/drawing-engine/scene-assembler.ts';
import type { SolvedLabelPlacement } from '../../lib/drawing-engine/layout-solver.ts';

const HANDWRITING = { fontFamily: "'Patrick Hand', 'Caveat', cursive, sans-serif" };
const HIDDEN = { opacity: 0 };

export const SceneGroupLayer = memo(function SceneGroupLayer({ group }: { group: CommittedGroup }) {
  return (
    <g data-group={group.id}>
      {group.objects.map((obj) => (
        <SceneObjectShape key={obj.id} obj={obj} />
      ))}
      {group.labels.map((lbl) => (
        <SolvedLabel key={lbl.id} lbl={lbl} />
      ))}
    </g>
  );
});

const DASH: Record<string, string | undefined> = { solid: undefined, dashed: '6 5', dotted: '1.5 4', dashdot: '6 4 1.5 4' };
const markers = (arrow: string | undefined) => ({
  markerEnd: arrow === 'end' || arrow === 'both' ? 'url(#arr-end)' : undefined,
  markerStart: arrow === 'start' || arrow === 'both' ? 'url(#arr-end)' : undefined,
});
/** Text is ink by default; muted roles read as secondary, a few roles keep their colour. */
function textFill(role: RenderObject['role']): string {
  if (role === 'context') return '#6B7280';
  if (role === 'error' || role === 'output' || role === 'emphasis') return SLIPPAD_CONFIG.palette[role];
  return SLIPPAD_CONFIG.palette.darkInk;
}
const TEXT_PX = { h1: SLIPPAD_CONFIG.tokens.fontSizeH1, h2: 20, label: SLIPPAD_CONFIG.tokens.fontSizeLabel, note: 14 };

function SceneObjectShape({ obj }: { obj: RenderObject }) {
  const stroke = SLIPPAD_CONFIG.palette[obj.role] || SLIPPAD_CONFIG.palette.primary;

  switch (obj.type) {
    case 'line': {
      const isEmphasized = obj.role === 'emphasis';
      const isContext = obj.role === 'context';
      return (
        <line
          id={obj.id}
          x1={obj.from[0]}
          y1={obj.from[1]}
          x2={obj.to[0]}
          y2={obj.to[1]}
          stroke={stroke}
          strokeWidth={isEmphasized ? 2.5 : isContext ? 1.0 : obj.width || 1.5}
          strokeOpacity={isContext ? 0.65 : 1.0}
          strokeLinecap="round"
          strokeDasharray={DASH[obj.dash]}
          {...markers(obj.arrow)}
          className="anim-stroke"
        />
      );
    }

    case 'ellipse': {
      const [cx, cy] = obj.center;
      const isEmphasized = obj.role === 'emphasis';
      return (
        <g>
          {obj.fill && (
            <ellipse cx={cx} cy={cy} rx={obj.rx} ry={obj.ry} fill={stroke} fillOpacity={obj.role === 'output' ? 0.35 : 0.2} className="anim-fill" style={HIDDEN} />
          )}
          {obj.rough && obj.rx >= MIN_HAND_RADIUS ? (
            <path
              id={obj.id}
              d={toPathD(handEllipse(cx, cy, obj.rx, obj.ry, obj.id, 0.02))}
              stroke={stroke}
              strokeWidth={isEmphasized ? 2.5 : 1.6}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-stroke"
            />
          ) : (
            <ellipse
              id={obj.id}
              cx={cx}
              cy={cy}
              rx={obj.rx}
              ry={obj.ry}
              stroke={stroke}
              strokeWidth={isEmphasized ? 2.5 : 1.5}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-stroke"
            />
          )}
          {isEmphasized && (
            <ellipse cx={cx} cy={cy} rx={obj.rx + 3} ry={obj.ry + 3} stroke={stroke} strokeWidth={1.2} fill="none" strokeDasharray="2 2" opacity={0.8} />
          )}
        </g>
      );
    }

    case 'rect': {
      const [x, y] = obj.at;
      const [w, h] = obj.size;
      return (
        <g>
          {obj.fill && (
            <rect x={x} y={y} width={w} height={h} rx={obj.radius || 4} fill={stroke} fillOpacity={0.12} className="anim-fill" style={HIDDEN} />
          )}
          {obj.rough ? (
            // Hand-drawn outline over the crisp fill.
            <path
              id={obj.id}
              d={toPathD(handRoundedRect(x, y, w, h, obj.radius || 4, obj.id))}
              stroke={stroke}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-stroke"
            />
          ) : (
            <rect
              id={obj.id}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={obj.radius || 4}
              stroke={stroke}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-stroke"
            />
          )}
          {obj.text && (
            <text
              id={`text-${obj.id}`}
              x={x + w / 2}
              y={y + h / 2 + 5}
              textAnchor="middle"
              fontSize={SLIPPAD_CONFIG.tokens.fontSizeLabel}
              fontWeight="600"
              fill={SLIPPAD_CONFIG.palette.darkInk}
              className="anim-text font-handwriting"
              style={HANDWRITING}
            >
              {obj.text}
            </text>
          )}
        </g>
      );
    }

    case 'polyline':
    case 'polygon': {
      const points = obj.points.map((p) => `${p[0]},${p[1]}`).join(' ');
      const Tag = obj.type;
      if (obj.rough) {
        // The fill stays the exact figure; the outline is traced by hand over it.
        return (
          <g>
            {obj.fill && <polygon points={points} fill={stroke} fillOpacity={0.15} stroke="none" className="anim-fill" style={HIDDEN} />}
            <path
              id={obj.id}
              d={toPathD(handPolyline(obj.points as [number, number][], obj.id, obj.type === 'polygon'))}
              stroke={stroke}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-stroke"
            />
          </g>
        );
      }
      return (
        <Tag
          id={obj.id}
          points={points}
          stroke={stroke}
          strokeWidth={2}
          fill={obj.fill ? stroke : 'none'}
          fillOpacity={obj.fill ? 0.15 : 0}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="anim-stroke"
        />
      );
    }

    case 'path':
      // A filled path is two elements, like rects and ellipses: the fill fades in
      // once its outline is nearly drawn, instead of appearing before the pen.
      return (
        <g>
          {obj.fill && (
            <path d={obj.d} fill={stroke} fillOpacity={obj.fillOpacity ?? 0.15} stroke="none" className="anim-fill" style={HIDDEN} />
          )}
          <path
            id={obj.id}
            d={(obj.rough && handPathD(obj.d, obj.id)) || obj.d}
            stroke={stroke}
            strokeWidth={obj.width || 2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={DASH[obj.dash]}
            {...markers(obj.arrow)}
            className="anim-stroke"
          />
        </g>
      );

    case 'text': {
      const isH1 = obj.size === 'h1';
      return (
        <text
          id={obj.id}
          x={obj.at[0]}
          y={obj.at[1]}
          textAnchor={obj.anchor || 'start'}
          fontSize={obj.px ?? TEXT_PX[obj.size]}
          fontWeight={obj.bold || isH1 ? '700' : '500'}
          fill={textFill(obj.role)}
          className={`anim-text font-handwriting ${isH1 ? 'text-h1' : ''}`}
          style={HANDWRITING}
          data-ms={obj.ms}
        >
          {obj.text}
        </text>
      );
    }

    default:
      // curve, tube, blob, plot, angle, rightAngle, check, badge, marker: not rendered yet.
      return null;
  }
}

function SolvedLabel({ lbl }: { lbl: SolvedLabelPlacement }) {
  return (
    <g>
      {lbl.leaderPath && <path d={lbl.leaderPath} stroke="#94A3B8" strokeWidth="1.2" strokeDasharray="3 3" fill="none" className="anim-stroke" />}
      {lbl.anchorDot && <circle cx={lbl.anchorDot.x} cy={lbl.anchorDot.y} r="2.5" fill={SLIPPAD_CONFIG.palette.primary} />}
      {lbl.keyBadge && (
        <g>
          <circle cx={lbl.keyBadge.x} cy={lbl.keyBadge.y} r="8" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
          <text x={lbl.keyBadge.x} y={lbl.keyBadge.y + 3.5} fontSize="10" fontWeight="700" fill="#1D4ED8" textAnchor="middle" className="font-handwriting select-none" style={HANDWRITING}>
            {lbl.keyBadge.number}
          </text>
        </g>
      )}
      {lbl.halo && <rect x={lbl.halo.x} y={lbl.halo.y} width={lbl.halo.w} height={lbl.halo.h} rx="3" fill={lbl.halo.fill} />}
      <text
        id={lbl.id}
        x={lbl.x}
        y={lbl.y}
        textAnchor={lbl.textAnchor}
        fontSize={lbl.fontSize}
        fontWeight="600"
        fill={lbl.color || SLIPPAD_CONFIG.palette.darkInk}
        className="anim-text font-handwriting"
        style={HANDWRITING}
      >
        {lbl.text}
      </text>
    </g>
  );
}
