import { useEffect, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import {
  ArrowLeft,
  Bold,
  Code,
  FileCode2,
  Globe,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Save,
  Strikethrough,
  Undo2,
} from 'lucide-react'
import { MAX_TAGS, countWords, estimateReadMinutes, normalizeTags, safeHttpUrl } from '../model.ts'
import type { Article, ArticleDraftInput, InkRoute, Me } from '../types.ts'

interface Props {
  me: Me | null
  initial: Article | null
  loading: boolean
  saving: boolean
  error: string | null
  onNavigate(route: InkRoute): void
  onSignIn(): void
  onSaveDraft(existing: Article | null, input: ArticleDraftInput): void
  onPublish(existing: Article | null, input: ArticleDraftInput): void
}

export function ArticleEditor({
  me,
  initial,
  loading,
  saving,
  error,
  onNavigate,
  onSignIn,
  onSaveDraft,
  onPublish,
}: Props) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [subtitle, setSubtitle] = useState(initial?.subtitle ?? '')
  const [tagsText, setTagsText] = useState((initial?.tags ?? []).join(', '))
  const [coverText, setCoverText] = useState(initial?.coverUrl ?? '')
  const [markdown, setMarkdown] = useState(initial?.markdown ?? '')
  const [linking, setLinking] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          protocols: ['http', 'https', 'mailto'],
          HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: 'Tell your story…' }),
      Markdown,
    ],
    content: initial?.markdown ?? '',
    contentType: 'markdown',
    editable: true,
    editorProps: {
      attributes: {
        'aria-label': 'Story body',
        'data-testid': 'ink-editor-body',
        class: 'ink-prose ink-prose-edit',
      },
    },
    onUpdate: ({ editor: e }) => {
      setMarkdown(e.getMarkdown())
      setDirty(true)
    },
  })

  useEffect(() => {
    setTitle(initial?.title ?? '')
    setSubtitle(initial?.subtitle ?? '')
    setTagsText((initial?.tags ?? []).join(', '))
    setCoverText(initial?.coverUrl ?? '')
    setMarkdown(initial?.markdown ?? '')
    setDirty(false)
    setLocalError(null)
    if (editor) {
      editor.commands.setContent(initial?.markdown ?? '', { contentType: 'markdown' })
    }
  }, [initial?.id, editor])

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            strike: e.isActive('strike'),
            code: e.isActive('code'),
            codeBlock: e.isActive('codeBlock'),
            h2: e.isActive('heading', { level: 2 }),
            h3: e.isActive('heading', { level: 3 }),
            ul: e.isActive('bulletList'),
            ol: e.isActive('orderedList'),
            task: e.isActive('taskList'),
            quote: e.isActive('blockquote'),
            link: e.isActive('link'),
            undo: e.can().undo(),
            redo: e.can().redo(),
          }
        : null,
  })

  if (!me) {
    return (
      <main className="ink-main ink-editor-page" data-testid="ink-editor-view">
        <div className="ink-empty">
          <h2>Sign in to start writing</h2>
          <p>Your drafts stay private inside your own web10 account until you choose to publish.</p>
          <button type="button" className="ink-btn ink-btn-primary" onClick={onSignIn}>
            Sign in with web10
          </button>
        </div>
      </main>
    )
  }

  if (loading) {
    return (
      <main className="ink-main ink-editor-page" aria-busy="true" data-testid="ink-editor-view">
        <div className="ink-skel ink-skel-hero-title" />
        <div className="ink-skel ink-skel-line medium" />
        <div className="ink-skel ink-skel-line" />
      </main>
    )
  }

  const collectInput = (forPublish: boolean): ArticleDraftInput | null => {
    const cleanTitle = title.trim()
    const currentMd = editor ? editor.getMarkdown() : markdown
    const cleanCover = coverText.trim()
    if (cleanCover && !safeHttpUrl(cleanCover)) {
      setLocalError('Cover image must be a valid https:// or http:// URL.')
      return null
    }
    if (forPublish && !cleanTitle) {
      setLocalError('Give your story a title before publishing.')
      return null
    }
    if (forPublish && countWords(currentMd) === 0) {
      setLocalError('Write something in your story before publishing.')
      return null
    }
    setLocalError(null)
    return {
      title: cleanTitle || 'Untitled',
      subtitle: subtitle.trim(),
      markdown: currentMd,
      tags: normalizeTags(tagsText),
      coverUrl: cleanCover ? safeHttpUrl(cleanCover) : null,
    }
  }

  const words = countWords(markdown)
  const readMins = estimateReadMinutes(markdown)
  const parsedTags = normalizeTags(tagsText)
  const previewCover = safeHttpUrl(coverText)
  const run = () => editor!.chain().focus()

  const tools: [string, typeof Bold, boolean, () => void, boolean?][] = state && editor
    ? [
        ['Undo', Undo2, false, () => run().undo().run(), !state.undo],
        ['Redo', Redo2, false, () => run().redo().run(), !state.redo],
        ['Heading', Heading2, state.h2, () => run().toggleHeading({ level: 2 }).run()],
        ['Subheading', Heading3, state.h3, () => run().toggleHeading({ level: 3 }).run()],
        ['Bold', Bold, state.bold, () => run().toggleBold().run()],
        ['Italic', Italic, state.italic, () => run().toggleItalic().run()],
        ['Strikethrough', Strikethrough, state.strike, () => run().toggleStrike().run()],
        ['Quote', Quote, state.quote, () => run().toggleBlockquote().run()],
        ['Code', Code, state.code, () => run().toggleCode().run()],
        ['Code block', FileCode2, state.codeBlock, () => run().toggleCodeBlock().run()],
        ['Link', Link2, state.link, () => setLinking(editor.getAttributes('link').href ?? 'https://')],
        ['Bullet list', List, state.ul, () => run().toggleBulletList().run()],
        ['Numbered list', ListOrdered, state.ol, () => run().toggleOrderedList().run()],
        ['Checklist', ListChecks, state.task, () => run().toggleTaskList().run()],
        ['Divider', Minus, false, () => run().setHorizontalRule().run()],
      ]
    : []

  return (
    <main className="ink-main ink-editor-page" data-testid="ink-editor-view">
      <div className="ink-editor-topbar">
        <button
          type="button"
          className="ink-back"
          onClick={() => onNavigate({ view: 'feed', tab: 'stories', tag: null, q: '', status: 'all' })}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Your stories</span>
        </button>

        <div className="ink-editor-stats">
          <span>{words} {words === 1 ? 'word' : 'words'} · {readMins} min read</span>
          {dirty && <span className="ink-unsaved-dot">Unsaved changes</span>}
        </div>

        <div className="ink-editor-actions">
          <button
            type="button"
            className="ink-btn ink-btn-secondary ink-btn-sm"
            disabled={saving}
            data-testid="ink-save-draft"
            onClick={() => {
              const payload = collectInput(false)
              if (payload) onSaveDraft(initial, payload)
            }}
          >
            <Save size={15} aria-hidden="true" />
            <span>{initial?.status === 'published' ? 'Save changes' : 'Save draft'}</span>
          </button>
          <button
            type="button"
            className="ink-btn ink-btn-primary ink-btn-sm"
            disabled={saving}
            data-testid="ink-publish-btn"
            onClick={() => {
              const payload = collectInput(true)
              if (payload) onPublish(initial, payload)
            }}
          >
            <Globe size={15} aria-hidden="true" />
            <span>{initial?.status === 'published' ? 'Update live' : 'Publish'}</span>
          </button>
        </div>
      </div>

      {(localError || error) && (
        <div className="ink-error ink-error-inline" role="alert">
          <p>{localError || error}</p>
        </div>
      )}

      <div className="ink-editor-canvas">
        <input
          type="text"
          className="ink-input-title"
          aria-label="Story title"
          placeholder="Title"
          maxLength={160}
          value={title}
          data-testid="ink-editor-title"
          onChange={(e) => {
            setTitle(e.target.value)
            setDirty(true)
          }}
        />
        <input
          type="text"
          className="ink-input-subtitle"
          aria-label="Story subtitle"
          placeholder="Add a subtitle…"
          maxLength={280}
          value={subtitle}
          data-testid="ink-editor-subtitle"
          onChange={(e) => {
            setSubtitle(e.target.value)
            setDirty(true)
          }}
        />

        <div className="ink-meta-fields">
          <label className="ink-meta-field">
            <span>Topics (up to {MAX_TAGS})</span>
            <input
              type="text"
              placeholder="web10, essays, design"
              value={tagsText}
              data-testid="ink-editor-tags"
              onChange={(e) => {
                setTagsText(e.target.value)
                setDirty(true)
              }}
            />
          </label>
          <label className="ink-meta-field">
            <span>Cover image URL (optional)</span>
            <input
              type="url"
              placeholder="https://…"
              value={coverText}
              data-testid="ink-editor-cover"
              onChange={(e) => {
                setCoverText(e.target.value)
                setDirty(true)
              }}
            />
          </label>
        </div>

        {parsedTags.length > 0 && (
          <div className="ink-card-tags ink-editor-tags-preview">
            {parsedTags.map((t) => (
              <span key={t} className="ink-tag">#{t}</span>
            ))}
          </div>
        )}

        {previewCover && (
          <figure className="ink-cover ink-cover-preview">
            <img src={previewCover} alt="Cover preview" referrerPolicy="no-referrer" />
          </figure>
        )}

        {editor && state && (
          <div className="ink-toolbar" role="toolbar" aria-label="Formatting">
            {linking === null ? (
              tools.map(([label, Icon, active, action, disabled]) => (
                <button
                  key={label}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={action}
                >
                  <Icon size={17} aria-hidden="true" />
                </button>
              ))
            ) : (
              <form
                className="ink-link-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  const href = linking.trim()
                  if (!href || href === 'https://') {
                    run().extendMarkRange('link').unsetLink().run()
                  } else if (editor.state.selection.empty && !state.link) {
                    run().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
                  } else {
                    run().extendMarkRange('link').setLink({ href }).run()
                  }
                  setLinking(null)
                }}
              >
                <input
                  autoFocus
                  aria-label="Link URL"
                  value={linking}
                  onChange={(e) => setLinking(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setLinking(null) }}
                />
                <button type="submit" className="ink-btn ink-btn-primary ink-btn-sm">Set link</button>
                <button type="button" className="ink-btn ink-btn-secondary ink-btn-sm" onClick={() => setLinking(null)}>
                  Cancel
                </button>
              </form>
            )}
          </div>
        )}

        <EditorContent editor={editor} />
      </div>
    </main>
  )
}
