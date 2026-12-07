import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { createSignal } from "solid-js";

import { previewSandbox, resetSandboxState } from "./previewSandbox";
import type {
  AppSettings,
  AppStats,
  ChatFilter,
  ChatRow,
  LogLine,
  MessageRow,
  PingResult,
  QrResponse,
  SearchHit,
  ServerConnectResponse,
  ServerRecord,
  SessionView,
} from "../types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const initialSandbox =
  !isTauriRuntime() &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("preview") === "1";

const [previewMode, setPreviewMode] = createSignal<boolean>(initialSandbox);

export function isPreviewSandboxActive(): boolean {
  return !isTauriRuntime() && previewMode();
}

export function enterPreviewSandbox() {
  resetSandboxState();
  setPreviewMode(true);
}

export function exitPreviewSandbox() {
  setPreviewMode(false);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Gagal membaca file lampiran"));
        return;
      }
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Gagal membaca file"));
    reader.readAsDataURL(blob);
  });
}

export const api = {
  async serverConnectAndList(
    baseUrl: string,
    apiKey: string,
    label?: string
  ): Promise<ServerConnectResponse> {
    if (isTauriRuntime()) {
      return invoke("server_connect_and_list", { baseUrl, apiKey, label: label || null });
    }
    if (!previewMode()) {
      throw new Error("Koneksi langsung ke server WAHA berjalan melalui aplikasi Android/Tauri.");
    }
    return previewSandbox.serverConnectAndList(baseUrl, apiKey, label);
  },

  async serversList(): Promise<ServerRecord[]> {
    if (isTauriRuntime()) return invoke("servers_list");
    return previewMode() ? previewSandbox.serversList() : [];
  },

  async serverRemove(serverId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("server_remove", { serverId });
    if (previewMode()) return previewSandbox.serverRemove(serverId);
  },

  async serverPing(serverId: string): Promise<PingResult> {
    if (isTauriRuntime()) return invoke("server_ping", { serverId });
    if (previewMode()) return previewSandbox.serverPing(serverId);
    return { ok: false, rttMs: 0, version: null, error: "Mode browser kosong" };
  },

  async sessionsList(): Promise<SessionView[]> {
    if (isTauriRuntime()) return invoke("sessions_list");
    return previewMode() ? previewSandbox.sessionsList() : [];
  },

  async sessionAttach(
    serverId: string,
    sessionName: string,
    displayAlias?: string,
    badgeColor?: string
  ): Promise<SessionView> {
    if (isTauriRuntime()) {
      return invoke("session_attach", {
        serverId,
        sessionName,
        displayAlias: displayAlias || null,
        badgeColor: badgeColor || null,
      });
    }
    return previewSandbox.sessionAttach(serverId, sessionName, displayAlias, badgeColor);
  },

  async sessionDetach(sessionId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("session_detach", { sessionId });
    if (previewMode()) return previewSandbox.sessionDetach(sessionId);
  },

  async sessionRestart(sessionId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("session_restart", { sessionId });
    if (previewMode()) return previewSandbox.sessionRestart(sessionId);
  },

  async sessionGetQr(sessionId: string): Promise<QrResponse> {
    if (isTauriRuntime()) return invoke("session_get_qr", { sessionId });
    if (previewMode()) return previewSandbox.sessionGetQr(sessionId);
    return { status: "OFFLINE", dataUrl: null, message: "Tidak tersedia di mode kosong" };
  },

  async sessionLogs(sessionId: string): Promise<LogLine[]> {
    if (isTauriRuntime()) return invoke("session_logs", { sessionId });
    return previewMode() ? previewSandbox.sessionLogs(sessionId) : [];
  },

  async chatsList(
    sessionId: string,
    filter: ChatFilter = "all",
    limit = 80,
    offset = 0
  ): Promise<ChatRow[]> {
    if (isTauriRuntime()) return invoke("chats_list", { sessionId, filter, limit, offset });
    return previewMode() ? previewSandbox.chatsList(sessionId, filter) : [];
  },

  async chatSync(sessionId: string): Promise<ChatRow[]> {
    if (isTauriRuntime()) return invoke("chat_sync", { sessionId });
    return previewMode() ? previewSandbox.chatSync(sessionId) : [];
  },

  async chatOpen(sessionId: string, chatId: string): Promise<MessageRow[]> {
    if (isTauriRuntime()) return invoke("chat_open", { sessionId, chatId });
    return previewMode() ? previewSandbox.chatOpen(sessionId, chatId) : [];
  },

  async chatSendSeen(sessionId: string, chatId: string, immediate = false): Promise<void> {
    if (isTauriRuntime()) return invoke("chat_send_seen", { sessionId, chatId, immediate });
    if (previewMode()) return previewSandbox.chatSendSeen(sessionId, chatId, immediate);
  },

  async chatMarkRead(sessionId: string, chatId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("chat_mark_read", { sessionId, chatId });
    if (previewMode()) return previewSandbox.chatMarkRead(sessionId, chatId);
  },

  async messagesList(
    sessionId: string,
    chatId: string,
    beforeTs: number | null = null,
    limit = 60
  ): Promise<MessageRow[]> {
    if (isTauriRuntime()) {
      return invoke("messages_list", { sessionId, chatId, beforeTs, limit });
    }
    return previewMode() ? previewSandbox.messagesList(sessionId, chatId, beforeTs, limit) : [];
  },

  async messageSendText(
    sessionId: string,
    chatId: string,
    text: string,
    replyToId: string | null = null
  ): Promise<MessageRow> {
    if (isTauriRuntime()) {
      return invoke("message_send_text", { sessionId, chatId, text, replyToId });
    }
    return previewSandbox.messageSendText(sessionId, chatId, text, replyToId);
  },

  async messageSendMediaBlob(
    sessionId: string,
    chatId: string,
    file: Blob,
    fileName: string,
    caption: string | null,
    kind: string
  ): Promise<MessageRow> {
    if (isTauriRuntime()) {
      const dataBase64 = await blobToBase64(file);
      return invoke("message_send_media_bytes", {
        sessionId,
        chatId,
        dataBase64,
        fileName,
        mimeType: file.type || "application/octet-stream",
        caption,
        kind,
      });
    }
    return previewSandbox.messageSendMediaBlob(sessionId, chatId, file, fileName, caption, kind);
  },

  async messageReact(
    sessionId: string,
    chatId: string,
    messageId: string,
    emoji: string
  ): Promise<void> {
    if (isTauriRuntime()) {
      return invoke("message_react", { sessionId, chatId, messageId, emoji });
    }
    if (previewMode()) return previewSandbox.messageReact(sessionId, chatId, messageId, emoji);
  },

  async messageDelete(sessionId: string, chatId: string, messageId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke("message_delete", { sessionId, chatId, messageId });
    }
    if (previewMode()) return previewSandbox.messageDelete(sessionId, chatId, messageId);
  },

  async messageForward(
    sessionId: string,
    fromChatId: string,
    messageId: string,
    toChatId: string
  ): Promise<void> {
    if (isTauriRuntime()) {
      return invoke("message_forward", { sessionId, fromChatId, messageId, toChatId });
    }
    if (previewMode()) {
      return previewSandbox.messageForward(sessionId, fromChatId, messageId, toChatId);
    }
  },

  async typingPing(sessionId: string, chatId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("typing_ping", { sessionId, chatId });
  },

  async typingStop(sessionId: string, chatId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("typing_stop", { sessionId, chatId });
  },

  async searchLocal(sessionId: string, query: string): Promise<SearchHit[]> {
    if (isTauriRuntime()) return invoke("search_local", { sessionId, query });
    return previewMode() ? previewSandbox.searchLocal(sessionId, query) : [];
  },

  async settingsGet(): Promise<AppSettings> {
    if (isTauriRuntime()) return invoke("settings_get");
    return previewSandbox.settingsGet();
  },

  async settingsSet(settings: AppSettings): Promise<void> {
    if (isTauriRuntime()) return invoke("settings_set", { settings });
    return previewSandbox.settingsSet(settings);
  },

  async cacheClear(): Promise<void> {
    if (isTauriRuntime()) return invoke("cache_clear");
    if (previewMode()) return previewSandbox.cacheClear();
  },

  async appStats(): Promise<AppStats> {
    if (isTauriRuntime()) return invoke("app_stats");
    if (previewMode()) return previewSandbox.appStats();
    return {
      sessionsCount: 0,
      chatsCount: 0,
      messagesCount: 0,
      cacheBytes: 0,
      cacheLimitMb: 250,
    };
  },

  async dataWipeAll(): Promise<void> {
    if (isTauriRuntime()) return invoke("data_purge_all");
    if (previewMode()) return previewSandbox.dataWipeAll();
  },
};

export async function listenWahaEvent<T>(
  event: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    return listen<T>(event, (ev) => handler(ev.payload));
  }
  return previewSandbox.listen(event, (p) => handler(p as T));
}

export function resolveMediaSrc(msg: MessageRow): string {
  if (isTauriRuntime()) {
    return convertFileSrc(encodeURIComponent(msg.id), "waha-media");
  }
  return msg.mediaUrl ?? "";
}

export async function openExternalUrl(url: string) {
  if (isTauriRuntime()) {
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export async function pushLocalNotification(title: string, body: string) {
  if (!isTauriRuntime()) return;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      granted = (await requestPermission()) === "granted";
    }
    if (granted) {
      sendNotification({ title, body });
    }
  } catch {
    // Abaikan jika OS menolak notifikasi latar
  }
}
