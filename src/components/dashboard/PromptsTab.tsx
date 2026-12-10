import { useMemo, useCallback, memo } from "react";
import { PromptData } from "@/types/dashboard";
import { ResponseDetailsModal } from "./ResponseDetailsModal";
import { PromptResponse } from "@/types/dashboard";
import { PromptTable } from "./PromptTable";
import type { RefreshProgress } from "@/hooks/useRefreshPrompts";
import { usePersistedState } from "@/hooks/usePersistedState";

interface PromptsTabProps {
  promptsData: PromptData[];
  responses: PromptResponse[];
  companyName?: string;
  onRefresh?: () => void;
  onRefreshPrompts: (promptIds: string[], companyName: string) => Promise<void>;
  isRefreshing: boolean;
  refreshProgress: RefreshProgress | null;
  responseTexts?: Record<string, string>;
  fetchResponseTexts?: (ids: string[]) => Promise<Record<string, string>>;
  scopeCompanyIds?: string[];
  // True while the raw response stream is still arriving (loads AFTER first
  // paint) — forwarded to PromptTable so it skeletons instead of "No prompts".
  responsesLoading?: boolean;
  // Reliability-audit stream failure state + targeted retry (see PromptTable).
  streamError?: boolean;
  onRetry?: () => void;
  selectedJobFunction?: string;
  onJobFunctionChange?: (value: string) => void;
}

export const PromptsTab = memo(({
  promptsData,
  responses,
  companyName = 'your company',
  onRefreshPrompts,
  isRefreshing,
  refreshProgress,
  responseTexts,
  fetchResponseTexts,
  scopeCompanyIds,
  responsesLoading = false,
  streamError = false,
  onRetry,
  selectedJobFunction = 'all',
  onJobFunctionChange,
}: PromptsTabProps) => {
  // Modal state - persisted
  const [selectedPrompt, setSelectedPrompt] = usePersistedState<string | null>('promptsTab.selectedPrompt', null);
  const [isModalOpen, setIsModalOpen] = usePersistedState<boolean>('promptsTab.isModalOpen', false);

  // Pre-index responses by prompt text for O(1) lookup instead of O(n) filter
  const responsesByPrompt = useMemo(() => {
    const map = new Map<string, PromptResponse[]>();
    responses.forEach(r => {
      const text = r.confirmed_prompts?.prompt_text;
      if (text) {
        if (!map.has(text)) map.set(text, []);
        map.get(text)!.push(r);
      }
    });
    return map;
  }, [responses]);

  const handlePromptClick = useCallback((promptText: string) => {
    setSelectedPrompt(promptText);
    setIsModalOpen(true);
  }, []);

  const getPromptResponses = useCallback((promptText: string) => {
    return responsesByPrompt.get(promptText) || [];
  }, [responsesByPrompt]);

  const existingJobFunctions = useMemo(() => {
    const functions = new Set<string>();
    promptsData.forEach(p => {
      if (p.jobFunctionContext) functions.add(p.jobFunctionContext);
    });
    return Array.from(functions).sort((a, b) => a.localeCompare(b));
  }, [promptsData]);

  // Filter the table by the shared job-function pill selection (matches Overview/Sources/Competitors)
  const filteredPromptsData = useMemo(() => {
    if (!selectedJobFunction || selectedJobFunction === 'all') return promptsData;
    return promptsData.filter(p => (p.jobFunctionContext || '').trim() === selectedJobFunction);
  }, [promptsData, selectedJobFunction]);

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-hidden">
      {/* Main Section Header */}
      <div className="space-y-2" data-tour="prompts-heading">
        <h2 className="text-2xl font-medium tracking-[-0.02em] text-gray-900">Prompts</h2>
        <p className="text-gray-600">
          Monitor and analyze {companyName}'s prompt performance across different AI models and track response quality.
        </p>
      </div>

      {/* Job function filter lives in the top bar (DashboardHeader). */}

      {/* Single Combined Table */}
      <PromptTable
        prompts={filteredPromptsData}
        onPromptClick={handlePromptClick}
        responsesLoading={responsesLoading}
        streamError={streamError}
        onRetry={onRetry}
      />

      {/* Response Details Modal */}
      {selectedPrompt && (
        <ResponseDetailsModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            // Keep selectedPrompt so it can be restored
          }}
          promptText={selectedPrompt}
          responses={getPromptResponses(selectedPrompt)}
          promptsData={promptsData}
          companyName={companyName}
          onRefreshPrompt={onRefreshPrompts}
          scopeCompanyIds={scopeCompanyIds}
          isRefreshing={isRefreshing}
          refreshProgress={refreshProgress}
          responseTexts={responseTexts}
          fetchResponseTexts={fetchResponseTexts}
        />
      )}
    </div>
  );
});
PromptsTab.displayName = 'PromptsTab';
