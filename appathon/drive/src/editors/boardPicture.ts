import { exportToSvg, restoreElements } from '@excalidraw/excalidraw'
import type { BinaryFiles } from '@excalidraw/excalidraw/types'

/** Shown through an <img>, so links or scripts in someone else's board stay inert. */
export async function boardPicture(content: unknown): Promise<Blob | null> {
  const board = content as { elements?: Parameters<typeof restoreElements>[0]; files?: BinaryFiles } | null
  const elements = restoreElements(board?.elements ?? [], null)
  if (!elements.length) return null
  const svg = await exportToSvg({ elements, files: board?.files ?? {}, appState: { exportBackground: true, viewBackgroundColor: '#ffffff' } })
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
}
