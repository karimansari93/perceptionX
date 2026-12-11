import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, BarChart3, BookOpenText, Check, Compass, Download, Globe, Lightbulb, ListChecks, Loader2, Mail,
  MessageSquare, Plug, Sparkles, Users, X,
} from 'lucide-react';
import { Dialog, DialogOverlay, DialogPortal } from '@/components/ui/dialog';
import { Favicon } from '@/components/ui/favicon';
import { useAuth } from '@/contexts/AuthContext';
import { useCompany } from '@/contexts/CompanyContext';
import { useWalkthrough } from '@/contexts/WalkthroughContext';
import { submitIntegrationRequest } from '@/hooks/useAnnouncement';
import { ASK_AI_ENABLED } from '@/lib/askAi';
import { ASSISTANT_LISTINGS, FORM_TOOLS, INTRO_ASSISTANTS, type AnnouncementStep } from '@/lib/announcements';
import { NARRATIVE_LAUNCH_LABEL } from '@/lib/narrative';
import { cn } from '@/lib/utils';
import { AskAiDemo } from './AskAiDemo';

interface WhatsNewModalProps {
  open: boolean;
  /** Step to open on: the what's-new slides (`intro`) or the request form (`form`). */
  initialStep: AnnouncementStep;
  /** Every way out: ✕, scrim, Esc, Try Ask AI, the tour buttons, finishing the form. */
  onClose: () => void;
}

type Slide = 'narrative' | 'ask-ai' | 'connect' | 'tour';

// What's new in PerceptionX, one feature per slide, always ending on the
// offer of a full tour. Ask AI and Connect only appear while Ask AI is on.
export const WHATS_NEW_SLIDES: Slide[] = ['narrative', ...(ASK_AI_ENABLED ? (['ask-ai', 'connect'] as Slide[]) : []), 'tour'];

const navyBtn = 'inline-flex h-[38px] items-center justify-center rounded-full bg-[#13274F] px-4 text-[13.5px] font-medium text-white transition-colors hover:bg-[#183056] disabled:opacity-50';
const outlineBtn = 'inline-flex h-[38px] items-center justify-center rounded-full border border-[#13274F]/20 bg-white px-4 text-[13.5px] font-medium text-[#13274F] transition-colors hover:border-[#DB5E89]';
const backBtn = 'inline-flex h-[38px] items-center justify-center rounded-full border border-[#e5e7eb] bg-white px-4 text-[13.5px] font-medium text-[#4b5563] transition-colors hover:border-[#13274F]/30';
const linkBtn = 'mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#13274F] underline-offset-4 hover:text-[#DB5E89] hover:underline';
const fieldClass = 'w-full rounded-[10px] border border-[#e5e7eb] bg-white text-[13.5px] text-[#13274F] placeholder:text-gray-400 focus:border-[#13274F]/40 focus:outline-none';

// Header band behind each slide's illustration.
function Band({ children, tint }: { children: ReactNode; tint: 'teal' | 'pink' | 'navy' }) {
  const bg = {
    teal: 'radial-gradient(125% 130% at 100% -10%, #D8EFF0, #ECF8F8 34%, #fff 78%)',
    pink: 'radial-gradient(125% 130% at 100% -10%, #F7DEE7, #FBEAF0 34%, #fff 78%)',
    navy: 'radial-gradient(125% 130% at 100% -10%, #DDE3EE, #EEF1F8 34%, #fff 78%)',
  }[tint];
  return (
    <div className="relative h-[184px] overflow-hidden border-b border-[#13274F]/10" style={{ background: bg }}>
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 520 184" fill="none">
        {[62, 94, 126].map(r => (
          <circle key={r} cx="486" cy="0" r={r} stroke="#DB5E89" strokeOpacity="0.2" strokeDasharray="5 7" />
        ))}
      </svg>
      {children}
    </div>
  );
}

