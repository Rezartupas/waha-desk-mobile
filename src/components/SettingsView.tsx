import { For, Show, createSignal } from "solid-js";
import type { AppSettings, AppStats, ThemeMode } from "../types";
import { formatBytes } from "../lib/format";
import { IconTrash } from "./Icons";
import { ModalSheet } from "./ModalSheet";

interface SettingsViewProps {
  settings: AppSettings;
  stats: AppStats;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onClearCache: () => Promise<void>;
  onPurgeAll: () => Promise<void>;
  onToast: (msg: string) => void;
}

const JITTER_PRESETS = [0, 800, 1200, 2000];

export function SettingsView(props: SettingsViewProps) {
  const [savedNotice, setSavedNotice] = createSignal(false);
  const [newReply, setNewReply] = createSignal("");
  const [purgeOpen, setPurgeOpen] = createSignal(false);

  async function save(patch: Partial<AppSettings>) {
    const next: AppSettings = { ...props.settings, ...patch };
    await props.onUpdateSettings(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  }

  function setTheme(mode: ThemeMode) {
    save({ theme: mode });
  }

  async function addQuickReply(e: Event) {
    e.preventDefault();
    const trimmed = newReply().trim();
    if (!trimmed) return;
    await save({ quickReplies: [...props.settings.quickReplies, trimmed] });
    setNewReply("");
  }

  async function removeQuickReply(idx: number) {
    const next = props.settings.quickReplies.filter((_, i) => i !== idx);
    await save({ quickReplies: next });
  }

  return (
    <div class="main-stage">
      <header class="top-bar">
        <div class="top-bar-left">
          <h1 class="top-bar-title">Setelan</h1>
        </div>
        <div class="top-bar-actions">
          <Show when={savedNotice()}>
            <span class="status-pill status-ok" role="status">
              Tersimpan
            </span>
          </Show>
        </div>
      </header>

      <div class="view-scroll">
        <section class="panel" aria-labelledby="set-appearance-h">
          <h2 id="set-appearance-h" class="panel-title">
            Tampilan
          </h2>
          <div class="setting-row">
            <div class="setting-info">
              <span class="setting-name">Tema Warna</span>
              <span class="setting-desc">
                Pilih mode terang atau gelap yang nyaman di layar ponsel.
              </span>
            </div>
            <div class="segmented" role="group" aria-label="Pilih tema tampilan">
              <button
                type="button"
                class="seg-btn"
                aria-pressed={props.settings.theme === "light"}
                onClick={() => setTheme("light")}
              >
                Terang
              </button>
              <button
                type="button"
                class="seg-btn"
                aria-pressed={props.settings.theme === "dark"}
                onClick={() => setTheme("dark")}
              >
                Gelap
              </button>
            </div>
          </div>
        </section>

        <section class="panel" aria-labelledby="set-behavior-h">
          <h2 id="set-behavior-h" class="panel-title">
            Perilaku Pesan
          </h2>

          <div class="setting-row">
            <div class="setting-info">
              <span class="setting-name" id="lbl-manual-read">
                Read receipt manual
              </span>
              <span class="setting-desc">
                Membuka percakapan tidak langsung mengirim tanda centang biru.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              class="switch-btn"
              aria-labelledby="lbl-manual-read"
              aria-checked={props.settings.manualReadReceipt}
              onClick={() =>
                save({ manualReadReceipt: !props.settings.manualReadReceipt })
              }
            >
              <span class="switch-track">
                <span class="switch-thumb" />
              </span>
            </button>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <span class="setting-name" id="lbl-notif">
                Notifikasi pesan baru
              </span>
              <span class="setting-desc">
                Tampilkan pemberitahuan sistem saat ada pesan masuk.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              class="switch-btn"
              aria-labelledby="lbl-notif"
              aria-checked={props.settings.notifications}
              onClick={() => save({ notifications: !props.settings.notifications })}
            >
              <span class="switch-track">
                <span class="switch-thumb" />
              </span>
            </button>
          </div>

          <div class="field-group">
            <label for="jitter-input" class="field-label">
              Jeda Antrean Kirim / Rate-Guard (ms)
            </label>
            <input
              id="jitter-input"
              type="number"
              class="field-input num"
              min="0"
              max="5000"
              step="100"
              value={props.settings.jitterMs}
              onChange={(e) => {
                const n = Number(e.currentTarget.value);
                if (!Number.isNaN(n)) {
                  save({ jitterMs: Math.max(0, Math.min(5000, Math.round(n))) });
                }
              }}
            />
            <div class="filter-row" role="group" aria-label="Preset jeda antrean kirim">
              <For each={JITTER_PRESETS}>
                {(preset) => (
                  <button
                    type="button"
                    class="filter-chip num"
                    aria-pressed={props.settings.jitterMs === preset}
                    onClick={() => save({ jitterMs: preset })}
                  >
                    {preset} ms
                  </button>
                )}
              </For>
            </div>
          </div>
        </section>

        <section class="panel" aria-labelledby="set-qr-h">
          <h2 id="set-qr-h" class="panel-title">
            Balasan Cepat
          </h2>
          <p class="panel-sub">
            Template yang tersimpan dapat dipilih langsung dari kolom tulis pesan.
          </p>

          <form
            onSubmit={(e) => addQuickReply(e)}
            style={{ display: "flex", gap: "8px", "align-items": "flex-end" }}
          >
            <div class="field-group" style={{ flex: "1 1 auto" }}>
              <label for="new-quick-reply" class="field-label">
                Tambah template balasan
              </label>
              <input
                id="new-quick-reply"
                type="text"
                class="field-input"
                placeholder="Tulis kalimat balasan cepat..."
                value={newReply()}
                onInput={(e) => setNewReply(e.currentTarget.value)}
              />
            </div>
            <button type="submit" class="btn btn-primary">
              Tambah
            </button>
          </form>

          <Show
            when={props.settings.quickReplies.length > 0}
            fallback={<p class="panel-sub">Belum ada template tersimpan.</p>}
          >
            <ul style={{ display: "flex", "flex-direction": "column", gap: "8px" }}>
              <For each={props.settings.quickReplies}>
                {(tpl, i) => (
                  <li class="setting-row">
                    <span class="setting-name" style={{ "font-weight": "500" }}>
                      {tpl}
                    </span>
                    <button
                      type="button"
                      class="icon-btn"
                      aria-label={`Hapus template: ${tpl}`}
                      onClick={() => removeQuickReply(i())}
                    >
                      <IconTrash size={16} />
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </section>

        <section class="panel" aria-labelledby="set-storage-h">
          <h2 id="set-storage-h" class="panel-title">
            Penyimpanan & Cache Media
          </h2>
          <div class="stats-grid">
            <div class="stat-cell">
              <span class="stat-label">Sesi terpasang</span>
              <span class="stat-value num">{props.stats.sessionsCount}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Percakapan</span>
              <span class="stat-value num">{props.stats.chatsCount}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Pesan lokal</span>
              <span class="stat-value num">{props.stats.messagesCount}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Cache media</span>
              <span class="stat-value num">{formatBytes(props.stats.cacheBytes)}</span>
            </div>
          </div>

          <div class="field-group">
            <label for="cache-limit-select" class="field-label">
              Batas Maksimum Cache Media
            </label>
            <select
              id="cache-limit-select"
              class="field-select"
              value={String(props.settings.cacheLimitMb)}
              onChange={(e) =>
                save({ cacheLimitMb: Number(e.currentTarget.value) || 250 })
              }
            >
              <option value="100">100 MB (Hemat memori)</option>
              <option value="250">250 MB (Seimbang)</option>
              <option value="500">500 MB (Lapang)</option>
              <option value="1000">1000 MB</option>
            </select>
          </div>

          <div>
            <button
              type="button"
              class="btn"
              onClick={async () => {
                await props.onClearCache();
                props.onToast("Cache media lokal dibersihkan");
              }}
            >
              Bersihkan Cache Media
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="set-danger-h">
          <h2 id="set-danger-h" class="panel-title">
            Hapus Data Lokal
          </h2>
          <p class="panel-sub">
            Menghapus seluruh konfigurasi server, sesi, pesan cache, dan setelan dari database SQLite di perangkat ini.
          </p>
          <div>
            <button
              type="button"
              class="btn btn-danger"
              onClick={() => setPurgeOpen(true)}
            >
              Hapus Semua Data Lokal
            </button>
          </div>
        </section>
      </div>

      <ModalSheet
        open={purgeOpen()}
        title="Konfirmasi Hapus Semua Data"
        onClose={() => setPurgeOpen(false)}
      >
        <p class="panel-sub">
          Semua server WAHA, sesi terpasang, riwayat pesan lokal, dan cache media di perangkat ini akan dihapus permanen. Data di server WAHA Anda tidak ikut terhapus.
        </p>
        <div class="session-card-actions">
          <button
            type="button"
            class="btn"
            onClick={() => setPurgeOpen(false)}
          >
            Batal
          </button>
          <button
            type="button"
            class="btn btn-danger"
            onClick={async () => {
              await props.onPurgeAll();
              setPurgeOpen(false);
              props.onToast("Seluruh data lokal telah dihapus");
            }}
          >
            Ya, Hapus Semua Data
          </button>
        </div>
      </ModalSheet>
    </div>
  );
}
