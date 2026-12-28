export const COLS = 17
export const ROWS = 15
export const FOOD_POINTS = 10

export type Direction = 'up' | 'down' | 'left' | 'right'
export type Edges = 'stop' | 'wrap'
export interface Cell { x: number; y: number }

export interface SnakeState {
  /** Head first. */
  snake: Cell[]
  /** Where the tail was one step ago, so drawing can glide smoothly between steps. */
  lastTail: Cell
  direction: Direction
  queue: Direction[]
  /** Always at most one food item on the board. */
  food: Cell | null
  eaten: number
  score: number
  edges: Edges
  status: 'ready' | 'playing' | 'paused' | 'over' | 'won'
}

export const VECTORS: Record<Direction, Cell> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
}
const OPPOSITE: Record<Direction, Direction> = { up: 'down', down: 'up', left: 'right', right: 'left' }

export const same = (a: Cell | null, b: Cell | null): boolean => a !== null && b !== null && a.x === b.x && a.y === b.y

export function freeCell(taken: readonly (Cell | null)[], random: () => number): Cell | null {
  const free: Cell[] = []
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) if (!taken.some((cell) => same(cell, { x, y }))) free.push({ x, y })
  }
  return free[Math.floor(random() * free.length)] ?? null
}

export function createState(edges: Edges = 'stop'): SnakeState {
  const y = Math.floor(ROWS / 2)
  return {
    snake: [5, 4, 3, 2].map((x) => ({ x, y })),
    lastTail: { x: 2, y },
    direction: 'right',
    queue: [],
    food: { x: 12, y },
    eaten: 0,
    score: 0,
    edges,
    status: 'ready',
  }
}

/** Remembers two turns ahead, so a quick double turn between steps is not lost. */
export function turn(state: SnakeState, direction: Direction): SnakeState {
  if (state.status !== 'ready' && state.status !== 'playing') return state
  const facing = state.queue.at(-1) ?? state.direction
  const ignored = direction === facing || direction === OPPOSITE[facing] || state.queue.length >= 2
  return { ...state, status: 'playing', queue: ignored ? state.queue : [...state.queue, direction] }
}

export function step(state: SnakeState, random: () => number): SnakeState {
  if (state.status !== 'playing') return state
  const [next, ...queue] = state.queue
  const direction = next ?? state.direction
  const vector = VECTORS[direction]
  let head: Cell = { x: state.snake[0]!.x + vector.x, y: state.snake[0]!.y + vector.y }
  if (state.edges === 'wrap') head = { x: (head.x + COLS) % COLS, y: (head.y + ROWS) % ROWS }

  const ateFood = same(head, state.food)
  // The tail moves out of the way this step unless the snake is growing by one.
  const body = ateFood ? state.snake : state.snake.slice(0, -1)
  const outside = head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS
  if (outside || body.some((cell) => same(cell, head))) return { ...state, direction, queue: [], status: 'over' }

  const snake = [head, ...body]
  const eaten = state.eaten + (ateFood ? 1 : 0)
  const food = ateFood ? freeCell(snake, random) : state.food
  return {
    ...state,
    snake,
    lastTail: state.snake.at(-1)!,
    direction,
    queue,
    food,
    eaten,
    score: state.score + (ateFood ? FOOD_POINTS : 0),
    status: snake.length === COLS * ROWS ? 'won' : 'playing',
  }
}

export function stepDelay(eaten: number): number {
  return Math.max(76, 148 - eaten * 2)
}
