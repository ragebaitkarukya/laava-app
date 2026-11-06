import { useState } from 'react';
import { LaavaHeroPreloader } from './components/hero/LaavaHeroPreloader';
import { ClaudeAuthScreen } from './components/auth/ClaudeAuthScreen';
import { SetupLaavaScreen } from './components/setup/SetupLaavaScreen';
import { DesktopFloatingMascot } from './components/mascot/DesktopFloatingMascot';

type AppPhase = 'preloader' | 'auth' | 'setup' | 'mascot';

export function App() {
  const [phase, setPhase] = useState<AppPhase>('preloader');
  const [companionConfig, setCompanionConfig] = useState({
    companionName: 'Laava',
    keybind: 'Alt + Space',
    userName: '',
    userContext: '',
  });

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
    setPhase('mascot');
  };

  return (
    <div className="w-screen h-screen overflow-hidden select-none bg-[#141413]">
      {phase === 'preloader' && (
        <LaavaHeroPreloader onContinue={handlePreloaderContinue} />
      )}

      {phase === 'auth' && (
        <ClaudeAuthScreen onSuccess={handleAuthSuccess} />
      )}

      {phase === 'setup' && (
        <SetupLaavaScreen onComplete={handleSetupComplete} />
      )}

      {phase === 'mascot' && (
        <DesktopFloatingMascot
          companionName={companionConfig.companionName}
          onInteract={() => {
            console.log('Interacted with Laava mascot');
          }}
        />
      )}
    </div>
  );
}

export default App;