// Narrative: the coming-soon page's claim bars, smaller.
function NarrativeArt() {
  return (
    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
      <div className="relative">
        <div className="w-[230px] space-y-2.5 rounded-xl border border-[#13274F]/10 bg-white p-4 shadow-[0_6px_20px_rgba(19,39,79,.08)]">
          {[{ w: 78, c: 'bg-[#0DBCBA]/60' }, { w: 58, c: 'bg-[#0DBCBA]/40' }, { w: 34, c: 'bg-gray-300' }, { w: 22, c: 'bg-[#DB5E89]/50' }].map((r, i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="h-2 w-14 rounded-full bg-gray-200" />
              <span className={cn('h-2 rounded-full', r.c)} style={{ width: `${r.w}%` }} />
            </div>
          ))}
        </div>
        <span className="absolute -right-3.5 -top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#DB5E89] text-white shadow-sm ring-2 ring-white">
          <BookOpenText className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

// Connect: the four assistants on one side, PerceptionX on the other.
function ConnectArt() {
  return (
    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center gap-4">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#13274F]/10 bg-white shadow-[0_6px_20px_rgba(19,39,79,.08)]">
        <img alt="" src="/logos/perceptionx-small.png" className="h-7 w-7 object-contain" />
      </span>
      <span className="flex items-center gap-1 text-[#DB5E89]">
        <span className="h-px w-8 border-t border-dashed border-[#DB5E89]/60" />
        <Plug className="h-4 w-4" />
        <span className="h-px w-8 border-t border-dashed border-[#DB5E89]/60" />
      </span>
      <div className="grid grid-cols-2 gap-2">
        {INTRO_ASSISTANTS.map(a => (
          <span key={a.key} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#13274F]/10 bg-white shadow-[0_2px_8px_rgba(19,39,79,.06)]">
            <Favicon domain={a.domain} size="sm" className="!h-5 !w-5 rounded" />
          </span>
        ))}
      </div>
    </div>
  );
}

// Tour: every page of the sidebar on one dashed path.
const TOUR_PAGES = [
  { icon: BarChart3, label: 'Overview' },
  { icon: Globe, label: 'Sources' },
  { icon: Users, label: 'Competitors' },
  { icon: Lightbulb, label: 'Themes' },
  { icon: BookOpenText, label: 'Narrative' },
  { icon: ListChecks, label: 'Actions' },
  ...(ASK_AI_ENABLED ? [{ icon: Sparkles, label: 'Ask AI' }] : []),
  { icon: Download, label: 'Reports' },
  { icon: MessageSquare, label: 'Prompts' },
];
function TourArt() {
  return (
    <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0DBCBA]/[0.14] text-[#0F6E6D] ring-4 ring-white">
        <Compass className="h-5 w-5" />
      </span>
      <div className="relative flex items-center gap-1 sm:gap-2">
        <span className="absolute left-3 right-3 top-1/2 border-t border-dashed border-[#13274F]/25" />
        {TOUR_PAGES.map(({ icon: Icon, label }) => (
          <span key={label} title={label} className="relative flex h-7 w-7 items-center justify-center rounded-lg border border-[#13274F]/10 bg-white text-[#13274F] shadow-[0_2px_8px_rgba(19,39,79,.06)] sm:h-9 sm:w-9">
            <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.75} />
          </span>
        ))}
      </div>
    </div>
  );
}

// The what's-new modal: the slides, then (from Connect, or the rail's
// Connect AI button) the Connect AI step: direct links to the assistants
// that list PerceptionX, and the request form for any other assistant, with
// its confirmation.
export function WhatsNewModal({ open, initialStep, onClose }: WhatsNewModalProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentCompany } = useCompany();
  const { start: startTour } = useWalkthrough();
  const [step, setStep] = useState<AnnouncementStep>(initialStep);
  const [slide, setSlide] = useState(0);
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [toolsOther, setToolsOther] = useState('');
  const [toolsNote, setToolsNote] = useState('');
  const [submitState, setSubmitState] = useState<'idle' | 'sending' | 'error'>('idle');

  // Each opening starts on the requested step, on the first slide, with a clean form.
  useEffect(() => {
    if (open) { setStep(initialStep); setSlide(0); setSubmitState('idle'); }
  }, [open, initialStep]);

  const slides = WHATS_NEW_SLIDES;
  const current = slides[slide];
  const last = slide === slides.length - 1;
  const next = () => setSlide(s => Math.min(s + 1, slides.length - 1));
  const back = () => setSlide(s => Math.max(s - 1, 0));

  const toggleTool = (key: string) =>
    setSelectedTools(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));

  const canSend = selectedTools.length > 0 || toolsOther.trim().length > 0;

  const tryAskAi = () => { onClose(); navigate('/chat'); };
  const takeTour = () => { onClose(); startTour(); };
  const backFromForm = () => {
    const connect = slides.indexOf('connect');
    setSlide(connect >= 0 ? connect : 0);
    setStep('intro');
  };

  const send = async () => {
    if (!canSend || !user || submitState === 'sending') return;
    setSubmitState('sending');
    try {
      await submitIntegrationRequest({
        userId: user.id,
        organizationId: currentCompany?.organization_id ?? null,
        tools: selectedTools,
        other: toolsOther,
        note: toolsNote,
        replyTo: user.email ?? '',
      });
      setSubmitState('idle');
      setSelectedTools([]);
      setToolsOther('');
      setToolsNote('');
      setStep('done');
    } catch (err) {
      console.error('integration request failed:', err);
      setSubmitState('error');
    }
  };

  // Arrow keys move between slides (not while typing in the form).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (step !== 'intro') return;
    if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
  };

  const company = currentCompany?.name || 'your company';

  const content: Record<Slide, { band: ReactNode; title: string; body: ReactNode }> = {
    narrative: {
      band: <Band tint="pink"><NarrativeArt /></Band>,
      title: 'Employer Narrative is coming',
      body: (
        <>
          <p>
            See how closely AI tells your employer story. We read your careers site and job ads, list the claims you make
            about working at {company}, and measure how often AI answers to candidates repeat them, leave them out or
            contradict them.
          </p>
          <p className="mt-2 text-[12px] text-[#9ca3af]">Coming {NARRATIVE_LAUNCH_LABEL}. Your PerceptionX team will walk you through it when it launches.</p>
        </>
      ),
    },
    'ask-ai': {
      band: <Band tint="teal"><AskAiDemo /></Band>,
      title: 'Ask PerceptionX anything',
      body: (
        <>
          <p>
            Ask about sentiment, sources, competitors or themes in plain language. Answers are scoped to the company, market
            and function you are looking at, and every one cites its sources. Attach a survey or report to compare it with
            your PerceptionX data.
          </p>
          <button type="button" onClick={tryAskAi} className={linkBtn}>
            Try Ask AI <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </>
      ),
    },
    connect: {
      band: <Band tint="teal"><ConnectArt /></Band>,
      title: 'Use PerceptionX inside your AI assistant',
      body: (
        <>
          <p>
            Add PerceptionX to ChatGPT or Claude and ask from there: "how is our sentiment trending in EMEA", "which
            sources mention our interview process", "summarise this quarter for the board".
          </p>
          <button type="button" onClick={() => setStep('form')} className={linkBtn}>
            Set up in my AI assistant <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </>
      ),
    },
    tour: {
      band: <Band tint="navy"><TourArt /></Band>,
      title: 'Want a full tour?',
      body: (
        <p>
          A quick walk through every page, about two minutes: what each one shows and where to click. You can start it again
          anytime from Tour in the sidebar.
        </p>
      ),
    },
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="z-[60] bg-[rgba(19,39,79,.38)] backdrop-blur-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          className="fixed left-1/2 top-1/2 z-[61] w-[calc(100%-48px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[18px] border border-[#13274F]/[0.12] bg-white shadow-[0_24px_60px_rgba(19,39,79,.22)] focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 data-[state=open]:duration-300"
        >
          <DialogPrimitive.Title className="sr-only">
            {step === 'intro' ? `What's new in PerceptionX: ${content[current].title}` : step === 'form' ? 'Add PerceptionX to your AI assistant' : 'Thanks, we will be in touch'}
          </DialogPrimitive.Title>

          <DialogPrimitive.Close
            aria-label="Close"
            className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white/85 text-[#6b7280] transition-colors hover:bg-[#f4f4f5] hover:text-[#13274F]"
          >
            <X className="h-[15px] w-[15px]" />
          </DialogPrimitive.Close>

          {step === 'intro' && (
            <div data-slide={current}>
              {content[current].band}

              {/* One height for every slide, so the card does not jump between them. */}
              <div className="min-h-[190px] px-6 pt-5">
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#DB5E89]">What's new in PerceptionX</div>
                <h2 className="mt-1 font-headline text-[21px] font-bold leading-[1.25] tracking-[-0.02em] text-[#13274F]">
                  {content[current].title}
                </h2>
                <div className="mt-2 text-[13.5px] leading-[1.55] text-[#6b7280] [text-wrap:pretty]">{content[current].body}</div>
              </div>

              <div className="flex items-center gap-2.5 px-6 pb-5 pt-[18px]">
                <div className="flex items-center gap-1.5" role="tablist" aria-label="Slides">
                  {slides.map((s, i) => (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={i === slide}
                      aria-label={`Slide ${i + 1} of ${slides.length}`}
                      onClick={() => setSlide(i)}
                      className={cn('h-2 rounded-full transition-all', i === slide ? 'w-5 bg-[#13274F]' : 'w-2 bg-[#13274F]/20 hover:bg-[#13274F]/40')}
                    />
                  ))}
                </div>
                <div className="ml-auto flex items-center gap-2.5">
                  {last ? (
                    <>
                      <button type="button" onClick={onClose} className={backBtn}>Not now</button>
                      <button type="button" onClick={takeTour} className={navyBtn}>Start the tour</button>
                    </>
                  ) : (
                    <>
                      {slide > 0 && <button type="button" onClick={back} className={backBtn}>Back</button>}
                      <button type="button" onClick={next} className={navyBtn}>Next</button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 'form' && (
            <>
              <div className="px-6 pt-[18px]">
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#DB5E89]">Integrations</div>
                <h2 className="mt-1 font-headline text-[19px] font-bold leading-[1.3] tracking-[-0.02em] text-[#13274F]">
                  Add PerceptionX to your AI assistant
                </h2>
                <p className="mt-1 text-[13px] leading-[1.5] text-[#6b7280]">
                  Open PerceptionX in your assistant's directory, connect it and sign in with your PerceptionX login.
                </p>

                <div className="mt-[14px] grid grid-cols-2 gap-2">
                  {ASSISTANT_LISTINGS.map(a => (
                    <a
                      key={a.key}
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-11 items-center gap-2.5 rounded-xl border border-[#13274F]/[0.14] bg-white px-3 text-[13.5px] font-semibold text-[#13274F] transition-colors hover:border-[#DB5E89]"
                    >
                      <Favicon domain={a.domain} size="md" className="rounded" />
                      Add to {a.name}
                      <ArrowUpRight aria-hidden="true" className="ml-auto h-4 w-4 text-[#9ca3af]" />
                    </a>
                  ))}
                </div>

                <h3 className="mt-5 border-t border-[#13274F]/10 pt-4 text-[14px] font-semibold leading-[1.3] text-[#13274F]">
                  Use another assistant?
                </h3>
                <p className="mt-1 text-[13px] leading-[1.5] text-[#6b7280]">
                  Tell us which ones your team uses and we will get in touch.
                </p>

                <div className="mt-3 flex flex-wrap gap-[7px]">
                  {FORM_TOOLS.map(t => {
                    const on = selectedTools.includes(t.key);
                    return (
                      <button
                        key={t.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleTool(t.key)}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-full border px-[11px] text-[12.5px] text-[#13274F] transition-colors',
                          on ? 'border-[#DB5E89] bg-[#DB5E89]/[0.08] font-semibold' : 'border-[#13274F]/[0.14] bg-white font-normal hover:border-[#DB5E89]/60'
                        )}
                      >
                        <Favicon domain={t.domain} size="sm" className="!h-3.5 !w-3.5 rounded-sm" />
                        {t.name}
                      </button>
                    );
                  })}
                </div>

                <input
                  value={toolsOther}
                  onChange={e => setToolsOther(e.target.value)}
                  placeholder="Anything else: internal tools, agents, BI…"
                  className={cn(fieldClass, 'mt-2.5 h-10 px-3')}
                />
                <textarea
                  value={toolsNote}
                  onChange={e => setToolsNote(e.target.value)}
                  rows={2}
                  placeholder="What would you ask it? (optional)"
                  className={cn(fieldClass, 'mt-2 resize-none px-3 py-2.5')}
                />
                <div className="mt-2.5 flex items-center gap-1.5 text-xs text-[#9ca3af]">
                  <Mail className="h-[13px] w-[13px]" />
                  We will reply to {user?.email ?? 'your account email'}
                </div>
                {submitState === 'error' && (
                  <div className="mt-2.5 inline-flex h-8 items-center rounded-full border border-[#dc2626]/40 bg-[#dc2626]/[0.06] px-3 text-[12.5px] text-[#b91c1c]">
                    Could not send that. Please try again.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5 px-6 pb-5 pt-4">
                <button type="button" onClick={send} disabled={!canSend || submitState === 'sending'} className={navyBtn}>
                  {submitState === 'sending' ? (<><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending…</>) : 'Send'}
                </button>
                <button type="button" onClick={backFromForm} className={backBtn}>Back</button>
                <span className="ml-auto text-xs text-[#9ca3af]">
                  {selectedTools.length === 0 ? 'Pick any that apply' : `${selectedTools.length} selected`}
                </span>
              </div>
            </>
          )}

          {step === 'done' && (
            <>
              <div className="flex flex-col items-center gap-2.5 px-6 pb-2 pt-[26px] text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0DBCBA]/[0.14] text-[#0F6E6D]">
                  <Check className="h-5 w-5" />
                </span>
                <h2 className="font-headline text-[19px] font-bold leading-[1.3] tracking-[-0.02em] text-[#13274F]">Thanks, we will be in touch</h2>
                <p className="max-w-[360px] text-[13px] leading-[1.5] text-[#6b7280]">
                  We will get in touch about the assistants you picked. In the meantime, Ask AI is live on every dashboard.
                </p>
              </div>
              <div className="flex justify-center gap-2.5 px-6 pb-[22px] pt-4">
                <button type="button" onClick={tryAskAi} className={navyBtn}>Try Ask AI</button>
                <button type="button" onClick={onClose} className={outlineBtn}>Back to dashboard</button>
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
