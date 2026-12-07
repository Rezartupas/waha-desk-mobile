import { For, Show, createMemo, createSignal } from "solid-js";
import type { ChatFilter, ChatRow, ConnectionMode, SearchHit, SessionView } from "../types";
import { connectionBadge, formatShortTime, getInitials, statusTone } from "../lib/format";
import {
  IconAck,
  IconClose,
  IconPlus,
  IconRefresh,
  IconSearch,
} from "./Icons";

interface ChatListViewProps {
  sessions: SessionView[];
  activeSessionId: string;
  onSelectSession: (sessionId: string) => void;
  chats: ChatRow[];
  chatsLoading: boolean;
  chatsError: string | null;
  activeChatId: string | null;
  filter: ChatFilter;
  onChangeFilter: (f: ChatFilter) => void;
  onSelectChat: (chat: ChatRow) => void;
  onSyncChats: () => void;
  onOpenConnect: () => void;
  onSearchLocal: (query: string) => Promise<SearchHit[]>;
  connectionMode: ConnectionMode;
  showPreviewCta: boolean;
  onEnterPreview: () => void;
  hiddenOnMobile: boolean;
}

export function ChatListView(props: ChatListViewProps) {
  const [query, setQuery] = createSignal("");
  const [searchHits, setSearchHits] = createSignal<SearchHit[]>([]);
  const [searching, setSearching] = createSignal(false);
  let searchTimer: number | undefined;

  const badge = createMemo(() => connectionBadge(props.connectionMode));

  const unreadCountAll = createMemo(
    () => props.chats.filter((c) => c.unreadCount > 0).length
  );
  const groupCountAll = createMemo(
    () => props.chats.filter((c) => c.isGroup).length
  );

  const visibleChats = createMemo(() => {
    const f = props.filter;
    if (f === "unread") return props.chats.filter((c) => c.unreadCount > 0);
    if (f === "groups") return props.chats.filter((c) => c.isGroup);
    return props.chats;
  });

  function handleQueryInput(val: string) {
    setQuery(val);
    if (searchTimer) window.clearTimeout(searchTimer);
    const trimmed = val.trim();
    if (!trimmed) {
      setSearchHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchTimer = window.setTimeout(async () => {
      try {
        const hits = await props.onSearchLocal(trimmed);
        setSearchHits(hits);
      } finally {
        setSearching(false);
      }
    }, 200);
  }

  function clearSearch() {
    if (searchTimer) window.clearTimeout(searchTimer);
    setQuery("");
    setSearchHits([]);
    setSearching(false);
  }

  function openSearchHit(hit: SearchHit) {
    const existing = props.chats.find((c) => c.chatId === hit.chatId);
    const target: ChatRow = existing ?? {
      sessionId: props.activeSessionId,
      chatId: hit.chatId,
      name: hit.chatName,
      isGroup: hit.chatId.endsWith("@g.us"),
      unreadCount: 0,
      pinned: false,
      lastMessagePreview: hit.snippet,
      lastMessageTs: hit.timestamp,
      lastFromMe: false,
      lastAck: 1,
    };
    props.onSelectChat(target);
  }

  return (
    <section
      class="pane-list"
      classList={{ "is-hidden-mobile": props.hiddenOnMobile }}
      aria-label="Daftar percakapan"
    >
      <header class="top-bar">
        <div class="top-bar-left">
          <h1 class="top-bar-title">Pesan</h1>
          <span class={`status-pill ${badge().tone}`}>
            <span class="status-dot" aria-hidden="true" />
            {badge().label}
          </span>
        </div>
        <div class="top-bar-actions">
          <Show when={props.sessions.length > 0}>
            <button
              type="button"
              class="icon-btn has-border"
              aria-label="Sinkronkan daftar percakapan"
              onClick={() => props.onSyncChats()}
            >
              <IconRefresh size={18} />
            </button>
          </Show>
          <button
            type="button"
            class="icon-btn has-border"
            aria-label="Hubungkan server atau sesi baru"
            onClick={() => props.onOpenConnect()}
          >
            <IconPlus size={18} />
          </button>
        </div>
      </header>

      <Show when={props.sessions.length > 0}>
        <div class="session-strip" role="region" aria-label="Pilih sesi aktif">
          <For each={props.sessions}>
            {(sess) => {
              const selected = () => sess.id === props.activeSessionId;
              return (
                <button
                  type="button"
                  class="session-pill"
                  classList={{ "is-selected": selected() }}
                  aria-pressed={selected()}
                  onClick={() => props.onSelectSession(sess.id)}
                >
                  <span
                    class="session-rail-mark"
                    style={{ background: sess.badgeColor }}
                    aria-hidden="true"
                  />
                  <span>{sess.displayAlias}</span>
                  <Show when={sess.status !== "WORKING"}>
                    <span class={`status-pill ${statusTone(sess.status)}`}>
                      {sess.status === "SCAN_QR_CODE" ? "QR" : sess.status}
                    </span>
                  </Show>
                  <Show when={sess.unreadTotal > 0}>
                    <span class="pill-count num">{sess.unreadTotal}</span>
                  </Show>
                </button>
              );
            }}
          </For>
        </div>

        <div class="list-toolbar">
          <div class="search-box">
            <IconSearch size={18} />
            <label for="chat-search-input" class="sr-only">
              Cari isi pesan tersimpan
            </label>
            <input
              id="chat-search-input"
              type="search"
              class="search-input"
              placeholder="Cari pesan tersimpan..."
              value={query()}
              onInput={(e) => handleQueryInput(e.currentTarget.value)}
            />
            <Show when={query().length > 0}>
              <button
                type="button"
                class="icon-btn"
                aria-label="Bersihkan pencarian"
                onClick={() => clearSearch()}
              >
                <IconClose size={16} />
              </button>
            </Show>
          </div>

          <div class="filter-row" role="group" aria-label="Filter percakapan">
            <button
              type="button"
              class="filter-chip"
              aria-pressed={props.filter === "all"}
              onClick={() => props.onChangeFilter("all")}
            >
              Semua <span class="num">({props.chats.length})</span>
            </button>
            <button
              type="button"
              class="filter-chip"
              aria-pressed={props.filter === "unread"}
              onClick={() => props.onChangeFilter("unread")}
            >
              Belum dibaca <span class="num">({unreadCountAll()})</span>
            </button>
            <button
              type="button"
              class="filter-chip"
              aria-pressed={props.filter === "groups"}
              onClick={() => props.onChangeFilter("groups")}
            >
              Grup <span class="num">({groupCountAll()})</span>
            </button>
          </div>
        </div>
      </Show>

      <div class="scroll-region">
        <Show
          when={props.sessions.length > 0}
          fallback={
            <div class="state-card">
              <h2 class="state-title">Belum ada sesi WAHA terhubung</h2>
              <p class="state-desc">
                Hubungkan URL server WAHA dan API Key Anda untuk mulai menyinkronkan percakapan WhatsApp ke ponsel.
              </p>
              <div class="state-actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={() => props.onOpenConnect()}
                >
                  Hubungkan Server
                </button>
                <Show when={props.showPreviewCta}>
                  <button
                    type="button"
                    class="btn"
                    onClick={() => props.onEnterPreview()}
                  >
                    Coba Mode Pratinjau (Data Contoh)
                  </button>
                </Show>
              </div>
            </div>
          }
        >
          <Show
            when={query().trim().length === 0}
            fallback={
              <div>
                <Show when={searching()}>
                  <div class="state-card">
                    <h2 class="state-title">Mencari di database lokal...</h2>
                    <p class="state-desc">Memeriksa indeks teks pesan untuk sesi ini.</p>
                  </div>
                </Show>
                <Show when={!searching() && searchHits().length === 0}>
                  <div class="state-card">
                    <h2 class="state-title">Pesan tidak ditemukan</h2>
                    <p class="state-desc">
                      Tidak ada pesan yang cocok dengan kata kunci tersebut di penyimpanan lokal.
                    </p>
                    <div class="state-actions">
                      <button type="button" class="btn" onClick={() => clearSearch()}>
                        Hapus kata kunci
                      </button>
                    </div>
                  </div>
                </Show>
                <For each={searchHits()}>
                  {(hit) => (
                    <button
                      type="button"
                      class="search-hit"
                      onClick={() => openSearchHit(hit)}
                    >
                      <div class="search-hit-head">
                        <span class="chat-name">{hit.chatName}</span>
                        <span class="chat-time num">
                          {formatShortTime(hit.timestamp)}
                        </span>
                      </div>
                      <p class="search-hit-snippet">{hit.snippet}</p>
                    </button>
                  )}
                </For>
              </div>
            }
          >
            <Show when={props.chatsLoading && props.chats.length === 0}>
              <div class="skeleton-list" aria-busy="true" aria-label="Memuat percakapan">
                <For each={[1, 2, 3, 4]}>
                  {() => (
                    <div class="skeleton-row">
                      <div class="skeleton-circle" />
                      <div class="skeleton-lines">
                        <div class="skeleton-bar" style={{ width: "52%" }} />
                        <div class="skeleton-bar" style={{ width: "80%" }} />
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>

            <Show when={props.chatsError}>
              <div class="state-card" role="alert">
                <h2 class="state-title">Gagal memuat daftar percakapan</h2>
                <p class="state-desc">{props.chatsError}</p>
                <div class="state-actions">
                  <button
                    type="button"
                    class="btn btn-primary"
                    onClick={() => props.onSyncChats()}
                  >
                    Coba Lagi
                  </button>
                </div>
              </div>
            </Show>

            <Show when={!props.chatsLoading && !props.chatsError && visibleChats().length === 0}>
              <div class="state-card">
                <h2 class="state-title">
                  {props.filter === "all"
                    ? "Belum ada percakapan di sesi ini"
                    : "Tidak ada percakapan yang cocok"}
                </h2>
                <p class="state-desc">
                  {props.filter === "all"
                    ? "Pastikan sesi berstatus Aktif lalu tekan tombol sinkronkan."
                    : "Ubah filter ke Semua untuk melihat seluruh percakapan tersimpan."}
                </p>
                <div class="state-actions">
                  <Show
                    when={props.filter !== "all"}
                    fallback={
                      <button
                        type="button"
                        class="btn btn-primary"
                        onClick={() => props.onSyncChats()}
                      >
                        Sinkronkan Sekarang
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="btn"
                      onClick={() => props.onChangeFilter("all")}
                    >
                      Tampilkan Semua
                    </button>
                  </Show>
                </div>
              </div>
            </Show>

            <For each={visibleChats()}>
              {(chat) => {
                const isSelected = () =>
                  props.activeChatId === chat.chatId &&
                  props.activeSessionId === chat.sessionId;
                return (
                  <button
                    type="button"
                    class="chat-row"
                    classList={{ "is-active": isSelected() }}
                    onClick={() => props.onSelectChat(chat)}
                  >
                    <span
                      class="avatar-circle"
                      classList={{ "is-direct": !chat.isGroup }}
                      aria-hidden="true"
                    >
                      {getInitials(chat.name)}
                    </span>
                    <span class="chat-row-body">
                      <span class="chat-row-top">
                        <span class="chat-name">{chat.name}</span>
                        <span class="chat-time num">
                          {formatShortTime(chat.lastMessageTs)}
                        </span>
                      </span>
                      <span class="chat-row-bottom">
                        <span class="chat-preview">
                          <Show when={chat.lastFromMe}>
                            <IconAck ack={chat.lastAck} size={14} />
                          </Show>
                          <span class="chat-preview-text">
                            {chat.lastMessagePreview || "Belum ada pesan"}
                          </span>
                        </span>
                        <Show when={chat.unreadCount > 0}>
                          <span class="unread-pill num">{chat.unreadCount}</span>
                        </Show>
                      </span>
                    </span>
                  </button>
                );
              }}
            </For>
          </Show>
        </Show>
      </div>
    </section>
  );
}
