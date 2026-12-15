// Drop .md files from the desktop onto a notebook (sidebar row or its page list) to add them as pages.
import { captureDrop } from '../import/drop';
import { saveRows } from '../data/actions';
import { db } from '../data/db';
import { useUI } from '../store';
import { toast } from './Overlays';

export function dropMarkdown(notebookId: string, notebookName: string, dt: DataTransfer) {
  const items = captureDrop(dt); // must happen before the drop event ends
  void import('../import/importer')
    .then((m) => m.importIntoNotebook(notebookId, items))
    .then((pages) => {
      if (!pages.length) { toast('Only Markdown (.md) files can be dropped on a notebook'); return; }
      const ui = useUI.getState();
      const sectionId = pages[0].section_id;
      if (pages.length === 1) { ui.set({ view: 'section' }); ui.openPage(pages[0].id, { notebookId, sectionId }); }
      else ui.openNotebook(notebookId, sectionId);
      const ids = new Set(pages.map((p) => p.id));
      toast(pages.length === 1 ? `Added “${pages[0].title}” to ${notebookName}` : `Added ${pages.length} pages to ${notebookName}`, {
        label: 'Undo',
        run: async () => {
          const rows = (await db.pages.bulkGet([...ids])).filter((p) => !!p);
          await saveRows('pages', rows.map((p) => ({ ...p, purged: 1, title: '', content: '', tags: [], deleted_at: Date.now() })));
          const s = useUI.getState();
          if (s.pageId && ids.has(s.pageId)) s.set({ pageId: null });
        },
      });
    })
    .catch((err) => { console.error('Drop import failed', err); toast("Couldn't read those files"); });
}
