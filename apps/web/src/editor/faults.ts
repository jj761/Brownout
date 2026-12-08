// Human-readable fault descriptions, shared by the scenario editor and the chaos UI.
import type { Design, Fault } from '@brownout/shared';

export const ZONE_NAMES = ['A', 'B', 'C'] as const;

export function describeFault(fault: Fault, design: Design): string {
  const node = (id: string) => design.nodes.find((n) => n.id === id)?.name ?? id;
  const rep = (r: number | 'all') => (r === 'all' ? 'all replicas' : `replica ${r}`);
  switch (fault.kind) {
    case 'crash':
      return `Crash ${node(fault.nodeId)} ${rep(fault.replica)}`;
    case 'hang':
      return `Hang ${node(fault.nodeId)} ${rep(fault.replica)}`;
    case 'slow':
      return `Slow ×${fault.multiplier} ${node(fault.nodeId)} ${rep(fault.replica)}`;
    case 'errorRate':
      return `Errors ${Math.round(fault.fraction * 100)}% on ${node(fault.nodeId)}`;
    case 'partition': {
      const e = design.edges.find((x) => x.id === fault.edgeId);
      return e ? `Partition ${node(e.source)} → ${node(e.target)}` : 'Partition';
    }
    case 'zoneOutage':
      return `Zone ${ZONE_NAMES[fault.zone]} outage`;
  }
}

/** Short label for chart markers. */
export function faultTag(fault: Fault): string {
  switch (fault.kind) {
    case 'crash':
      return 'crash';
    case 'hang':
      return 'hang';
    case 'slow':
      return `slow×${fault.multiplier}`;
    case 'errorRate':
      return 'errors';
    case 'partition':
      return 'partition';
    case 'zoneOutage':
      return `zone ${ZONE_NAMES[fault.zone]}`;
  }
}
