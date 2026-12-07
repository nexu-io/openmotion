import { useI18n } from '../i18n/I18n';
import discordLogo from './community-discord.svg';
import feishuLogo from '../../../packages/design-system/brand/community-feishu.svg';

export const discord = { platform: 'Discord', href: '', icon: discordLogo };
export const feishu = { platform: '飞书', href: '', icon: feishuLogo };

export function useCommunityLink() {
  const { t, locale } = useI18n();
  const { platform, href, icon } = locale === 'zh-CN' ? feishu : discord;
  return { href, icon, label: t('Join OpenMotion on {platform}', { platform }) };
}

export function CommunityLink() {
  return null;
}
