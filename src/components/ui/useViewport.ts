/**
 * The window's size in the page's pixels, kept current. On the desktop it changes when AskLaava moves to a monitor
 * of another size or scale (src-tauri/src/screens.rs); in a browser, when the window is resized.
 */

import { useEffect, useState } from 'react';
import type { Size } from './useDraggable';

const now = (): Size => ({ w: window.innerWidth, h: window.innerHeight });

export function useViewport(): Size {
  const [size, setSize] = useState(now);
  useEffect(() => {
    const onResize = () => setSize((last) => {
      const next = now();
      return next.w === last.w && next.h === last.h ? last : next;
    });
    window.addEventListener('resize', onResize);
    // The window may have changed size between the first render and this effect.
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}
