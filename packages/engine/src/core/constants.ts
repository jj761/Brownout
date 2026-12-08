// Numeric codes used on the hot path. Strings are converted once, at compile time.

// --- Event types (faults use a timeline instead of events, amendment A3) ---
export const EV_SOURCE_NEXT = 1;
export const EV_ARRIVAL = 2;
export const EV_SERVICE_DONE = 3;
export const EV_RESPONSE = 4;
export const EV_TIMEOUT = 5;
export const EV_RETRY_SEND = 6;
export const EV_HEALTH_CHECK = 7;
export const EV_AUTOSCALE_EVAL = 8;
export const EV_REPLICA_READY = 9;
export const EV_FAILOVER_DONE = 10;
export const EV_QUEUE_REDELIVER = 11;
export const EV_FRAME_FLUSH = 12;
export const EV_TIMELINE_TICK = 13;

// --- Statuses: index into STATUSES from @brownout/shared ---
export const ST_OK = 0;
export const ST_REJECTED = 1;
export const ST_TIMEOUT = 2;
export const ST_UNAVAILABLE = 3;
export const ST_ERROR = 4;
export const ST_CIRCUIT_OPEN = 5;
export const ST_RATE_LIMITED = 6;
export const STATUS_COUNT = 7;

// --- Node types: index into NODE_TYPES from @brownout/shared ---
export const T_CLIENT = 0;
export const T_LOAD_BALANCER = 1;
export const T_SERVICE = 2;
export const T_CACHE = 3;
export const T_DATABASE = 4;
export const T_MESSAGE_QUEUE = 5;
export const T_RATE_LIMITER = 6;
export const T_CIRCUIT_BREAKER = 7;

// --- Replica lifecycle states (hang and slow are separate fault flags) ---
export const R_UP = 0;
/** Crashed: deployed but refusing connections. */
export const R_DOWN = 1;
export const R_PROVISIONING = 2;
export const R_DRAINING = 3;
export const R_REMOVED = 4;

// --- Edge policy codes ---
export const BACKOFF_NONE = 0;
export const BACKOFF_FIXED = 1;
export const BACKOFF_EXPONENTIAL = 2;
export const JITTER_NONE = 0;
export const JITTER_FULL = 1;
export const JITTER_EQUAL = 2;
export const APPLIES_ALL = 0;
export const APPLIES_READ = 1;
export const APPLIES_WRITE = 2;

// --- Special parent slots of a call record ---
/** The call is a root attempt sent by the client. */
export const PARENT_ROOT = -1;
/** The call is a message-queue delivery; parentGen holds the queue's node index. */
export const PARENT_QUEUE = -2;
