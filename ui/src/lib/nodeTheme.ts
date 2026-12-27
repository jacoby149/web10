import { useEffect, useState } from 'react';
import {
  attachNodeThemeStylesheet,
  getNodeTheme,
  loadNodeTheme,
  subscribeNodeTheme,
  type NodeTheme,
} from '../../../marketing/shared/appearance/nodeTheme';
import { config, gateFetchInit } from '../config';

export { getNodeTheme, type NodeTheme };

export function useNodeTheme(): NodeTheme {
  const [theme, setTheme] = useState<NodeTheme>(getNodeTheme);
  useEffect(() => {
    setTheme(getNodeTheme());
    return subscribeNodeTheme(setTheme);
  }, []);
  return theme;
}

/** Always bound to the configured node, never a foreign query-param provider. */
export function installNodeTheme(cacheBust?: string | number): void {
  const origin = config.REACT_APP_API_ORIGIN;
  attachNodeThemeStylesheet(origin, cacheBust);
  void loadNodeTheme(origin, gateFetchInit(`${origin}/theme`));
}
