// @web10/discover — the shared discover card + video player (D73).
//
// One source, two apps: web10-social and marketing-ui both compose these, so
// the discover feature is the same on both and can't drift. The data layer is
// injected (readComments / createComment / onToggleReaction) — the package is
// presentational and knows nothing about wapi or the public ledger.

export { DiscoverCard, type DiscoverCardProps } from './DiscoverCard';
export { SourcePostCard } from './SourcePostCard';
export { MarkdownText } from './MarkdownText';
export { DriveEmbed, driveFile } from './DriveEmbed';
export { AppathonEmbed, parseAppathonLink, type AppathonLink } from './AppathonEmbed';
export { UnfurlLink, YouTubeEmbed, VimeoEmbed, DeterministicEmbed, PlainExternalLink, type LinkEmbedProps } from './UnfurlLink';
export {
  fetchUnfurl,
  isUnfurlCandidate,
  normalizeUnfurlCard,
  unfurlEndpointHost,
  __resetUnfurlCacheForTests,
  type UnfurlCard,
  type UnfurlEmbed,
} from './unfurl';
export {
  parseEmbed,
  extractLinks,
  isEmbeddable,
  containsExternalLink,
  type EmbedInfo,
  type EmbedProvider,
  type ParsedLink,
} from './linkEmbeds';
export { HomeCard, truncateTitle, HOME_TITLE_LIMIT, type HomeCardProps } from './HomeCard';
export { HoverVideo, __dwellState, __resetDwellForTests, type HoverVideoProps } from './HoverVideo';
export { PersonCard, PersonCardSkeleton, type PersonCardProps, type DiscoverPerson } from './PersonCard';
export { GroupCard, GroupCardSkeleton, JoinPolicyBadge, type GroupCardProps, type DiscoverGroup, type DiscoverGroupFace, type GroupJoinState } from './GroupCard';
export { VideoPlayer, sourceFromMedia, ImmersiveHls, InlineVideo, type VideoSource, type VideoPlayerProps } from './VideoPlayer';
export { HlsVideoPlayer, HlsRenewalContext } from './HlsVideoPlayer';
export { configureHlsGateOrigins, createHlsInstance, isHlsGateOrigin } from './hlsCredentials';
export { useVideoSound, getVideoMuted, setVideoMuted } from './videoSound';
export { MediaCarousel, type MediaCarouselProps } from './MediaCarousel';
export { PostActions, type PostActionsProps, type PostActionMode, type ReactionKind } from './PostActions';
export { Top10Sidebar, type Top10SidebarProps, type Top10SidebarEntry } from './Top10Sidebar';
export { AudioPlayer, audioArtwork } from './AudioPlayer';
export { CommentThread, type CommentThreadProps } from './CommentThread';
export { RankBadge, heatTier, HEAT_SHADOW } from './RankBadge';
export { Badge, IconBtn, Avatar, AvatarFallback, Skeleton, TextInput, Select } from './ui';
export { cn, formatCount, hashToColor, hashToGradient, timeAgo, parseCreatedAt } from './utils';
export {
  GROUP_IDENTITY_SERVICE,
  facePrepare,
  peopleFaceSql,
  GROUP_FACE_SQL,
  reduceFaceRows,
  resolveFaceMedia,
  type FaceUrls,
  type FaceQueryTransport,
} from './face';
export type {
  DiscoverPost,
  MediaItem,
  TranscodingSettings,
  TranscodingVariant,
  CommentItem,
  CommentPageResult,
  ReadComments,
  ReadReplies,
  CreateComment,
  UploadCommentMedia,
  RepostOriginal,
  ReadRepostOriginal,
} from './types';
