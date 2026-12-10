import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { CallBackProps, Step } from 'react-joyride';
import { ASK_AI_ENABLED } from '@/lib/askAi';
import { NARRATIVE_LAUNCH_LABEL } from '@/lib/narrative';

// The tour library loads only when someone starts a tour: the provider sits
// at the app root (so the tour can cross from the dashboard to Ask AI), and
// the sign-in pages should not carry it.
const Joyride = lazy(() => import('react-joyride'));

// react-joyride's STATUS / EVENTS / ACTIONS values, inlined so the module
// stays out of the main bundle.
const FINISHED = 'finished';
const SKIPPED = 'skipped';
const TARGET_NOT_FOUND = 'error:target_not_found';
const STEP_AFTER = 'step:after';

type WalkthroughStep = Step & {
  route?: string;
  /** Leave the step out when this returns false (checked when the tour starts). */
  when?: () => boolean;
};

interface WalkthroughContextValue {
  isRunning: boolean;
  start: () => void;
  stop: () => void;
}

const WalkthroughContext = createContext<WalkthroughContextValue | undefined>(undefined);

const STORAGE_KEY = 'perceptionx.walkthrough.completed';

// The desktop rail (Connect AI, Tour) is not on phones, where the sidebar is a sheet.
const isDesktop = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;

