// Shared React context: extension state + i18n + live updates from storage.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ExtensionState } from '@core/types';
import { makeT, type Translate } from '@i18n/index';
import { STATE_KEY } from '@storage/local-store';
import { send } from './client';

const TEST_WARNINGS_KEY = 'modheader_test_warnings';

interface AppContextValue {
  state: ExtensionState | null;
  t: Translate;
  refresh: () => Promise<void>;
  setState: (state: ExtensionState) => void;
  testWarnings: Record<string, string>;
  setTestWarning: (ruleId: string, message: string | null) => void;
  error: string | null;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testWarnings, setTestWarnings] = useState<Record<string, string>>({});
  const testWarningsRef = useRef<Record<string, string>>({});

  const setTestWarning = useCallback((ruleId: string, message: string | null) => {
    const next = { ...testWarningsRef.current };
    if (message) next[ruleId] = message;
    else delete next[ruleId];
    testWarningsRef.current = next;
    setTestWarnings(next);
    void chrome.storage.session.set({ [TEST_WARNINGS_KEY]: next });
  }, []);

  useEffect(() => {
    void chrome.storage.session.get(TEST_WARNINGS_KEY).then((stored) => {
      const warnings = stored[TEST_WARNINGS_KEY];
      if (warnings && typeof warnings === 'object') {
        testWarningsRef.current = warnings as Record<string, string>;
        setTestWarnings(testWarningsRef.current);
      }
    });
    const listener = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== 'session' || !changes[TEST_WARNINGS_KEY]) return;
      testWarningsRef.current =
        (changes[TEST_WARNINGS_KEY].newValue as Record<string, string> | undefined) ?? {};
      setTestWarnings(testWarningsRef.current);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await send<'STATE_GET', { state: ExtensionState }>('STATE_GET', {});
      setState(data.state);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load state');
    }
  }, []);

  useEffect(() => {
    void refresh();
    const listener = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area === 'local' && changes[STATE_KEY]) {
        const next = changes[STATE_KEY].newValue as ExtensionState | undefined;
        if (next) setState(next);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [refresh]);

  // Theme handling (spec §10.1): system/light/dark via data attribute.
  useEffect(() => {
    const theme = state?.settings.theme ?? 'system';
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [state?.settings.theme]);

  const t = useMemo(() => makeT(state?.settings.locale ?? 'en'), [state?.settings.locale]);

  const value = useMemo(
    () => ({ state, t, refresh, setState, testWarnings, setTestWarning, error }),
    [state, t, refresh, testWarnings, setTestWarning, error],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
