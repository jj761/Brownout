// Built-in demos. Each call returns fresh objects that are safe to mutate.
import { grayFailure } from './grayFailure';
import { hockeyStick } from './hockeyStick';
import { queueRescue } from './queueRescue';
import { retryStorm } from './retryStorm';
import { thunderingHerd } from './thunderingHerd';
import type { Preset } from './types';

export type { Preset, PresetVariant } from './types';

const FACTORIES = [hockeyStick, retryStorm, thunderingHerd, grayFailure, queueRescue] as const;

export const PRESET_IDS = [
  'hockey-stick',
  'retry-storm',
  'thundering-herd',
  'gray-failure',
  'queue-rescue',
] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export function listPresets(): Preset[] {
  return FACTORIES.map((f) => f());
}

export function getPreset(id: string): Preset | undefined {
  return listPresets().find((p) => p.id === id);
}
