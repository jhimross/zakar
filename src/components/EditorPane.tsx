// The note pane. The editor itself (TipTap, ProseMirror, Markdown: most of the app's code) is a separate chunk,
// so sign-in, the sidebar and page lists start without it. preloadEditor() fetches it in the background.
import { lazy, Suspense } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { useUI } from '../store';
import { BrandMark } from './Brand';
import { OfflineBanner } from './SyncBadge';
import { modKey } from '../lib/platform';

const loadEditor = () => import('./Editor');
const PageEditor = lazy(loadEditor);

let preloaded = false;
/** Load the editor code while the app is idle, so opening the first note doesn't wait for it. */
export function preloadEditor() {
  if (preloaded) return;
  preloaded = true;
  const run = () => void loadEditor().catch(() => { preloaded = false; });
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 300);
}

export function EditorPane() {
  const pageId = useUI((s) => s.pageId);
  const set = useUI((s) => s.set);
  const page = useLiveQuery(() => (pageId ? db.pages.get(pageId) : undefined), [pageId]);

  if (!pageId || !page || page.purged) {
    return (
      <main className="ed">
        <OfflineBanner />
        <div className="empty">
          <BrandMark size={44} className="empty-brand" />
          <p>Select a page<span className="kbd-hint">, or press <kbd>{modKey}K</kbd> to search</span>.</p>
          <button className="mobile-only btn" onClick={() => set({ pane: 'list' })}>Back to pages</button>
        </div>
      </main>
    );
  }
  return (
    <Suspense fallback={<main className="ed"><OfflineBanner /></main>}>
      <PageEditor key={page.id} page={page} />
    </Suspense>
  );
}
