// ============================================================
// Свайп между «Проекты» и «Contacts» на телефоне (экраны до 768px).
//
// Главная прокручивается как обычная страница — это важно для Safari:
// только при прокрутке самой страницы он сворачивает панели браузера
// в «островок» и показывает контент на весь экран. Поэтому никаких
// вложенных прокручиваемых блоков на всю высоту.
//
// Контакты — слой поверх страницы, справа за краем экрана. Палец влево —
// слой выезжает вслед за пальцем, главная уходит влево; палец вправо на
// контактах — обратно. Отпустил дальше четверти экрана или быстрым
// движением — переключилось, иначе вернулось.
// Контакты берутся из /contacts.html, чтобы не дублировать их.
// Адрес: /#contacts, пока открыты контакты.
// ============================================================
(function () {
  "use strict";

  if (!matchMedia("(max-width: 768px)").matches) return;

  var works = document.getElementById("common_body");
  if (!works) return;

  var EDGE = 24;            // от краёв экрана жест не перехватываем (системный «назад»)
  var LOCK = 8;             // через сколько px решаем: вертикально или горизонтально
  var COMMIT_SHARE = 0.25;  // доля ширины экрана для переключения
  var COMMIT_SPEED = 0.4;   // px/мс — быстрое смахивание переключает и раньше
  var DURATION = 300;

  // ---------- Стили ----------
  var css = document.createElement("style");
  css.textContent = [
    ".m-contacts { position:fixed; top:0; left:0; right:0; bottom:0; z-index:100; background:#fff;",
    "  overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch;",
    "  transform:translateX(100%); visibility:hidden; }",
    ".m-contacts.m-active { visibility:visible; }",
    ".m-anim { transition:transform " + DURATION + "ms cubic-bezier(0.2, 0.7, 0.2, 1); }",
    // ссылка Projects на панели контактов — у левого края
    ".m-contacts .page-header-nav { align-self:flex-start; }",
    ".m-copy-note { margin-left:10px; font-size:16px; font-weight:400; color:#757575; }",
  ].join("\n");
  document.head.appendChild(css);

  // ---------- Слой контактов ----------
  var sheet = document.createElement("div");
  sheet.className = "m-contacts";
  sheet.setAttribute("aria-label", "Contacts");
  document.body.appendChild(sheet);

  var open = false;

  function width() { return window.innerWidth; }

  // x — сдвиг главной: 0 (проекты) … -ширина (контакты)
  function place(x, animate) {
    var w = width();
    works.classList.toggle("m-anim", !!animate);
    sheet.classList.toggle("m-anim", !!animate);
    sheet.classList.add("m-active");
    works.style.transform = x ? "translateX(" + x + "px)" : "";
    sheet.style.transform = "translateX(" + (w + x) + "px)";
  }

  function settle(toOpen, animate) {
    open = toOpen;
    place(toOpen ? -width() : 0, animate);
    clearTimeout(settle.t);
    settle.t = setTimeout(function () {
      works.classList.remove("m-anim");
      sheet.classList.remove("m-anim");
      if (!open) {
        sheet.classList.remove("m-active");
        works.style.transform = "";
      }
    }, animate ? DURATION + 20 : 0);
  }

  function show(animate) {
    if (!open && location.hash !== "#contacts") history.pushState({ mContacts: true }, "", "#contacts");
    settle(true, animate);
  }

  function hide(animate) {
    if (open && location.hash === "#contacts") {
      if (history.state && history.state.mContacts) { history.back(); return; }  // popstate закроет
      history.replaceState(null, "", location.pathname + location.search);
    }
    settle(false, animate);
  }

  window.addEventListener("popstate", function () {
    settle(location.hash === "#contacts", true);
  });

  window.addEventListener("resize", function () {
    if (open) place(-width(), false);
  });

  // Ссылки Contacts на главной — открывают слой, а не новую страницу
  works.querySelectorAll('a[href="/contacts.html"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      show(true);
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
      sheet.appendChild(body);

      // «Main» на контактах — «‹ Projects», листает обратно
      body.querySelectorAll('a[href="/"], a[href="/studio/"]').forEach(function (a) {
        a.textContent = "Projects";
        a.classList.add("nav-arrow-prev");
        a.addEventListener("click", function (e) {
          e.preventDefault();
          hide(true);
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
      sheet.innerHTML = '<p style="padding:30px 15px">Could not load contacts.</p>';
    });

  // ---------- Жест ----------
  var startX = 0, startY = 0, startT = 0, dx = 0;
  var state = "idle";       // idle | pending | swiping | scrolling

  document.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) { state = "idle"; return; }
    if (window.visualViewport && window.visualViewport.scale > 1.01) { state = "idle"; return; }
    var t = e.touches[0];
    if (t.clientX < EDGE || t.clientX > width() - EDGE) { state = "idle"; return; }
    startX = t.clientX; startY = t.clientY; startT = Date.now(); dx = 0;
    state = "pending";
  }, { passive: true });

  document.addEventListener("touchmove", function (e) {
    if (state === "idle" || state === "scrolling") return;
    var t = e.touches[0];
    var mx = t.clientX - startX, my = t.clientY - startY;
    if (state === "pending") {
      if (Math.abs(mx) < LOCK && Math.abs(my) < LOCK) return;
      var horizontal = Math.abs(mx) > Math.abs(my);
      var rightWay = open ? mx > 0 : mx < 0;
      if (!horizontal || !rightWay) { state = "scrolling"; return; }
      state = "swiping";
      clearTimeout(settle.t);
    }
    e.preventDefault();
    var w = width();
    dx = open ? Math.min(Math.max(mx, 0), w) : Math.max(Math.min(mx, 0), -w);
    place((open ? -w : 0) + dx, false);
  }, { passive: false });

  function release() {
    if (state !== "swiping") { state = "idle"; return; }
    state = "idle";
    var speed = Math.abs(dx) / Math.max(Date.now() - startT, 1);
    var commit = Math.abs(dx) > width() * COMMIT_SHARE || (speed > COMMIT_SPEED && Math.abs(dx) > 30);
    if (commit) { open ? hide(true) : show(true); }
    else settle(open, true);
  }
  document.addEventListener("touchend", release);
  document.addEventListener("touchcancel", release);

  // ---------- Старт ----------
  if (location.hash === "#contacts") {
    settle(true, false);
  } else {
    // подсказка при первом заходе: экран чуть «подглядывает» на контакты
    var seen = false;
    try { seen = localStorage.getItem("khech-pager-peek") === "1"; } catch (e) {}
    if (!seen) {
      setTimeout(function () {
        if (open) return;
        place(-56, true);
        setTimeout(function () { if (!open) settle(false, true); }, 500);
      }, 900);
      try { localStorage.setItem("khech-pager-peek", "1"); } catch (e) {}
    }
  }
})();
