import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import {
  bySort, createPage, deletePage, depthOf, descendantsOf, emptyTrash, indentPage, MAX_DEPTH, movePage,
  outdentPage, primarySection, purgePage, restorePage, subtreeHeight, updatePage,
} from '../data/actions';
import type { Page } from '../../shared/schema';
import { confirmDialog, useUI } from '../store';
import { Icon } from './Icon';
import { useMenu, toast } from './Overlays';
import { relTime, snippet } from '../lib/text';
import { hasFiles } from '../import/drop';
import { dropMarkdown } from './dropImport';

export function PageList() {
  const view = useUI((s) => s.view);
  if (view === 'section') return <SectionView />;
  return <FlatView />;
}

/** Enter or Space on a focused row opens it (keys pressed on buttons inside the row are left alone). */
function onRowKey(e: KeyboardEvent, open: () => void) {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
}

function MobileBack({ label }: { label: string }) {
  const set = useUI((s) => s.set);
  return <button className="mobile-back" onClick={() => set({ pane: 'nav' })}><Icon name="back" />{label}</button>;
}

/** Snippets are re-computed only when a page's text changes, not each time the list re-renders while typing. */
const snippets = new Map<string, { content: string; text: string }>();
function listSnippet(p: Page) {
  const hit = snippets.get(p.id);
  if (hit && hit.content === p.content) return hit.text;
  const text = snippet(p.content, 70);
  snippets.set(p.id, { content: p.content, text });
  return text;
}

