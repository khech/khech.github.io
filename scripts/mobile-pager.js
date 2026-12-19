// ============================================================
// ЧЕРНОВИК (spike): свайп между «Проекты» и «Contacts» на телефоне.
// Только для экранов до 768px. Главная превращается в две панели рядом,
// экран едет за пальцем (родная прокрутка + scroll-snap).
// Контакты берутся из /contacts.html, чтобы не дублировать их.
// Адрес: /#contacts, когда открыта панель контактов.
// ============================================================
(function () {
  "use strict";

  if (!matchMedia("(max-width: 768px)").matches) return;

  var works = document.getElementById("common_body");
  if (!works) return;

  // ---------- Стили ----------
  var css = document.createElement("style");
  css.textContent = [
    "html.m-pager-on, html.m-pager-on body { height:100%; overflow:hidden; }",
    ".m-pager { position:fixed; inset:0; display:flex; overflow-x:auto; overflow-y:hidden;",
    "  scroll-snap-type:x mandatory; overscroll-behavior-x:contain; scrollbar-width:none; }",
    ".m-pager::-webkit-scrollbar { display:none; }",
    ".m-panel { flex:0 0 100%; width:100%; height:100%; overflow-y:auto; overflow-x:hidden;",
    "  scroll-snap-align:start; scroll-snap-stop:always; overscroll-behavior-y:contain;",
    "  -webkit-overflow-scrolling:touch; }",
    // подсказка при первом заходе: экран чуть «подглядывает» на контакты
    "@keyframes m-peek { 0%,100% { transform:translateX(0) } 45%,60% { transform:translateX(-56px) } }",
    ".m-pager.m-peek .m-panel { animation:m-peek 1.1s ease-in-out 1; }",
    // ссылка Projects на панели контактов — у левого края
    ".m-panel-contacts .page-header-nav { align-self:flex-start; }",
    ".m-copy-note { margin-left:10px; font-size:16px; font-weight:400; color:#757575; }",
  ].join("\n");
  document.head.appendChild(css);

  // ---------- Панели ----------
  var pager = document.createElement("div");
  pager.className = "m-pager";
  var panelWorks = document.createElement("div");
  panelWorks.className = "m-panel";
  var panelContacts = document.createElement("div");
  panelContacts.className = "m-panel m-panel-contacts";
  panelContacts.setAttribute("aria-label", "Contacts");

  works.parentNode.insertBefore(pager, works);
  panelWorks.appendChild(works);
  pager.appendChild(panelWorks);
  pager.appendChild(panelContacts);
  document.documentElement.classList.add("m-pager-on");

  function goTo(index, smooth) {
    pager.scrollTo({ left: index * pager.clientWidth, behavior: smooth ? "smooth" : "auto" });
  }
  function currentIndex() {
    return Math.round(pager.scrollLeft / pager.clientWidth);
  }

  // Ссылки Contacts на главной — листают, а не открывают новую страницу
  works.querySelectorAll('a[href="/contacts.html"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      goTo(1, true);
    });
  });

  // ---------- Контакты из contacts.html ----------
  fetch("/contacts.html", { cache: "no-cache" })
    .then(function (r) { return r.text(); })
    .then(function (html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      var body = doc.getElementById("common_body");
      if (!body) return;
      body.querySelectorAll("script").forEach(function (s) { s.remove(); });
      // id common_body оставляем: на нём висят отступы страницы в common.css
      panelContacts.appendChild(body);

      // «Main» на панели контактов — листает обратно
      body.querySelectorAll('a[href="/"], a[href="/studio/"]').forEach(function (a) {
        a.textContent = "Projects";
        a.classList.add("nav-arrow-prev");
        a.addEventListener("click", function (e) {
          e.preventDefault();
          goTo(0, true);
        });
      });

      // копирование почты (на contacts.html это делает common.js)
      body.querySelectorAll(".copyable").forEach(function (el) {
        el.style.cursor = "pointer";
        el.addEventListener("click", function () {
          var text = el.dataset.copy;
          if (!text || !navigator.clipboard) return;
          navigator.clipboard.writeText(text).then(function () {
            var note = el.querySelector(".m-copy-note") || document.createElement("span");
            note.className = "m-copy-note";
            note.textContent = "copied";
            el.appendChild(note);
            setTimeout(function () { note.remove(); }, 1500);
          });
        });
      });
    })
    .catch(function () {
      panelContacts.innerHTML = '<p style="padding:30px 15px">Could not load contacts.</p>';
    });

  // ---------- Адрес #contacts и кнопка «назад» ----------
  var scrollTimer = 0;
  pager.addEventListener("scroll", function () {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      var onContacts = currentIndex() === 1;
      var want = onContacts ? "#contacts" : "";
      if (location.hash !== want) {
        if (onContacts) history.pushState(null, "", "#contacts");
        else history.pushState(null, "", location.pathname + location.search);
      }
    }, 150);
  }, { passive: true });

  window.addEventListener("popstate", function () {
    goTo(location.hash === "#contacts" ? 1 : 0, true);
  });

  // поворот экрана / смена ширины — остаёмся на той же панели
  var lastIndex = 0;
  pager.addEventListener("scroll", function () { lastIndex = currentIndex(); }, { passive: true });
  window.addEventListener("resize", function () { goTo(lastIndex, false); });

  // ---------- Старт ----------
  if (location.hash === "#contacts") {
    goTo(1, false);
    lastIndex = 1;
  } else {
    var seen = false;
    try { seen = localStorage.getItem("khech-pager-peek") === "1"; } catch (e) {}
    if (!seen) {
      setTimeout(function () {
        pager.classList.add("m-peek");
        setTimeout(function () { pager.classList.remove("m-peek"); }, 1200);
      }, 900);
      try { localStorage.setItem("khech-pager-peek", "1"); } catch (e) {}
    }
  }
})();
