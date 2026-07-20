// Minimal hash router for the options page.
import { useEffect, useState } from 'react';

export type Route =
  | { page: 'rules'; resource?: string }
  | { page: 'rule-editor'; ruleId: string | 'new' }
  | { page: 'template-editor'; templateId: string | 'new' }
  | { page: 'templates' }
  | { page: 'import-export' }
  | { page: 'settings' }
  | { page: 'privacy' }
  | { page: 'welcome' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  switch (parts[0]) {
    case 'profile':
      return { page: 'rules' };
    case 'resource':
      return { page: 'rules', resource: decodePart(parts[1]) };
    case 'rule':
      if (parts[1] === 'new') return { page: 'rule-editor', ruleId: 'new' };
      return parts[1] ? { page: 'rule-editor', ruleId: parts[1] } : { page: 'rules' };
    case 'templates':
      if (parts[1] === 'new') return { page: 'template-editor', templateId: 'new' };
      if (parts[1]) return { page: 'template-editor', templateId: parts[1] };
      return { page: 'templates' };
    case 'import-export':
      return { page: 'import-export' };
    case 'settings':
      return { page: 'settings' };
    case 'privacy':
      return { page: 'privacy' };
    case 'welcome':
      return { page: 'welcome' };
    default:
      return { page: 'rules' };
  }
}

function decodePart(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function navigate(path: string): void {
  window.location.hash = path;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
