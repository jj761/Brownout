// Display metadata per component type: label, palette description, icon, default name.
import type { NodeType } from '@brownout/shared';
import {
  Database,
  Gauge,
  Inbox,
  MemoryStick,
  Server,
  Split,
  Unplug,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NodeMeta {
  label: string;
  description: string;
  icon: LucideIcon;
  /** New nodes are named `base`, then `base-2`, `base-3`, … */
  base: string;
}

export const NODE_META: Record<NodeType, NodeMeta> = {
  client: {
    label: 'Client',
    description: 'Your users. Sends the scenario traffic over its one outgoing edge.',
    icon: Users,
    base: 'client',
  },
  loadBalancer: {
    label: 'Load balancer',
    description: 'Spreads calls over healthy replicas and health-checks them.',
    icon: Split,
    base: 'lb',
  },
  service: {
    label: 'Service',
    description: 'Replicas with workers and a queue. Calls downstream after its own work.',
    icon: Server,
    base: 'service',
  },
  cache: {
    label: 'Cache',
    description: 'Read-through LRU in front of one origin. Writes invalidate.',
    icon: MemoryStick,
    base: 'cache',
  },
  database: {
    label: 'Database',
    description: 'Primary plus read replicas. Slows down under contention.',
    icon: Database,
    base: 'db',
  },
  messageQueue: {
    label: 'Message queue',
    description: 'Acks producers at once and delivers to one consumer at its own pace.',
    icon: Inbox,
    base: 'queue',
  },
  rateLimiter: {
    label: 'Rate limiter',
    description: 'Token bucket. Calls over the rate fail fast as RATE_LIMITED.',
    icon: Gauge,
    base: 'limiter',
  },
  circuitBreaker: {
    label: 'Circuit breaker',
    description: 'Fails fast while the downstream keeps failing, then probes it.',
    icon: Unplug,
    base: 'breaker',
  },
};
