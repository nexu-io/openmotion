import { useRef } from 'react';
import { useI18n } from '../i18n/I18n';
import { MotionTemplateShelf } from './MotionTemplateShelf';
import { reportCreativeClick } from './exploreTracking';
import { BackToExploreButton } from './BackToExploreButton';
import { MotionPromptHero } from './MotionPromptHero';

export function MotionStudioPage({ active, editorDisabled, onOpenEditor, onBackToExplore, onStartScenario }: {
  active: boolean; editorDisabled: boolean; onOpenEditor: () => void; onBackToExplore?: () => void; onStartScenario?: () => void;
}) {
  const { t, locale } = useI18n();
  const root = useRef<HTMLElement>(null);
  return <main ref={root} className="om-explore" aria-label={t('Motion templates')}>
    <div className="om-discovery-page">
    {onBackToExplore && <div><BackToExploreButton onClick={() => {
      reportCreativeClick('creative_studio', 'studio_bar', 'back_to_explore', { studio: 'motion' });
      onBackToExplore();
    }} /></div>}
    <MotionPromptHero
      editorDisabled={editorDisabled}
      onOpenEditor={onOpenEditor}
      onStartScenario={onStartScenario}
    />
    <MotionTemplateShelf key={locale} root={root} active={active} />
  </div></main>;
}
