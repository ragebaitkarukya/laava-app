import React from 'react';

/**
 * Three dots rising one after another: something is being worked out. They take the colour of the text
 * around them; `pastel` gives each its own (on the black of the closed island).
 */
export const TypingDots: React.FC<{ pastel?: boolean }> = ({ pastel = false }) => (
  <span className="laava-typing" data-pastel={pastel} aria-hidden>
    <i />
    <i />
    <i />
  </span>
);
