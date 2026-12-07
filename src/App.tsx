import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type {
  AppSettings,
  AppStats,
  ChatFilter,
  ChatRow,
  ConnectionMode,
  MessageRow,
  ServerRecord,
  SessionView,
  MainTab,
} from "./types";
import {
  api,
  enterPreviewSandbox,
  exitPreviewSandbox,
  isPreviewSandboxActive,
  isTauriRuntime,
  listenWahaEvent,
  pushLocalNotification,
} from "./lib/api";
import { ChatListView } from "./components/ChatListView";
import { ChatRoomView } from "./components/ChatRoomView";
import { SessionsView } from "./components/SessionsView";
import { SettingsView } from "./components/SettingsView";
import {
  IconChats,
  IconSessions,
  IconSettings,
  WahaMonogram,
} from "./components/Icons";

const DEFAULT_SETTINGS: AppSettings = {
  jitterMs: 1200,
  manualReadReceipt: false,
  notifications: true,
  theme:
    typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
      ? "dark"
      : "light",
  cacheLimitMb: 250,
  quickReplies: [],
};

const DEFAULT_STATS: AppStats = {
  sessionsCount: 0,
  chatsCount: 0,
  messagesCount: 0,
  cacheBytes: 0,
  cacheLimitMb: 250,
};

