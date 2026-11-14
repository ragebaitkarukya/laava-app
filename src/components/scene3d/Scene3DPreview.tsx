/**
 * A page for looking at live 3D without the desktop (`/?phase=3d`, browser preview only): a scene streamed into the
 * 3D card line by line, as a model's would be. `?scene=jet` is the hand-made example; a test or a trial can load any
 * model's answer with `window.__load3d(text)` (tests/live/scene3d.live.ts writes them to measurements/3d/).
 */

import { useCallback, useEffect, useState } from 'react';
import { Scene3DCard } from './Scene3DCard';
import { parseSceneLine, type SceneLine } from '../../lib/scene3d/protocol';
import jet from '../../lib/scene3d/examples/jet.ndjson?raw';

const EXAMPLES: Record<string, string> = { jet };

export default function Scene3DPreview() {
  const [lines, setLines] = useState<SceneLine[]>([]);
  const [building, setBuilding] = useState(false);

  /** Streams a model's answer in, a line every `ms`, as it would arrive. */
  const load = useCallback((text: string, ms = 90) => {
    const parsed = text
      .split('\n')
      .map((l) => parseSceneLine(l).line)
      .filter((l): l is SceneLine => l !== null);
    setLines([]);
    setBuilding(true);
    let i = 0;
    const timer = window.setInterval(() => {
      i++;
      setLines(parsed.slice(0, i));
      if (i >= parsed.length) {
        window.clearInterval(timer);
        setBuilding(false);
      }
    }, ms);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    (window as unknown as { __load3d?: typeof load }).__load3d = load;
    const name = new URLSearchParams(window.location.search).get('scene') ?? 'jet';
    return EXAMPLES[name] ? load(EXAMPLES[name]) : undefined;
  }, [load]);

  return (
    <div className="h-screen w-screen" style={{ background: 'linear-gradient(135deg, #2b3440, #1b2027)' }} data-scene3d-preview>
      <Scene3DCard lines={lines} visible dockPosition={{ x: window.innerWidth / 2 + 360, y: window.innerHeight / 2 + 260 }} onClose={() => {}} building={building} />
    </div>
  );
}
