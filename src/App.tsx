import { lazy, Suspense, useState } from 'react';
import { DesktopCompanion } from './components/desktop/DesktopCompanion';
import { Onboarding } from './components/onboarding/Onboarding';
import { isDesktopShell } from './lib/desktop-shell';
import { CrashGuard } from './components/ui/CrashGuard';

/**
 * `onboarding` is the first minutes on a computer (sign in, hello, the spoken introduction); `mascot` is
 * AskLaava itself; `agents` is a page for looking at the agents' drawings, and `marks` one for marks drawn on the screen
 * (browser preview only; see AgentsPreview and MarksPreview).
 */
type AppPhase = 'onboarding' | 'mascot' | 'agents' | 'marks' | '3d' | 'island';

const AgentsPreview = lazy(() => import('./components/agents/AgentsPreview'));
const IslandPreview = lazy(() => import('./components/island/IslandPreview'));
const MarksPreview = lazy(() => import('./components/desktop/MarksPreview'));
const Scene3DPreview = lazy(() => import('./components/scene3d/Scene3DPreview'));
/** Set once the introduction has been heard (or skipped) on this computer. */
export const ONBOARDED_KEY = 'laava.onboarded';

function firstPhase(): AppPhase {
  try {
    const forced = new URLSearchParams(window.location.search).get('phase');
    if (forced === 'onboarding' || forced === 'mascot' || forced === 'agents' || forced === 'marks' || forced === '3d' || forced === 'island') return forced;
    if (localStorage.getItem(ONBOARDED_KEY) === 'true') return 'mascot';
  } catch {
    // unreadable storage: onboarding is shown again, which does no harm
  }
  return 'onboarding';
}

export function App() {
  const [phase, setPhase] = useState<AppPhase>(firstPhase);
  const [tour, setTour] = useState(false);

  const onboarded = (withTour: boolean) => {
    setTour(withTour);
    try {
      localStorage.setItem(ONBOARDED_KEY, 'true');
    } catch {
      // it will be offered again next time
    }
    setPhase('mascot');
  };

  return (
    <div className="w-screen h-screen overflow-hidden select-none bg-transparent relative">
      {phase === 'onboarding' && (
        <CrashGuard>
          {/* In a browser there is no desktop behind the page: the same stand-in the companion uses. */}
          {!isDesktopShell && <div className="pointer-events-none absolute inset-0 bg-cover bg-center brightness-95" style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }} />}
          <Onboarding onDone={onboarded} />
        </CrashGuard>
      )}

      {phase === 'agents' && (
        <div className="h-full overflow-y-auto">
          <Suspense fallback={null}>
            <AgentsPreview />
          </Suspense>
        </div>
      )}

      {phase === 'island' && (
        <Suspense fallback={null}>
          <IslandPreview />
        </Suspense>
      )}

      {phase === '3d' && (
        <Suspense fallback={null}>
          <Scene3DPreview />
        </Suspense>
      )}

      {phase === 'marks' && (
        <Suspense fallback={null}>
          <MarksPreview />
        </Suspense>
      )}

      {phase === 'mascot' && (
        <CrashGuard>
          <DesktopCompanion tour={tour} />
        </CrashGuard>
      )}
    </div>
  );
}

export default App;
