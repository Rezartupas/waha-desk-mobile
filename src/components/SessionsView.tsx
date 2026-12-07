import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";
import type {
  LogLine,
  PingResult,
  QrResponse,
  RemoteSessionSummary,
  ServerRecord,
  SessionView,
} from "../types";
import { formatClock, statusLabel, statusTone } from "../lib/format";
import { IconAck, IconPlus, IconQr, IconRefresh, IconTrash } from "./Icons";
import { ModalSheet } from "./ModalSheet";

interface SessionsViewProps {
  servers: ServerRecord[];
  sessions: SessionView[];
  connectModalOpen: boolean;
  onOpenConnect: () => void;
  onCloseConnect: () => void;
  onConnectServer: (
    baseUrl: string,
    apiKey: string,
    label: string
  ) => Promise<{ server: ServerRecord; remoteSessions: RemoteSessionSummary[] }>;
  onAttachSession: (
    serverId: string,
    sessionName: string,
    alias: string,
    color: string
  ) => Promise<void>;
  onDetachSession: (sessionId: string) => Promise<void>;
  onRestartSession: (sessionId: string) => Promise<void>;
  onRemoveServer: (serverId: string) => Promise<void>;
  onPingServer: (serverId: string) => Promise<PingResult>;
  onGetQr: (sessionId: string) => Promise<QrResponse>;
  onGetLogs: (sessionId: string) => Promise<LogLine[]>;
  showPreviewCta: boolean;
  onEnterPreview: () => void;
  onToast: (msg: string) => void;
}

const BADGE_SWATCHES = [
  "#1B5E42",
  "#1E4D8C",
  "#B45309",
  "#9D174D",
  "#0F766E",
  "#4D7C0F",
];

