import { lazy, Suspense, useEffect } from 'react';
import { hasFiles } from './import/drop';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, requestPersistentStorage } from './data/db';
import { startSync, useSync } from './data/sync';
import { consolidateSections, createNotebook } from './data/actions';
import { ask, useUI } from './store';
import { Sidebar } from './components/Sidebar';
import { PageList } from './components/PageList';
import { EditorPane, preloadEditor } from './components/EditorPane';
import { MoveDialog } from './components/MoveDialog';
import { DialogHost, Toast } from './components/Overlays';
import { Icon } from './components/Icon';
import { BrandMark } from './components/Brand';
import { initAuth, useAuth } from './data/auth';
import { LoadingScreen, LoginScreen, SetupScreen } from './components/AuthScreens';
import { PasswordDialog, UsersDialog } from './components/AccountDialogs';
import { InstallGuide } from './components/Install';
import { ImageDialog } from './components/ImageDialog';
import { AboutDialog, WhatsNewHost } from './components/ReleaseNotes';
import { useUpdate } from './lib/updates';
import { modKey } from './lib/platform';

// Loaded when first opened: search (MiniSearch) and import (JSZip) aren't needed to start the app.
const CommandPalette = lazy(() => import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })));
const ImportDialog = lazy(() => import('./import/ImportDialog').then((m) => ({ default: m.ImportDialog })));

export default function Root() {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const theme = useUI((s) => s.theme);
  useEffect(() => { void initAuth(); }, []);
  useEffect(() => { if (status === 'ready' && user) useUI.getState().resetForUser(user.id); }, [status, user]);
  useTheme(theme);
  const screen = status === 'loading' ? <LoadingScreen /> : status === 'setup' ? <SetupScreen /> : status === 'login' ? <LoginScreen /> : <App />;
  return <>{screen}<InstallGuide /><ImageDialog /><UpdatingPill /></>;
}

function UpdatingPill() {
  const updating = useUpdate((s) => s.updating);
  return updating ? <div className="updating-pill" role="status"><span className="sync-dot" />Updating Zakar to the latest version…</div> : null;
}

function useTheme(theme: string) {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191918' : '#FBFBFA');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

/** A file dropped outside a drop target would make the browser open it and leave the app. */
function useFileDropGuard() {
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.type === 'dragover' && e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => { window.removeEventListener('dragover', guard); window.removeEventListener('drop', guard); };
  }, []);
}

function App() {
  const ui = useUI();
  useFileDropGuard();
  const syncState = useSync((s) => s.state);
  const notebookCount = useLiveQuery(async () => (await db.notebooks.toArray()).filter((n) => !n.deleted_at).length, []);
  const sectionCount = useLiveQuery(async () => (await db.sections.toArray()).filter((s) => !s.deleted_at).length, []);
  const lastSynced = useSync((s) => s.lastSynced);

  // Sections are no longer shown: fold any extra ones (older data, other devices) into their notebook.
  useEffect(() => { if (sectionCount !== undefined && syncState !== 'syncing') void consolidateSections(); }, [sectionCount, lastSynced, syncState]);

  useEffect(() => { startSync(); void requestPersistentStorage(); preloadEditor(); }, []);

  // Shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); ui.set({ paletteOpen: !useUI.getState().paletteOpen }); }
      if (mod && e.key === '\\') { e.preventDefault(); ui.set({ focus: !useUI.getState().focus }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep a valid selection when notebooks change (e.g. after first sync).
  useEffect(() => {
    void (async () => {
      if (ui.notebookId) {
        const nb = await db.notebooks.get(ui.notebookId);
        if (nb && !nb.deleted_at) return;
      }
      const first = (await db.notebooks.toArray()).filter((n) => !n.deleted_at).sort((a, b) => (a.sort_key < b.sort_key ? -1 : 1))[0];
      if (first) ui.set({ notebookId: first.id, sectionId: null });
    })();
  }, [notebookCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const firstRun = notebookCount === 0;

  return (
    <div className={`app pane-${ui.pane} view-${ui.view} ${ui.focus ? 'focus' : ''}`}>
      {/* With no note open there's no title bar, so focus mode needs its own way back. */}
      {ui.focus && !ui.pageId && (
        <button className="icon-btn focus-btn on focus-show" title={`Show sidebar (${modKey}\\)`} aria-label="Show sidebar"
          onClick={() => ui.set({ focus: false })}><Icon name="sidebar" /></button>
      )}
      <Sidebar />
      {firstRun ? (
        <Welcome syncing={syncState === 'syncing'} />
      ) : (
        <>
          <PageList />
          <EditorPane />
        </>
      )}
      <Suspense fallback={null}>
        {ui.paletteOpen && <CommandPalette />}
        {ui.importOpen && <ImportDialog />}
      </Suspense>
      {ui.moveOpen && <MoveDialog />}
      {ui.usersOpen && <UsersDialog />}
      {ui.passwordOpen && <PasswordDialog />}
      {ui.aboutOpen && <AboutDialog />}
      <WhatsNewHost />
      <DialogHost />
      <Toast />
    </div>
  );
}

function Welcome({ syncing }: { syncing: boolean }) {
  const ui = useUI();
  return (
    <main className="welcome">
      <div className="welcome-card">
        <BrandMark size={56} className="empty-brand" />
        <h1>Welcome to Zakar</h1>
        <p className="muted">Write it down. Remember. Notebooks and pages that work offline and sync when you're back online.</p>
        {syncing && <p className="muted small">Checking for notes from your other devices…</p>}
        <div className="row gap center">
          <button className="btn primary" onClick={async () => {
            const name = await ask('Name your first notebook', 'My Notebook', 'Create');
            if (name === null) return;
            const { notebook, section } = await createNotebook(name);
            ui.openNotebook(notebook.id, section.id);
          }}><Icon name="plus" />Create a notebook</button>
          <button className="btn" onClick={() => ui.set({ importOpen: true })}><Icon name="download" />Import .md files</button>
        </div>
      </div>
    </main>
  );
}
