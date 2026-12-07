import type { JSX } from "solid-js";

interface IconProps {
  size?: number;
  class?: string;
}

function baseProps(size = 20, cls?: string): JSX.SvgSVGAttributes<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.85,
    "stroke-linecap": "square",
    "stroke-linejoin": "miter",
    "aria-hidden": "true",
    class: cls,
  };
}

export function WahaMonogram(props: IconProps) {
  const s = () => props.size ?? 28;
  return (
    <svg
      width={s()}
      height={s()}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Logo placeholder WahaDesk"
      class={props.class}
    >
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#1B5E42" />
      <path
        d="M15 20L22.5 44L32 29L41.5 44L49 20"
        fill="none"
        stroke="#F7F6F3"
        stroke-width="6"
        stroke-linecap="square"
        stroke-linejoin="miter"
      />
      <rect x="43" y="40" width="7" height="7" rx="2" fill="#48B884" />
    </svg>
  );
}

export function IconChats(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M4 5h16v12H9l-5 4V5z" />
      <path d="M8 10h8M8 13.5h5" />
    </svg>
  );
}

export function IconSessions(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <rect x="3" y="4" width="18" height="6" rx="1" />
      <rect x="3" y="14" width="18" height="6" rx="1" />
      <path d="M7 7h.01M7 17h.01M11 7h6M11 17h6" />
    </svg>
  );
}

export function IconSettings(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="2" fill="var(--surface)" />
      <circle cx="15" cy="12" r="2" fill="var(--surface)" />
      <circle cx="10" cy="17" r="2" fill="var(--surface)" />
    </svg>
  );
}

export function IconSearch(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}

export function IconBack(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

export function IconSend(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M3 12l17-8-4 16-4.5-5.5L3 12z" />
      <path d="M11.5 14.5L20 4" />
    </svg>
  );
}

export function IconAttach(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M16.5 6.5l-7.8 7.8a3 3 0 1 0 4.2 4.2l7.8-7.8a5 5 0 0 0-7.1-7.1L5.8 11.4a7 7 0 0 0 9.9 9.9l6.4-6.4" />
    </svg>
  );
}

export function IconMic(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
  );
}

export function IconQuickReply(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M5 5h14v10H9l-4 4V5z" />
      <path d="M9 10h6M12 7v6" />
    </svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" />
    </svg>
  );
}

export function IconQr(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <rect x="4" y="4" width="6" height="6" />
      <rect x="14" y="4" width="6" height="6" />
      <rect x="4" y="14" width="6" height="6" />
      <path d="M14 14h2v2h-2zM18 14h2v6h-6v-2h4z" />
    </svg>
  );
}

export function IconDots(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <circle cx="12" cy="6" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconReply(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M9 8L4 12l5 4" />
      <path d="M4 12h11a5 5 0 0 1 5 5v1" />
    </svg>
  );
}

export function IconForward(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M15 8l5 4-5 4" />
      <path d="M20 12H9a5 5 0 0 0-5 5v1" />
    </svg>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <rect x="9" y="9" width="11" height="11" />
      <path d="M5 15H4V4h11v1" />
    </svg>
  );
}

export function IconFile(props: IconProps) {
  return (
    <svg {...baseProps(props.size, props.class)}>
      <path d="M6 3h8l4 4v14H6V3z" />
      <path d="M14 3v4h4" />
    </svg>
  );
}

export function IconAck(props: { ack: number; size?: number }) {
  const s = () => props.size ?? 15;
  if (props.ack < 0) {
    return (
      <svg {...baseProps(s())} style={{ color: "var(--danger)" }}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5M12 16h.01" />
      </svg>
    );
  }
  if (props.ack === 0) {
    return (
      <svg {...baseProps(s())}>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v4l3 2" />
      </svg>
    );
  }
  if (props.ack === 1) {
    return (
      <svg {...baseProps(s())}>
        <path d="M5 13l4 4L19 7" />
      </svg>
    );
  }
  const color = props.ack >= 3 ? "var(--accent)" : "currentColor";
  return (
    <svg {...baseProps(s())} style={{ color }}>
      <path d="M2 13l4 4L16 7" />
      <path d="M9 14l3 3L22 7" />
    </svg>
  );
}
