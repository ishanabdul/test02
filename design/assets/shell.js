/* Prototype shell: injects the icon sprite and renders the shared sidebar + top bar so every screen
   uses identical navigation. In the real app this is a React layout in packages/ui.
   SAMPLE DATA ONLY — in production, branches come from GET /api/v1/me/branches. */
(function () {
  document.body.insertAdjacentHTML("afterbegin", window.RB_ICONS || "");
  const icon = (n, cls = "") => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  window.rbIcon = icon;
  document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon, el.dataset.iconClass || "")));

  const app = document.querySelector("[data-shell]");
  if (!app) return;
  const active = app.dataset.active;
  const role = app.dataset.role || "manager";

  const SAMPLE_BRANCHES = ["Safari Mall", "Muwaileh Commercial", "Umm Al Quwain"]; // sample data
  const navFull = [
    ["Overview", [
      ["dashboard", "Dashboard", "layout-dashboard", "dashboard.html"],
    ]],
    ["Academy", [
      ["students", "Students", "users", "students.html", "1,532"],
      ["timetable", "Classes & Timetable", "calendar-days", "timetable.html"],
      ["attendance", "Attendance", "clipboard-check", "attendance.html"],
      ["crm", "Admissions & CRM", "inbox", "#", "18"],
    ]],
    ["Business", [
      ["finance", "Finance", "wallet", "finance.html"],
      ["staff", "Staff & Coaches", "id-card", "#"],
      ["facilities", "Facilities", "building-2", "#"],
      ["inventory", "Inventory", "package", "#"],
      ["reports", "Reports", "chart-column", "#"],
    ]],
  ];
  const navCoach = [
    ["", [
      ["coach", "My day", "layout-dashboard", "coach.html"],
      ["attendance", "Attendance", "clipboard-check", "attendance.html"],
      ["timetable", "My timetable", "calendar-days", "timetable.html"],
      ["students", "My students", "users", "#"],
    ]],
  ];
  const SHORT = { coach: "Today", timetable: "Timetable", students: "Students", attendance: "Attendance", dashboard: "Home", finance: "Finance" };
  const nav = role === "coach" ? navCoach : navFull;
  const item = ([key, label, ic, href, count]) =>
    `<a class="nav__item" href="${href}" ${key === active ? 'aria-current="page"' : ""} title="${label}">${icon(ic)}<span class="nav__text">${label}</span>${count ? `<span class="nav__count">${count}</span>` : ""}</a>`;

  const user = role === "coach"
    ? { initials: "TM", name: "Tariq Mansour", title: "Coach · 2 branches" }
    : { initials: "NA", name: "Nadia Aziz", title: "General Manager" };
  const scopeLabel = role === "coach" ? "My classes" : app.dataset.scope || "All branches";
  const scopeCount = role === "coach" ? "2 branches" : app.dataset.scope ? "" : `${SAMPLE_BRANCHES.length} active`;

  const sidebar = `
  <aside class="sidebar" aria-label="Main navigation">
    <div class="brandmark"><svg class="brandmark__mark" viewBox="0 0 32 32" aria-hidden="true"><rect x="0" y="9" width="32" height="7" fill="var(--brand)"/><g transform="rotate(16 16 15)"><rect x="11.5" y="13" width="5" height="17" fill="var(--brand)"/><rect x="11.5" y="25" width="5" height="5" fill="var(--belt-tip)"/><rect x="11.5" y="26.5" width="5" height="1.2" fill="var(--belt-tape)"/></g><g transform="rotate(-14 16 15)"><rect x="15.5" y="13" width="5" height="16" fill="var(--brand)"/></g><rect x="11" y="7" width="10" height="11" rx="1.5" fill="var(--red-700)"/></svg>
      <span class="brandmark__text">Red Belt Academy<small>Operations</small></span></div>
    <div class="belt" aria-hidden="true"></div>
    <nav class="nav">${nav.map(([g, items]) => (g ? `<div class="nav__label">${g}</div>` : "") + items.map(item).join("")).join("")}</nav>
    <div class="sidebar__foot nav">
      ${role === "coach" ? "" : item(["settings", "Settings", "settings", "#"])}
      <a class="nav__item" href="login.html" title="Sign out">${icon("log-out")}<span class="nav__text">Sign out</span></a>
    </div>
  </aside>`;

  const topbar = `
  <header class="topbar">
    <button class="scope" type="button" aria-haspopup="listbox" aria-label="Branch scope: ${scopeLabel}">
      <span class="scope__dot" aria-hidden="true"></span>${scopeLabel} ${scopeCount ? `<small>${scopeCount}</small>` : ""} ${icon("chevrons-up-down")}
    </button>
    <div class="topbar__search">${icon("search")}<input class="input" type="search" placeholder="Search students, invoices, classes" aria-label="Search"><span class="kbd">/</span></div>
    <div class="topbar__spacer"></div>
    <span class="prototype-note hide-mobile">Prototype · sample data</span>
    <button class="icon-btn" type="button" aria-label="Notifications, 3 unread">${icon("bell", "icon-20")}<span class="badge-dot"></span></button>
    <span class="avatar" title="${user.name} — ${user.title}">${user.initials}</span>
  </header>`;

  const mobileNav = `<nav class="mobile-nav" aria-label="Mobile navigation">${(role === "coach" ? navCoach[0][1] : [navFull[0][1][0], navFull[1][1][0], navFull[1][1][2], navFull[2][1][0]])
    .map(([key, label, ic, href]) => `<a href="${href}" ${key === active ? 'aria-current="page"' : ""}>${icon(ic, "icon-20")}${SHORT[key] || label}</a>`).join("")}</nav>`;

  const main = app.querySelector("main");
  app.classList.add("app");
  app.insertAdjacentHTML("afterbegin", sidebar);
  main.classList.add("main");
  main.insertAdjacentHTML("afterbegin", topbar);
  document.body.insertAdjacentHTML("beforeend", mobileNav);
})();
