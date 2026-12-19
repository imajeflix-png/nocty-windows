export const APPLE_SPRING = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 34,
  mass: 0.9,
};

export const ARTWORK_SPRING = {
  type: 'spring' as const,
  stiffness: 290,
  damping: 24,
  mass: 0.85,
};

export const ARTWORK_GLOW_SPRING = {
  type: 'spring' as const,
  stiffness: 180,
  damping: 26,
  mass: 1,
};

export const TAP_SCALE = { scale: 0.96 };
export const HOVER_LIFT = { scale: 1.02 };
