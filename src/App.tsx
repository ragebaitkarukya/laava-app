import { useState, useEffect } from 'react';
import { LaavaHeroPreloader } from './components/hero/LaavaHeroPreloader';
import { LaavaAuthScreen } from './components/auth/LaavaAuthScreen';
import { SetupLaavaScreen } from './components/setup/SetupLaavaScreen';
import { DesktopCompanion } from './components/desktop/DesktopCompanion';
import { isDesktopShell } from './lib/desktop-shell';
import { CrashGuard } from './components/ui/CrashGuard';

type AppPhase = 'preloader' | 'auth' | 'setup' | 'mascot';

export function App() {
  const [phase, setPhase] = useState<AppPhase>(() => {
    try {
      // On the real desktop the app is the companion overlay: no landing page, sign-in or setup screens over the user's work.
      if (isDesktopShell) return 'mascot';
      const urlParams = new URLSearchParams(window.location.search);
      const forced = urlParams.get('phase') as AppPhase;
      if (forced && ['preloader', 'auth', 'setup', 'mascot'].includes(forced)) {
        return forced;
      }
      if (localStorage.getItem('laava_config') || localStorage.getItem('laava_onboarding_completed') === 'true') {
        return 'mascot';
      }
    } catch {}
    return 'preloader';
  });
  const [companionConfig, setCompanionConfig] = useState({
    companionName: 'AskLaava',
    keybind: 'Alt + Space',
    userName: '',
    userContext: '',
  });

  // Load stored preferences if available
  useEffect(() => {
    try {
      const stored = localStorage.getItem('laava_config');
      if (stored) {
        setCompanionConfig(JSON.parse(stored));
      }
    } catch {
      // Clean fallback
    }
  }, []);

  const handlePreloaderContinue = () => {
    setPhase('auth');
  };

  const handleAuthSuccess = () => {
    setPhase('setup');
  };

  const handleSetupComplete = (config: {
    companionName: string;
    keybind: string;
    userName: string;
    userContext: string;
  }) => {
    setCompanionConfig(config);
    localStorage.setItem('laava_config', JSON.stringify(config));
    localStorage.setItem('laava_onboarding_completed', 'true');
    setPhase('mascot');
  };

  return (
    <div className="w-screen h-screen overflow-hidden select-none bg-transparent relative">
      {phase === 'preloader' && (
        <LaavaHeroPreloader onContinue={handlePreloaderContinue} />
      )}

      {phase === 'auth' && (
        <LaavaAuthScreen onSuccess={handleAuthSuccess} />
      )}

      {phase === 'setup' && (
        <SetupLaavaScreen onComplete={handleSetupComplete} />
      )}

      {phase === 'mascot' && (
        <CrashGuard>
          <DesktopCompanion
            companionName={companionConfig.companionName}
            summonKey={companionConfig.keybind}
            userName={companionConfig.userName}
            userContext={companionConfig.userContext}
          />
        </CrashGuard>
      )}
    </div>
  );
}

export default App;
