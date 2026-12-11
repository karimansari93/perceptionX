import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const startTour = vi.fn();
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'someone@example.com' } }) }));
vi.mock('@/contexts/CompanyContext', () => ({ useCompany: () => ({ currentCompany: { name: 'Acme', organization_id: 'o1' } }) }));
vi.mock('@/contexts/WalkthroughContext', async (orig) => ({
  ...(await orig<typeof import('@/contexts/WalkthroughContext')>()),
  useWalkthrough: () => ({ isRunning: false, start: startTour, stop: () => {} }),
}));

describe("what's new popup", () => {
  it('opens on Narrative, steps through every slide and ends on the tour offer', async () => {
    const { WhatsNewModal, WHATS_NEW_SLIDES } = await import('@/components/announcement/WhatsNewModal');
    const onClose = vi.fn();
    render(<MemoryRouter><WhatsNewModal open initialStep="intro" onClose={onClose} /></MemoryRouter>);

    expect(WHATS_NEW_SLIDES[0]).toBe('narrative');
    expect(WHATS_NEW_SLIDES[WHATS_NEW_SLIDES.length - 1]).toBe('tour');
    expect(screen.getByRole('heading', { name: 'Employer Narrative is coming' })).toBeInTheDocument();

    for (let i = 1; i < WHATS_NEW_SLIDES.length; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Want a full tour?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start the tour' }));
    expect(onClose).toHaveBeenCalled();
    expect(startTour).toHaveBeenCalled();
  });

  it('opens straight on Connect AI from the rail, and Back returns to the Connect slide', async () => {
    const { WhatsNewModal, WHATS_NEW_SLIDES } = await import('@/components/announcement/WhatsNewModal');
    if (!WHATS_NEW_SLIDES.includes('connect')) return;
    render(<MemoryRouter><WhatsNewModal open initialStep="form" onClose={() => {}} /></MemoryRouter>);
    // The step's heading is also the dialog's screen-reader title, so it appears twice.
    expect(screen.getAllByRole('heading', { name: 'Add PerceptionX to your AI assistant' }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Use PerceptionX inside your AI assistant' })).toBeInTheDocument();
  });

  it('links straight to the ChatGPT and Claude listings and keeps the request form for other assistants', async () => {
    const { WhatsNewModal, WHATS_NEW_SLIDES } = await import('@/components/announcement/WhatsNewModal');
    if (!WHATS_NEW_SLIDES.includes('connect')) return;
    render(<MemoryRouter><WhatsNewModal open initialStep="form" onClose={() => {}} /></MemoryRouter>);

    const claude = screen.getByRole('link', { name: /Add to Claude/ });
    expect(claude).toHaveAttribute('href', 'https://claude.ai/plugins/id/plugin_012U32RwgwGij1k3kMkpDSzA?via=directory');
    expect(claude).toHaveAttribute('target', '_blank');
    const chatgpt = screen.getByRole('link', { name: /Add to ChatGPT/ });
    expect(chatgpt).toHaveAttribute('href', 'https://chatgpt.com/plugins/plugin_asdk_app_6a9a84607ce88191a3cf97bef308fe06');
    expect(chatgpt).toHaveAttribute('rel', 'noopener noreferrer');

    // Listed assistants are links, not request chips; the others are still chips.
    // (A chip's name starts with its favicon's text, so match the end.)
    expect(screen.queryByRole('button', { name: /Claude$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ChatGPT$/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Gemini$/ }));
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });
});

describe('guided tour', () => {
  it('visits every sidebar page, in sidebar order, and ends back on Overview', async () => {
    const { walkthroughRoutes } = await import('@/contexts/WalkthroughContext');
    const { navigationGroups } = await import('@/components/AppSidebar');
    const routes = walkthroughRoutes();
    const pages = navigationGroups.flatMap(g => g.items).map(i => i.route).filter((r): r is string => !!r);

    // Each page's first tour stop comes after the previous page's.
    let cursor = -1;
    for (const page of pages) {
      const at = routes.indexOf(page, cursor + 1);
      expect(at, `tour has no stop on ${page} after position ${cursor}`).toBeGreaterThan(cursor);
      cursor = at;
    }
    expect(routes[0]).toBe('/dashboard');
    expect(routes[routes.length - 1]).toBe('/dashboard');
  });
});