// One pass through every page, in the order of the sidebar.
const STEPS: WalkthroughStep[] = [
  // Overview
  {
    target: 'body',
    placement: 'center',
    title: 'Welcome to PerceptionX',
    content: 'A quick tour of every page, about two minutes. Close it anytime and start it again from Tour in the sidebar.',
    disableBeacon: true,
    route: '/dashboard',
  },
  {
    target: '[data-tour="company-switcher"]',
    title: 'Pick a company',
    content: 'Switch between the companies you have access to. Every page follows the company you pick here.',
    disableBeacon: true,
    route: '/dashboard',
  },
  {
    target: '[data-tour="location-filter"]',
    title: 'Filter by market and function',
    content:
      'Narrow every page to one country. Where your company has job functions set up, the Job function filter in the same bar focuses the data on one audience.',
    disableBeacon: true,
    route: '/dashboard',
  },
  {
    target: '[data-tour="saved-view"]',
    title: 'Save your view',
    content: 'Click the star to save the company and filters you are looking at as your default. They load each time you sign back in.',
    disableBeacon: true,
    route: '/dashboard',
  },
  {
    target: '[data-tour="score-row"]',
    title: 'Your Overall Score',
    content:
      'One score that blends sentiment, visibility and relevance, shown over time. Breakdown, on the right, shows each of the three with its change since the last period.',
    placement: 'bottom',
    disableBeacon: true,
    route: '/dashboard',
  },
  {
    target: '[data-tour="ask-ai"]',
    title: 'Ask a question',
    content:
      'Type any question about how AI describes you to candidates and get an answer from your PerceptionX data, with its sources. It uses the company, market and function you have selected.',
    placement: 'bottom',
    disableBeacon: true,
    route: '/dashboard',
    when: () => ASK_AI_ENABLED,
  },
  {
    target: '[data-tour="actions-card"]',
    title: 'Your actions',
    content:
      'The actions waiting on you for this market: yours first, then suggestions. Click one to open it, or View all for the full list.',
    placement: 'left',
    disableBeacon: true,
    route: '/dashboard',
  },
  {
    target: '[data-tour="summary-row"]',
    title: 'Sources, competitors and themes',
    content:
      'The sources AI cites most, the competitors it names next to you and the themes that come up most. The next stops of the tour open each of these pages.',
    placement: 'top',
    disableBeacon: true,
    route: '/dashboard',
  },
  // Sources
  {
    target: '[data-tour="sources-domain-list"]',
    title: 'Sources',
    content:
      'Where AI gets its answers about you: every cited website, ranked by the share of answers that cite it. The bar under each one is teal where your company is named in the answer and grey where it is not. A big source with a lot of grey is shaping answers you are missing from.',
    placement: 'right',
    disableBeacon: true,
    disableScrolling: true,
    route: '/dashboard/sources',
  },
  {
    target: '[data-tour="sources-trending"]',
    title: 'Trending sources',
    content:
      'The websites gaining the most share of answers since the previous period, with first-time sources marked New. Switch to Falling to see which are losing ground.',
    placement: 'left',
    disableBeacon: true,
    disableScrolling: true,
    route: '/dashboard/sources',
  },
  {
    target: '[data-tour="sources-focus"]',
    title: 'Where to act',
    content:
      'Your biggest influence opportunities, the sources AI leans on where you are missing from most answers, plus the review sites and social platforms AI relies on. Click any row to open it.',
    placement: 'top',
    disableBeacon: true,
    route: '/dashboard/sources',
  },
  {
    target: '[data-tour="sources-pages"]',
    title: 'The pages behind the answers',
    content:
      'Every page AI cites, with what it is cited for, which models cite it, the sentiment of those answers and how its citations moved. Search by address or title, or filter by attribute, question type, source type, model and sentiment.',
    placement: 'top',
    disableBeacon: true,
    route: '/dashboard/sources',
  },
  // Competitors
  {
    target: '[data-tour="competitors-chart"]',
    title: 'Direct competitors',
    content:
      'The companies AI names when candidates compare you with other employers, as a share of those answers. Switch to the line view to see how each one moved over time.',
    placement: 'bottom',
    disableBeacon: true,
    route: '/dashboard/competitors',
  },
  {
    target: '[data-tour="competitors-eoc"]',
    title: 'Employers of choice',
    content:
      'When candidates ask AI where to work without naming a company, these are the employers it suggests, as a share of those answers.',
    placement: 'left',
    disableBeacon: true,
    route: '/dashboard/competitors',
  },
  // Themes
  {
    target: '[data-tour="themes-first-row"]',
    title: 'Themes',
    content:
      'Every attribute placed by how much AI talks about it and how positive it is. Loud negatives are what to fix first; quiet positives are what to amplify. Click any dot to see the quotes and sources behind it.',
    placement: 'bottom',
    disableBeacon: true,
    disableScrolling: true,
    route: '/dashboard/themes',
  },
  // Narrative
  {
    target: '[data-tour="narrative"]',
    title: 'Employer Narrative',
    content: `Coming ${NARRATIVE_LAUNCH_LABEL}. We read your careers site and job ads, list the claims you make about working there, and measure how often AI answers to candidates repeat them, leave them out or contradict them.`,
    placement: 'bottom',
    disableBeacon: true,
    route: '/dashboard/narrative',
  },
  // Actions
  {
    target: '[data-tour="actions-heading"]',
    title: 'Actions',
    content:
      'Every recommended action from your quarterly report in one place. Move each one from Suggested to In progress to Done, assign it to a teammate, or dismiss what does not fit. For you shows your actions and your market; All shows everything.',
    placement: 'bottom',
    disableBeacon: true,
    disableScrolling: true,
    route: '/dashboard/actions',
  },
  // Ask AI
  {
    target: '[data-tour="ask-ai-page"]',
    title: 'Ask AI',
    content:
      'Your analyst for PerceptionX data. Ask anything, for any market or job function, or attach a survey or report (PDF, Excel or CSV) to compare it with your data. Files are private to you, and your recent chats are listed below.',
    placement: 'bottom',
    disableBeacon: true,
    route: '/chat',
    when: () => ASK_AI_ENABLED,
  },
  // Reports
  {
    target: '[data-tour="reports-heading"]',
    title: 'Reports',
    content: 'Download the reports we prepare for your organization.',
    placement: 'bottom',
    disableBeacon: true,
    route: '/analyze/reports',
  },
  // Prompts
  {
    target: '[data-tour="prompts-heading"]',
    title: 'Prompts',
    content: 'The candidate questions we put to each AI assistant for you, and how each one performs across the models.',
    placement: 'bottom',
    disableBeacon: true,
    route: '/monitor',
  },
  // Connect AI (the rail, desktop only)
  {
    target: '[data-tour="connect-ai"]',
    title: 'Connect AI',
    content:
      'Want PerceptionX data inside ChatGPT, Microsoft Copilot, Claude or Gemini? Tell us which assistants your team uses and we will get in touch when your connector is ready. Tour, just below, starts this tour again.',
    placement: 'right',
    disableBeacon: true,
    route: '/monitor',
    when: () => ASK_AI_ENABLED && isDesktop(),
  },
  {
    target: 'body',
    placement: 'center',
    title: (
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: '#0DBCBA15',
            color: '#0DBCBA',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 12px',
            fontSize: 22,
          }}
          aria-hidden
        >
          ✓
        </div>
        <div>You're all set</div>
      </div>
    ),
    content: (
      <div>
        <p style={{ margin: 0, marginBottom: 14, textAlign: 'center' }}>
          That's every page. You can start this tour again anytime from Tour in the sidebar.
        </p>
        <p style={{ margin: 0, fontSize: 12, color: '#6b7280', textAlign: 'center' }}>
          Questions? Email{' '}
          <a href="mailto:karim@perceptionx.ai" style={{ color: '#0DBCBA', textDecoration: 'none', fontWeight: 500 }}>
            karim@perceptionx.ai
          </a>
        </p>
      </div>
    ),
    disableBeacon: true,
    route: '/dashboard',
  },
];

const activeSteps = () => STEPS.filter(s => !s.when || s.when());

/** The page each active tour step opens on, in order (for tests). */
export const walkthroughRoutes = () => activeSteps().map(s => s.route);

const targetPresent = (target: Step['target']) =>
  typeof target === 'string' && target !== 'body' ? !!document.querySelector(target) : true;

