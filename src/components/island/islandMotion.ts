/**
 * The island's motion. Its size (and the roundness of its corners) follows a
 * spring, so a change of mind half-way through carries on from the current
 * size and speed instead of restarting. Springs, not durations: that is what
 * lets the island be caught and redirected at any moment without a visible jump.
 *
 * Nothing here lays the page out again. The content of each view sits at its
 * final size from the start; each frame only moves a clipping edge
 * (clip-path) and two transforms.
 */

export interface IslandShape {
  w: number;
  h: number;
  /** Bottom corner radius. */
  r: number;
}

interface Spring {
  stiffness: number;
  damping: number;
}

/**
 * Growing: quick, with the slightest settle (under 2% past its size). Shrinking:
 * critically damped, so it never goes past the target; a 9 px bead has no room
 * to overshoot into. Both arrive within about a third of a second.
 */
export const GROW: Spring = { stiffness: 560, damping: 40 };
export const SHRINK: Spring = { stiffness: 900, damping: 60 };

/** One spring step for one value (semi-implicit Euler; stable at these stiffnesses for steps up to 1/30 s). */
export function stepSpring(value: number, velocity: number, target: number, spring: Spring, dt: number): [value: number, velocity: number] {
  const acceleration = spring.stiffness * (target - value) - spring.damping * velocity;
  const v = velocity + acceleration * dt;
  return [value + v * dt, v];
}

const KEYS = ['w', 'h', 'r'] as const;
/** Closer than this to the target, and slower than this, counts as arrived (px, px/s). */
const REST_DISTANCE = 0.2;
const REST_SPEED = 4;

/**
 * Drives the shape towards its latest target and hands every frame's shape to
 * `apply`. `retarget` may be called at any time, including mid-flight.
 */
export class IslandMotion {
  private shape: IslandShape;
  private velocity: IslandShape = { w: 0, h: 0, r: 0 };
  private target: IslandShape;
  private spring: Spring = GROW;
  private frame = 0;
  private last = 0;
  /** Milliseconds between the frames of the latest move, for measuring smoothness (see tests/desktop). */
  frames: number[] = [];

  constructor(
    initial: IslandShape,
    private readonly apply: (shape: IslandShape) => void,
    private readonly reducedMotion: () => boolean = () => false
  ) {
    this.shape = { ...initial };
    this.target = { ...initial };
    apply(this.shape);
  }

  retarget(target: IslandShape): void {
    this.spring = target.w * target.h >= this.target.w * this.target.h ? GROW : SHRINK;
    this.target = { ...target };
    if (this.reducedMotion()) {
      // No travel: the island is simply at its new size.
      this.stop();
      this.shape = { ...target };
      this.velocity = { w: 0, h: 0, r: 0 };
      this.apply(this.shape);
      return;
    }
    if (this.frame) return; // already running: the next frame heads for the new target
    this.frames = [];
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private tick = (now: number): void => {
    const elapsed = now - this.last;
    this.last = now;
    this.frames.push(elapsed);
    // A long frame (the tab was busy) is integrated in small steps, so the spring cannot blow up.
    let remaining = Math.min(elapsed, 64) / 1000;
    while (remaining > 0) {
      const dt = Math.min(remaining, 1 / 120);
      for (const key of KEYS) [this.shape[key], this.velocity[key]] = stepSpring(this.shape[key], this.velocity[key], this.target[key], this.spring, dt);
      remaining -= dt;
    }
    const arrived = KEYS.every((key) => Math.abs(this.target[key] - this.shape[key]) < REST_DISTANCE && Math.abs(this.velocity[key]) < REST_SPEED);
    if (arrived) {
      this.shape = { ...this.target };
      this.velocity = { w: 0, h: 0, r: 0 };
    }
    this.apply(this.shape);
    this.frame = arrived ? 0 : requestAnimationFrame(this.tick);
  };
}
