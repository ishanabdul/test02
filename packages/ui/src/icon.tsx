/** Lucide icon from the shared sprite (public/icons.svg). Names match design/assets/icons.svg. */
export type IconName =
  | "layout-dashboard"
  | "users"
  | "calendar-days"
  | "clipboard-check"
  | "wallet"
  | "id-card"
  | "inbox"
  | "building-2"
  | "package"
  | "chart-column"
  | "settings"
  | "search"
  | "bell"
  | "chevron-down"
  | "chevron-right"
  | "chevron-left"
  | "chevrons-up-down"
  | "plus"
  | "filter"
  | "download"
  | "ellipsis"
  | "check"
  | "x"
  | "triangle-alert"
  | "info"
  | "circle-check"
  | "phone"
  | "mail"
  | "map-pin"
  | "heart-pulse"
  | "file-text"
  | "receipt"
  | "credit-card"
  | "banknote"
  | "clock"
  | "cloud-off"
  | "refresh-cw"
  | "panel-left"
  | "log-out"
  | "lock"
  | "eye"
  | "arrow-up-right"
  | "arrow-down-right"
  | "printer"
  | "calendar"
  | "user"
  | "user-plus"
  | "check-check"
  | "sliders-horizontal"
  | "undo-2"
  | "circle-alert"
  | "circle-pause"
  | "shield-check"
  | "upload"
  | "trending-up";

export function Icon({
  name,
  size = 16,
  className = "",
}: {
  name: IconName;
  size?: 16 | 20 | 24;
  className?: string;
}) {
  const cls = ["icon", size === 20 ? "icon-20" : "", className].filter(Boolean).join(" ");
  return (
    <svg className={cls} width={size} height={size} aria-hidden="true" focusable="false">
      <use href={`/icons.svg#i-${name}`} />
    </svg>
  );
}
