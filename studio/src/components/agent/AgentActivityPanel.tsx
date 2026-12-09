import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocalAgentToolStep } from '../../../../shared/local-agent-chat';
import { useI18n } from '../../i18n/I18n';
import { RemixIcon } from '../../icons/RemixIcons';
import { AgentMarkdown } from './AgentMarkdown';
import { describeToolStep, formatStepDuration, formatToolPayload } from './agentToolFormat';

export interface AgentActivityPanelProps {
  readonly thinking?: string;
  readonly toolSteps?: readonly LocalAgentToolStep[];
  readonly isStreaming: boolean;
  readonly hasAnswerText: boolean;
}

function summarizeThinkingSnippet(thinking: string): string {
  const firstLine = thinking
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^[#>*\-\s]+/, '').trim())
    .find((line) => line.length > 0);
  if (!firstLine) return '';
  return firstLine.length > 48 ? `${firstLine.slice(0, 47)}…` : firstLine;
}

function ToolStepItem({ step, locale }: { step: LocalAgentToolStep; locale: string }) {
  const isZh = locale.toLowerCase().startsWith('zh');
  const display = useMemo(() => describeToolStep(step, locale), [step, locale]);
  const formattedInput = useMemo(() => formatToolPayload(step.inputPreview), [step.inputPreview]);
  const formattedOutput = useMemo(() => formatToolPayload(step.summary), [step.summary]);
  const hasDetails = Boolean(formattedInput || formattedOutput);

  const statusIcon =
    step.status === 'running' ? (
      <RemixIcon name="loader-4-line" size={12} className="om-agent-step-spinner" aria-hidden />
    ) : step.status === 'error' ? (
      <RemixIcon name="alert-line" size={12} className="om-agent-step-error-icon" aria-hidden />
    ) : (
      <RemixIcon name="check-line" size={12} className="om-agent-step-done-icon" aria-hidden />
    );

  const rowHeader = (
    <>
      <span className="om-agent-step-status" data-status={step.status} aria-hidden="true">
        {statusIcon}
      </span>
      <RemixIcon name={display.icon} size={13} className="om-agent-step-kind-icon" aria-hidden />
      <span className="om-agent-step-label">{display.label}</span>
      {display.target && (
        <span className="om-agent-step-target" title={display.target}>
          {display.target}
        </span>
      )}
      {display.duration && <span className="om-agent-step-duration">{display.duration}</span>}
      {hasDetails && (
        <RemixIcon name="arrow-right-s-line" size={13} className="om-agent-step-chevron" aria-hidden />
      )}
    </>
  );

  if (!hasDetails) {
    return (
      <div className="om-agent-step-row" data-status={step.status} title={step.name}>
        {rowHeader}
      </div>
    );
  }

  return (
    <details className="om-agent-step" data-status={step.status}>
      <summary className="om-agent-step-summary" title={step.name}>
        {rowHeader}
      </summary>
      <div className="om-agent-step-body">
        <div className="om-agent-step-raw-name">{step.name}</div>
        {formattedInput && (
          <div className="om-agent-step-section">
            <div className="om-agent-step-section-label">{isZh ? '参数' : 'Input'}</div>
            <pre className="om-agent-step-pre">{formattedInput}</pre>
          </div>
        )}
        {formattedOutput && (
          <div className="om-agent-step-section">
            <div className="om-agent-step-section-label">
              {step.status === 'error' ? (isZh ? '错误' : 'Error') : isZh ? '结果' : 'Output'}
            </div>
            <pre className="om-agent-step-pre" data-error={step.status === 'error' || undefined}>
              {formattedOutput}
            </pre>
          </div>
        )}
      </div>
    </details>
  );
}

export function AgentActivityPanel({
  thinking,
  toolSteps = [],
  isStreaming,
  hasAnswerText,
}: AgentActivityPanelProps) {
  const { locale, t } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const trimmedThinking = thinking?.trim() ?? '';
  const hasThinking = trimmedThinking.length > 0;
  const hasTools = toolSteps.length > 0;

  const runningStep = useMemo(
    () => toolSteps.find((step) => step.status === 'running') ?? null,
    [toolSteps],
  );
  const errorCount = useMemo(
    () => toolSteps.filter((step) => step.status === 'error').length,
    [toolSteps],
  );
  const totalDuration = useMemo(() => {
    if (toolSteps.length === 0) return undefined;
    const starts = toolSteps.map((s) => s.startedAt).filter((v) => typeof v === 'number');
    const ends = toolSteps
      .map((s) => s.finishedAt)
      .filter((v): v is number => typeof v === 'number');
    if (starts.length === 0 || ends.length === 0) return undefined;
    return formatStepDuration(Math.min(...starts), Math.max(...ends));
  }, [toolSteps]);

  const activeWork = isStreaming;
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const [thinkingUserOpen, setThinkingUserOpen] = useState<boolean | null>(null);
  const thinkingProseRef = useRef<HTMLDivElement | null>(null);
  const thinkingPinnedToBottomRef = useRef(true);

  const isOpen = userOpen !== null ? userOpen : activeWork;
  const isThinkingOpen =
    thinkingUserOpen !== null
      ? thinkingUserOpen
      : isStreaming || !hasTools;

  useEffect(() => {
    if (!isStreaming || !isOpen || !isThinkingOpen) return;
    const el = thinkingProseRef.current;
    if (!el || !thinkingPinnedToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [trimmedThinking, isStreaming, isOpen, isThinkingOpen]);

  if (!hasThinking && !hasTools) return null;

  // Compute concise, friendly header label
  let summaryTitle: string;
  if (runningStep) {
    const runningInfo = describeToolStep(runningStep, locale);
    summaryTitle = runningInfo.target
      ? `${runningInfo.label} · ${runningInfo.target}`
      : runningInfo.label;
  } else if (isStreaming) {
    if (hasTools) {
      summaryTitle = isZh
        ? `正在思考…（已完成 ${toolSteps.length} 步）`
        : `Thinking… (${toolSteps.length} ${toolSteps.length === 1 ? 'step' : 'steps'})`;
    } else {
      summaryTitle = isZh ? '正在思考…' : 'Thinking…';
    }
  } else if (hasTools) {
    if (isZh) {
      summaryTitle =
        errorCount > 0
          ? `执行了 ${toolSteps.length} 个步骤（${errorCount} 项异常）`
          : hasThinking
            ? `已思考并执行 ${toolSteps.length} 个步骤`
            : `已执行 ${toolSteps.length} 个步骤`;
    } else {
      const stepUnit = toolSteps.length === 1 ? 'step' : 'steps';
      summaryTitle =
        errorCount > 0
          ? `${toolSteps.length} ${stepUnit} (${errorCount} failed)`
          : hasThinking
            ? `Thought · ${toolSteps.length} ${stepUnit}`
            : `Used ${toolSteps.length} ${stepUnit}`;
    }
  } else {
    summaryTitle = isZh ? '思考过程' : t('Reasoning');
  }

  const thinkingSnippet = hasThinking ? summarizeThinkingSnippet(trimmedThinking) : '';
  const summaryState: 'running' | 'error' | 'done' = activeWork
    ? 'running'
    : errorCount > 0
      ? 'error'
      : 'done';

  return (
    <details className="om-agent-activity" data-status={summaryState} open={isOpen}>
      <summary
        className="om-agent-activity-summary"
        aria-label={isZh ? '执行过程' : t('Tool calls')}
        onClick={(event) => {
          event.preventDefault();
          setUserOpen(!isOpen);
        }}
      >
        <RemixIcon name="arrow-right-s-line" size={14} className="om-agent-activity-chevron" aria-hidden />
        <span className="om-agent-activity-status" data-status={summaryState} aria-hidden="true">
          {summaryState === 'running' ? (
            <RemixIcon name="loader-4-line" size={13} className="om-agent-step-spinner" />
          ) : summaryState === 'error' ? (
            <RemixIcon name="alert-line" size={13} className="om-agent-step-error-icon" />
          ) : (
            <RemixIcon name={hasTools ? 'checkbox-circle-line' : 'sparkling-line'} size={13} />
          )}
        </span>
        <span className="om-agent-activity-title">{summaryTitle}</span>
        {totalDuration && !activeWork && (
          <span className="om-agent-activity-duration">{totalDuration}</span>
        )}
      </summary>

      <div className="om-agent-activity-list">
        {hasThinking && (
          <details className="om-agent-step om-agent-step-thinking" open={isThinkingOpen}>
            <summary
              className="om-agent-step-summary"
              onClick={(event) => {
                event.preventDefault();
                setThinkingUserOpen(!isThinkingOpen);
              }}
            >
              <span
                className="om-agent-step-status"
                data-status={isStreaming ? 'running' : 'done'}
                aria-hidden="true"
              >
                <RemixIcon name="sparkling-line" size={12} />
              </span>
              <span className="om-agent-step-label">{isZh ? '推理过程' : t('Reasoning')}</span>
              {thinkingSnippet && (
                <span className="om-agent-step-target" title={thinkingSnippet}>
                  {thinkingSnippet}
                </span>
              )}
              <RemixIcon name="arrow-right-s-line" size={13} className="om-agent-step-chevron" aria-hidden />
            </summary>
            <div
              ref={thinkingProseRef}
              className="om-agent-thinking-prose"
              onScroll={(event) => {
                const el = event.currentTarget;
                thinkingPinnedToBottomRef.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight <= 32;
              }}
            >
              <AgentMarkdown content={trimmedThinking} compact />
            </div>
          </details>
        )}

        {toolSteps.map((step) => (
          <ToolStepItem key={step.callId} step={step} locale={locale} />
        ))}
      </div>
    </details>
  );
}
