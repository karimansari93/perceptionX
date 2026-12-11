// What's-new announcements. Bump ANNOUNCEMENT_VERSION to ship the next one:
// the modal re-opens once for every user who has not dismissed that version
// (announcement_seen keeps one row per user per version). Previous version:
// 'ask-ai-and-integrations-2026-09' (Ask AI and the integrations form).
//
// Since December 2026 new accounts see it too (Karim, 2026-12-10): invitees
// get it once, on their first dashboard visit after the welcome form, and it
// ends on the offer of the full tour.
export const ANNOUNCEMENT_VERSION = 'whats-new-narrative-2026-12';

export type AnnouncementStep = 'intro' | 'form' | 'done';

export interface AssistantMark {
  key: string;
  name: string;
  domain: string;
}

// The four assistants named in the intro card, in order.
export const INTRO_ASSISTANTS: AssistantMark[] = [
  { key: 'chatgpt', name: 'ChatGPT', domain: 'chatgpt.com' },
  { key: 'copilot', name: 'Microsoft Copilot', domain: 'copilot.microsoft.com' },
  { key: 'claude', name: 'Claude', domain: 'claude.ai' },
  { key: 'gemini', name: 'Gemini', domain: 'gemini.google.com' },
];

export interface AssistantListing extends AssistantMark {
  /** PerceptionX's page in that assistant's own directory. */
  url: string;
}

// Assistants where PerceptionX is listed in the directory: the Connect AI
// form links straight to these. ChatGPT: OpenAI's app directory (app approved
// 2026-09-20). Claude: the listing is a plugin page in Anthropic's directory (published 2026-12-11).
export const ASSISTANT_LISTINGS: AssistantListing[] = [
  {
    key: 'chatgpt', name: 'ChatGPT', domain: 'chatgpt.com',
    url: 'https://chatgpt.com/plugins/plugin_asdk_app_6a9a84607ce88191a3cf97bef308fe06',
  },
  { key: 'claude', name: 'Claude', domain: 'claude.ai', url: 'https://claude.ai/plugins/id/plugin_012U32RwgwGij1k3kMkpDSzA?via=directory' },
];

const LISTED = new Set(ASSISTANT_LISTINGS.map(a => a.key));

// The request form's chips: the assistants above that have no listing yet,
// plus Perplexity and Slack.
export const FORM_TOOLS: AssistantMark[] = [
  ...INTRO_ASSISTANTS.filter(a => !LISTED.has(a.key)),
  { key: 'perplexity', name: 'Perplexity', domain: 'perplexity.ai' },
  { key: 'slack', name: 'Slack', domain: 'slack.com' },
];
