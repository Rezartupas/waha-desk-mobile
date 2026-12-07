import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { ChatRow, MessageRow, SessionView } from "../types";
import { resolveMediaSrc } from "../lib/api";
import {
  dayKey,
  formatClock,
  formatDateDivider,
  formatDuration,
  getInitials,
} from "../lib/format";
import {
  IconAck,
  IconAttach,
  IconBack,
  IconClose,
  IconCopy,
  IconDots,
  IconFile,
  IconForward,
  IconMic,
  IconQuickReply,
  IconReply,
  IconSend,
  IconTrash,
} from "./Icons";
import { ModalSheet } from "./ModalSheet";

interface ChatRoomViewProps {
  session: SessionView | undefined;
  chat: ChatRow | null;
  allChats: ChatRow[];
  messages: MessageRow[];
  loading: boolean;
  error: string | null;
  typingLabel: string | null;
  quickReplies: string[];
  hiddenOnMobile: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onLoadOlder: () => void;
  onMarkRead: () => void;
  onSendText: (text: string, replyToId: string | null) => Promise<void>;
  onSendMedia: (
    file: Blob,
    fileName: string,
    caption: string | null,
    kind: string
  ) => Promise<void>;
  onReact: (messageId: string, emoji: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onForwardMessage: (messageId: string, toChatId: string) => Promise<void>;
  onTypingPing: () => void;
  onTypingStop: () => void;
  onToast: (msg: string) => void;
}

const REACTION_CHOICES = [
  { glyph: "\u{1F44D}", label: "Suka" },
  { glyph: "\u2764\uFE0F", label: "Hati" },
  { glyph: "\u{1F602}", label: "Tertawa" },
  { glyph: "\u{1F62E}", label: "Terkejut" },
  { glyph: "\u{1F64F}", label: "Terima kasih" },
];

export function ChatRoomView(props: ChatRoomViewProps) {
  const [draft, setDraft] = createSignal("");
  const [replyTarget, setReplyTarget] = createSignal<MessageRow | null>(null);
  const [showQuickReplies, setShowQuickReplies] = createSignal(false);
  const [menuOpen, setMenuOpen] = createSignal(false);
  const [infoOpen, setInfoOpen] = createSignal(false);
  const [actionMsg, setActionMsg] = createSignal<MessageRow | null>(null);
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [forwardMsg, setForwardMsg] = createSignal<MessageRow | null>(null);
  const [sending, setSending] = createSignal(false);

  const [recording, setRecording] = createSignal(false);
  const [recordSec, setRecordSec] = createSignal(0);

  let scrollRef: HTMLDivElement | undefined;
  let textareaRef: HTMLTextAreaElement | undefined;
  let fileInputRef: HTMLInputElement | undefined;
  let mediaRecorder: MediaRecorder | null = null;
  let recordChunks: BlobPart[] = [];
  let recordTimer: number | undefined;
  let lastTypingAt = 0;

  createEffect(() => {
    const msgs = props.messages;
    if (msgs.length > 0 && scrollRef) {
      requestAnimationFrame(() => {
        if (scrollRef) scrollRef.scrollTop = scrollRef.scrollHeight;
      });
    }
  });

  createEffect(() => {
    // Reset local composer state when switching chat
    props.chat?.chatId;
    setReplyTarget(null);
    setShowQuickReplies(false);
    setMenuOpen(false);
    setActionMsg(null);
    setConfirmDelete(false);
    setForwardMsg(null);
  });

  createEffect(() => {
    if (!menuOpen()) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".popover-menu") && !target.closest(".room-menu-trigger")) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    onCleanup(() => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    });
  });

  onCleanup(() => {
    stopRecorderCleanup();
  });

  function stopRecorderCleanup() {
    if (recordTimer) window.clearInterval(recordTimer);
    recordTimer = undefined;
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stream.getTracks().forEach((t) => t.stop());
      mediaRecorder.stop();
    }
    mediaRecorder = null;
    recordChunks = [];
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    if (textareaRef) {
      textareaRef.style.height = "auto";
      textareaRef.style.height = `${Math.min(textareaRef.scrollHeight, 128)}px`;
    }
    const now = Date.now();
    if (val.trim() && now - lastTypingAt > 3500) {
      lastTypingAt = now;
      props.onTypingPing();
    } else if (!val.trim()) {
      props.onTypingStop();
    }
  }

  async function submitText() {
    const txt = draft().trim();
    if (!txt || sending()) return;
    setSending(true);
    try {
      const replyId = replyTarget()?.wahaId ?? replyTarget()?.id ?? null;
      setDraft("");
      if (textareaRef) textareaRef.style.height = "auto";
      setReplyTarget(null);
      props.onTypingStop();
      await props.onSendText(txt, replyId);
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function handleFileSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const kind = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("audio/")
        ? "audio"
        : "document";
    setSending(true);
    try {
      const cap = draft().trim() || null;
      if (cap) setDraft("");
      await props.onSendMedia(file, file.name || "lampiran", cap, kind);
      props.onToast(`Lampiran ${file.name} dikirim`);
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function startVoiceRecording() {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      props.onToast("Perekam suara tidak didukung di perangkat atau browser ini.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      recordChunks = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunks.push(ev.data);
      };
      rec.start();
      mediaRecorder = rec;
      setRecordSec(0);
      setRecording(true);
      recordTimer = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      props.onToast("Izin mikrofon diperlukan untuk merekam pesan suara.");
    }
  }

  function cancelVoiceRecording() {
    setRecording(false);
    stopRecorderCleanup();
  }

  function finishVoiceRecording() {
    if (!mediaRecorder) return;
    const rec = mediaRecorder;
    const mime = rec.mimeType || "audio/webm";
    rec.onstop = async () => {
      const blob = new Blob(recordChunks, { type: mime });
      rec.stream.getTracks().forEach((t) => t.stop());
      mediaRecorder = null;
      recordChunks = [];
      if (blob.size > 0) {
        try {
          await props.onSendMedia(
            blob,
            `voice-${Date.now()}.webm`,
            null,
            "voice"
          );
          props.onToast("Pesan suara dikirim");
        } catch (err) {
          props.onToast(err instanceof Error ? err.message : String(err));
        }
      }
    };
    if (recordTimer) window.clearInterval(recordTimer);
    recordTimer = undefined;
    setRecording(false);
    rec.stop();
  }

  const forwardCandidates = createMemo(() =>
    props.allChats.filter((c) => c.chatId !== props.chat?.chatId)
  );

  return (
    <section
      class="pane-room"
      classList={{ "is-hidden-mobile": props.hiddenOnMobile }}
      aria-label="Ruang percakapan"
    >
      <Show
        when={props.chat}
        fallback={
          <div class="room-empty-desktop">
            <div class="state-card">
              <h2 class="state-title">Pilih percakapan</h2>
              <p class="state-desc">
                Pilih salah satu kontak atau grup di panel kiri untuk membaca riwayat pesan dan membalas.
              </p>
            </div>
          </div>
        }
      >
        {(activeChat) => (
          <>
            <header class="top-bar">
              <div class="top-bar-left">
                <button
                  type="button"
                  class="icon-btn mobile-only-back"
                  aria-label="Kembali ke daftar pesan"
                  onClick={() => props.onBack()}
                >
                  <IconBack size={22} />
                </button>
                <span
                  class="avatar-circle is-sm"
                  classList={{ "is-direct": !activeChat().isGroup }}
                  aria-hidden="true"
                >
                  {getInitials(activeChat().name)}
                </span>
                <div class="room-header-meta">
                  <h2 class="room-title">{activeChat().name}</h2>
                  <p
                    class="room-subtitle"
                    classList={{ "is-typing": Boolean(props.typingLabel) }}
                  >
                    {props.typingLabel
                      ? props.typingLabel
                      : props.session?.displayAlias ?? activeChat().chatId}
                  </p>
                </div>
              </div>
              <div class="top-bar-actions">
                <button
                  type="button"
                  class="icon-btn room-menu-trigger"
                  aria-label="Opsi percakapan"
                  aria-expanded={menuOpen()}
                  aria-haspopup="menu"
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  <IconDots size={20} />
                </button>
              </div>
            </header>

            <Show when={menuOpen()}>
              <div class="popover-menu" role="menu" aria-label="Menu percakapan">
                <button
                  type="button"
                  role="menuitem"
                  class="menu-item-btn"
                  onClick={() => {
                    setMenuOpen(false);
                    props.onMarkRead();
                  }}
                >
                  Tandai sudah dibaca
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class="menu-item-btn"
                  onClick={() => {
                    setMenuOpen(false);
                    props.onRefresh();
                  }}
                >
                  Sinkronkan pesan terbaru
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class="menu-item-btn"
                  onClick={() => {
                    setMenuOpen(false);
                    setInfoOpen(true);
                  }}
                >
                  Info kontak & sesi
                </button>
              </div>
            </Show>

            <div ref={scrollRef} class="messages-scroll">
              <Show when={props.messages.length >= 50}>
                <div class="load-older-wrap">
                  <button
                    type="button"
                    class="btn btn-compact"
                    onClick={() => props.onLoadOlder()}
                  >
                    Muat pesan sebelumnya
                  </button>
                </div>
              </Show>

              <Show when={props.loading && props.messages.length === 0}>
                <div class="state-card">
                  <h3 class="state-title">Memuat riwayat pesan...</h3>
                  <p class="state-desc">Mengambil pesan dari penyimpanan lokal dan server WAHA.</p>
                </div>
              </Show>

              <Show when={props.error}>
                <div class="state-card" role="alert">
                  <h3 class="state-title">Gagal memuat pesan</h3>
                  <p class="state-desc">{props.error}</p>
                  <div class="state-actions">
                    <button
                      type="button"
                      class="btn btn-primary"
                      onClick={() => props.onRefresh()}
                    >
                      Muat ulang
                    </button>
                  </div>
                </div>
              </Show>

              <Show when={!props.loading && !props.error && props.messages.length === 0}>
                <div class="state-card">
                  <h3 class="state-title">Belum ada pesan tersimpan</h3>
                  <p class="state-desc">
                    Mulai percakapan dengan menulis pesan di bawah atau tekan Sinkronkan pesan terbaru.
                  </p>
                </div>
              </Show>

              <For each={props.messages}>
                {(msg, idx) => {
                  const showDivider = () => {
                    if (idx() === 0) return true;
                    const prev = props.messages[idx() - 1];
                    return dayKey(prev.timestamp) !== dayKey(msg.timestamp);
                  };
                  return (
                    <>
                      <Show when={showDivider()}>
                        <div class="date-divider">
                          {formatDateDivider(msg.timestamp)}
                        </div>
                      </Show>
                      <div class="msg-row" classList={{ "is-me": msg.fromMe }}>
                        <Show when={msg.fromMe && !msg.isRevoked}>
                          <button
                            type="button"
                            class="msg-menu-btn"
                            aria-label="Opsi pesan"
                            onClick={() => {
                              setConfirmDelete(false);
                              setActionMsg(msg);
                            }}
                          >
                            <IconDots size={16} />
                          </button>
                        </Show>
                        <div class="msg-bubble-wrap">
                          <div class="msg-bubble">
                            <Show when={!msg.fromMe && activeChat().isGroup && msg.senderName}>
                              <div class="msg-sender">{msg.senderName}</div>
                            </Show>
                            <Show when={msg.replyPreview}>
                              <div class="msg-reply-quote">{msg.replyPreview}</div>
                            </Show>
                            <Show
                              when={!msg.isRevoked}
                              fallback={<p class="msg-revoked">Pesan ini telah dihapus</p>}
                            >
                              <Show when={msg.hasMedia && msg.mediaType === "image"}>
                                <img
                                  class="msg-media-img"
                                  src={resolveMediaSrc(msg)}
                                  width="260"
                                  height="195"
                                  alt={msg.mediaName || "Lampiran gambar"}
                                />
                              </Show>
                              <Show when={msg.hasMedia && msg.mediaType === "audio"}>
                                <audio
                                  class="msg-media-audio"
                                  controls
                                  preload="metadata"
                                  src={resolveMediaSrc(msg)}
                                />
                              </Show>
                              <Show
                                when={
                                  msg.hasMedia &&
                                  msg.mediaType !== "image" &&
                                  msg.mediaType !== "audio"
                                }
                              >
                                <div class="msg-file-card">
                                  <IconFile size={18} />
                                  <span>{msg.mediaName || "Dokumen lampiran"}</span>
                                </div>
                              </Show>
                              <Show when={msg.body}>
                                <p class="msg-body">{msg.body}</p>
                              </Show>
                            </Show>
                            <div class="msg-meta">
                              <Show when={msg.isEdited}>
                                <span>diedit</span>
                              </Show>
                              <span class="num">{formatClock(msg.timestamp)}</span>
                              <Show when={msg.fromMe}>
                                <IconAck ack={msg.ack} size={14} />
                              </Show>
                            </div>
                          </div>
                          <Show when={msg.reactions.length > 0}>
                            <div class="msg-reactions">
                              <For each={msg.reactions}>
                                {(r) => <span class="reaction-tag">{r.emoji}</span>}
                              </For>
                            </div>
                          </Show>
                        </div>
                        <Show when={!msg.fromMe && !msg.isRevoked}>
                          <button
                            type="button"
                            class="msg-menu-btn"
                            aria-label="Opsi pesan"
                            onClick={() => {
                              setConfirmDelete(false);
                              setActionMsg(msg);
                            }}
                          >
                            <IconDots size={16} />
                          </button>
                        </Show>
                      </div>
                    </>
                  );
                }}
              </For>
            </div>

            <footer class="composer-wrap">
              <Show when={replyTarget()}>
                {(rt) => (
                  <div class="reply-banner">
                    <span class="chat-preview-text">
                      Membalas: {rt().body || rt().mediaName || "[Media]"}
                    </span>
                    <button
                      type="button"
                      class="icon-btn"
                      aria-label="Batalkan balasan"
                      onClick={() => setReplyTarget(null)}
                    >
                      <IconClose size={16} />
                    </button>
                  </div>
                )}
              </Show>

              <Show when={showQuickReplies()}>
                <div class="quick-reply-tray" role="region" aria-label="Pilih balasan cepat">
                  <Show
                    when={props.quickReplies.length > 0}
                    fallback={
                      <p class="panel-sub">
                        Belum ada template balasan cepat. Tambahkan di tab Setelan.
                      </p>
                    }
                  >
                    <For each={props.quickReplies}>
                      {(tpl) => (
                        <button
                          type="button"
                          class="quick-reply-item"
                          onClick={() => {
                            handleDraftChange(tpl);
                            setShowQuickReplies(false);
                            textareaRef?.focus();
                          }}
                        >
                          {tpl}
                        </button>
                      )}
                    </For>
                  </Show>
                </div>
              </Show>

              <input
                ref={fileInputRef}
                type="file"
                class="sr-only"
                accept="image/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                onChange={(e) => handleFileSelected(e)}
              />

              <div class="composer-row">
                <div class="composer-tools">
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label="Balasan cepat"
                    aria-expanded={showQuickReplies()}
                    onClick={() => setShowQuickReplies((v) => !v)}
                  >
                    <IconQuickReply size={20} />
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label="Kirim gambar atau file"
                    disabled={sending() || props.session?.canSendMedia === false}
                    onClick={() => fileInputRef?.click()}
                  >
                    <IconAttach size={20} />
                  </button>
                </div>

                <Show
                  when={!recording()}
                  fallback={
                    <div class="voice-recording-bar">
                      <span class="num">Merekam {formatDuration(recordSec())}</span>
                      <div class="composer-tools">
                        <button
                          type="button"
                          class="btn btn-compact"
                          onClick={() => cancelVoiceRecording()}
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          class="btn btn-primary btn-compact"
                          onClick={() => finishVoiceRecording()}
                        >
                          Kirim suara
                        </button>
                      </div>
                    </div>
                  }
                >
                  <label for="composer-input" class="sr-only">
                    Tulis pesan
                  </label>
                  <textarea
                    id="composer-input"
                    ref={textareaRef}
                    rows={1}
                    class="composer-textarea"
                    placeholder="Tulis pesan..."
                    value={draft()}
                    onInput={(e) => handleDraftChange(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        submitText();
                      }
                    }}
                  />
                  <Show
                    when={draft().trim().length > 0}
                    fallback={
                      <button
                        type="button"
                        class="icon-btn has-border"
                        aria-label="Rekam pesan suara"
                        disabled={sending() || props.session?.canSendMedia === false}
                        onClick={() => startVoiceRecording()}
                      >
                        <IconMic size={20} />
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="btn btn-primary"
                      aria-label="Kirim pesan"
                      disabled={sending()}
                      onClick={() => submitText()}
                    >
                      <IconSend size={18} />
                    </button>
                  </Show>
                </Show>
              </div>
            </footer>
          </>
        )}
      </Show>

      <ModalSheet
        open={Boolean(actionMsg())}
        title="Opsi Pesan"
        onClose={() => setActionMsg(null)}
      >
        <Show when={actionMsg()}>
          {(target) => (
            <>
              <div class="field-group">
                <span class="field-label">Beri reaksi</span>
                <div class="session-card-actions">
                  <For each={REACTION_CHOICES}>
                    {(item) => (
                      <button
                        type="button"
                        class="btn"
                        aria-label={`Reaksi ${item.label}`}
                        onClick={async () => {
                          await props.onReact(target().id, item.glyph);
                          setActionMsg(null);
                        }}
                      >
                        {item.glyph}
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <button
                type="button"
                class="menu-item-btn"
                onClick={() => {
                  setReplyTarget(target());
                  setActionMsg(null);
                  textareaRef?.focus();
                }}
              >
                <IconReply size={18} />
                Balas pesan ini
              </button>

              <button
                type="button"
                class="menu-item-btn"
                onClick={() => {
                  setForwardMsg(target());
                  setActionMsg(null);
                }}
              >
                <IconForward size={18} />
                Teruskan ke percakapan lain
              </button>

              <Show when={target().body}>
                <button
                  type="button"
                  class="menu-item-btn"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(target().body ?? "");
                    props.onToast("Teks pesan disalin");
                    setActionMsg(null);
                  }}
                >
                  <IconCopy size={18} />
                  Salin teks
                </button>
              </Show>

              <Show
                when={confirmDelete()}
                fallback={
                  <button
                    type="button"
                    class="menu-item-btn is-danger"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <IconTrash size={18} />
                    Hapus / tarik pesan
                  </button>
                }
              >
                <div class="field-error" role="alert">
                  Tarik pesan ini dari percakapan? Tindakan tidak dapat dibatalkan.
                </div>
                <div class="session-card-actions">
                  <button
                    type="button"
                    class="btn"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger"
                    onClick={async () => {
                      await props.onDeleteMessage(target().id);
                      setActionMsg(null);
                    }}
                  >
                    Konfirmasi Hapus
                  </button>
                </div>
              </Show>
            </>
          )}
        </Show>
      </ModalSheet>

      <ModalSheet
        open={Boolean(forwardMsg())}
        title="Teruskan Pesan"
        onClose={() => setForwardMsg(null)}
      >
        <Show
          when={forwardCandidates().length > 0}
          fallback={
            <p class="panel-sub">
              Tidak ada percakapan tujuan lain di sesi ini.
            </p>
          }
        >
          <div class="log-box" style={{ "font-family": "var(--font-sans)", padding: "4px" }}>
            <For each={forwardCandidates()}>
              {(dest) => (
                <button
                  type="button"
                  class="menu-item-btn"
                  onClick={async () => {
                    const src = forwardMsg();
                    if (!src) return;
                    setForwardMsg(null);
                    await props.onForwardMessage(src.id, dest.chatId);
                    props.onToast(`Pesan diteruskan ke ${dest.name}`);
                  }}
                >
                  {dest.name}
                </button>
              )}
            </For>
          </div>
        </Show>
      </ModalSheet>

      <ModalSheet
        open={infoOpen()}
        title="Info Percakapan"
        onClose={() => setInfoOpen(false)}
      >
        <Show when={props.chat}>
          {(c) => (
            <>
              <div class="field-group">
                <span class="field-label">Nama Kontak / Grup</span>
                <span>{c().name}</span>
              </div>
              <div class="field-group">
                <span class="field-label">JID WhatsApp</span>
                <span class="mono">{c().chatId}</span>
              </div>
              <Show when={props.session}>
                {(s) => (
                  <div class="field-group">
                    <span class="field-label">Sesi Aktif</span>
                    <span>
                      {s().displayAlias} ({s().serverLabel})
                    </span>
                  </div>
                )}
              </Show>
              <button
                type="button"
                class="btn btn-primary"
                onClick={() => {
                  props.onMarkRead();
                  setInfoOpen(false);
                }}
              >
                Tandai Sudah Dibaca
              </button>
            </>
          )}
        </Show>
      </ModalSheet>
    </section>
  );
}
