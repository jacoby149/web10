import { useEffect, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import { Bold, Code, Heading1, Heading2, Italic, Link2, List, ListChecks, ListOrdered, Quote, Redo2, Strikethrough, Undo2 } from 'lucide-react'
import { ensureExt } from '../format.ts'
import { printNoteAsPdf } from '../pdf.ts'
import type { EditorProps } from './types.ts'

export default function NoteEditor({ name, initial, readOnly, onDirty, onHandle }: EditorProps) {
  const content = initial?.content as { markdown?: string } | undefined
  const [linking, setLinking] = useState<string | null>(null)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: readOnly, protocols: ['http', 'https', 'mailto'], HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
      TaskList, TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
      Markdown,
    ],
    content: content?.markdown ?? '',
    contentType: 'markdown',
    editable: !readOnly,
    autofocus: readOnly ? false : 'end',
    editorProps: { attributes: { 'aria-label': 'Note', class: 'note-body' } },
    onUpdate: () => onDirty(true),
  })

  useEffect(() => {
    if (!editor) return
    onHandle({
      async read() {
        return {
          content: { markdown: editor.getMarkdown() },
          mime: 'application/json',
          preview: { kind: 'text', value: editor.getText({ blockSeparator: '\n' }).slice(0, 400) },
        }
      },
      async exportPdf() {
        printNoteAsPdf(ensureExt(name, 'pdf').replace(/\.pdf$/i, ''), editor.getMarkdown())
        return null
      },
    })
    return () => onHandle(null)
  }, [editor, name, onHandle])

  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? {
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), code: e.isActive('code'),
      h1: e.isActive('heading', { level: 1 }), h2: e.isActive('heading', { level: 2 }),
      ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), task: e.isActive('taskList'),
      quote: e.isActive('blockquote'), link: e.isActive('link'), undo: e.can().undo(), redo: e.can().redo(),
    } : null,
  })

  if (!editor || !on) return null
  const run = () => editor.chain().focus()
  const tools: [string, typeof Bold, boolean, () => void, boolean?][] = [
    ['Undo', Undo2, false, () => run().undo().run(), !on.undo],
    ['Redo', Redo2, false, () => run().redo().run(), !on.redo],
    ['Heading', Heading1, on.h1, () => run().toggleHeading({ level: 1 }).run()],
    ['Subheading', Heading2, on.h2, () => run().toggleHeading({ level: 2 }).run()],
    ['Bold', Bold, on.bold, () => run().toggleBold().run()],
    ['Italic', Italic, on.italic, () => run().toggleItalic().run()],
    ['Strikethrough', Strikethrough, on.strike, () => run().toggleStrike().run()],
    ['Link', Link2, on.link, () => setLinking(editor.getAttributes('link').href ?? 'https://')],
    ['Bullet list', List, on.ul, () => run().toggleBulletList().run()],
    ['Numbered list', ListOrdered, on.ol, () => run().toggleOrderedList().run()],
    ['Checklist', ListChecks, on.task, () => run().toggleTaskList().run()],
    ['Quote', Quote, on.quote, () => run().toggleBlockquote().run()],
    ['Code', Code, on.code, () => run().toggleCode().run()],
  ]
  return (
    <div className="note">
      {!readOnly && (
        <div className="note-tools" role="toolbar" aria-label="Formatting">
          {linking === null ? tools.map(([label, Icon, active, action, disabled]) => (
            <button key={label} type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled}
              onMouseDown={(e) => e.preventDefault()} onClick={action}><Icon size={17} /></button>
          )) : (
            <form className="note-link" onSubmit={(e) => {
              e.preventDefault()
              const href = linking.trim()
              if (!href || href === 'https://') run().extendMarkRange('link').unsetLink().run()
              else if (editor.state.selection.empty && !on.link) run().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
              else run().extendMarkRange('link').setLink({ href }).run()
              setLinking(null)
            }}>
              <input autoFocus aria-label="Link address" value={linking} onChange={(e) => setLinking(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setLinking(null) }} />
              <button className="btn primary small">Set link</button>
              <button className="btn small" type="button" onClick={() => setLinking(null)}>Cancel</button>
            </form>
          )}
        </div>
      )}
      <EditorContent editor={editor} className="note-page" />
    </div>
  )
}
