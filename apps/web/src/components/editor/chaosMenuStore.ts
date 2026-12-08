import { create } from 'zustand';

export type ChaosTarget = { kind: 'node' | 'edge'; id: string };

interface ChaosMenuState {
  open: boolean;
  x: number;
  y: number;
  target: ChaosTarget | null;
}

export const useChaosMenu = create<ChaosMenuState>(() => ({
  open: false,
  x: 0,
  y: 0,
  target: null,
}));

export function openChaosMenu(target: ChaosTarget, x: number, y: number): void {
  useChaosMenu.setState({ open: true, x, y, target });
}