export function WalkthroughProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [isRunning, setIsRunning] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [steps, setSteps] = useState<WalkthroughStep[]>(activeSteps);
  // Joyride mounts on the first start and stays mounted after that.
  const [loaded, setLoaded] = useState(false);
  const pendingNavRef = useRef<number | null>(null);

  const start = useCallback(() => {
    setSteps(activeSteps());
    setStepIndex(0);
    setLoaded(true);
    if (location.pathname !== '/dashboard') {
      navigate('/dashboard');
    }
    setIsRunning(true);
  }, [location.pathname, navigate]);

  const stop = useCallback(() => {
    setIsRunning(false);
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Storage blocked (private window): nothing to remember, nothing breaks.
    }
  }, []);

  // Resume after route change — poll until the target element is mounted
  // (lazy-loaded tabs aren't in the DOM immediately after navigation)
  useEffect(() => {
    if (pendingNavRef.current === null) return;

    const next = pendingNavRef.current;
    pendingNavRef.current = null;
    const targetSelector = steps[next]?.target;

    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const MAX_ATTEMPTS = 80; // ~8s at 100ms intervals

    const resume = () => {
      if (cancelled) return;
      if (targetPresent(targetSelector) || attempts >= MAX_ATTEMPTS) {
        setStepIndex(next);
        setIsRunning(true);
        return;
      }

      attempts += 1;
      timeoutId = setTimeout(resume, 100);
    };

    timeoutId = setTimeout(resume, 100);
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Move to a step, changing page first when the step lives on another one.
  const goTo = useCallback(
    (next: number) => {
      const targetRoute = steps[next]?.route;
      if (targetRoute && targetRoute !== location.pathname) {
        setIsRunning(false);
        pendingNavRef.current = next;
        navigate(targetRoute);
      } else {
        setStepIndex(next);
        setIsRunning(true);
      }
    },
    [steps, location.pathname, navigate],
  );

  const handleCallback = useCallback(
    (data: CallBackProps) => {
      const { type, status, action, index } = data;

      if (status === FINISHED || status === SKIPPED || action === 'close') {
        stop();
        setStepIndex(0);
        return;
      }

      // Target missing — could be a lazy chunk still loading, OR an element
      // that never renders (e.g. a filter that hides when it has one option).
      // Poll briefly for it; if it never appears, advance past the step
      // instead of looping forever.
      if (type === TARGET_NOT_FOUND) {
        const targetSelector = steps[index]?.target;
        // eslint-disable-next-line no-console
        console.warn('[walkthrough] target not found for step', index, targetSelector);
        setIsRunning(false);
        let attempts = 0;
        const MAX = 30; // ~3s
        const retry = () => {
          if (targetPresent(targetSelector)) {
            setStepIndex(index);
            setIsRunning(true);
            return;
          }
          if (attempts >= MAX) {
            // Give up on this step — move on in the direction of travel.
            const advance = action === 'prev' ? index - 1 : index + 1;
            // eslint-disable-next-line no-console
            console.warn('[walkthrough] giving up on step', index, '-> moving to', advance);
            if (advance < 0 || advance >= steps.length) {
              stop();
              setStepIndex(0);
              return;
            }
            goTo(advance);
            return;
          }
          attempts += 1;
          setTimeout(retry, 100);
        };
        setTimeout(retry, 100);
        return;
      }

      if (type === STEP_AFTER) {
        const next = action === 'prev' ? index - 1 : index + 1;
        if (next < 0 || next >= steps.length) {
          stop();
          setStepIndex(0);
          return;
        }
        goTo(next);
      }
    },
    [steps, goTo, stop],
  );

  const value = useMemo(() => ({ isRunning, start, stop }), [isRunning, start, stop]);

  const decoratedSteps = useMemo(
    () =>
      steps.map(({ route: _route, when: _when, ...step }, i) => ({
        ...step,
        title: (
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
              Step {i + 1} of {steps.length}
            </div>
            <div>{step.title as React.ReactNode}</div>
          </div>
        ),
      })),
    [steps],
  );

  return (
    <WalkthroughContext.Provider value={value}>
      {children}
      {loaded && (
        <Suspense fallback={null}>
          <Joyride
            steps={decoratedSteps}
            run={isRunning}
            stepIndex={stepIndex}
            continuous
            showSkipButton
            disableOverlayClose
            scrollToFirstStep
            callback={handleCallback}
            locale={{ last: 'Done', skip: 'Close' }}
            styles={{
              options: {
                primaryColor: '#0DBCBA',
                zIndex: 10000,
                arrowColor: '#ffffff',
                backgroundColor: '#ffffff',
                textColor: '#13274F',
              },
              tooltip: { borderRadius: 12, padding: 16, fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" },
              tooltipTitle: { fontSize: 16, fontWeight: 600 },
              tooltipContent: { fontSize: 13, lineHeight: 1.5, fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif", color: '#4b5563' },
              buttonNext: { borderRadius: 8, fontSize: 13, padding: '8px 14px' },
              buttonBack: { color: '#6b7280', fontSize: 13 },
              buttonSkip: { fontSize: 13 },
              buttonClose: { display: 'none' },
            }}
          />
        </Suspense>
      )}
    </WalkthroughContext.Provider>
  );
}

const NOOP_WALKTHROUGH: WalkthroughContextValue = {
  isRunning: false,
  start: () => {},
  stop: () => {},
};

export function useWalkthrough() {
  return useContext(WalkthroughContext) ?? NOOP_WALKTHROUGH;
}

export function hasCompletedWalkthrough() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
