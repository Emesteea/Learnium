const NAV_ITEMS = [
  { name: "dashboard", href: "#/", label: "Dashboard" },
  { name: "challenges", href: "#/challenges", label: "Challenges" },
  { name: "modules", href: "#/modules", label: "Modules" },
  { name: "settings", href: "#/settings", label: "Settings" },
  { name: "about", href: "#/about", label: "About" },
  { name: "help", href: "#/help", label: "Help" },
];

export function renderPlatformNav(topbar) {
  topbar.className = "topbar";
  topbar.innerHTML = `
    <a class="brand" href="#/" aria-label="Go to Learnium dashboard">
      <span class="brand-mark" aria-hidden="true">L</span>
      <span>
        <strong>Learnium</strong>
        <small>Multi-learning platform</small>
      </span>
    </a>
    <nav class="platform-nav" aria-label="Platform">
      ${NAV_ITEMS.map(
        (item) =>
          `<a class="nav-link" href="${item.href}" data-nav="${item.name}">${item.label}</a>`,
      ).join("")}
    </nav>
  `;
}

export function setActiveNav(activeName) {
  document.querySelectorAll(".nav-link").forEach((link) => {
    const isActive = link.dataset.nav === activeName;
    link.classList.toggle("is-active", isActive);
    if (isActive) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}
