export const COLS = 17
export const ROWS = 15
export const FOOD_POINTS = 10
export const PIE_POINTS = 50
export const PIE_STEPS = 45
export const PIE_EVERY = 5
export const MAX_QUEUE = 3

export type GameMode = 'classic' | 'bonus'
export type Direction = 'up' | 'down' | 'left' | 'right'
export interface Cell { x: number; y: number }

export interface SnakeState {
  mode: GameMode
  /** Head first. */
  snake: Cell[]
  /** Where the tail was one step ago, so drawing can glide between steps. */
  lastTail: Cell
  direction: Direction
  queue: Direction[]
  food: Cell | null
  pie: (Cell & { left: number }) | null
  eaten: number
  score: number
  status: 'ready' | 'playing' | 'paused' | 'over' | 'won'
}

export const VECTORS: Record<Direction, Cell> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
}
const OPPOSITE: Record<Direction, Direction> = { up: 'down', down: 'up', left: 'right', right: 'left' }

export const same = (a: Cell | null, b: Cell | null): boolean => a !== null && b !== null && a.x === b.x && a.y === b.y

export function parseMode(value: string | null | undefined): GameMode {
  return value === 'bonus' ? 'bonus' : 'classic'
}

export function freeCell(taken: readonly (Cell | null)[], random: () => number): Cell | null {
  const free: Cell[] = []
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) if (!taken.some((cell) => same(cell, { x, y }))) free.push({ x, y })
  }
  return free[Math.floor(random() * free.length)] ?? null
}

export function createState(mode: GameMode = 'classic'): SnakeState {
  const y = Math.floor(ROWS / 2)
  return {
    mode,
    snake: [5, 4, 3, 2].map((x) => ({ x, y })),
    lastTail: { x: 2, y },
    direction: 'right',
    queue: [],
    food: { x: 12, y },
    pie: null,
    eaten: 0,
    score: 0,
    status: 'ready',
  }
}

/** Remembers up to MAX_QUEUE turns ahead and allows correcting a single unexecuted turn. */
export function turn(state: SnakeState, direction: Direction): SnakeState {
  if (state.status !== 'ready' && state.status !== 'playing') return state
  if (state.status === 'ready') {
    // Pressing opposite of the starting heading waits instead of launching straight ahead.
    if (direction === OPPOSITE[state.direction]) return state
    return { ...state, status: 'playing', queue: direction === state.direction ? [] : [direction] }
  }
  const facing = state.queue.at(-1) ?? state.direction
  if (direction === facing) return state
  if (state.queue.length === 1 && direction === OPPOSITE[facing] && direction !== OPPOSITE[state.direction]) {
    return { ...state, queue: [direction] }
  }
  if (direction === OPPOSITE[facing] || state.queue.length >= MAX_QUEUE) return state
  return { ...state, queue: [...state.queue, direction] }
}

export function step(state: SnakeState, random: () => number): SnakeState {
  if (state.status !== 'playing') return state
  const [next, ...queue] = state.queue
  const direction = next ?? state.direction
  const vector = VECTORS[direction]
  const head: Cell = { x: state.snake[0]!.x + vector.x, y: state.snake[0]!.y + vector.y }

  const ateFood = same(head, state.food)
  const atePie = state.mode === 'bonus' && same(head, state.pie)
  // The tail moves out of the way this step unless the snake is growing.
  const body = ateFood ? state.snake : state.snake.slice(0, -1)
  const outside = head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS
  if (outside || body.some((cell) => same(cell, head))) return { ...state, direction, queue: [], status: 'over' }

  const snake = [head, ...body]
  const eaten = state.eaten + (ateFood ? 1 : 0)
  let pie = state.mode !== 'bonus' || atePie || !state.pie || state.pie.left <= 1
    ? null
    : { ...state.pie, left: state.pie.left - 1 }
  let food = state.food
  if (ateFood) {
    food = freeCell([...snake, pie], random)
    if (state.mode === 'bonus' && !pie && eaten % PIE_EVERY === 0) {
      const spot = freeCell([...snake, food], random)
      if (spot) pie = { ...spot, left: PIE_STEPS }
    }
  }
  return {
    ...state,
    snake,
    lastTail: state.snake.at(-1)!,
    direction,
    queue,
    food,
    pie,
    eaten,
    score: state.score + (ateFood ? FOOD_POINTS : 0) + (atePie ? PIE_POINTS : 0),
    status: snake.length === COLS * ROWS ? 'won' : 'playing',
  }
}

export function stepDelay(eaten: number): number {
  return Math.max(78, 134 - eaten * 2)
}
