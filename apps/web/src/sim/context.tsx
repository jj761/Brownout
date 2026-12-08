import { createContext, useContext } from 'react';
import type { SimController } from './SimController';

export const ControllerContext = createContext<SimController | null>(null);

export function useController(): SimController {
  const c = useContext(ControllerContext);
  if (c === null) throw new Error('useController outside an editor');
  return c;
}
