export interface Me {
  username: string
  provider: string
}

export interface ArticleBody {
  format: 'web10-ink-article'
  v: 1
  title: string
  subtitle: string
  markdown: string
  excerpt: string
  tags: string[]
  cover_url: string | null
  read_minutes: number
  status: 'draft' | 'published'
  published_at: string | null
  updated_at: string
  home_group: string
}

export interface Article {
  id: string
  author: string
  mine: boolean
  title: string
  subtitle: string
  markdown: string
  excerpt: string
  tags: string[]
  coverUrl: string | null
  readMinutes: number
  status: 'draft' | 'published'
  publishedAt: string | null
  reviewStatus?: 'pending' | 'approved' | 'rejected' | 'revoked'
  reviewNote?: string
  createdAt: string
  updatedAt: string
  homeGroup: string
}

export interface AuthorFace {
  author: string
  displayName: string
  avatarUrl: string | null
  bio: string | null
}

export type FeedTab = 'discover' | 'following' | 'stories' | 'moderation'
export type StoryFilter = 'all' | 'draft' | 'published'

export type InkRoute =
  | { view: 'feed'; tab: FeedTab; tag: string | null; q: string; status: StoryFilter }
  | { view: 'story'; id: string; author: string | null }
  | { view: 'author'; username: string }
  | { view: 'write'; id: string | null }

export interface ArticleDraftInput {
  title: string
  subtitle: string
  markdown: string
  tags: string[]
  coverUrl: string | null
}
