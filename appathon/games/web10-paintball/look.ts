export const SHAPES = ['cone', 'ball', 'cube', 'donut', 'star', 'gem', 'ghost', 'heart', 'moon', 'pretzel', 'mushroom', 'tooth'] as const
export const COLORS = ['#ff3b5c', '#ff8a1f', '#ffd21f', '#8bdc2f', '#1fc77e', '#1fc8d8', '#2f8bff', '#6a5cff', '#b84dff', '#ff5fc4', '#f7f3e8', '#39324a'] as const
export const PATTERNS = ['plain', 'stripes', 'spots', 'swirl', 'zigzag', 'halves'] as const
export const FACES = ['happy', 'sleepy', 'fierce', 'shades', 'cyclops', 'starry'] as const
export const HATS = ['none', 'top hat', 'crown', 'party hat', 'halo', 'propeller', 'horns', 'headphones', 'flower', 'bucket', 'antenna', 'chef'] as const
export const EXTRAS = ['none', 'balloon', 'wings', 'jetpack', 'moons', 'scarf', 'cape', 'floatie'] as const
export const BALL_STYLES = ['paint', 'beach', 'eyeball', 'melon', 'disco'] as const

/** Everything about how someone looks. It travels to other players, so it is only ever these few numbers. */
export interface Look { shape: number; color: number; accent: number; pattern: number; face: number; hat: number; extra: number; ball: number }
export const PARTS: Array<{ key: keyof Look; name: string; options: readonly string[] }> = [
  { key: 'shape', name: 'Shape', options: SHAPES }, { key: 'color', name: 'Color', options: COLORS }, { key: 'accent', name: 'Second color', options: COLORS },
  { key: 'pattern', name: 'Pattern', options: PATTERNS }, { key: 'face', name: 'Face', options: FACES }, { key: 'hat', name: 'Hat', options: HATS },
  { key: 'extra', name: 'Extra', options: EXTRAS }, { key: 'ball', name: 'Ball', options: BALL_STYLES },
]
/** The original's opponents were red cones. */
export const CLASSIC: Look = { shape: 0, color: 0, accent: 2, pattern: 0, face: 0, hat: 0, extra: 0, ball: 0 }

export function randomLook(random: () => number = Math.random): Look {
  const look = { ...CLASSIC }
  for (const { key, options } of PARTS) look[key] = Math.floor(random() * options.length)
  if (look.accent === look.color) look.accent = (look.color + 3) % COLORS.length
  return look
}

export function readLook(value: unknown): Look | null {
  if (!value || typeof value !== 'object') return null
  const look = { ...CLASSIC }
  for (const { key, options } of PARTS) {
    const part = (value as Record<string, unknown>)[key]
    if (!Number.isInteger(part) || (part as number) < 0 || (part as number) >= options.length) return null
    look[key] = part as number
  }
  return look
}
