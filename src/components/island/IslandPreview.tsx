/**
 * Preview page (`/?phase=island&mood=listening|thinking|speaking`): the island's pill in one of its conversation
 * moods, for looking at and for screenshots. Nothing is asked of any model.
 */

import { useEffect, useState } from 'react';
import { Island, type GlowShape, type Mood } from './Island';

const LABEL: Record<Mood, string> = { listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' };

export default function IslandPreview() {
  const asked = new URLSearchParams(window.location.search).get('mood');
  const mood: Mood = asked === 'thinking' || asked === 'speaking' ? asked : 'listening';
  const shapeAsked = new URLSearchParams(window.location.search).get('shape');
  const shape: GlowShape = shapeAsked === 'orbit' || shapeAsked === 'twin' || shapeAsked === 'wrap' ? shapeAsked : 'sweep';
  // A microphone level that rises and falls, as if someone were talking.
  const [level, setLevel] = useState(0.06);
  useEffect(() => {
    const timer = window.setInterval(() => setLevel(0.03 + Math.abs(Math.sin(performance.now() / 160)) * 0.09), 90);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="h-full w-full bg-[#e9e2d8]">
      <Island
        surface="capsule"
        tab="home"
        onTab={() => {}}
        onOpen={() => {}}
        onClose={() => {}}
        status={{ label: LABEL[mood], tone: 'working', mood, ...(mood === 'listening' ? { voice: level } : {}) }}
        busy
        glowShape={shape}
        homeRows={0}
        notice={null}
        home={null}
        chat={null}
        settings={null}
      />
    </div>
  );
}
