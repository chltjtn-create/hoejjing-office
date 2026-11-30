// 회찡 사무실 PWA 등록 및 홈 화면 앱 설치 배너
(() => {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    });
  }

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  if (isStandalone) return;

  let deferredPrompt = null;
  const DISMISS_KEY = "hoejjing.pwa.banner_dismissed";

  function createBanner() {
    if (document.getElementById("pwa-install-banner")) return;
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {}

    const bar = document.createElement("div");
    bar.id = "pwa-install-banner";
    bar.className = "pwa-install-banner";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "앱 설치 안내");

    const info = document.createElement("div");
    info.className = "pwa-install-info";
    const title = document.createElement("strong");
    title.textContent = "회찡 사무실 앱으로 쓰기";
    const sub = document.createElement("span");
    sub.textContent = "홈 화면에 추가하면 전체 화면 앱처럼 바로 열려요";
    info.append(title, sub);

    const actions = document.createElement("div");
    actions.className = "pwa-install-actions";

    const btnInstall = document.createElement("button");
    btnInstall.type = "button";
    btnInstall.className = "pwa-btn-install";
    btnInstall.textContent = "앱 설치";
    btnInstall.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice.catch(() => ({ outcome: "dismissed" }));
      deferredPrompt = null;
      if (outcome === "accepted") {
        bar.remove();
      }
    });

    const btnClose = document.createElement("button");
    btnClose.type = "button";
    btnClose.className = "pwa-btn-close";
    btnClose.setAttribute("aria-label", "닫기");
    btnClose.textContent = "✕";
    btnClose.addEventListener("click", () => {
      try {
        sessionStorage.setItem(DISMISS_KEY, "1");
      } catch {}
      bar.remove();
    });

    actions.append(btnInstall, btnClose);
    bar.append(info, actions);
    document.body.appendChild(bar);
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    createBanner();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    const bar = document.getElementById("pwa-install-banner");
    if (bar) bar.remove();
  });
})();
