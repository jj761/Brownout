// /challenges/:slug: the brief, an editor locked to the challenge's rules, a local
// practice run, and Submit (verified on the server's hidden seeds).
import {
  designSchema,
  evaluateChallengeRun,
  PRACTICE_SEED,
  type ChallengeDto,
  type ChallengeRules,
  type Design,
  type Issue,
} from '@brownout/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Send, Trophy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { isApiError } from '../api/client';
import { getChallenge, keys, submitChallenge, useMe } from '../api/hooks';
import { openLogin } from '../components/auth/LoginDialog';
import {
  checkLabel,
  checkTarget,
  CheckRow,
  Difficulty,
  goals,
  money,
} from '../components/challenges/format';
import { EditorShell } from '../components/editor/EditorShell';
import { Palette } from '../components/editor/Palette';
import { Message } from '../components/ui/Message';
import { EditorSkeleton } from '../components/ui/Skeleton';
import { Button, cx, SectionTitle } from '../components/ui/ui';
import { editor, useEditorStore } from '../stores/editorStore';
import { useRunStore } from '../stores/runStore';
import { useValidationStore } from '../stores/validationStore';

const DRAFT_SAVE_MS = 500;
const draftKey = (slug: string) => `brownout:challenge:${slug}:v1`;

function loadDraft(slug: string): Design | null {
  try {
    const raw = localStorage.getItem(draftKey(slug));
    if (raw === null) return null;
    const parsed = designSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export default function ChallengePage() {
  const { slug = '' } = useParams();
  return <Challenge key={slug} slug={slug} />;
}

/** The challenge whose editor is loaded; a refetch must not overwrite work in progress. */
let loadedSlug: string | null = null;

function Challenge({ slug }: { slug: string }) {
  const challenge = useQuery({
    queryKey: [...keys.challenge(slug), 'editor'],
    queryFn: async () => {
      const c = await getChallenge(slug);
      if (loadedSlug !== slug) {
        editor().load(
          { design: loadDraft(slug) ?? c.starterGraph, scenario: c.scenario },
          { seed: PRACTICE_SEED, challenge: c.rules },
        );
        loadedSlug = slug;
      }
      return c;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  const loaded = challenge.data !== undefined;

  useEffect(
    () => () => {
      loadedSlug = null;
    },
    [],
  );

  // Keep the draft in this browser.
  const revision = useEditorStore((s) => s.revision);
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftKey(slug), JSON.stringify(editor().design));
      } catch {
        // Storage full or disabled: the draft just is not kept.
      }
    }, DRAFT_SAVE_MS);
    return () => clearTimeout(t);
  }, [revision, loaded, slug]);

  if (challenge.isError) {
    return isApiError(challenge.error) && challenge.error.status === 404 ? (
      <Message title="Challenge not found">
        <Link to="/challenges" className="text-amber-400 hover:underline">
          All challenges
        </Link>
      </Message>
    ) : (
      <Message title="Could not load the challenge">
        <Button onClick={() => void challenge.refetch()}>Try again</Button>
      </Message>
    );
  }
  if (challenge.data === undefined) return <EditorSkeleton />;
  const c = challenge.data;

  return (
    <EditorShell
      left={
        <>
          <Brief challenge={c} />
          <Palette allowed={c.rules.allowedComponents} />
        </>
      }
      canvasExtras={<PracticeVerdict rules={c.rules} />}
      actions={<ChallengeActions challenge={c} />}
    />
  );
}

