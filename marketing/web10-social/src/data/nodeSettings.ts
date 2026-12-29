import { API_ORIGIN, gateFetchInit } from '@/lib/origins';
import { APP_ID, parseSocialSettings, type SocialSettings } from '@/lib/socialSettings';
import { loadNodeTheme } from '../../../shared/appearance/nodeTheme';
import { getNodeConfig } from './ads-catalog';
import { updateNodeConfig } from './moderation';

export interface NodeContentSettings extends SocialSettings { labels: Record<string, string> }

export async function readNodeContentSettings(): Promise<NodeContentSettings> {
  const config = await getNodeConfig();
  const apps = config.app_settings as Record<string, unknown> | undefined;
  return { ...parseSocialSettings(apps?.[APP_ID]), labels: { ...(config.brand_nav_labels as Record<string, string> | undefined) } };
}

export async function saveNodeContentSettings({ labels, ...settings }: NodeContentSettings): Promise<void> {
  // The node replaces each field whole: re-read so other apps' settings survive.
  const config = await getNodeConfig();
  await updateNodeConfig({
    app_settings: { ...(config.app_settings as Record<string, unknown> | undefined), [APP_ID]: settings },
    brand_nav_labels: labels,
  });
  console.log('[social-settings] saved', { surfaces: settings.surfaces.length, kinds: settings.kinds.length });
  const url = `${API_ORIGIN}/theme`;
  await loadNodeTheme(API_ORIGIN, { ...gateFetchInit(url), cache: 'reload' });
}
