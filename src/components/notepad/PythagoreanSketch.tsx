import React, { useMemo } from 'react';

interface PythagoreanSketchProps {
  strokeProgress: number; // 0 to 1
  inkColor?: string;
  className?: string;
}

/**
 * Generate an authentic wobbly hand-sketched line path between two points.
 */
function sketchLine(x1: number, y1: number, x2: number, y2: number, seed: number = 0): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const perpX = -(y2 - y1);
  const perpY = x2 - x1;
  const len = Math.hypot(perpX, perpY) || 1;
  const wobble = (((seed * 17) % 7) - 3) * 0.7;
  const cx = mx + (perpX / len) * wobble;
  const cy = my + (perpY / len) * wobble;

  return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
}

export const PythagoreanSketch: React.FC<PythagoreanSketchProps> = ({
  strokeProgress,
  inkColor = '#1e3a8a',
  className = '',
}) => {
  // Geometric coordinates for 3:4:5 right triangle (compact & centered)
  // Right angle vertex C at (112, 112)
  const C = { x: 112, y: 112 };
  const A = { x: 172, y: 112 }; // Leg a = 60px (4 units)
  const B = { x: 112, y: 67 };  // Leg b = 45px (3 units)

  // Square a (downwards from leg a: 60x60)
  const sqA = {
    c1: A,
    c2: { x: 172, y: 172 },
    c3: { x: 112, y: 172 },
    c4: C,
  };

  // Square b (to left from leg b: 45x45)
  const sqB = {
    c1: C,
    c2: B,
    c3: { x: 67, y: 67 },
    c4: { x: 67, y: 112 },
  };

  // Square c (hypotenuse normal pointing up-right: 75x75)
  // Vector B(112, 67) -> A(172, 112) is (60, 45). Normal is (45, -60).
  const sqC = {
    c1: B,
    c2: { x: 157, y: 7 },
    c3: { x: 217, y: 52 },
    c4: A,
  };

  // Paths
  const paths = useMemo(() => {
    return {
      // Triangle legs
      legA: sketchLine(C.x, C.y, A.x, A.y, 1),
      legB: sketchLine(C.x, C.y, B.x, B.y, 2),
      hypotenuse: sketchLine(B.x, B.y, A.x, A.y, 3),

      // Right angle square
      rightAngle: `M ${C.x} ${C.y - 9} L ${C.x + 9} ${C.y - 9} L ${C.x + 9} ${C.y}`,

      // Square on a (bottom)
      sqAPath: `
        M ${sqA.c4.x} ${sqA.c4.y}
        L ${sqA.c1.x} ${sqA.c1.y}
        L ${sqA.c2.x} ${sqA.c2.y}
        L ${sqA.c3.x} ${sqA.c3.y}
        Z
      `.replace(/\s+/g, ' ').trim(),

      // Square on b (left)
      sqBPath: `
        M ${sqB.c1.x} ${sqB.c1.y}
        L ${sqB.c2.x} ${sqB.c2.y}
        L ${sqB.c3.x} ${sqB.c3.y}
        L ${sqB.c4.x} ${sqB.c4.y}
        Z
      `.replace(/\s+/g, ' ').trim(),

      // Square on c (diagonal)
      sqCPath: `
        M ${sqC.c1.x} ${sqC.c1.y}
        L ${sqC.c2.x} ${sqC.c2.y}
        L ${sqC.c3.x} ${sqC.c3.y}
        L ${sqC.c4.x} ${sqC.c4.y}
        Z
      `.replace(/\s+/g, ' ').trim(),
    };
  }, []);

  // Dashoffset calculations
  const getOffset = (thresholdStart: number, thresholdEnd: number, totalLen: number = 300) => {
    if (strokeProgress <= thresholdStart) return totalLen;
    if (strokeProgress >= thresholdEnd) return 0;
    const p = (strokeProgress - thresholdStart) / (thresholdEnd - thresholdStart);
    return totalLen * (1 - p);
  };

  return (
    <div className={`relative w-full overflow-hidden select-none shrink-0 ${className}`}>
      <svg
        className="w-full shrink-0"
        style={{ minHeight: '185px', height: '185px' }}
        viewBox="0 0 380 185"
        fill="none"
      >
        <defs>
          <pattern id="hatchA" width="7" height="7" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="7" stroke={inkColor} strokeWidth="0.8" opacity="0.3" />
          </pattern>
          <pattern id="hatchB" width="7" height="7" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="7" stroke={inkColor} strokeWidth="0.8" opacity="0.3" />
          </pattern>
          <pattern id="hatchC" width="6" height="6" patternTransform="rotate(30 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#059669" strokeWidth="0.9" opacity="0.35" />
          </pattern>
        </defs>

        {/* ── 1. Square on Leg a (Area a² = 16) ── */}
        <g opacity={strokeProgress > 0.25 ? 1 : 0} className="transition-opacity duration-300">
          <path
            d={paths.sqAPath}
            fill="#FEF3C7"
            fillOpacity={strokeProgress > 0.4 ? 0.45 : 0}
            stroke={inkColor}
            strokeWidth="1.5"
            strokeDasharray="260"
            strokeDashoffset={getOffset(0.25, 0.45, 260)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {strokeProgress > 0.4 && <path d={paths.sqAPath} fill="url(#hatchA)" />}
          {strokeProgress > 0.45 && (
            <text
              x="142"
              y="146"
              textAnchor="middle"
              fill={inkColor}
              fontSize="13"
              fontWeight="bold"
              fontFamily="'Caveat', cursive"
            >
              a² = 16
            </text>
          )}
        </g>

        {/* ── 2. Square on Leg b (Area b² = 9) ── */}
        <g opacity={strokeProgress > 0.35 ? 1 : 0} className="transition-opacity duration-300">
          <path
            d={paths.sqBPath}
            fill="#E0F2FE"
            fillOpacity={strokeProgress > 0.5 ? 0.5 : 0}
            stroke={inkColor}
            strokeWidth="1.5"
            strokeDasharray="200"
            strokeDashoffset={getOffset(0.35, 0.55, 200)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {strokeProgress > 0.5 && <path d={paths.sqBPath} fill="url(#hatchB)" />}
          {strokeProgress > 0.55 && (
            <text
              x="90"
              y="93"
              textAnchor="middle"
              fill={inkColor}
              fontSize="13"
              fontWeight="bold"
              fontFamily="'Caveat', cursive"
            >
              b² = 9
            </text>
          )}
        </g>

        {/* ── 3. Square on Hypotenuse c (Area c² = 25) ── */}
        <g opacity={strokeProgress > 0.45 ? 1 : 0} className="transition-opacity duration-300">
          <path
            d={paths.sqCPath}
            fill="#D1FAE5"
            fillOpacity={strokeProgress > 0.6 ? 0.55 : 0}
            stroke="#059669"
            strokeWidth="1.6"
            strokeDasharray="300"
            strokeDashoffset={getOffset(0.45, 0.65, 300)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {strokeProgress > 0.6 && <path d={paths.sqCPath} fill="url(#hatchC)" />}
          {strokeProgress > 0.65 && (
            <text
              x="167"
              y="63"
              textAnchor="middle"
              fill="#065F46"
              fontSize="14"
              fontWeight="bold"
              fontFamily="'Caveat', cursive"
            >
              c² = 25
            </text>
          )}
        </g>

        {/* ── 4. Right Triangle Interior Fill ── */}
        <polygon
          points={`${C.x},${C.y} ${A.x},${A.y} ${B.x},${B.y}`}
          fill="#FFFBEB"
          fillOpacity={strokeProgress > 0.2 ? 0.75 : 0}
          className="transition-opacity duration-300"
        />

        {/* ── 5. Right Triangle Legs (Drawn with Real Vector Curves) ── */}
        {/* Leg a (Base) */}
        <path
          d={paths.legA}
          stroke={inkColor}
          strokeWidth="2.2"
          strokeDasharray="70"
          strokeDashoffset={getOffset(0.0, 0.15, 70)}
          strokeLinecap="round"
        />
        {strokeProgress > 0.15 && (
          <text
            x="142"
            y="108"
            textAnchor="middle"
            fill={inkColor}
            fontSize="13"
            fontWeight="bold"
            fontFamily="'Caveat', cursive"
          >
            a = 4
          </text>
        )}

        {/* Leg b (Height) */}
        <path
          d={paths.legB}
          stroke={inkColor}
          strokeWidth="2.2"
          strokeDasharray="50"
          strokeDashoffset={getOffset(0.15, 0.25, 50)}
          strokeLinecap="round"
        />
        {strokeProgress > 0.25 && (
          <text
            x="122"
            y="89"
            fill={inkColor}
            fontSize="13"
            fontWeight="bold"
            fontFamily="'Caveat', cursive"
          >
            b = 3
          </text>
        )}

        {/* Hypotenuse c */}
        <path
          d={paths.hypotenuse}
          stroke="#C45E3B"
          strokeWidth="2.4"
          strokeDasharray="90"
          strokeDashoffset={getOffset(0.25, 0.35, 90)}
          strokeLinecap="round"
        />
        {strokeProgress > 0.35 && (
          <text
            x="148"
            y="85"
            fill="#B91C1C"
            fontSize="14"
            fontWeight="bold"
            fontFamily="'Caveat', cursive"
            transform="rotate(37 148 85)"
          >
            c = 5
          </text>
        )}

        {/* Right Angle 90° Mark */}
        {strokeProgress > 0.25 && (
          <path
            d={paths.rightAngle}
            stroke={inkColor}
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
          />
        )}

        {/* ── 6. Hand-Drawn Formula Card & Proof Arithmetic (Right Side) ── */}
        <g opacity={strokeProgress > 0.65 ? 1 : 0} className="transition-opacity duration-300">
          <rect
            x="242"
            y="12"
            width="128"
            height="158"
            rx="8"
            fill="#FFFDF7"
            stroke="#4A5568"
            strokeWidth="1.4"
            strokeDasharray="4 2"
          />
          <text
            x="306"
            y="30"
            textAnchor="middle"
            fill="#64748B"
            fontSize="9"
            fontFamily="monospace"
            letterSpacing="1"
          >
            THEOREM PROOF
          </text>

          {/* Golden Equation */}
          <text
            x="306"
            y="56"
            textAnchor="middle"
            fill="#1E293B"
            fontSize="21"
            fontWeight="bold"
            fontFamily="'Caveat', cursive"
          >
            a² + b² = c²
          </text>

          {/* Underline wave */}
          <path
            d="M 264 62 Q 285 60 306 64 T 348 62"
            stroke="#C45E3B"
            strokeWidth="1.8"
            fill="none"
            strokeLinecap="round"
          />

          {/* Numerical Evaluation */}
          <text
            x="306"
            y="85"
            textAnchor="middle"
            fill="#334155"
            fontSize="15"
            fontFamily="'Caveat', cursive"
          >
            4² + 3² = 5²
          </text>

          <text
            x="306"
            y="107"
            textAnchor="middle"
            fill="#059669"
            fontSize="16"
            fontWeight="bold"
            fontFamily="'Caveat', cursive"
          >
            16 + 9 = 25 ✓
          </text>

          <text
            x="306"
            y="128"
            textAnchor="middle"
            fill="#64748B"
            fontSize="12"
            fontFamily="'Caveat', cursive"
          >
            Area A + Area B = Area C
          </text>

          <text
            x="306"
            y="148"
            textAnchor="middle"
            fill="#7C2D12"
            fontSize="11"
            fontFamily="'Caveat', cursive"
          >
            c = √(a² + b²) = 5
          </text>
        </g>
      </svg>
    </div>
  );
};