function Brief({ challenge: c }: { challenge: ChallengeDto }) {
  return (
    <section aria-label="Brief" className="space-y-3">
      <div>
        <Link to="/challenges" className="text-[11px] text-zinc-500 hover:text-amber-300">
          Challenges
        </Link>
        <h1 className="text-base font-semibold">{c.title}</h1>
        <Difficulty level={c.difficulty} />
      </div>
      <div className="space-y-2 text-xs leading-relaxed text-zinc-300 [&_code]:font-mono [&_code]:text-amber-200 [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_strong]:text-zinc-100 [&_ul]:list-disc [&_ul]:pl-4">
        <Markdown>{c.descriptionMd}</Markdown>
      </div>
      <div>
        <SectionTitle>Goals on every hidden seed</SectionTitle>
        <ul className="space-y-1">
          {goals(c.scenario, c.rules.requireDrainedQueues).map((g) => (
            <li key={g.name} className="flex text-xs">
              <span className="text-zinc-400">{checkLabel(g.name)}</span>
              <span className="ml-auto font-mono text-zinc-200">{checkTarget(g)}</span>
            </li>
          ))}
        </ul>
      </div>
      {c.myBest && (
        <p className="text-xs text-emerald-300">
          Your best:{' '}
          <Link to={`/submissions/${c.myBest.submissionId}`} className="font-mono underline">
            {money(c.myBest.costPerHour)}
          </Link>
        </p>
      )}
    </section>
  );
}

/** The local practice run's verdict, judged exactly like a submission's seed. */
function PracticeVerdict({ rules }: { rules: ChallengeRules }) {
  const summary = useRunStore((s) => s.summary);
  const seed = useEditorStore((s) => s.seed);
  if (summary === null) return null;
  const { pass, checks } = evaluateChallengeRun(summary, rules);
  return (
    <div
      data-testid="practice-verdict"
      className={cx(
        'absolute top-3 left-3 z-10 w-72 rounded-xl border bg-zinc-950/95 p-3 shadow-xl',
        pass ? 'border-emerald-800' : 'border-red-900',
      )}
    >
      <p className={cx('text-sm font-medium', pass ? 'text-emerald-300' : 'text-red-300')}>
        {pass ? 'Practice run passed' : 'Practice run missed a goal'}
      </p>
      <p className="mb-2 text-[11px] text-zinc-500">
        Seed <span className="font-mono">{seed}</span>.{' '}
        {pass ? 'Submit to verify on five hidden seeds.' : 'Adjust the design and run again.'}
      </p>
      <ul className="space-y-1">
        {checks.map((k) => (
          <CheckRow key={k.name} check={k} />
        ))}
      </ul>
    </div>
  );
}

function ChallengeActions({ challenge: c }: { challenge: ChallengeDto }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const errors = useValidationStore((s) => s.errors);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const submit = async () => {
    if (submitting.current) return;
    if (!me.data) {
      openLogin('Log in to submit your design for verification.');
      return;
    }
    if (errors > 0) {
      toast.error(`Fix the ${errors} design error${errors === 1 ? '' : 's'} first.`);
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const id = await submitChallenge(c.slug, editor().design);
      void qc.invalidateQueries({ queryKey: keys.challenges });
      await navigate(`/submissions/${id}`);
    } catch (e) {
      const issues = isApiError(e, 'DESIGN_INVALID')
        ? ((e.details as { issues?: Issue[] } | undefined)?.issues ?? [])
        : [];
      toast.error(e instanceof Error ? e.message : 'Submitting failed', {
        description: issues[0]?.message,
      });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const reset = () => {
    editor().load(
      { design: c.starterGraph, scenario: c.scenario },
      { seed: PRACTICE_SEED, challenge: c.rules },
    );
    toast('Back to the starter design');
  };

  return (
    <>
      <Button variant="primary" onClick={() => void submit()} disabled={busy}>
        <Send className="size-4" aria-hidden /> {busy ? 'Submitting…' : 'Submit'}
      </Button>
      <Button variant="ghost" onClick={reset} title="Replace your design with the starter">
        <RotateCcw className="size-4" aria-hidden /> Starter
      </Button>
      <Link
        to={`/challenges/${c.slug}/leaderboard`}
        className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-amber-300"
      >
        <Trophy className="size-3.5" aria-hidden /> Leaderboard
      </Link>
    </>
  );
}
