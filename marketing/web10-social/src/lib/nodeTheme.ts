import { useEffect, useState } from 'react';
import {
  attachNodeThemeStylesheet,
  getNodeTheme,
  loadNodeTheme,
  subscribeNodeTheme,
  type NodeTheme,
} from '../../../shared/appearance/nodeTheme';
import { API_ORIGIN, gateFetchInit } from './origins';

export { getNodeTheme, type NodeTheme };

export function useNodeTheme(): NodeTheme {
  const [theme, setTheme] = useState<NodeTheme>(getNodeTheme);
  useEffect(() => {
    setTheme(getNodeTheme());
    return subscribeNodeTheme(setTheme);
  }, []);
  return theme;
}

export function installNodeTheme(): void {
  attachNodeThemeStylesheet(API_ORIGIN);
  void loadNodeTheme(API_ORIGIN, gateFetchInit(`${API_ORIGIN}/theme`));
}
