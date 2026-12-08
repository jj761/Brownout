// Immutable get/set by dotted path ("autoscaling.enabled").
export function getPath(obj: unknown, path: string): unknown {
  let cur = obj;
  for (const k of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export function setPath<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const src = obj as Record<string, unknown>;
  return {
    ...src,
    [head!]: rest.length === 0 ? value : setPath(src[head!], rest.join('.'), value),
  } as T;
}
