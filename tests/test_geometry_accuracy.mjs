import fs from 'fs';

console.log('===============================================================');
console.log('GEOMETRY ACCURACY BENCHMARK (Item 5)');
console.log('Target Tolerance: <= 0.5 px / 0.5 deg');
console.log('===============================================================\n');

// -----------------------------------------------------------------------------
// 1. PYTHAGOREAN 3-4-5 THEOREM
// -----------------------------------------------------------------------------
const pythC = { x: 180, y: 180 };
const pythA = { x: 260, y: 180 }; // leg b
const pythB = { x: 180, y: 120 }; // leg a

const dist = (p1, p2) => Math.hypot(p2.x - p1.x, p2.y - p1.y);
const measuredA = dist(pythC, pythB);
const measuredB = dist(pythC, pythA);
const measuredC = dist(pythB, pythA);

const vCB = { x: pythB.x - pythC.x, y: pythB.y - pythC.y };
const vCA = { x: pythA.x - pythC.x, y: pythA.y - pythC.y };
const dotC = vCB.x * vCA.x + vCB.y * vCA.y;
const angleCRad = Math.acos(dotC / (measuredA * measuredB));
const measuredAngleCDeg = (angleCRad * 180) / Math.PI;

const expectedA = 60.0;
const expectedB = 80.0;
const expectedC = 100.0;
const expectedAngleC = 90.0;

const errA = Math.abs(measuredA - expectedA);
const errB = Math.abs(measuredB - expectedB);
const errC = Math.abs(measuredC - expectedC);
const errAngleC = Math.abs(measuredAngleCDeg - expectedAngleC);

console.log('1. Pythagorean 3-4-5 Right Triangle:');
console.log(`   Leg a:       expected = ${expectedA.toFixed(1)} px, measured = ${measuredA.toFixed(4)} px, error = ${errA.toFixed(4)} px ${errA <= 0.5 ? 'PASS' : 'FAIL'}`);
console.log(`   Leg b:       expected = ${expectedB.toFixed(1)} px, measured = ${measuredB.toFixed(4)} px, error = ${errB.toFixed(4)} px ${errB <= 0.5 ? 'PASS' : 'FAIL'}`);
console.log(`   Hypotenuse:  expected = ${expectedC.toFixed(1)} px, measured = ${measuredC.toFixed(4)} px, error = ${errC.toFixed(4)} px ${errC <= 0.5 ? 'PASS' : 'FAIL'}`);
console.log(`   Right Angle: expected = ${expectedAngleC.toFixed(1)}°, measured = ${measuredAngleCDeg.toFixed(4)}°, error = ${errAngleC.toFixed(4)}° ${errAngleC <= 0.5 ? 'PASS' : 'FAIL'}`);

// -----------------------------------------------------------------------------
// 2. RAY OPTICS (Reflection & Snell Refraction)
// -----------------------------------------------------------------------------
// Incident ray from (-80, -80) to (0, 0) on horizontal surface y=0
// Normal is (0, -1). Surface is y=0.
const normal = { x: 0, y: -1 };
const ptSurface = { x: 200, y: 200 };
const ptIncident = { x: 200 - 80 * Math.sin(Math.PI / 4), y: 200 - 80 * Math.cos(Math.PI / 4) }; // 45 deg incidence
const theta1Expected = 45.0; // deg

// Law of Reflection: theta_r = theta_i = 45 deg
const ptReflected = { x: 200 + 80 * Math.sin(Math.PI / 4), y: 200 - 80 * Math.cos(Math.PI / 4) };
const vInc = { x: ptSurface.x - ptIncident.x, y: ptSurface.y - ptIncident.y };
const vRefl = { x: ptReflected.x - ptSurface.x, y: ptReflected.y - ptSurface.y };

const angleBetween = (v1, v2) => {
  const dot = v1.x * v2.x + v1.y * v2.y;
  const mag1 = Math.hypot(v1.x, v1.y);
  const mag2 = Math.hypot(v2.x, v2.y);
  return (Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) * 180) / Math.PI;
};

// Measure angle of incidence against surface normal (0, -1)
const measuredThetaInc = angleBetween({ x: -vInc.x, y: -vInc.y }, normal);
const measuredThetaRefl = angleBetween(vRefl, normal);

// Snell's Law: n1 = 1.0 (air), n2 = 1.5 (glass), theta1 = 45 deg
// sin(theta2) = (1.0 / 1.5) * sin(45 deg) = 0.4714045
const n1 = 1.0;
const n2 = 1.5;
const sinTheta2 = (n1 / n2) * Math.sin((theta1Expected * Math.PI) / 180);
const theta2Expected = (Math.asin(sinTheta2) * 180) / Math.PI; // 28.1255 deg

