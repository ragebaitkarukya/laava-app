import { useState, useEffect } from 'react';
import { LaavaHeroPreloader } from './components/hero/LaavaHeroPreloader';
import { ClaudeAuthScreen } from './components/auth/ClaudeAuthScreen';
import { SetupLaavaScreen } from './components/setup/SetupLaavaScreen';
import { DesktopFloatingMascot } from './components/mascot/DesktopFloatingMascot';
import { LaavaCompanionChat } from './components/chat/LaavaCompanionChat';

type AppPhase = 'preloader' | 'auth' | 'setup' | 'mascot';

export function App() {
  const [phase, setPhase] = useState<AppPhase>('preloader');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [companionConfig, setCompanionConfig] = useState({
    companionName: 'Laava',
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

  // Global keybind listener: Alt + Space toggles companion chat
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt + Space
      if (e.altKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        setIsChatOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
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
    setPhase('mascot');
  };

  return (
    <div className="w-screen h-screen overflow-hidden select-none bg-[#0e0e11] relative">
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
        <div className="relative w-full h-full overflow-hidden">
          {/* Simulated User Desktop Wallpaper (Image 1) */}
          <div
            className="absolute inset-0 bg-cover bg-center select-none pointer-events-none filter brightness-95"
            style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }}
          />

          {/* Draggable Desktop Mascot (Favicon White Circle Token) */}
          <DesktopFloatingMascot
            companionName={companionConfig.companionName}
            onInteract={() => setIsChatOpen(true)}
          />

          {/* Centered Classy Companion Chat Window (Image 2) */}
          {isChatOpen && (
            <LaavaCompanionChat
              companionName={companionConfig.companionName}
              summonKey={companionConfig.keybind}
              userProfile={{
                name: companionConfig.userName,
                context: companionConfig.userContext,
              }}
              onClose={() => setIsChatOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default App;
