(() => {
  const root = document.documentElement;
  const themeControl = document.querySelector("#theme-select");
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const themeKey = "appathon:theme";

  function applyTheme(choice) {
    const resolved = choice === "system" ? (media.matches ? "dark" : "light") : choice;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
  }

  if (themeControl) {
    let savedTheme = "system";
    try { savedTheme = localStorage.getItem(themeKey) || "system"; } catch (_) { /* Storage is optional in a static demo. */ }
    themeControl.value = savedTheme;
    applyTheme(savedTheme);
    themeControl.addEventListener("change", () => {
      const choice = themeControl.value;
      applyTheme(choice);
      try { localStorage.setItem(themeKey, choice); } catch (_) { /* Keep the current tab usable. */ }
    });
    media.addEventListener?.("change", () => {
      if (themeControl.value === "system") applyTheme("system");
    });
  }

  const panels = [...document.querySelectorAll("[data-view-panel]")];
  if (panels.length) {
    const requested = new URLSearchParams(location.search).get("view");
    const fallback = panels.some((panel) => panel.dataset.viewPanel === "overview")
      ? "overview"
      : panels[0].dataset.viewPanel;
    const available = panels.some((panel) => panel.dataset.viewPanel === requested);
    const current = available ? requested : fallback;
    panels.forEach((panel) => { panel.hidden = panel.dataset.viewPanel !== current; });
    document.querySelectorAll("[data-view-link]").forEach((link) => {
      const target = new URL(link.href).searchParams.get("view") || "overview";
      if (target === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  const toast = document.querySelector(".toast");
  let toastTimer;
  function announce(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 5200);
  }

  document.querySelectorAll("[data-demo-message]").forEach((button) => {
    button.addEventListener("click", () => announce(button.dataset.demoMessage));
  });

  const chessAudience = document.querySelector("#chess-audience");
  const musicAudience = document.querySelector("#music-audience");
  const audienceLabel = { private: "Only me", group: "A group I choose", public: "Public on web10 Social" };
  const gamesAudience = document.querySelector("#games-audience");
  [[chessAudience, "#chess-audience-summary"], [musicAudience, "#music-audience-summary"], [gamesAudience, "#games-audience-summary"]].forEach(([control, summarySelector]) => {
    if (!control) return;
    const summary = document.querySelector(summarySelector);
    const update = () => { if (summary) summary.textContent = audienceLabel[control.value] || "Only me"; };
    control.addEventListener("change", update);
    update();
  });

  const audience = document.querySelector("#stream-audience");
  const includeTitle = document.querySelector("#stream-include-title");
  const includeProvider = document.querySelector("#stream-include-provider");
  const streamSummary = document.querySelector("#stream-summary");
  const groupChooser = document.querySelector("#stream-group-chooser");
  const groupSelect = document.querySelector("#stream-group");

  function updateStreamPreview() {
    if (!streamSummary) return;
    const visible = [];
    if (includeTitle?.checked) visible.push("sample title");
    if (includeProvider?.checked) visible.push("streaming provider");
    streamSummary.textContent = visible.length ? `Preview includes: ${visible.join(" and ")}.` : "Preview shares only that you liked something—no title or provider.";
    const audienceSummary = document.querySelector("#stream-audience-summary");
    if (groupChooser) groupChooser.hidden = audience?.value !== "group";
    if (audienceSummary) {
      const value = audience?.value || "private";
      audienceSummary.textContent = value === "group" && groupSelect
        ? groupSelect.value
        : (audienceLabel[value] || "Only you");
    }
  }

  [audience, includeTitle, includeProvider, groupSelect].filter(Boolean).forEach((control) => {
    control.addEventListener("change", updateStreamPreview);
  });
  updateStreamPreview();

  document.querySelector("#stream-preview-button")?.addEventListener("click", () => {
    const confirmButton = document.querySelector("#stream-confirm-button");
    if (confirmButton) confirmButton.disabled = false;
    updateStreamPreview();
    announce("Review the audience and details below. Nothing has been shared.");
  });

  document.querySelector("#stream-confirm-button")?.addEventListener("click", () => {
    announce("Static prototype only. No viewing data was read and no Social post was sent.");
  });
})();
