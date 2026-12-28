import { useEffect } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'

interface Props {
  markdown: string
}

/** Read-only ProseMirror/Tiptap renderer so untrusted Markdown never hits innerHTML. */
export function MarkdownBody({ markdown }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: true,
          protocols: ['http', 'https', 'mailto'],
          HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Markdown,
    ],
    content: markdown || '',
    contentType: 'markdown',
    editable: false,
    editorProps: { attributes: { class: 'ink-prose ink-prose-read' } },
  })

  useEffect(() => {
    if (!editor) return
    editor.commands.setContent(markdown || '', { contentType: 'markdown' })
  }, [editor, markdown])

  if (!editor) return <div className="ink-prose ink-prose-read" />
  return <EditorContent editor={editor} />
}
