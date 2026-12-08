import type { DesignNode, InstanceType } from './design';

// Illustrative prices in $/hour. Not real cloud prices.
export const PRICES = {
  loadBalancer: 0.025,
  service: { small: 0.04, medium: 0.16, large: 0.64 } satisfies Record<InstanceType, number>,
  database: { small: 0.1, medium: 0.4, large: 1.6 } satisfies Record<InstanceType, number>,
  /** Per 10k keys of capacity, rounded up. */
  cachePer10kKeys: 0.02,
  messageQueue: 0.02,
} as const;

/**
 * Hourly cost of one node given how many replicas are currently billed.
 * `billedReplicas` matters only for services; databases always bill primary + read
 * replicas (amendment A13).
 */
export function nodeHourlyCost(node: DesignNode, billedReplicas: number): number {
  switch (node.type) {
    case 'loadBalancer':
      return PRICES.loadBalancer;
    case 'service':
      return PRICES.service[node.config.instanceType] * billedReplicas;
    case 'database':
      return PRICES.database[node.config.instanceType] * (1 + node.config.readReplicas);
    case 'cache':
      return PRICES.cachePer10kKeys * Math.ceil(node.config.capacityKeys / 10_000);
    case 'messageQueue':
      return PRICES.messageQueue;
    case 'client':
    case 'rateLimiter':
    case 'circuitBreaker':
      return 0;
  }
}