export function SessionsView(props: SessionsViewProps) {
  const [baseUrl, setBaseUrl] = createSignal("");
  const [apiKey, setApiKey] = createSignal("");
  const [serverLabel, setServerLabel] = createSignal("");
  const [connectBusy, setConnectBusy] = createSignal(false);
  const [connectError, setConnectError] = createSignal<string | null>(null);
  const [connectedServerId, setConnectedServerId] = createSignal<string | null>(null);
  const [remoteSessions, setRemoteSessions] = createSignal<RemoteSessionSummary[]>([]);
  const [selectedRemote, setSelectedRemote] = createSignal<string>("");
  const [aliasInput, setAliasInput] = createSignal("");
  const [badgeColor, setBadgeColor] = createSignal(BADGE_SWATCHES[0]);

  const [qrSession, setQrSession] = createSignal<SessionView | null>(null);
  const [qrData, setQrData] = createSignal<QrResponse | null>(null);
  const [qrLoading, setQrLoading] = createSignal(false);

  const [logSession, setLogSession] = createSignal<SessionView | null>(null);
  const [logs, setLogs] = createSignal<LogLine[]>([]);
  const [pingMap, setPingMap] = createSignal<Record<string, PingResult>>({});
  const [confirmRemoveServer, setConfirmRemoveServer] = createSignal<ServerRecord | null>(null);

  createEffect(() => {
    const target = qrSession();
    if (!target) return;
    let cancelled = false;

    const refresh = async () => {
      setQrLoading(true);
      try {
        const res = await props.onGetQr(target.id);
        if (!cancelled) setQrData(res);
      } finally {
        if (!cancelled) setQrLoading(false);
      }
    };

    refresh();
    const timer = window.setInterval(refresh, 4500);
    onCleanup(() => {
      cancelled = true;
      window.clearInterval(timer);
    });
  });

  function resetConnectForm() {
    setConnectError(null);
    setConnectedServerId(null);
    setRemoteSessions([]);
    setSelectedRemote("");
    setAliasInput("");
  }

  async function submitServerConnect(e: Event) {
    e.preventDefault();
    setConnectError(null);
    if (!baseUrl().trim()) {
      setConnectError("Masukkan URL server WAHA terlebih dahulu.");
      return;
    }
    setConnectBusy(true);
    try {
      const res = await props.onConnectServer(baseUrl(), apiKey(), serverLabel());
      setConnectedServerId(res.server.id);
      setRemoteSessions(res.remoteSessions);
      if (res.remoteSessions.length > 0) {
        const first = res.remoteSessions[0].name;
        setSelectedRemote(first);
        setAliasInput(first);
      }
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectBusy(false);
    }
  }

  async function submitAttach(e: Event) {
    e.preventDefault();
    const sid = connectedServerId();
    const sname = selectedRemote();
    if (!sid || !sname) {
      setConnectError("Pilih salah satu sesi WAHA untuk ditautkan.");
      return;
    }
    setConnectBusy(true);
    try {
      await props.onAttachSession(sid, sname, aliasInput(), badgeColor());
      props.onToast(`Sesi ${aliasInput() || sname} ditautkan`);
      resetConnectForm();
      props.onCloseConnect();
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectBusy(false);
    }
  }

  async function openLogs(sess: SessionView) {
    setLogSession(sess);
    const items = await props.onGetLogs(sess.id);
    setLogs(items);
  }

  return (
    <div class="main-stage">
      <header class="top-bar">
        <div class="top-bar-left">
          <h1 class="top-bar-title">Sesi WAHA</h1>
        </div>
        <div class="top-bar-actions">
          <button
            type="button"
            class="btn btn-primary"
            onClick={() => {
              resetConnectForm();
              props.onOpenConnect();
            }}
          >
            <IconPlus size={18} />
            Hubungkan Server
          </button>
        </div>
      </header>

      <div class="view-scroll">
        <Show
          when={props.servers.length > 0 || props.sessions.length > 0}
          fallback={
            <div class="state-card">
              <h2 class="state-title">Belum ada server WAHA terdaftar</h2>
              <p class="state-desc">
                Tambahkan alamat HTTP/HTTPS server WAHA Anda untuk menautkan satu atau lebih sesi WhatsApp.
              </p>
              <div class="state-actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={() => {
                    resetConnectForm();
                    props.onOpenConnect();
                  }}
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
          <section class="panel" aria-labelledby="sessions-list-heading">
            <div>
              <h2 id="sessions-list-heading" class="panel-title">
                Sesi Terpasang ({props.sessions.length})
              </h2>
              <p class="panel-sub">
                Kelola status koneksi, pindai QR pairing, atau periksa log sesi.
              </p>
            </div>

            <Show
              when={props.sessions.length > 0}
              fallback={
                <p class="panel-sub">
                  Server sudah terhubung, belum ada sesi yang ditautkan. Tekan Hubungkan Server untuk memilih sesi.
                </p>
              }
            >
              <For each={props.sessions}>
                {(sess) => (
                  <article
                    class="session-card"
                    style={{ "border-left-color": sess.badgeColor }}
                  >
                    <div class="session-card-head">
                      <div>
                        <h3 class="setting-name">{sess.displayAlias}</h3>
                        <p class="panel-sub mono">
                          {sess.sessionName} | {sess.phoneJid ?? "Belum ada nomor"}
                        </p>
                      </div>
                      <span class={`status-pill ${statusTone(sess.status)}`}>
                        <span class="status-dot" aria-hidden="true" />
                        {statusLabel(sess.status)}
                      </span>
                    </div>

                    <div class="session-card-actions">
                      <Show when={sess.status !== "WORKING"}>
                        <button
                          type="button"
                          class="btn btn-compact"
                          onClick={() => setQrSession(sess)}
                        >
                          <IconQr size={16} />
                          QR Code
                        </button>
                      </Show>
                      <button
                        type="button"
                        class="btn btn-compact"
                        onClick={() => props.onRestartSession(sess.id)}
                      >
                        <IconRefresh size={16} />
                        Mulai Ulang
                      </button>
                      <button
                        type="button"
                        class="btn btn-compact"
                        onClick={() => openLogs(sess)}
                      >
                        Log
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-compact"
                        onClick={() => props.onDetachSession(sess.id)}
                      >
                        Lepas
                      </button>
                    </div>
                  </article>
                )}
              </For>
            </Show>
          </section>

          <section class="panel" aria-labelledby="servers-list-heading">
            <div>
              <h2 id="servers-list-heading" class="panel-title">
                Server Terhubung ({props.servers.length})
              </h2>
              <p class="panel-sub">
                Uji latensi koneksi atau hapus konfigurasi server lokal.
              </p>
            </div>

            <For each={props.servers}>
              {(srv) => {
                const ping = () => pingMap()[srv.id];
                return (
                  <article class="session-card" style={{ "border-left-color": "var(--accent)" }}>
                    <div class="session-card-head">
                      <div>
                        <h3 class="setting-name">{srv.label}</h3>
                        <p class="panel-sub mono">{srv.baseUrl}</p>
                        <p class="panel-sub">
                          Engine: {srv.engine || "-"} | Tier: {srv.tier || "-"} | Versi:{" "}
                          {srv.version || "-"}
                        </p>
                      </div>
                      <Show when={ping()}>
                        {(res) => (
                          <span class={`status-pill ${res().ok ? "status-ok" : "status-err"} num`}>
                            {res().ok ? `${res().rttMs} ms` : "Gagal"}
                          </span>
                        )}
                      </Show>
                    </div>
                    <div class="session-card-actions">
                      <button
                        type="button"
                        class="btn btn-compact"
                        onClick={async () => {
                          const res = await props.onPingServer(srv.id);
                          setPingMap((m) => ({ ...m, [srv.id]: res }));
                        }}
                      >
                        Cek Ping
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-compact"
                        onClick={() => setConfirmRemoveServer(srv)}
                      >
                        <IconTrash size={16} />
                        Hapus Server
                      </button>
                    </div>
                  </article>
                );
              }}
            </For>
          </section>
        </Show>
      </div>

      <ModalSheet
        open={props.connectModalOpen}
        title={connectedServerId() ? "Pilih Sesi WAHA" : "Hubungkan Server WAHA"}
        onClose={() => {
          resetConnectForm();
          props.onCloseConnect();
        }}
      >
        <Show
          when={connectedServerId()}
          fallback={
            <form onSubmit={(e) => submitServerConnect(e)} novalidate style={{ display: "flex", "flex-direction": "column", gap: "12px" }}>
              <Show when={connectError()}>
                <div class="field-error" role="alert">
                  {connectError()}
                </div>
              </Show>
              <div class="field-group">
                <label for="srv-url-input" class="field-label">
                  URL Server WAHA
                </label>
                <input
                  id="srv-url-input"
                  type="url"
                  class="field-input mono"
                  placeholder="https://waha.domain-anda.com"
                  value={baseUrl()}
                  onInput={(e) => setBaseUrl(e.currentTarget.value)}
                  required
                />
              </div>
              <div class="field-group">
                <label for="srv-key-input" class="field-label">
                  API Key (X-Api-Key)
                </label>
                <input
                  id="srv-key-input"
                  type="password"
                  class="field-input mono"
                  placeholder="Masukkan API Key WAHA"
                  value={apiKey()}
                  onInput={(e) => setApiKey(e.currentTarget.value)}
                />
              </div>
              <div class="field-group">
                <label for="srv-label-input" class="field-label">
                  Label Server (opsional)
                </label>
                <input
                  id="srv-label-input"
                  type="text"
                  class="field-input"
                  placeholder="Misal: Server Toko Utama"
                  value={serverLabel()}
                  onInput={(e) => setServerLabel(e.currentTarget.value)}
                />
              </div>
              <button type="submit" class="btn btn-primary" disabled={connectBusy()}>
                {connectBusy() ? "Menghubungkan..." : "Lanjut Pilih Sesi"}
              </button>
            </form>
          }
        >
          <form onSubmit={(e) => submitAttach(e)} style={{ display: "flex", "flex-direction": "column", gap: "12px" }}>
            <Show when={connectError()}>
              <div class="field-error" role="alert">
                {connectError()}
              </div>
            </Show>
            <div class="field-group">
              <label for="remote-session-select" class="field-label">
                Sesi Tersedia di Server
              </label>
              <select
                id="remote-session-select"
                class="field-select"
                value={selectedRemote()}
                onChange={(e) => {
                  const val = e.currentTarget.value;
                  setSelectedRemote(val);
                  if (!aliasInput().trim()) setAliasInput(val);
                }}
              >
                <For each={remoteSessions()}>
                  {(rs) => (
                    <option value={rs.name}>
                      {rs.name} ({statusLabel(rs.status)})
                    </option>
                  )}
                </For>
              </select>
            </div>
            <div class="field-group">
              <label for="session-alias-input" class="field-label">
                Alias Tampilan di Ponsel
              </label>
              <input
                id="session-alias-input"
                type="text"
                class="field-input"
                placeholder="Misal: CS Utama"
                value={aliasInput()}
                onInput={(e) => setAliasInput(e.currentTarget.value)}
              />
            </div>
            <div class="field-group">
              <span class="field-label">Warna Penanda Sesi</span>
              <div class="color-swatches">
                <For each={BADGE_SWATCHES}>
                  {(hex) => (
                    <button
                      type="button"
                      class="color-swatch"
                      style={{ background: hex }}
                      aria-label={`Pilih warna ${hex}`}
                      aria-pressed={badgeColor() === hex}
                      onClick={() => setBadgeColor(hex)}
                    >
                      <Show when={badgeColor() === hex}>
                        <IconAck ack={1} size={16} />
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </div>
            <div class="session-card-actions">
              <button
                type="button"
                class="btn"
                onClick={() => setConnectedServerId(null)}
              >
                Kembali
              </button>
              <button type="submit" class="btn btn-primary" disabled={connectBusy()}>
                {connectBusy() ? "Menyimpan..." : "Tautkan Sesi"}
              </button>
            </div>
          </form>
        </Show>
      </ModalSheet>

      <ModalSheet
        open={Boolean(qrSession())}
        title={`QR Pairing: ${qrSession()?.displayAlias ?? ""}`}
        onClose={() => {
          setQrSession(null);
          setQrData(null);
        }}
      >
        <Show when={qrData()} fallback={<p class="panel-sub">Memuat QR Code dari server...</p>}>
          {(qr) => (
            <>
              <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
                <span class={`status-pill ${statusTone(qr().status)}`}>
                  {statusLabel(qr().status)}
                </span>
                <button
                  type="button"
                  class="btn btn-compact"
                  disabled={qrLoading()}
                  onClick={async () => {
                    const s = qrSession();
                    if (!s) return;
                    const res = await props.onGetQr(s.id);
                    setQrData(res);
                  }}
                >
                  Perbarui QR
                </button>
              </div>
              <Show when={qr().dataUrl}>
                {(url) => (
                  <div class="qr-frame">
                    <img
                      src={url()}
                      width="216"
                      height="216"
                      alt="QR Code pairing WhatsApp WAHA"
                    />
                  </div>
                )}
              </Show>
              <Show when={qr().message}>
                <p class="panel-sub">{qr().message}</p>
              </Show>
            </>
          )}
        </Show>
      </ModalSheet>

      <ModalSheet
        open={Boolean(logSession())}
        title={`Log Sesi: ${logSession()?.displayAlias ?? ""}`}
        onClose={() => setLogSession(null)}
      >
        <Show
          when={logs().length > 0}
          fallback={<p class="panel-sub">Belum ada catatan log untuk sesi ini.</p>}
        >
          <div class="log-box">
            <For each={logs()}>
              {(line) => (
                <div>
                  <span class="num">[{formatClock(line.ts)}]</span>{" "}
                  <strong>{line.tag}</strong>: {line.text}
                </div>
              )}
            </For>
          </div>
        </Show>
        <button
          type="button"
          class="btn"
          onClick={async () => {
            const s = logSession();
            if (s) setLogs(await props.onGetLogs(s.id));
          }}
        >
          Muat Ulang Log
        </button>
      </ModalSheet>

      <ModalSheet
        open={Boolean(confirmRemoveServer())}
        title="Hapus Server WAHA"
        onClose={() => setConfirmRemoveServer(null)}
      >
        <Show when={confirmRemoveServer()}>
          {(srv) => (
            <>
              <p class="panel-sub">
                Menghapus server <strong>{srv().label}</strong> akan menghapus seluruh sesi, riwayat pesan lokal, dan antrean kirim yang terkait di perangkat ini.
              </p>
              <div class="session-card-actions">
                <button
                  type="button"
                  class="btn"
                  onClick={() => setConfirmRemoveServer(null)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  class="btn btn-danger"
                  onClick={async () => {
                    await props.onRemoveServer(srv().id);
                    setConfirmRemoveServer(null);
                    props.onToast("Server berhasil dihapus");
                  }}
                >
                  Hapus Permanen
                </button>
              </div>
            </>
          )}
        </Show>
      </ModalSheet>
    </div>
  );
}
