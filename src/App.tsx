import { useState, useEffect } from 'react';
import { supabase } from './lib/supabase';
import { OnboardingFlow } from './components/onboarding/OnboardingFlow';
import { BrainWorkspace } from './components/brain/BrainWorkspace';

export function App() {
  const [isOnboarded, setIsOnboarded] = useState<boolean>(() => {
    return localStorage.getItem('laava_onboarded') === 'true';
  });

  const [_session, setSession] = useState<any>(null);

  useEffect(() => {
    // Check initial Supabase session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    // Listen for auth changes (Google OAuth callback, sign in, sign out)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleCompleteOnboarding = () => {
    localStorage.setItem('laava_onboarded', 'true');
    setIsOnboarded(true);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    localStorage.removeItem('laava_onboarded');
    setIsOnboarded(false);
  };

  if (!isOnboarded) {
    return <OnboardingFlow onComplete={handleCompleteOnboarding} />;
  }

  return <BrainWorkspace onSignOut={handleSignOut} />;
}

export default App;