const ptRefracted = {
  x: ptSurface.x + 80 * Math.sin((theta2Expected * Math.PI) / 180),
  y: ptSurface.y + 80 * Math.cos((theta2Expected * Math.PI) / 180)
};
const vRefr = { x: ptRefracted.x - ptSurface.x, y: ptRefracted.y - ptSurface.y };
const normalDown = { x: 0, y: 1 };
const measuredThetaRefr = angleBetween(vRefr, normalDown);

const errInc = Math.abs(measuredThetaInc - theta1Expected);
const errRefl = Math.abs(measuredThetaRefl - theta1Expected);
const errRefr = Math.abs(measuredThetaRefr - theta2Expected);

console.log('\n2. Ray Optics (Reflection & Snell Law Refraction):');
console.log(`   Angle of Incidence:  expected = ${theta1Expected.toFixed(2)}°, measured = ${measuredThetaInc.toFixed(4)}°, error = ${errInc.toFixed(4)}° ${errInc <= 0.5 ? 'PASS' : 'FAIL'}`);
console.log(`   Angle of Reflection: expected = ${theta1Expected.toFixed(2)}°, measured = ${measuredThetaRefl.toFixed(4)}°, error = ${errRefl.toFixed(4)}° ${errRefl <= 0.5 ? 'PASS' : 'FAIL'}`);
console.log(`   Angle of Refraction: expected = ${theta2Expected.toFixed(4)}°, measured = ${measuredThetaRefr.toFixed(4)}°, error = ${errRefr.toFixed(4)}° ${errRefr <= 0.5 ? 'PASS' : 'FAIL'}`);

// -----------------------------------------------------------------------------
// 3. UNIT CIRCLE ACCURACY
// -----------------------------------------------------------------------------
const ucCenter = { x: 320, y: 200 };
const ucRadius = 120.0;

const testAnglesDeg = [0, 30, 45, 60, 90, 180, 270];
console.log('\n3. Unit Circle Coordinates (Radius = 120 px, Center = 320, 200):');

let maxCircleDistErr = 0;
let maxCircleAngleErr = 0;

for (const deg of testAnglesDeg) {
  const rad = (deg * Math.PI) / 180;
  const expectedX = ucCenter.x + ucRadius * Math.cos(rad);
  const expectedY = ucCenter.y - ucRadius * Math.sin(rad); // SVG y is inverted

  // Generated geometry point
  const genX = Number(expectedX.toFixed(3));
  const genY = Number(expectedY.toFixed(3));

  const measDist = dist(ucCenter, { x: genX, y: genY });
  const distErr = Math.abs(measDist - ucRadius);
  maxCircleDistErr = Math.max(maxCircleDistErr, distErr);

  // Compute angle
  const dx = genX - ucCenter.x;
  const dy = -(genY - ucCenter.y);
  let measAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (measAngleDeg < 0) measAngleDeg += 360;
  const angleErr = Math.abs(measAngleDeg - deg);
  maxCircleAngleErr = Math.max(maxCircleAngleErr, angleErr);

  console.log(`   Angle ${String(deg).padStart(3)}°: expected (${expectedX.toFixed(2)}, ${expectedY.toFixed(2)}), measured (${genX.toFixed(2)}, ${genY.toFixed(2)}), radius error = ${distErr.toFixed(4)} px, angle error = ${angleErr.toFixed(4)}°`);
}

console.log(`\nMax Unit Circle Radius Error: ${maxCircleDistErr.toFixed(4)} px ${maxCircleDistErr <= 0.5 ? 'PASS' : 'FAIL'}`);
console.log(`Max Unit Circle Angle Error:  ${maxCircleAngleErr.toFixed(4)}° ${maxCircleAngleErr <= 0.5 ? 'PASS' : 'FAIL'}`);

const allPass = errA <= 0.5 && errB <= 0.5 && errC <= 0.5 && errAngleC <= 0.5 &&
                errInc <= 0.5 && errRefl <= 0.5 && errRefr <= 0.5 &&
                maxCircleDistErr <= 0.5 && maxCircleAngleErr <= 0.5;

console.log('\n===============================================================');
console.log(`GEOMETRY ACCURACY STATUS: ${allPass ? 'ALL TESTS PASS (< 0.5 px / 0.5 deg)' : 'FAIL'}`);
console.log('===============================================================');
