export type ThemeMode = "light" | "dark";
export type MainTab = "chats" | "sessions" | "settings";
export type ChatFilter = "all" | "unread" | "groups";
export type ConnectionMode = "ws" | "polling" | "connecting" | "offline";

export interface ServerRecord {
  id: string;
  label: string;
  baseUrl: string;
  engine: string | null;
  tier: string | null;
  version: string | null;
  createdAt: number;
}

export interface ServerInfo {
  version: string | null;
  engine: string | null;
  tier: string | null;
}

export interface RemoteSessionSummary {
  name: string;
  status: string;
  pushName: string | null;
  phoneJid: string | null;
  lidJid: string | null;
  engine: string | null;
}

export interface ServerConnectResponse {
  server: ServerRecord;
  serverInfo: ServerInfo;
  remoteSessions: RemoteSessionSummary[];
}

export interface SessionView {
  id: string;
  serverId: string;
  serverLabel: string;
  baseUrl: string;
  sessionName: string;
  displayAlias: string;
  badgeColor: string;
  phoneJid: string | null;
  lidJid: string | null;
  pushName: string | null;
  status: string;
  storeEnabled: boolean;
  sortOrder: number;
  unreadTotal: number;
  engine: string | null;
  tier: string | null;
  canSendMedia: boolean;
}

export interface ChatRow {
  sessionId: string;
  chatId: string;
  name: string;
  isGroup: boolean;
  unreadCount: number;
  pinned: boolean;
  lastMessagePreview: string | null;
  lastMessageTs: number;
  lastFromMe: boolean;
  lastAck: number;
}

export interface ReactionItem {
  emoji: string;
  fromMe: boolean;
  senderJid: string | null;
}

export interface MessageRow {
  id: string;
  wahaId: string | null;
  sessionId: string;
  chatId: string;
  senderJid: string | null;
  senderName: string | null;
  fromMe: boolean;
  body: string | null;
  mediaType: string | null;
  mediaMime: string | null;
  mediaName: string | null;
  mediaUrl: string | null;
  hasMedia: boolean;
  replyToId: string | null;
  replyPreview: string | null;
  ack: number;
  timestamp: number;
  isRevoked: boolean;
  isEdited: boolean;
  reactions: ReactionItem[];
}

export interface SearchHit {
  messageId: string;
  chatId: string;
  chatName: string;
  senderName: string | null;
  snippet: string;
  timestamp: number;
}

export interface AppSettings {
  jitterMs: number;
  manualReadReceipt: boolean;
  notifications: boolean;
  theme: ThemeMode;
  cacheLimitMb: number;
  quickReplies: string[];
}

export interface AppStats {
  sessionsCount: number;
  chatsCount: number;
  messagesCount: number;
  cacheBytes: number;
  cacheLimitMb: number;
}

export interface LogLine {
  ts: number;
  tag: string;
  text: string;
  level: "info" | "warn" | "error" | string;
}

export interface QrResponse {
  status: string;
  dataUrl: string | null;
  message: string | null;
}

export interface PingResult {
  ok: boolean;
  rttMs: number;
  version: string | null;
  error: string | null;
}