export function App() {
  const [tab, setTab] = createSignal<MainTab>("chats");
  const [servers, setServers] = createSignal<ServerRecord[]>([]);
  const [sessions, setSessions] = createSignal<SessionView[]>([]);
  const [activeSessionId, setActiveSessionId] = createSignal<string>("");
  const [filter, setFilter] = createSignal<ChatFilter>("all");
  const [chats, setChats] = createSignal<ChatRow[]>([]);
  const [chatsLoading, setChatsLoading] = createSignal(false);
  const [chatsError, setChatsError] = createSignal<string | null>(null);

  const [activeChat, setActiveChat] = createSignal<ChatRow | null>(null);
  const [messages, setMessages] = createSignal<MessageRow[]>([]);
  const [messagesLoading, setMessagesLoading] = createSignal(false);
  const [messagesError, setMessagesError] = createSignal<string | null>(null);
  const [typingMap, setTypingMap] = createSignal<Record<string, string>>({});

  const [settings, setSettings] = createSignal<AppSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = createSignal<AppStats>(DEFAULT_STATS);
  const [connMode, setConnMode] = createSignal<ConnectionMode>("offline");
  const [connectOpen, setConnectOpen] = createSignal(false);
  const [toastMsg, setToastMsg] = createSignal<string | null>(null);

  let toastTimer: number | undefined;

  function showToast(msg: string) {
    setToastMsg("");
    requestAnimationFrame(() => setToastMsg(msg));
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => setToastMsg(null), 3200);
  }

  createEffect(() => {
    const mode = settings().theme;
    document.documentElement.dataset.theme = mode;
    try {
      localStorage.setItem("wahadesk-theme", mode);
    } catch {
      // Abaikan jika penyimpanan browser dibatasi
    }
  });

  const totalUnread = createMemo(() =>
    sessions().reduce((acc, s) => acc + (s.unreadTotal || 0), 0)
  );

  const activeSession = createMemo(() =>
    sessions().find((s) => s.id === activeSessionId())
  );

  const activeTypingLabel = createMemo(() => {
    const c = activeChat();
    if (!c) return null;
    return typingMap()[`${c.sessionId}:${c.chatId}`] ?? null;
  });

  async function refreshAll() {
    try {
      const [srvList, sessList, loadedSettings, loadedStats] = await Promise.all([
        api.serversList(),
        api.sessionsList(),
        api.settingsGet(),
        api.appStats(),
      ]);
      setServers(srvList);
      setSessions(sessList);
      setSettings(loadedSettings);
      setStats(loadedStats);

      const currentSid = activeSessionId();
      const nextSid =
        sessList.find((s) => s.id === currentSid)?.id ?? sessList[0]?.id ?? "";
      setActiveSessionId(nextSid);

      if (nextSid) {
        await loadChatsForSession(nextSid);
        if (isPreviewSandboxActive()) setConnMode("ws");
      } else {
        setChats([]);
        setActiveChat(null);
        setMessages([]);
        setConnMode("offline");
      }
    } catch (err) {
      setChatsError(err instanceof Error ? err.message : String(err));
    }
  }

  async function loadChatsForSession(sessionId: string) {
    if (!sessionId) return;
    setChatsLoading(true);
    setChatsError(null);
    try {
      const list = await api.chatsList(sessionId, "all", 80, 0);
      setChats(list);
    } catch (err) {
      setChatsError(err instanceof Error ? err.message : String(err));
    } finally {
      setChatsLoading(false);
    }
  }

  async function selectSession(sessionId: string) {
    setActiveSessionId(sessionId);
    setActiveChat(null);
    setMessages([]);
    await loadChatsForSession(sessionId);
  }

  async function syncChats() {
    const sid = activeSessionId();
    if (!sid) return;
    setChatsLoading(true);
    setChatsError(null);
    try {
      const list = await api.chatSync(sid);
      setChats(list);
      showToast("Daftar percakapan diperbarui");
    } catch (err) {
      setChatsError(err instanceof Error ? err.message : String(err));
    } finally {
      setChatsLoading(false);
    }
  }

  async function openChat(chat: ChatRow) {
    setActiveChat(chat);
    setMessagesLoading(true);
    setMessagesError(null);
    try {
      const list = await api.chatOpen(chat.sessionId, chat.chatId);
      setMessages(list);
      if (!settings().manualReadReceipt && chat.unreadCount > 0) {
        await api.chatSendSeen(chat.sessionId, chat.chatId, false);
        setChats((prev) =>
          prev.map((c) =>
            c.chatId === chat.chatId ? { ...c, unreadCount: 0 } : c
          )
        );
        setSessions(await api.sessionsList());
      }
    } catch (err) {
      setMessagesError(err instanceof Error ? err.message : String(err));
    } finally {
      setMessagesLoading(false);
    }
  }

  async function loadOlderMessages() {
    const c = activeChat();
    const first = messages()[0];
    if (!c || !first) return;
    const older = await api.messagesList(c.sessionId, c.chatId, first.timestamp, 50);
    if (older.length > 0) {
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...older.filter((m) => !seen.has(m.id)), ...prev];
      });
    } else {
      showToast("Semua pesan lama sudah dimuat");
    }
  }

  onMount(async () => {
    await refreshAll();

    const unsubs: Array<() => void> = [];
    unsubs.push(
      await listenWahaEvent<{ serverId: string; mode: ConnectionMode }>(
        "waha:connection_state",
        (p) => setConnMode(p.mode)
      )
    );
    unsubs.push(
      await listenWahaEvent<{ sessionId: string; status: string }>(
        "waha:session_status",
        (p) => {
          setSessions((prev) =>
            prev.map((s) => (s.id === p.sessionId ? { ...s, status: p.status } : s))
          );
          if (p.sessionId === activeSessionId() && p.status === "WORKING") {
            loadChatsForSession(p.sessionId);
          }
        }
      )
    );
    unsubs.push(
      await listenWahaEvent<{ message: MessageRow; chat: ChatRow }>(
        "waha:message_new",
        (p) => {
          const isCurrentSession = p.message.sessionId === activeSessionId();
          const isCurrentChat =
            isCurrentSession && p.message.chatId === activeChat()?.chatId;
          if (isCurrentChat) {
            setMessages((prev) =>
              prev.some((m) => m.id === p.message.id) ? prev : [...prev, p.message]
            );
            if (!p.message.fromMe && !settings().manualReadReceipt) {
              api.chatSendSeen(p.message.sessionId, p.message.chatId, false);
            }
          }
          if (isCurrentSession) {
            setChats((prev) => {
              const adjusted: ChatRow =
                isCurrentChat && !settings().manualReadReceipt
                  ? { ...p.chat, unreadCount: 0 }
                  : p.chat;
              const others = prev.filter((c) => c.chatId !== p.chat.chatId);
              return [adjusted, ...others].sort(
                (a, b) =>
                  Number(b.pinned) - Number(a.pinned) ||
                  b.lastMessageTs - a.lastMessageTs
              );
            });
          }
          if (!p.message.fromMe && !isCurrentChat && settings().notifications) {
            pushLocalNotification(
              p.chat.name,
              p.message.body || "[Lampiran baru]"
            );
          }
          api.sessionsList().then(setSessions).catch(() => {});
          api.appStats().then(setStats).catch(() => {});
        }
      )
    );
    unsubs.push(
      await listenWahaEvent<{ oldId?: string; message: MessageRow }>(
        "waha:message_updated",
        (p) => {
          if (
            p.message.sessionId === activeSessionId() &&
            p.message.chatId === activeChat()?.chatId
          ) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === p.message.id || (p.oldId && m.id === p.oldId)
                  ? p.message
                  : m
              )
            );
          }
        }
      )
    );
    unsubs.push(
      await listenWahaEvent<{ sessionId: string; id: string; ack: number }>(
        "waha:message_ack",
        (p) => {
          if (p.sessionId !== activeSessionId()) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === p.id || m.wahaId === p.id ? { ...m, ack: Math.max(m.ack, p.ack) } : m
            )
          );
          setChats((prev) =>
            prev.map((c) =>
              c.lastFromMe ? { ...c, lastAck: Math.max(c.lastAck, p.ack) } : c
            )
          );
        }
      )
    );
    unsubs.push(
      await listenWahaEvent<{
        sessionId: string;
        chatId: string;
        typing: boolean;
        participant?: string;
      }>("waha:presence", (p) => {
        const key = `${p.sessionId}:${p.chatId}`;
        if (!p.typing) {
          setTypingMap((prev) => {
            const copy = { ...prev };
            delete copy[key];
            return copy;
          });
          return;
        }
        setTypingMap((prev) => ({
          ...prev,
          [key]: p.participant ? `${p.participant.split("@")[0]} mengetik...` : "mengetik...",
        }));
        window.setTimeout(() => {
          setTypingMap((prev) => {
            const copy = { ...prev };
            delete copy[key];
            return copy;
          });
        }, 6000);
      })
    );

    onCleanup(() => {
      for (const fn of unsubs) fn();
    });
  });

  const showMobileRoom = () => tab() === "chats" && Boolean(activeChat());

  return (
    <div class="app-shell">
      <a href="#main-content" class="skip-link">
        Lewati ke konten utama
      </a>

      <Show when={isPreviewSandboxActive()}>
        <div class="preview-banner" role="status">
          <span>Mode pratinjau browser (data contoh lokal, bukan server WhatsApp aktif)</span>
          <div class="preview-banner-actions">
            <button
              type="button"
              class="btn btn-compact"
              onClick={async () => {
                exitPreviewSandbox();
                await refreshAll();
              }}
            >
              Keluar Pratinjau
            </button>
          </div>
        </div>
      </Show>

      <div class="app-body">
        <nav
          class="primary-nav"
          classList={{ "is-hidden-in-room": showMobileRoom() }}
          aria-label="Navigasi utama"
        >
          <div class="nav-brand-slot">
            <WahaMonogram size={32} />
          </div>

          <button
            type="button"
            class="nav-btn"
            aria-current={tab() === "chats" ? "page" : undefined}
            onClick={() => setTab("chats")}
          >
            <IconChats size={20} />
            <span>Pesan</span>
            <Show when={totalUnread() > 0}>
              <span class="nav-badge num">{totalUnread()}</span>
            </Show>
          </button>

          <button
            type="button"
            class="nav-btn"
            aria-current={tab() === "sessions" ? "page" : undefined}
            onClick={() => setTab("sessions")}
          >
            <IconSessions size={20} />
            <span>Sesi</span>
          </button>

          <button
            type="button"
            class="nav-btn"
            aria-current={tab() === "settings" ? "page" : undefined}
            onClick={() => setTab("settings")}
          >
            <IconSettings size={20} />
            <span>Setelan</span>
          </button>
        </nav>

        <main id="main-content" class="main-stage" tabindex="-1">
          <Show when={tab() === "chats"}>
            <div class="chats-workspace">
              <ChatListView
                sessions={sessions()}
                activeSessionId={activeSessionId()}
                onSelectSession={selectSession}
                chats={chats()}
                chatsLoading={chatsLoading()}
                chatsError={chatsError()}
                activeChatId={activeChat()?.chatId ?? null}
                filter={filter()}
                onChangeFilter={setFilter}
                onSelectChat={openChat}
                onSyncChats={syncChats}
                onOpenConnect={() => {
                  setTab("sessions");
                  setConnectOpen(true);
                }}
                onSearchLocal={(q) => api.searchLocal(activeSessionId(), q)}
                connectionMode={connMode()}
                showPreviewCta={!isTauriRuntime() && !isPreviewSandboxActive()}
                onEnterPreview={async () => {
                  enterPreviewSandbox();
                  await refreshAll();
                }}
                hiddenOnMobile={Boolean(activeChat())}
              />

              <ChatRoomView
                session={activeSession()}
                chat={activeChat()}
                allChats={chats()}
                messages={messages()}
                loading={messagesLoading()}
                error={messagesError()}
                typingLabel={activeTypingLabel()}
                quickReplies={settings().quickReplies}
                hiddenOnMobile={!activeChat()}
                onBack={() => setActiveChat(null)}
                onRefresh={() => {
                  const c = activeChat();
                  if (c) openChat(c);
                }}
                onLoadOlder={loadOlderMessages}
                onMarkRead={async () => {
                  const c = activeChat();
                  if (!c) return;
                  await api.chatMarkRead(c.sessionId, c.chatId);
                  setChats((prev) =>
                    prev.map((row) =>
                      row.chatId === c.chatId ? { ...row, unreadCount: 0 } : row
                    )
                  );
                  setSessions(await api.sessionsList());
                  showToast("Percakapan ditandai sudah dibaca");
                }}
                onSendText={async (text, replyToId) => {
                  const c = activeChat();
                  if (!c) return;
                  await api.messageSendText(c.sessionId, c.chatId, text, replyToId);
                }}
                onSendMedia={async (file, name, caption, kind) => {
                  const c = activeChat();
                  if (!c) return;
                  await api.messageSendMediaBlob(
                    c.sessionId,
                    c.chatId,
                    file,
                    name,
                    caption,
                    kind
                  );
                }}
                onReact={async (messageId, emoji) => {
                  const c = activeChat();
                  if (!c) return;
                  await api.messageReact(c.sessionId, c.chatId, messageId, emoji);
                }}
                onDeleteMessage={async (messageId) => {
                  const c = activeChat();
                  if (!c) return;
                  await api.messageDelete(c.sessionId, c.chatId, messageId);
                  showToast("Pesan dihapus");
                }}
                onForwardMessage={async (messageId, toChatId) => {
                  const c = activeChat();
                  if (!c) return;
                  await api.messageForward(c.sessionId, c.chatId, messageId, toChatId);
                }}
                onTypingPing={() => {
                  const c = activeChat();
                  if (c) api.typingPing(c.sessionId, c.chatId);
                }}
                onTypingStop={() => {
                  const c = activeChat();
                  if (c) api.typingStop(c.sessionId, c.chatId);
                }}
                onToast={showToast}
              />
            </div>
          </Show>

          <Show when={tab() === "sessions"}>
            <SessionsView
              servers={servers()}
              sessions={sessions()}
              connectModalOpen={connectOpen()}
              onOpenConnect={() => setConnectOpen(true)}
              onCloseConnect={() => setConnectOpen(false)}
              onConnectServer={async (url, key, lbl) => {
                const res = await api.serverConnectAndList(url, key, lbl);
                setServers(await api.serversList());
                return {
                  server: res.server,
                  remoteSessions: res.remoteSessions,
                };
              }}
              onAttachSession={async (sid, sname, alias, color) => {
                const view = await api.sessionAttach(sid, sname, alias, color);
                await refreshAll();
                setActiveSessionId(view.id);
                await loadChatsForSession(view.id);
              }}
              onDetachSession={async (sid) => {
                await api.sessionDetach(sid);
                await refreshAll();
                showToast("Sesi dilepas dari perangkat");
              }}
              onRestartSession={async (sid) => {
                await api.sessionRestart(sid);
                showToast("Permintaan restart sesi dikirim");
              }}
              onRemoveServer={async (srvId) => {
                await api.serverRemove(srvId);
                await refreshAll();
              }}
              onPingServer={(srvId) => api.serverPing(srvId)}
              onGetQr={(sid) => api.sessionGetQr(sid)}
              onGetLogs={(sid) => api.sessionLogs(sid)}
              showPreviewCta={!isTauriRuntime() && !isPreviewSandboxActive()}
              onEnterPreview={async () => {
                enterPreviewSandbox();
                await refreshAll();
              }}
              onToast={showToast}
            />
          </Show>

          <Show when={tab() === "settings"}>
            <SettingsView
              settings={settings()}
              stats={stats()}
              onUpdateSettings={async (next) => {
                setSettings(next);
                await api.settingsSet(next);
                setStats(await api.appStats());
              }}
              onClearCache={async () => {
                await api.cacheClear();
                setStats(await api.appStats());
              }}
              onPurgeAll={async () => {
                await api.dataWipeAll();
                await refreshAll();
              }}
              onToast={showToast}
            />
          </Show>
        </main>
      </div>

      <div aria-live="polite" aria-atomic="true">
        <Show when={toastMsg()}>
          {(msg) => <div class="live-toast">{msg()}</div>}
        </Show>
      </div>
    </div>
  );
}