// ---------------- Notebook view: breadcrumbs + page tree ----------------
function SectionView() {
  const ui = useUI();
  const notebook = useLiveQuery(() => (ui.notebookId ? db.notebooks.get(ui.notebookId) : undefined), [ui.notebookId]);
  const group = useLiveQuery(() => (notebook?.group_id ? db.notebook_groups.get(notebook.group_id) : undefined), [notebook?.group_id]);
  // Each notebook keeps one internal section that holds its pages (sections are no longer shown).
  const section = useLiveQuery(async () => ui.notebookId
    ? (await db.sections.where('notebook_id').equals(ui.notebookId).toArray()).filter((s) => !s.deleted_at).sort(bySort)[0]
    : undefined, [ui.notebookId]);
  const pages = useLiveQuery(async () => section
    ? (await db.pages.where('section_id').equals(section.id).toArray()).filter((p) => !p.deleted_at)
    : [], [section?.id]) || [];
  const [menu, openMenu] = useMenu();
  const [drag, setDrag] = useState<{ id: string } | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: 'before' | 'after' | 'inside' } | null>(null);
  const [fileOver, setFileOver] = useState(false); // .md files dragged in from the desktop

  if (!notebook || notebook.deleted_at) {
    return <section className="list"><MobileBack label="Notebooks" /><div className="empty-small">Select or create a notebook.</div></section>;
  }

  const addPage = async (parentId: string | null = null) => {
    const sec = section ?? (await primarySection(notebook.id));
    const p = await createPage(sec.id, { parentId });
    if (parentId && ui.collapsed[parentId]) ui.toggleCollapsed(parentId);
    ui.set({ focusTitle: p.id });
    ui.openPage(p.id, { notebookId: notebook.id, sectionId: sec.id });
  };

  // Flatten the visible tree (children indexed once, so this stays linear in the number of pages).
  const byId = new Set(pages.map((p) => p.id));
  const kids = new Map<string | null, Page[]>();
  for (const p of pages) {
    const k = p.parent_id || null;
    const list = kids.get(k);
    if (list) list.push(p); else kids.set(k, [p]);
  }
  kids.forEach((list) => list.sort(bySort));
  const rows: { page: Page; depth: number; hasKids: boolean }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const p of kids.get(parentId) ?? []) {
      const hasKids = kids.has(p.id);
      rows.push({ page: p, depth, hasKids });
      if (hasKids && !ui.collapsed[p.id]) walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  // Orphans (parent deleted/moved) appear at root.
  pages.filter((p) => p.parent_id && !byId.has(p.parent_id)).forEach((p) => rows.push({ page: p, depth: 0, hasKids: false }));

  // ---- Drag & drop ----
  const onDragOver = (e: DragEvent, target: Page) => {
    if (!drag || drag.id === target.id) return;
    if (descendantsOf(pages, drag.id).some((d) => d.id === target.id)) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const canNest = depthOf(pages, target) + 1 + subtreeHeight(pages, drag.id) <= MAX_DEPTH;
    const pos = y < 0.3 ? 'before' : y > 0.7 || !canNest ? 'after' : 'inside';
    setDrop({ id: target.id, pos });
  };
  const onDrop = async (e: DragEvent, target: Page) => {
    e.preventDefault();
    if (!drag || !drop || !section) return finish();
    if (drop.pos === 'inside') {
      await movePage(drag.id, { sectionId: section.id, parentId: target.id });
      if (ui.collapsed[target.id]) ui.toggleCollapsed(target.id);
    } else {
      await movePage(drag.id, { sectionId: section.id, parentId: target.parent_id || null, [drop.pos === 'before' ? 'beforeId' : 'afterId']: target.id });
    }
    finish();
  };
  const finish = () => { setDrag(null); setDrop(null); };

  const pageMenu = (p: Page) => [
    { label: 'Add subpage', icon: 'sub', disabled: depthOf(pages, p) >= MAX_DEPTH, onClick: () => addPage(p.id) },
    { label: p.favorite ? 'Remove from favorites' : 'Add to favorites', icon: 'star', onClick: () => updatePage(p.id, { favorite: p.favorite ? 0 : 1 }) },
    { label: 'Indent (make subpage)', icon: 'indent', onClick: async () => { if (!(await indentPage(p.id))) toast("Can't indent this page further"); } },
    { label: 'Outdent', icon: 'outdent', disabled: !p.parent_id, onClick: () => outdentPage(p.id) },
    { label: 'Move to notebook…', icon: 'move', onClick: () => ui.set({ moveOpen: p.id }) },
    { divider: true },
    { label: 'Delete', icon: 'trash', danger: true, onClick: async () => {
      await deletePage(p.id); if (ui.pageId === p.id) ui.set({ pageId: null });
      toast('Moved to Trash', { label: 'Undo', run: () => void restorePage(p.id) });
    } },
  ];

  const crumbs = [group && !group.deleted_at ? group.name : null, notebook.name].filter(Boolean) as string[];

  return (
    <section className={`list ${fileOver ? 'file-over' : ''}`}
      onDragOver={(e) => {
        if (drag || !hasFiles(e.dataTransfer)) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setFileOver(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFileOver(false); }}
      onDrop={(e) => {
        if (drag || !hasFiles(e.dataTransfer)) return;
        e.preventDefault(); setFileOver(false);
        dropMarkdown(notebook.id, notebook.name, e.dataTransfer);
      }}>
      <MobileBack label="Notebooks" />
      <h2 className="mobile-title">{notebook.name}</h2>
      <div className="lh list-head">
        <nav className="list-crumbs" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} className={i === crumbs.length - 1 ? 'here' : ''}>{i > 0 && <span className="sep">›</span>}{c}</span>
          ))}
        </nav>
        <div className="row-actions">
          <button className="icon-btn" title="New page" onClick={() => addPage()}><Icon name="plus" /></button>
        </div>
      </div>

      <div className="pages" onDragEnd={finish}>
        {rows.map(({ page: p, depth, hasKids }) => (
          <div key={p.id}
            className={`pg ${p.id === ui.pageId ? 'on' : ''} ${drop?.id === p.id ? `drop-${drop.pos}` : ''} ${drag?.id === p.id ? 'dragging' : ''}`}
            style={{ marginLeft: depth * 16 }}
            data-depth={Math.min(depth, 2)}
            draggable
            onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); setDrag({ id: p.id }); }}
            onDragOver={(e) => onDragOver(e, p)}
            onDragLeave={() => setDrop((d) => (d?.id === p.id ? null : d))}
            onDrop={(e) => onDrop(e, p)}
            onClick={() => ui.openPage(p.id, { notebookId: notebook.id, sectionId: p.section_id })}
            onContextMenu={(e) => openMenu(e, pageMenu(p))}
            role="button" tabIndex={0} aria-current={p.id === ui.pageId ? 'page' : undefined}
            onKeyDown={(e) => onRowKey(e, () => ui.openPage(p.id, { notebookId: notebook.id, sectionId: p.section_id }))}>
            <div className="t">
              {hasKids ? (
                <button className={`caret ${ui.collapsed[p.id] ? 'closed' : ''}`} aria-label="Toggle subpages"
                  onClick={(e) => { e.stopPropagation(); ui.toggleCollapsed(p.id); }}><Icon name="chevron" size={12} /></button>
              ) : depth > 0 ? <span className="caret-space" /> : null}
              <span className="truncate">{p.title || 'Untitled'}</span>
              {p.favorite ? <Icon name="star" size={11} className="fav" /> : null}
              <button className="icon-btn tiny hover-only ml-auto" aria-label="Page options" onClick={(e) => openMenu(e, pageMenu(p))}><Icon name="more" size={13} /></button>
            </div>
            <div className="s">{listSnippet(p) || <span className="muted">No content</span>}</div>
          </div>
        ))}
        {!rows.length && (
          <div className="empty-small">
            <p>No pages yet.</p>
            <button className="btn" onClick={() => addPage()}><Icon name="plus" />New page</button>
          </div>
        )}
      </div>
      <button className="fab" aria-label="New page" onClick={() => addPage()}><Icon name="plus" size={22} /></button>
      {menu}
    </section>
  );
}

