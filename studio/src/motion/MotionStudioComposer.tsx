import { Button } from 'open-design-ui/button';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useI18n } from '../i18n/I18n';
import { RemixIcon } from '../icons/RemixIcons';
import { useToast } from '../hooks/useToast';
import { StudioToastViewport } from '../components/StudioToastViewport';
import { copyTextWithMethod } from '../utils/clipboard';
import { reportCreativeClick } from './exploreTracking';
import { hasDismissedLocalAgentHandoff, TemplateCopiedHandoffCard } from './TemplateHandoffInfo';
import { useCloudWebMode } from './entitlementModalBus';
import { getMotionPromptStarters, getMotionRandomInspirations, pickNextRandomInspiration } from './motionStudioPromptStarters';
import guideHandUrl from './game/art/guide-hand.webp';

const PLACEHOLDER_ROTATION_MS = 7000;
const GUIDE_HAND_MS = 5200;

const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * First-run composer for Motion Studio: featured starter cards, a Random inspiration button and a rotating
 * placeholder, matching the OpenGame studio composers. OpenMotion has no in-app Agent, so the brief is copied as an
 * Agent instruction and the usual copied-handoff card explains the next step.
 */
export function MotionStudioComposer({ active }: { active: boolean }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const cloudWeb = useCloudWebMode();
  const promptId = useId();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const lastRandomRef = useRef<string | null>(null);
  const starters = useMemo(() => getMotionPromptStarters(locale), [locale]);
  const inspirations = useMemo(() => getMotionRandomInspirations(locale), [locale]);
  const [draft, setDraft] = useState('');
  const [selectedStarterId, setSelectedStarterId] = useState<string | null>(null);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [handDismissed, setHandDismissed] = useState(false);
  const [copiedHandoff, setCopiedHandoff] = useState(false);
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const idle = !draft.trim();

  useEffect(() => { setPlaceholderIndex(0); setSelectedStarterId(null); lastRandomRef.current = null; }, [locale]);
  useEffect(() => {
    if (!active || handDismissed) return;
    if (prefersReducedMotion()) { setHandDismissed(true); return; }
    const timer = window.setTimeout(() => setHandDismissed(true), GUIDE_HAND_MS);
    return () => window.clearTimeout(timer);
  }, [active, handDismissed]);
  useEffect(() => {
    if (!active || !idle || inspirations.length <= 1 || prefersReducedMotion()) return;
    const timer = window.setInterval(() => setPlaceholderIndex(index => (index + 1) % inspirations.length), PLACEHOLDER_ROTATION_MS);
    return () => window.clearInterval(timer);
  }, [active, idle, inspirations.length]);

  const fill = (prompt: string) => {
    setDraft(prompt);
    setManualCopy(null);
    promptRef.current?.focus();
  };
  const applyStarter = (starterId: string, prompt: string, position: number) => {
    reportCreativeClick('creative_studio', 'studio_bar', 'select_scene', { studio: 'motion', navTarget: starterId, position });
    setHandDismissed(true);
    setSelectedStarterId(starterId);
    fill(prompt);
  };
  const pickRandom = () => {
    const picked = pickNextRandomInspiration(inspirations, draft, lastRandomRef.current);
    if (!picked) return;
    reportCreativeClick('creative_studio', 'studio_bar', 'random_inspiration', { studio: 'motion' });
    lastRandomRef.current = picked;
    setHandDismissed(true);
    setSelectedStarterId(null);
    fill(picked);
  };
  const copy = async (event?: FormEvent) => {
    event?.preventDefault();
    const brief = draft.trim();
    if (!brief) return;
    reportCreativeClick('creative_studio', 'studio_bar', 'copy_instruction', { studio: 'motion' });
    const instruction = `${t('Use OpenMotion to create an editable video for this request.')}\n\n${brief}`;
    if (await copyTextWithMethod(instruction)) {
      setManualCopy(null);
      if (!hasDismissedLocalAgentHandoff()) setCopiedHandoff(true);
      toast.showToast(t('Copied. Paste into your Agent.'), 'info');
      return;
    }
    setCopiedHandoff(false);
    setManualCopy(instruction);
    toast.showToast(t('Copy failed. Select and copy the instruction below.'), 'error', 'feedback');
  };
  const copyShortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) void copy(event);
  };
  const placeholder = inspirations[placeholderIndex % inspirations.length] ?? t('Describe your video…');

  return <section className="om-motion-composer" aria-label={t('Motion Studio')}>
    <StudioToastViewport {...toast} />
    <form className="om-motion-composer-box" onSubmit={event => void copy(event)}>
      <label className="sr-only" htmlFor={promptId}>{t('Creative request')}</label>
      <textarea id={promptId} ref={promptRef} maxLength={8000} rows={3} value={draft} placeholder={placeholder}
        onChange={event => { setDraft(event.target.value); setManualCopy(null); }} onKeyDown={copyShortcut} />
      <div className="om-motion-composer-toolbar">
        <Button type="button" variant="plain" className="om-motion-inspire-btn" onClick={pickRandom}>
          <RemixIcon name="sparkling-line" size={14} /><span>{t('Random inspiration')}</span>
        </Button>
        <Button type="submit" variant="ghost" className="om-button h-auto" data-primary="media" disabled={idle}>
          <RemixIcon name="file-copy-line" size={16} />{t('Copy to Agent')}
        </Button>
      </div>
    </form>
    {manualCopy && <textarea className="om-motion-composer-manual" aria-label={t('Agent instruction')} readOnly value={manualCopy} onFocus={event => event.target.select()} />}
    {copiedHandoff && <TemplateCopiedHandoffCard mode={cloudWeb ? 'cloud' : 'local'} onDismiss={() => setCopiedHandoff(false)} />}
    <div className="om-motion-starters" role="group" aria-label={t('Quick start prompts')}>
      {starters.map((starter, index) => <Button key={starter.id} type="button" variant="plain" className="om-motion-starter-card"
        data-active={selectedStarterId === starter.id && draft.trim() === starter.prompt.trim() ? 'true' : undefined}
        onClick={() => applyStarter(starter.id, starter.prompt, index)}>
        <img className="om-motion-starter-thumb" src={starter.coverUrl} alt="" width={48} height={48} decoding="async" />
        <span className="om-motion-starter-copy">
          <strong>{starter.label}</strong>
          <span>{starter.hint}</span>
        </span>
        {index === 0 && !handDismissed && <span className="om-motion-starter-hand" aria-hidden="true"><img src={guideHandUrl} alt="" /></span>}
      </Button>)}
    </div>
  </section>;
}
