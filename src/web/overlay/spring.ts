export type SpringState = {
  value: number;
  velocity: number;
};

export function createSpring(value: number): SpringState {
  return { value, velocity: 0 };
}

export function stepSpring(
  spring: SpringState,
  target: number,
  dt: number,
  stiffness: number,
  damping: number,
  mass = 1,
): boolean {
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const slice = dt / steps;
  const inertia = Math.max(0.001, mass);
  for (let i = 0; i < steps; i += 1) {
    const accel = (-stiffness * (spring.value - target) - damping * spring.velocity) / inertia;
    spring.velocity += accel * slice;
    spring.value += spring.velocity * slice;
  }
  return Math.abs(spring.value - target) < 0.08 && Math.abs(spring.velocity) < 0.08;
}

export function appleEase(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - (1 - clamped) ** 3;
}