// ---------------- Recent / Favorites / Trash ----------------
function FlatView() {
  const ui = useUI();
  const sections = useLiveQuery(() => db.sections.toArray(), []) || [];
  const notebooks = useLiveQuery(() => db.notebooks.toArray(), []) || [];
  const groups = useLiveQuery(() => db.notebook_groups.toArray(), []) || [];
  const groupMap = new Map(groups.filter((g) => !g.deleted_at).map((g) => [g.id, g]));
  const pages = useLiveQuery(async () => {
    if (ui.view === 'recent') return (await db.pages.orderBy('updated_at').reverse().limit(200).toArray()).filter((p) => !p.deleted_at).slice(0, 50);
    if (ui.view === 'favorites') return (await db.pages.toArray()).filter((p) => p.favorite && !p.deleted_at).sort((a, b) => b.updated_at - a.updated_at);
    if (ui.view === 'trash') return (await db.pages.toArray()).filter((p) => p.deleted_at && !p.purged).sort((a, b) => (b.deleted_at || 0) - (a.deleted_at || 0));
    return [];
  }, [ui.view]) || [];
  const secMap = new Map(sections.map((s) => [s.id, s]));
  const nbMap = new Map(notebooks.map((n) => [n.id, n]));
  const title = { recent: 'Recent', favorites: 'Favorites', trash: 'Trash', section: '' }[ui.view];
  const crumb = (p: Page) => {
    const s = secMap.get(p.section_id); const n = s && nbMap.get(s.notebook_id);
    const g = n?.group_id ? groupMap.get(n.group_id) : undefined;
    return [g?.name, n?.name].filter(Boolean).join(' › ');
  };

  return (
    <section className="list">
      <MobileBack label="Notebooks" />
      <div className="lh first">
        <h3>{title}</h3>
        {ui.view === 'trash' && pages.length > 0 && (
          <button className="btn small danger-text" onClick={async () => {
            if (await confirmDialog('Empty trash?', `${pages.length} page(s) will be deleted forever.`, 'Empty trash')) await emptyTrash();
          }}>Empty</button>
        )}
      </div>
      <div className="pages">
        {pages.map((p) => (
          <div key={p.id} className={`pg ${p.id === ui.pageId ? 'on' : ''}`}
            onClick={() => { const s = secMap.get(p.section_id); ui.openPage(p.id, { notebookId: s?.notebook_id, sectionId: p.section_id }); }}
            role="button" tabIndex={0} aria-current={p.id === ui.pageId ? 'page' : undefined}
            onKeyDown={(e) => onRowKey(e, () => { const s = secMap.get(p.section_id); ui.openPage(p.id, { notebookId: s?.notebook_id, sectionId: p.section_id }); })}>
            <div className="t"><span className="truncate">{p.title || 'Untitled'}</span></div>
            <div className="s">{crumb(p)} · {relTime(ui.view === 'trash' ? p.deleted_at! : p.updated_at)}</div>
            {ui.view === 'trash' && (
              <div className="trash-actions">
                <button className="btn small" onClick={(e) => { e.stopPropagation(); void restorePage(p.id).then(() => toast('Restored')); }}><Icon name="restore" />Restore</button>
                <button className="btn small danger-text" onClick={async (e) => {
                  e.stopPropagation();
                  if (await confirmDialog('Delete forever?', `“${p.title || 'Untitled'}” can't be recovered.`)) await purgePage(p.id);
                }}>Delete forever</button>
              </div>
            )}
          </div>
        ))}
        {!pages.length && <div className="empty-small">{{ recent: 'No pages yet.', favorites: 'Star a page to see it here.', trash: 'Trash is empty.', section: '' }[ui.view]}</div>}
      </div>
    </section>
  );
}
