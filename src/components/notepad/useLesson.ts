import { useSyncExternalStore } from 'react';
import type { LessonController, LessonSnapshot } from '../../lib/lesson-controller';

/** Subscribes a component (and only it) to the live lesson. */
export function useLesson(controller: LessonController): LessonSnapshot {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot);
}
