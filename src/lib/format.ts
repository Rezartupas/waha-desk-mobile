import type { ConnectionMode } from "../types";

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function formatShortTime(tsSec: number): string {
  if (!tsSec) return "";
  const date = new Date(tsSec * 1000);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) {
    return "Kemarin";
  }
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "2-digit",
  });
}

export function formatClock(tsSec: number): string {
  if (!tsSec) return "";
  return new Date(tsSec * 1000).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateDivider(tsSec: number): string {
  const date = new Date(tsSec * 1000);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return "Hari ini";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return "Kemarin";
  return date.toLocaleDateString("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function dayKey(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function statusTone(status: string): "status-ok" | "status-warn" | "status-err" | "status-neutral" {
  switch (status.toUpperCase()) {
    case "WORKING":
      return "status-ok";
    case "SCAN_QR_CODE":
    case "STARTING":
      return "status-warn";
    case "FAILED":
    case "STOPPED":
      return "status-err";
    default:
      return "status-neutral";
  }
}

export function statusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case "WORKING":
      return "Aktif";
    case "SCAN_QR_CODE":
      return "Perlu QR";
    case "STARTING":
      return "Menyiapkan";
    case "STOPPED":
      return "Berhenti";
    case "FAILED":
      return "Gagal";
    default:
      return status || "Tidak diketahui";
  }
}

export function connectionBadge(mode: ConnectionMode): {
  label: string;
  tone: "status-ok" | "status-warn" | "status-err" | "status-neutral";
} {
  switch (mode) {
    case "ws":
      return { label: "Realtime WS", tone: "status-ok" };
    case "polling":
      return { label: "Sinkron berkala", tone: "status-warn" };
    case "connecting":
      return { label: "Menghubungkan", tone: "status-warn" };
    default:
      return { label: "Belum terhubung", tone: "status-neutral" };
  }
}
