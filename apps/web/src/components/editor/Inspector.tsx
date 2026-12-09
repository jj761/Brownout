// Right-hand inspector: the selected node's config, the selected edge's
// config, or the scenario when nothing is selected.
import {
  CHALLENGE_CLIENT_ID,
  edgeConfigSchema,
  LOCKED_EDGE_FIELDS,
  LOCKED_NODE_FIELDS,
  nodeSchema,
  replicaCount,
  type DesignNode,
  type Edge,
} from '@brownout/shared';
import { Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { EDGE_FIELDS, NODE_FIELDS } from '../../editor/fieldMeta';
import { NODE_META } from '../../editor/nodeMeta';
import { setPath } from '../../editor/paths';
import { editor, useEditorStore } from '../../stores/editorStore';
import { Button, SectionTitle } from '../ui/ui';
import { ConfigForm, FieldShell, firstIssue } from './fields';
import { ScenarioInspector } from './ScenarioInspector';

export function Inspector() {
  const selection = useEditorStore((s) => s.selection);
  const node = useEditorStore((s) =>
    s.selection?.kind === 'node' ? s.design.nodes.find((n) => n.id === s.selection!.id) : undefined,
  );
  const edge = useEditorStore((s) =>
    s.selection?.kind === 'edge' ? s.design.edges.find((e) => e.id === s.selection!.id) : undefined,
  );
  return (
    <aside
      aria-label="Inspector"
      className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-line bg-bg p-4"
    >
      {selection?.kind === 'node' && node ? (
        <NodeInspector key={node.id} node={node} />
      ) : selection?.kind === 'edge' && edge ? (
        <EdgeInspector key={edge.id} edge={edge} />
      ) : (
        <ScenarioInspector />
      )}
    </aside>
  );
}

function NodeInspector({ node }: { node: DesignNode }) {
  const readOnly = useEditorStore((s) => s.readOnly);
  const inChallenge = useEditorStore((s) => s.challenge !== null);
  const locked = inChallenge ? (LOCKED_NODE_FIELDS[node.type] ?? []) : [];
  const deletable = !readOnly && !(inChallenge && node.id === CHALLENGE_CLIENT_ID);
  const meta = NODE_META[node.type];
  const Icon = meta.icon;
  const nameId = useId();
  const [nameError, setNameError] = useState<string | null>(null);
  const [draftName, setDraftName] = useState<string | null>(null);

  const onEdit = (path: string, value: unknown): string | null => {
    const candidate = setPath(node, `config.${path}`, value);
    const res = nodeSchema.safeParse(candidate);
    if (!res.success) return firstIssue(res.error, `config.${path}`);
    editor().updateNode(candidate, `${node.id}:${path}`);
    return null;
  };

  const rename = (name: string) => {
    setDraftName(name);
    const candidate = { ...node, name };
    const res = nodeSchema.safeParse(candidate);
    if (!res.success) return setNameError(firstIssue(res.error, 'name'));
    setNameError(null);
    editor().updateNode(res.data, `${node.id}:name`);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-sm border border-line-strong bg-raised">
          <Icon className="size-4" aria-hidden />
        </span>
        <h2 className="text-base font-medium">{meta.label}</h2>
        {deletable && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            aria-label={`Delete ${node.name}`}
            onClick={() => editor().remove([node.id], [])}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">{meta.description}</p>
      <FieldShell id={nameId} label="Name" error={nameError}>
        <input
          id={nameId}
          className="field"
          value={draftName ?? node.name}
          disabled={readOnly}
          onChange={(e) => rename(e.target.value)}
          onBlur={() => {
            setDraftName(null);
            setNameError(null);
          }}
        />
      </FieldShell>
      {node.type === 'service' && <ServiceCapacity node={node} />}
      {NODE_FIELDS[node.type].length > 0 && (
        <section>
          <SectionTitle>Configuration</SectionTitle>
          <ConfigForm
            fields={NODE_FIELDS[node.type]}
            config={node.config as Record<string, unknown>}
            onEdit={onEdit}
            disabled={readOnly}
            locked={locked}
          />
        </section>
      )}
      <p className="border-t border-line pt-3 text-xs text-muted">
        <span className="font-mono">{node.id}</span> · {replicaCount(node)} replica
        {replicaCount(node) === 1 ? '' : 's'}
      </p>
    </div>
  );
}

/** Back-of-envelope capacity: replicas × workers / mean local time (no downstream time). */
function ServiceCapacity({ node }: { node: Extract<DesignNode, { type: 'service' }> }) {
  const c = node.config;
  const st = c.serviceTime;
  const mean = st.kind === 'deterministic' ? st.valueMs : st.meanMs;
  if (!(mean > 0)) return null;
  const rps = (c.replicas * c.workers * 1000) / mean;
  return (
    <p className="border-l-2 border-line-strong py-0.5 pl-3 text-xs text-muted">
      Local capacity about{' '}
      <span className="font-medium text-ink">{Math.round(rps).toLocaleString()}</span> req/s (
      {c.replicas} × {c.workers} workers / {mean} ms). Blocking calls downstream lower it.
    </p>
  );
}

function EdgeInspector({ edge }: { edge: Edge }) {
  const readOnly = useEditorStore((s) => s.readOnly);
  const inChallenge = useEditorStore((s) => s.challenge !== null);
  // A challenge fixes network physics on every edge, and everything on the client's edge.
  const locked = !inChallenge
    ? []
    : edge.source === CHALLENGE_CLIENT_ID
      ? EDGE_FIELDS.map((f) => f.path)
      : LOCKED_EDGE_FIELDS;
  const source = useEditorStore((s) => s.design.nodes.find((n) => n.id === edge.source));
  const target = useEditorStore((s) => s.design.nodes.find((n) => n.id === edge.target));
  const onEdit = (path: string, value: unknown): string | null => {
    const candidate = setPath(edge.config, path, value);
    const res = edgeConfigSchema.safeParse(candidate);
    if (!res.success) return firstIssue(res.error, path);
    editor().updateEdge(edge.id, candidate, `${edge.id}:${path}`);
    return null;
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-medium">
          {source?.name ?? '?'} <span className="text-muted">→</span> {target?.name ?? '?'}
        </h2>
        {!readOnly && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            aria-label="Delete connection"
            onClick={() => editor().remove([], [edge.id])}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Calls from {source?.name} to {target?.name}: network latency, the caller’s timeout and its
        retry policy.
      </p>
      <ConfigForm
        fields={EDGE_FIELDS}
        config={edge.config as unknown as Record<string, unknown>}
        onEdit={onEdit}
        disabled={readOnly}
        locked={locked}
      />
    </div>
  );
}
