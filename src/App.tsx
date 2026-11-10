import { useState, useEffect } from 'react';
import { LaavaHeroPreloader } from './components/hero/LaavaHeroPreloader';
import { LaavaAuthScreen } from './components/auth/LaavaAuthScreen';
import { SetupLaavaScreen } from './components/setup/SetupLaavaScreen';
import { DesktopGenieCompanion } from './components/desktop/DesktopGenieCompanion';
import { SlipPadStandalonePreview } from './components/notepad/SlipPadStandalonePreview';

type AppPhase = 'preloader' | 'auth' | 'setup' | 'mascot' | 'slippad';

export function App() {
  const [phase, setPhase] = useState<AppPhase>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const forced = urlParams.get('phase') as AppPhase;
      if (forced && ['preloader', 'auth', 'setup', 'mascot', 'slippad'].includes(forced)) {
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
        <DesktopGenieCompanion
          companionName={companionConfig.companionName}
          summonKey={companionConfig.keybind}
          userName={companionConfig.userName}
          userContext={companionConfig.userContext}
        />
      )}

      {phase === 'slippad' && (
        <SlipPadStandalonePreview />
      )}
    </div>
  );
}

export default App;
