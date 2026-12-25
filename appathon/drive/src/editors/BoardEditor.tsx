import { useEffect, useMemo, useRef, useState } from 'react'
import { Excalidraw, exportToCanvas, getSceneVersion, restoreElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types'
import type { Preview } from '../types.ts'
import type { EditorProps } from './types.ts'

async function preview(api: ExcalidrawImperativeAPI): Promise<Preview | null> {
  const elements = api.getSceneElements()
  if (!elements.length) return null
  try {
    const canvas = await exportToCanvas({
      elements, files: api.getFiles(), maxWidthOrHeight: 400,
      appState: { exportBackground: true, viewBackgroundColor: '#ffffff' },
    })
    return { kind: 'image', value: canvas.toDataURL('image/webp', 0.75) }
  } catch (error) {
    console.error('[drive] board preview failed:', error)
    return null
  }
}

export default function BoardEditor({ initial, readOnly, onDirty, onHandle }: EditorProps) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const seen = useRef<number | null>(null)
  const data = useMemo<ExcalidrawInitialDataState>(() => {
    const content = initial?.content as Pick<ExcalidrawInitialDataState, 'elements' | 'files'> | undefined
    return { elements: restoreElements(content?.elements ?? [], null), files: content?.files ?? {}, scrollToContent: true }
  }, [initial])
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'

  useEffect(() => {
    if (!api) return
    onHandle({
      async read() {
        const elements = api.getSceneElements()
        const used = new Set(elements.map((e) => (e.type === 'image' ? e.fileId : null)))
        const files = Object.fromEntries(Object.entries(api.getFiles()).filter(([id]) => used.has(id as never)))
        return { content: { elements, files }, mime: 'application/json', preview: await preview(api) }
      },
    })
    return () => onHandle(null)
  }, [api, onHandle])

  return (
    <div className="board">
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={data}
        viewModeEnabled={readOnly}
        theme={theme}
        onChange={(elements) => {
          const version = getSceneVersion(elements)
          if (seen.current !== null && version !== seen.current) onDirty(true)
          seen.current = version
        }}
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } }}
      />
    </div>
  )
}
