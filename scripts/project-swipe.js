// ============================================================
// ЧЕРНОВИК (spike): свайп к следующему проекту на телефоне.
// Палец влево — следующий проект «наезжает» справа и едет за пальцем,
// как в приложении. Отпустил дальше трети экрана (или быстрым движением)
// — переход; иначе всё возвращается. Предыдущий проект — системным
// жестом «назад» (свайп от левого края).
// Порядок проектов — как плитки на главной (читается с главной).
// Только экраны до 768px.
// ============================================================
(function () {
  "use strict";

  if (!matchMedia("(max-width: 768px)").matches) return;
  if (!("ontouchstart" in window || navigator.maxTouchPoints > 0)) return;

  var page = document.getElementById("common_body");
  if (!page) return;

  var EDGE = 24;            // px у краёв экрана не трогаем — там системные жесты
  var LOCK = 8;             // px, после которых решаем: горизонталь или вертикаль
  var COMMIT_SHARE = 0.3;   // доля ширины экрана для перехода
  var COMMIT_SPEED = 0.5;   // px/мс — быстрый взмах тоже переход
  var PARALLAX = 0.3;       // текущая страница уезжает медленнее (как в iOS)
  var DURATION = 280;       // мс, доезд после отпускания

  var css = document.createElement("style");
  css.textContent = [
    ".ps-next { position:fixed; inset:0; z-index:9000; background:#fff; overflow:hidden;",
    "  transform:translateX(100%); box-shadow:-10px 0 30px rgba(0,0,0,.12); pointer-events:none;",
    "  will-change:transform; }",
    ".ps-anim { transition:transform " + DURATION + "ms cubic-bezier(.2,.7,.2,1); }",
  ].join("\n");
  document.head.appendChild(css);

  var nextUrl = null, overlay = null;

  // ---------- Следующий проект: порядок с главной, подготовка превью ----------
  fetch("/")
    .then(function (r) { return r.text(); })
    .then(function (html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      var list = Array.prototype.map.call(
        doc.querySelectorAll('.gallery .titles a[href^="/projects/"]'),
        function (a) { return a.getAttribute("href"); }
      );
      var i = list.indexOf(location.pathname);
      if (i < 0 || list.length < 2) return null;   // страница не с главной — без свайпа
      nextUrl = list[(i + 1) % list.length];
      return fetch(nextUrl).then(function (r) { return r.text(); });
    })
    .then(function (html) {
      if (!html) return;
      var doc = new DOMParser().parseFromString(html, "text/html");
      var body = doc.getElementById("common_body");
      if (!body) return;
      body.querySelectorAll("script, iframe, footer").forEach(function (el) { el.remove(); });
      // в превью нужен только первый экран: шапка и первые блоки
      var projectPage = body.querySelector(".project-page");
      if (projectPage) {
        Array.prototype.slice.call(projectPage.children, 2).forEach(function (el) { el.remove(); });
      }
      overlay = document.createElement("div");
      overlay.className = "ps-next";
      overlay.setAttribute("aria-hidden", "true");
      overlay.appendChild(body);
      document.body.appendChild(overlay);   // картинки первого экрана заодно попадут в кэш
    })
    .catch(function () { /* без свайпа */ });

  // ---------- Жест ----------
  var startX = 0, startY = 0, dx = 0, lastX = 0, lastT = 0, speed = 0;
  var state = "idle";   // idle | undecided | swiping | ignore | done

  function vw() { return window.innerWidth; }

  function setPos(offset, animate) {
    [page, overlay].forEach(function (el) { el.classList.toggle("ps-anim", !!animate); });
    page.style.transform = "translateX(" + offset * PARALLAX + "px)";
    overlay.style.transform = "translateX(" + (vw() + offset) + "px)";
  }

  document.addEventListener("touchstart", function (e) {
    if (!overlay || state === "done" || e.touches.length !== 1) { state = "ignore"; return; }
    if (window.visualViewport && window.visualViewport.scale > 1.01) { state = "ignore"; return; }
    var t = e.touches[0];
    if (t.clientX < EDGE || t.clientX > vw() - EDGE) { state = "ignore"; return; }
    startX = lastX = t.clientX;
    startY = t.clientY;
    lastT = e.timeStamp;
    dx = 0; speed = 0;
    state = "undecided";
  }, { passive: true });

  document.addEventListener("touchmove", function (e) {
    if (state !== "undecided" && state !== "swiping") return;
    var t = e.touches[0];
    var mx = t.clientX - startX, my = t.clientY - startY;

    if (state === "undecided") {
      if (Math.abs(mx) < LOCK && Math.abs(my) < LOCK) return;
      // только горизонтально и только влево
      if (Math.abs(mx) > Math.abs(my) && mx < 0) state = "swiping";
      else { state = "ignore"; return; }
    }

    e.preventDefault();   // не даём странице прокручиваться вертикально во время свайпа
    var dt = e.timeStamp - lastT;
    if (dt > 0) speed = (t.clientX - lastX) / dt;
    lastX = t.clientX; lastT = e.timeStamp;
    dx = Math.min(0, mx);
    setPos(dx, false);
  }, { passive: false });

  function release() {
    if (state !== "swiping") { if (state !== "done") state = "idle"; return; }
    var commit = dx < -vw() * COMMIT_SHARE || (speed < -COMMIT_SPEED && dx < -30);
    if (commit) {
      state = "done";
      setPos(-vw(), true);
      setTimeout(function () { location.href = nextUrl; }, DURATION);
    } else {
      state = "idle";
      setPos(0, true);
      setTimeout(function () {
        if (state === "idle") page.style.transform = "";   // без transform fixed-элементы ведут себя как обычно
      }, DURATION + 20);
    }
  }
  document.addEventListener("touchend", release);
  document.addEventListener("touchcancel", release);

  // Вернулись «назад» из кэша браузера — страница должна стоять на месте
  window.addEventListener("pageshow", function (e) {
    if (!e.persisted || !overlay) return;
    state = "idle";
    setPos(0, false);
  });
})();
