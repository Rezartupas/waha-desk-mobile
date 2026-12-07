import type {
  AppSettings,
  AppStats,
  ChatFilter,
  ChatRow,
  LogLine,
  MessageRow,
  PingResult,
  QrResponse,
  RemoteSessionSummary,
  SearchHit,
  ServerConnectResponse,
  ServerRecord,
  SessionView,
} from "../types";

type EventCallback = (payload: unknown) => void;

const nowSec = () => Math.floor(Date.now() / 1000);

const SAMPLE_QR_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="240" height="240">` +
      `<rect width="180" height="180" fill="#ffffff"/>` +
      `<rect x="16" y="16" width="44" height="44" fill="none" stroke="#141716" stroke-width="8"/>` +
      `<rect x="30" y="30" width="16" height="16" fill="#141716"/>` +
      `<rect x="120" y="16" width="44" height="44" fill="none" stroke="#141716" stroke-width="8"/>` +
      `<rect x="134" y="30" width="16" height="16" fill="#141716"/>` +
      `<rect x="16" y="120" width="44" height="44" fill="none" stroke="#141716" stroke-width="8"/>` +
      `<rect x="30" y="134" width="16" height="16" fill="#141716"/>` +
      `<path d="M74 20h12v12H74zm24 12h12v24H98zM74 56h12v24H74zm-44 26h24v12H30zm44 0h36v12H74zm56 0h34v12h-34zM20 100h36v12H20zm54 0h12v36H74zm32 10h24v12h-24zm36 0h22v22h-22zM78 148h34v16H78zm46-10h14v26h-14zm26 12h14v14h-14z" fill="#141716"/>` +
      `</svg>`
  );

function createInitialState() {
  const srvId = "srv-contoh-waha";
  const sess1 = `${srvId}:cs_utama`;
  const sess2 = `${srvId}:order_gudang`;
  const base = nowSec();

  const servers: ServerRecord[] = [
    {
      id: srvId,
      label: "Contoh Cluster WAHA",
      baseUrl: "https://waha.contoh.internal",
      engine: "NOWEB",
      tier: "PLUS",
      version: "2026.2.1",
      createdAt: base - 86400,
    },
  ];

  const sessions: SessionView[] = [
    {
      id: sess1,
      serverId: srvId,
      serverLabel: "Contoh Cluster WAHA",
      baseUrl: "https://waha.contoh.internal",
      sessionName: "cs_utama",
      displayAlias: "CS Utama",
      badgeColor: "#1B5E42",
      phoneJid: "628110000111@c.us",
      lidJid: null,
      pushName: "Tim Layanan Pelanggan",
      status: "WORKING",
      storeEnabled: true,
      sortOrder: 0,
      unreadTotal: 2,
      engine: "NOWEB",
      tier: "PLUS",
      canSendMedia: true,
    },
    {
      id: sess2,
      serverId: srvId,
      serverLabel: "Contoh Cluster WAHA",
      baseUrl: "https://waha.contoh.internal",
      sessionName: "order_gudang",
      displayAlias: "Gudang & Resi",
      badgeColor: "#B45309",
      phoneJid: "628110000222@c.us",
      lidJid: null,
      pushName: "Admin Pengiriman",
      status: "SCAN_QR_CODE",
      storeEnabled: true,
      sortOrder: 1,
      unreadTotal: 0,
      engine: "NOWEB",
      tier: "PLUS",
      canSendMedia: true,
    },
  ];

  const chatsBySession: Record<string, ChatRow[]> = {
    [sess1]: [
      {
        sessionId: sess1,
        chatId: "6281234567890@c.us",
        name: "Pelanggan Contoh A",
        isGroup: false,
        unreadCount: 2,
        pinned: true,
        lastMessagePreview: "Apakah stok paket hemat masih tersedia hari ini?",
        lastMessageTs: base - 180,
        lastFromMe: false,
        lastAck: 1,
      },
      {
        sessionId: sess1,
        chatId: "120363044112233@g.us",
        name: "Grup Koordinasi Pengiriman",
        isGroup: true,
        unreadCount: 0,
        pinned: false,
        lastMessagePreview: "Batch sore sudah dijemput kurir pukul 15.10.",
        lastMessageTs: base - 3200,
        lastFromMe: true,
        lastAck: 3,
      },
      {
        sessionId: sess1,
        chatId: "6285678901234@c.us",
        name: "Pelanggan Contoh B",
        isGroup: false,
        unreadCount: 0,
        pinned: false,
        lastMessagePreview: "Baik, terima kasih atas konfirmasi resinya.",
        lastMessageTs: base - 91000,
        lastFromMe: false,
        lastAck: 3,
      },
    ],
    [sess2]: [
      {
        sessionId: sess2,
        chatId: "6281999888777@c.us",
        name: "Vendor Ekspedisi",
        isGroup: false,
        unreadCount: 0,
        pinned: false,
        lastMessagePreview: "Menunggu QR sesi dipindai untuk sinkronisasi.",
        lastMessageTs: base - 7200,
        lastFromMe: false,
        lastAck: 1,
      },
    ],
  };

  const messagesByChat: Record<string, MessageRow[]> = {
    [`${sess1}|6281234567890@c.us`]: [
      {
        id: "demo-msg-1",
        wahaId: "demo-msg-1",
        sessionId: sess1,
        chatId: "6281234567890@c.us",
        senderJid: "6281234567890@c.us",
        senderName: "Pelanggan Contoh A",
        fromMe: false,
        body: "Selamat siang, saya ingin cek status pesanan #ORD-104.",
        mediaType: null,
        mediaMime: null,
        mediaName: null,
        mediaUrl: null,
        hasMedia: false,
        replyToId: null,
        replyPreview: null,
        ack: 3,
        timestamp: base - 900,
        isRevoked: false,
        isEdited: false,
        reactions: [],
      },
      {
        id: "demo-msg-2",
        wahaId: "demo-msg-2",
        sessionId: sess1,
        chatId: "6281234567890@c.us",
        senderJid: "628110000111@c.us",
        senderName: "CS Utama",
        fromMe: true,
        body: "Pesanan #ORD-104 sudah selesai dikemas dan menunggu pickup kurir sore ini.",
        mediaType: null,
        mediaMime: null,
        mediaName: null,
        mediaUrl: null,
        hasMedia: false,
        replyToId: "demo-msg-1",
        replyPreview: "Selamat siang, saya ingin cek status pesanan #ORD-104.",
        ack: 3,
        timestamp: base - 620,
        isRevoked: false,
        isEdited: false,
        reactions: [{ emoji: "\u{1F44D}", fromMe: false, senderJid: "6281234567890@c.us" }],
      },
      {
        id: "demo-msg-3",
        wahaId: "demo-msg-3",
        sessionId: sess1,
        chatId: "6281234567890@c.us",
        senderJid: "6281234567890@c.us",
        senderName: "Pelanggan Contoh A",
        fromMe: false,
        body: "Apakah stok paket hemat masih tersedia hari ini?",
        mediaType: null,
        mediaMime: null,
        mediaName: null,
        mediaUrl: null,
        hasMedia: false,
        replyToId: null,
        replyPreview: null,
        ack: 1,
        timestamp: base - 180,
        isRevoked: false,
        isEdited: false,
        reactions: [],
      },
    ],
    [`${sess1}|120363044112233@g.us`]: [
      {
        id: "demo-grp-1",
        wahaId: "demo-grp-1",
        sessionId: sess1,
        chatId: "120363044112233@g.us",
        senderJid: "62811223344@c.us",
        senderName: "Staf Gudang",
        fromMe: false,
        body: "Daftar resi batch sore sudah diunggah ke sistem.",
        mediaType: null,
        mediaMime: null,
        mediaName: null,
        mediaUrl: null,
        hasMedia: false,
        replyToId: null,
        replyPreview: null,
        ack: 3,
        timestamp: base - 4100,
        isRevoked: false,
        isEdited: false,
        reactions: [],
      },
      {
        id: "demo-grp-2",
        wahaId: "demo-grp-2",
        sessionId: sess1,
        chatId: "120363044112233@g.us",
        senderJid: "628110000111@c.us",
        senderName: "CS Utama",
        fromMe: true,
        body: "Batch sore sudah dijemput kurir pukul 15.10.",
        mediaType: null,
        mediaMime: null,
        mediaName: null,
        mediaUrl: null,
        hasMedia: false,
        replyToId: null,
        replyPreview: null,
        ack: 3,
        timestamp: base - 3200,
        isRevoked: false,
        isEdited: false,
        reactions: [],
      },
    ],
    [`${sess1}|6285678901234@c.us`]: [
      {
        id: "demo-msg-b1",
        wahaId: "demo-msg-b1",
        sessionId: sess1,
        chatId: "6285678901234@c.us",
        senderJid: "6285678901234@c.us",
        senderName: "Pelanggan Contoh B",
        fromMe: false,
        body: "Baik, terima kasih atas konfirmasi resinya.",
        mediaType: null,
        mediaMime: null,
        mediaName: null,
        mediaUrl: null,
        hasMedia: false,
        replyToId: null,
        replyPreview: null,
        ack: 3,
        timestamp: base - 91000,
        isRevoked: false,
        isEdited: false,
        reactions: [],
      },
    ],
  };

  const logsBySession: Record<string, LogLine[]> = {
    [sess1]: [
      { ts: base - 300, tag: "WS", text: "Stream pratinjau lokal aktif", level: "info" },
      { ts: base - 120, tag: "SYNC", text: "3 percakapan dimuat di pratinjau", level: "info" },
    ],
    [sess2]: [
      { ts: base - 200, tag: "STATUS", text: "Menunggu pemindaian QR Code", level: "warn" },
    ],
  };

  const settings: AppSettings = {
    jitterMs: 1200,
    manualReadReceipt: false,
    notifications: true,
    theme:
      typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
        ? "dark"
        : "light",
    cacheLimitMb: 250,
    quickReplies: [
      "Halo, ada yang bisa kami bantu hari ini?",
      "Pembayaran sudah kami terima. Pesanan sedang disiapkan.",
      "Mohon ditunggu sebentar, kami cek statusnya terlebih dahulu.",
      "Terima kasih sudah menghubungi kami.",
    ],
  };

  const remoteByServer: Record<string, RemoteSessionSummary[]> = {
    [srvId]: [
      {
        name: "cs_utama",
        status: "WORKING",
        pushName: "Tim Layanan Pelanggan",
        phoneJid: "628110000111@c.us",
        lidJid: null,
        engine: "NOWEB",
      },
      {
        name: "order_gudang",
        status: "SCAN_QR_CODE",
        pushName: "Admin Pengiriman",
        phoneJid: "628110000222@c.us",
        lidJid: null,
        engine: "NOWEB",
      },
      {
        name: "cadangan_marketing",
        status: "STOPPED",
        pushName: null,
        phoneJid: null,
        lidJid: null,
        engine: "NOWEB",
      },
    ],
  };

  return { servers, sessions, chatsBySession, messagesByChat, logsBySession, settings, remoteByServer };
}

let state = createInitialState();
const listeners = new Map<string, Set<EventCallback>>();

function emit(event: string, payload: unknown) {
  const set = listeners.get(event);
  if (!set) return;
  for (const cb of set) {
    cb(payload);
  }
}

export function resetSandboxState() {
  state = createInitialState();
}

export const previewSandbox = {
  listen(event: string, cb: EventCallback): () => void {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(cb);
    return () => {
      listeners.get(event)?.delete(cb);
    };
  },

  async serverConnectAndList(
    baseUrl: string,
    _apiKey: string,
    label?: string
  ): Promise<ServerConnectResponse> {
    const trimmed = baseUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^/]+/.test(trimmed)) {
      throw new Error("URL WAHA harus diawali http:// atau https://");
    }
    const id = `srv-${trimmed.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 32)}`;
    const server: ServerRecord = {
      id,
      label: label?.trim() || new URL(trimmed).hostname,
      baseUrl: trimmed,
      engine: "NOWEB",
      tier: "PLUS",
      version: "2026.2.1",
      createdAt: nowSec(),
    };
    const idx = state.servers.findIndex((s) => s.id === id);
    if (idx >= 0) state.servers[idx] = server;
    else state.servers.push(server);

    const remoteSessions: RemoteSessionSummary[] = state.remoteByServer[id] ?? [
      {
        name: "default",
        status: "SCAN_QR_CODE",
        pushName: null,
        phoneJid: null,
        lidJid: null,
        engine: "NOWEB",
      },
    ];
    state.remoteByServer[id] = remoteSessions;
    return {
      server,
      serverInfo: { version: server.version, engine: "NOWEB", tier: "PLUS" },
      remoteSessions,
    };
  },

  async serversList(): Promise<ServerRecord[]> {
    return [...state.servers];
  },

  async serverRemove(serverId: string): Promise<void> {
    state.servers = state.servers.filter((s) => s.id !== serverId);
    const removedIds = state.sessions
      .filter((s) => s.serverId === serverId)
      .map((s) => s.id);
    state.sessions = state.sessions.filter((s) => s.serverId !== serverId);
    for (const sid of removedIds) {
      delete state.chatsBySession[sid];
      delete state.logsBySession[sid];
    }
  },

  async serverPing(serverId: string): Promise<PingResult> {
    const srv = state.servers.find((s) => s.id === serverId);
    if (!srv) {
      return { ok: false, rttMs: 0, version: null, error: "Server tidak ditemukan" };
    }
    return { ok: true, rttMs: 28, version: srv.version, error: null };
  },

  async sessionsList(): Promise<SessionView[]> {
    return state.sessions.map((s) => {
      const chats = state.chatsBySession[s.id] ?? [];
      const unreadTotal = chats.reduce((acc, c) => acc + c.unreadCount, 0);
      return { ...s, unreadTotal };
    });
  },

  async sessionAttach(
    serverId: string,
    sessionName: string,
    displayAlias?: string,
    badgeColor?: string
  ): Promise<SessionView> {
    const srv = state.servers.find((s) => s.id === serverId);
    if (!srv) throw new Error("Server tidak ditemukan");
    const remote = (state.remoteByServer[serverId] ?? []).find(
      (r) => r.name === sessionName
    );
    const id = `${serverId}:${sessionName}`;
    const view: SessionView = {
      id,
      serverId,
      serverLabel: srv.label,
      baseUrl: srv.baseUrl,
      sessionName,
      displayAlias: displayAlias?.trim() || sessionName,
      badgeColor: badgeColor || "#1B5E42",
      phoneJid: remote?.phoneJid ?? null,
      lidJid: remote?.lidJid ?? null,
      pushName: remote?.pushName ?? null,
      status: remote?.status ?? "SCAN_QR_CODE",
      storeEnabled: true,
      sortOrder: state.sessions.length,
      unreadTotal: 0,
      engine: srv.engine,
      tier: srv.tier,
      canSendMedia: true,
    };
    const existingIdx = state.sessions.findIndex((s) => s.id === id);
    if (existingIdx >= 0) state.sessions[existingIdx] = view;
    else state.sessions.push(view);
    state.logsBySession[id] = [
      { ts: nowSec(), tag: "ATTACH", text: `Sesi ${sessionName} ditautkan`, level: "info" },
    ];
    return view;
  },

  async sessionDetach(sessionId: string): Promise<void> {
    state.sessions = state.sessions.filter((s) => s.id !== sessionId);
    delete state.chatsBySession[sessionId];
    delete state.logsBySession[sessionId];
  },

  async sessionRestart(sessionId: string): Promise<void> {
    state.sessions = state.sessions.map((s) =>
      s.id === sessionId ? { ...s, status: "STARTING" } : s
    );
    emit("waha:session_status", { sessionId, status: "STARTING" });
    state.logsBySession[sessionId] = [
      ...(state.logsBySession[sessionId] ?? []),
      { ts: nowSec(), tag: "RESTART", text: "Sesi dimulai ulang di pratinjau", level: "info" },
    ];
    setTimeout(() => {
      state.sessions = state.sessions.map((s) =>
        s.id === sessionId ? { ...s, status: "WORKING" } : s
      );
      emit("waha:session_status", { sessionId, status: "WORKING" });
    }, 600);
  },

  async sessionGetQr(sessionId: string): Promise<QrResponse> {
    const sess = state.sessions.find((s) => s.id === sessionId);
    if (sess?.status === "WORKING") {
      return { status: "WORKING", dataUrl: null, message: "Sesi sudah aktif" };
    }
    return {
      status: "SCAN_QR_CODE",
      dataUrl: SAMPLE_QR_SVG,
      message: "QR contoh lokal (bukan token WhatsApp aktif)",
    };
  },

  async sessionLogs(sessionId: string): Promise<LogLine[]> {
    return [...(state.logsBySession[sessionId] ?? [])];
  },

  async chatsList(sessionId: string, filter: ChatFilter): Promise<ChatRow[]> {
    const list = state.chatsBySession[sessionId] ?? [];
    if (filter === "unread") return list.filter((c) => c.unreadCount > 0);
    if (filter === "groups") return list.filter((c) => c.isGroup);
    return [...list];
  },

  async chatSync(sessionId: string): Promise<ChatRow[]> {
    return [...(state.chatsBySession[sessionId] ?? [])];
  },

  async chatOpen(sessionId: string, chatId: string): Promise<MessageRow[]> {
    return [...(state.messagesByChat[`${sessionId}|${chatId}`] ?? [])];
  },

  async chatSendSeen(
    sessionId: string,
    chatId: string,
    immediate = false
  ): Promise<void> {
    if (state.settings.manualReadReceipt && !immediate) return;
    await this.chatMarkRead(sessionId, chatId);
  },

  async chatMarkRead(sessionId: string, chatId: string): Promise<void> {
    const list = state.chatsBySession[sessionId] ?? [];
    state.chatsBySession[sessionId] = list.map((c) =>
      c.chatId === chatId ? { ...c, unreadCount: 0 } : c
    );
  },

  async messagesList(
    sessionId: string,
    chatId: string,
    beforeTs: number | null,
    limit: number
  ): Promise<MessageRow[]> {
    const list = state.messagesByChat[`${sessionId}|${chatId}`] ?? [];
    const filtered = beforeTs ? list.filter((m) => m.timestamp < beforeTs) : list;
    return filtered.slice(-limit);
  },

  async messageSendText(
    sessionId: string,
    chatId: string,
    text: string,
    replyToId?: string | null
  ): Promise<MessageRow> {
    const key = `${sessionId}|${chatId}`;
    const existing = state.messagesByChat[key] ?? [];
    const quoted = replyToId ? existing.find((m) => m.id === replyToId) : undefined;
    const msg: MessageRow = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      wahaId: null,
      sessionId,
      chatId,
      senderJid: null,
      senderName: "Saya",
      fromMe: true,
      body: text.trim(),
      mediaType: null,
      mediaMime: null,
      mediaName: null,
      mediaUrl: null,
      hasMedia: false,
      replyToId: replyToId ?? null,
      replyPreview: quoted?.body?.slice(0, 100) ?? null,
      ack: 1,
      timestamp: nowSec(),
      isRevoked: false,
      isEdited: false,
      reactions: [],
    };
    state.messagesByChat[key] = [...existing, msg];

    const chats = state.chatsBySession[sessionId] ?? [];
    const targetChat = chats.find((c) => c.chatId === chatId);
    const updatedChat: ChatRow = targetChat
      ? {
          ...targetChat,
          unreadCount: 0,
          lastMessagePreview: msg.body,
          lastMessageTs: msg.timestamp,
          lastFromMe: true,
          lastAck: 1,
        }
      : {
          sessionId,
          chatId,
          name: chatId,
          isGroup: chatId.endsWith("@g.us"),
          unreadCount: 0,
          pinned: false,
          lastMessagePreview: msg.body,
          lastMessageTs: msg.timestamp,
          lastFromMe: true,
          lastAck: 1,
        };
    state.chatsBySession[sessionId] = [
      updatedChat,
      ...chats.filter((c) => c.chatId !== chatId),
    ];
    emit("waha:message_new", { message: msg, chat: updatedChat });

    setTimeout(() => {
      state.messagesByChat[key] = (state.messagesByChat[key] ?? []).map((m) =>
        m.id === msg.id ? { ...m, ack: 3 } : m
      );
      emit("waha:message_ack", { sessionId, id: msg.id, ack: 3 });
    }, Math.min(state.settings.jitterMs, 700));
    return msg;
  },

  async messageSendMediaBlob(
    sessionId: string,
    chatId: string,
    file: Blob,
    fileName: string,
    caption: string | null,
    kind: string
  ): Promise<MessageRow> {
    const key = `${sessionId}|${chatId}`;
    const existing = state.messagesByChat[key] ?? [];
    const msg: MessageRow = {
      id: `local-media-${Date.now()}`,
      wahaId: null,
      sessionId,
      chatId,
      senderJid: null,
      senderName: "Saya",
      fromMe: true,
      body: caption?.trim() || null,
      mediaType: kind === "image" ? "image" : kind === "voice" || kind === "audio" ? "audio" : "document",
      mediaMime: file.type || "application/octet-stream",
      mediaName: fileName,
      mediaUrl: URL.createObjectURL(file),
      hasMedia: true,
      replyToId: null,
      replyPreview: null,
      ack: 2,
      timestamp: nowSec(),
      isRevoked: false,
      isEdited: false,
      reactions: [],
    };
    state.messagesByChat[key] = [...existing, msg];
    const chats = state.chatsBySession[sessionId] ?? [];
    const targetChat = chats.find((c) => c.chatId === chatId);
    if (targetChat) {
      const updated = {
        ...targetChat,
        lastMessagePreview: caption?.trim() || `[${fileName}]`,
        lastMessageTs: msg.timestamp,
        lastFromMe: true,
        lastAck: 2,
      };
      state.chatsBySession[sessionId] = [
        updated,
        ...chats.filter((c) => c.chatId !== chatId),
      ];
      emit("waha:message_new", { message: msg, chat: updated });
    }
    return msg;
  },

  async messageReact(
    sessionId: string,
    chatId: string,
    messageId: string,
    emoji: string
  ): Promise<void> {
    const key = `${sessionId}|${chatId}`;
    let updated: MessageRow | null = null;
    state.messagesByChat[key] = (state.messagesByChat[key] ?? []).map((m) => {
      if (m.id !== messageId) return m;
      const rest = m.reactions.filter((r) => !r.fromMe);
      updated = {
        ...m,
        reactions: emoji ? [...rest, { emoji, fromMe: true, senderJid: null }] : rest,
      };
      return updated;
    });
    if (updated) emit("waha:message_updated", { oldId: messageId, message: updated });
  },

  async messageDelete(
    sessionId: string,
    chatId: string,
    messageId: string
  ): Promise<void> {
    const key = `${sessionId}|${chatId}`;
    let updated: MessageRow | null = null;
    state.messagesByChat[key] = (state.messagesByChat[key] ?? []).map((m) => {
      if (m.id !== messageId) return m;
      updated = { ...m, isRevoked: true, body: null, hasMedia: false };
      return updated;
    });
    if (updated) emit("waha:message_updated", { oldId: messageId, message: updated });
  },

  async messageForward(
    sessionId: string,
    fromChatId: string,
    messageId: string,
    toChatId: string
  ): Promise<void> {
    const src = (state.messagesByChat[`${sessionId}|${fromChatId}`] ?? []).find(
      (m) => m.id === messageId
    );
    if (!src) return;
    await this.messageSendText(
      sessionId,
      toChatId,
      src.body ?? `[Lampiran: ${src.mediaName ?? "Media"}]`,
      null
    );
  },

  async searchLocal(sessionId: string, query: string): Promise<SearchHit[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const chats = state.chatsBySession[sessionId] ?? [];
    const hits: SearchHit[] = [];
    for (const [k, msgs] of Object.entries(state.messagesByChat)) {
      if (!k.startsWith(`${sessionId}|`)) continue;
      for (const m of msgs) {
        if (!m.isRevoked && m.body && m.body.toLowerCase().includes(q)) {
          const chat = chats.find((c) => c.chatId === m.chatId);
          hits.push({
            messageId: m.id,
            chatId: m.chatId,
            chatName: chat?.name ?? m.chatId,
            senderName: m.senderName,
            snippet: m.body,
            timestamp: m.timestamp,
          });
        }
      }
    }
    return hits.sort((a, b) => b.timestamp - a.timestamp);
  },

  async settingsGet(): Promise<AppSettings> {
    return { ...state.settings, quickReplies: [...state.settings.quickReplies] };
  },

  async settingsSet(next: AppSettings): Promise<void> {
    state.settings = { ...next, quickReplies: [...next.quickReplies] };
  },

  async cacheClear(): Promise<void> {
    return;
  },

  async appStats(): Promise<AppStats> {
    const chatsCount = Object.values(state.chatsBySession).reduce(
      (acc, list) => acc + list.length,
      0
    );
    const messagesCount = Object.values(state.messagesByChat).reduce(
      (acc, list) => acc + list.length,
      0
    );
    return {
      sessionsCount: state.sessions.length,
      chatsCount,
      messagesCount,
      cacheBytes: 1258291,
      cacheLimitMb: state.settings.cacheLimitMb,
    };
  },

  async dataWipeAll(): Promise<void> {
    state.servers = [];
    state.sessions = [];
    state.chatsBySession = {};
    state.messagesByChat = {};
    state.logsBySession = {};
  },
};
