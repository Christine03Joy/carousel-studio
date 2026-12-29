import { useEffect, useState } from 'react';
import type { Project } from '../../shared/types';
import { api } from './lib/api';
import { computeStatus, useSettings, type ServerInfo } from './lib/settings';
import { Dashboard } from './components/Dashboard';
import { SettingsModal } from './components/SettingsModal';
import { Workspace } from './components/Workspace';
import { ErrorBox, Spinner } from './components/ui';
import { CopyrightBadge } from './components/Copyright';

type View = { name: 'dashboard' } | { name: 'workspace'; project: Project; tab?: 'create' | 'add' };

export function App() {
  const [server, setServer] = useState<ServerInfo | null>(null);
  const settingsState = useSettings();
  const status = computeStatus(server, settingsState);
  const [view, setView] = useState<View>({ name: 'dashboard' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState(false);

  useEffect(() => { api.status().then(setServer).catch((e) => setError(e.message)); }, []);

  // Keep the open project in the URL (#p_xxx) so a page refresh returns to it.
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id) open(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function open(id: string, tab?: 'create' | 'add') {
    setLoading(true);
    try {
      const project = await api.project(id);
      setView({ name: 'workspace', project, tab });
      history.replaceState(null, '', `#${id}`);
    } catch (e) {
      setError((e as Error).message);
      history.replaceState(null, '', location.pathname);
    } finally { setLoading(false); }
  }

  return (
    <div className="h-full">
      {error && <div className="fixed left-1/2 top-3 z-[60] w-[min(600px,90vw)] -translate-x-1/2"><ErrorBox message={error} onClose={() => setError('')} /></div>}
      {loading && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"><Spinner className="h-8 w-8" /></div>}
      {view.name === 'dashboard'
        ? <Dashboard status={status} onOpen={open} onSettings={() => setSettings(true)} />
        : <Workspace key={view.project.id} project={view.project} status={status} onSettings={() => setSettings(true)} initialTab={view.tab} onExit={() => { setView({ name: 'dashboard' }); history.replaceState(null, '', location.pathname); }} />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
      <CopyrightBadge inEditor={view.name === 'workspace'} />
    </div>
  );
}
