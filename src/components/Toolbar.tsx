// Formatting toolbar for the note editor (in addition to the "/" menu and keyboard shortcuts).
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Icon } from './Icon';
import { useMenu } from './Overlays';
import { ask, askImage } from '../store';
import { insertTable } from './Tables';

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

function blockLabel(e: Editor) {
  if (e.isActive('heading', { level: 1 })) return 'Heading 1';
  if (e.isActive('heading', { level: 2 })) return 'Heading 2';
  if (e.isActive('heading', { level: 3 })) return 'Heading 3';
  if (e.isActive('codeBlock')) return 'Code';
  return 'Text';
}

/** What the toolbar shows. Re-computed on each transaction; the toolbar re-renders only when it changes. */
function toolbarState(e: Editor) {
  return {
    block: blockLabel(e),
    bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), code: e.isActive('code'), link: e.isActive('link'),
    bulletList: e.isActive('bulletList'), orderedList: e.isActive('orderedList'), taskList: e.isActive('taskList'),
    blockquote: e.isActive('blockquote'), codeBlock: e.isActive('codeBlock'), image: e.isActive('image'), table: e.isActive('table'),
    canUndo: e.can().undo(), canRedo: e.can().redo(),
  };
}

export function Toolbar({ editor }: { editor: Editor | null }) {
  const [menu, openMenu] = useMenu();
  const st = useEditorState({ editor, selector: ({ editor: e }) => (e ? toolbarState(e) : null) });
  if (!editor || !st) return null;
  const chain = () => editor.chain().focus();

  const Btn = ({ icon, label, active, onClick, disabled }: { icon: string; label: string; active?: boolean; onClick: () => void; disabled?: boolean }) => (
    <button type="button" className={`tb-btn ${active ? 'on' : ''}`} title={label} aria-label={label} aria-pressed={active}
      disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon name={icon} size={16} />
    </button>
  );

  const setLink = async () => {
    const prev = (editor.getAttributes('link').href as string | undefined) ?? '';
    const { from, to } = editor.state.selection;
    const url = await ask(prev ? 'Edit link' : 'Add link', prev || 'https://', prev ? 'Save' : 'Add');
    if (url === null) return;
    const href = url.trim();
    if (!href || href === 'https://') { chain().extendMarkRange('link').unsetLink().run(); return; }
    const full = /^(https?:|mailto:|tel:)/i.test(href) ? href : `https://${href}`;
    if (from === to && !editor.isActive('link')) {
      chain().insertContent({ type: 'text', text: full, marks: [{ type: 'link', attrs: { href: full } }] }).run();
    } else {
      chain().setTextSelection({ from, to }).extendMarkRange('link').setLink({ href: full }).run();
    }
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <button type="button" className="tb-style" onMouseDown={(e) => e.preventDefault()} onClick={(e) => openMenu(e, [
        { label: 'Text', icon: 'text', onClick: () => chain().setParagraph().run() },
        { label: 'Heading 1', icon: 'h1', onClick: () => chain().setHeading({ level: 1 }).run() },
        { label: 'Heading 2', icon: 'h2', onClick: () => chain().setHeading({ level: 2 }).run() },
        { label: 'Heading 3', icon: 'h3', onClick: () => chain().setHeading({ level: 3 }).run() },
      ])}>
        {st.block}<Icon name="chevron" size={12} />
      </button>
      <span className="tb-sep" />
      <Btn icon="bold" label={`Bold (${mod}B)`} active={st.bold} onClick={() => chain().toggleBold().run()} />
      <Btn icon="italic" label={`Italic (${mod}I)`} active={st.italic} onClick={() => chain().toggleItalic().run()} />
      <Btn icon="strike" label="Strikethrough" active={st.strike} onClick={() => chain().toggleStrike().run()} />
      <Btn icon="code" label="Inline code" active={st.code} onClick={() => chain().toggleCode().run()} />
      <Btn icon="link" label="Link" active={st.link} onClick={() => void setLink()} />
      <span className="tb-sep" />
      <Btn icon="list" label="Bullet list" active={st.bulletList} onClick={() => chain().toggleBulletList().run()} />
      <Btn icon="olist" label="Numbered list" active={st.orderedList} onClick={() => chain().toggleOrderedList().run()} />
      <Btn icon="todo" label="Checklist" active={st.taskList} onClick={() => chain().toggleTaskList().run()} />
      <span className="tb-sep" />
      <Btn icon="quote" label="Quote" active={st.blockquote} onClick={() => chain().toggleBlockquote().run()} />
      <Btn icon="codeblock" label="Code block" active={st.codeBlock} onClick={() => chain().toggleCodeBlock().run()} />
      <Btn icon="divider" label="Divider" onClick={() => chain().setHorizontalRule().run()} />
      <Btn icon="image" label="Image from a link" active={st.image} onClick={() => void askImage().then((v) => { if (v) chain().setImage(v).run(); })} />
      <Btn icon="table" label="Table" active={st.table} disabled={st.table} onClick={() => insertTable(editor)} />
      <span className="tb-grow" />
      <Btn icon="undo" label={`Undo (${mod}Z)`} disabled={!st.canUndo} onClick={() => chain().undo().run()} />
      <Btn icon="redo" label={`Redo (${mod}⇧Z)`} disabled={!st.canRedo} onClick={() => chain().redo().run()} />
      {menu}
    </div>
  );
}
