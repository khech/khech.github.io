// ============================================================
// Контакты на широких экранах (от 769px): по нажатию «Contacts ›»
// главная уезжает влево на полэкрана, справа выезжает панель контактов.
// Закрыть: «‹ Projects» в панели, клик по левой половине, Esc, «назад».
// Адрес: /#contacts, пока панель открыта.
// Содержимое берётся из /contacts.html, чтобы не дублировать контакты.
// На телефоне контакты листаются свайпом — это scripts/mobile-pager.js.
// Стили — в styles/main_page.css.
// ============================================================
(function () {
  "use strict";

  var wide = matchMedia("(min-width: 769px)");
  var page = document.querySelector("#common_body.home-wide");
  if (!page) return;

  var root = document.documentElement;
  var sheet = null, catcher = null;

  function build() {
    sheet = document.createElement("aside");
    sheet.className = "contacts-sheet";
    sheet.setAttribute("aria-label", "Contacts");
    catcher = document.createElement("div");
    catcher.className = "contacts-catcher";
    catcher.addEventListener("click", function () { close(); });
    document.body.appendChild(catcher);
    document.body.appendChild(sheet);

    fetch("/contacts.html", { cache: "no-cache" })
      .then(function (r) { return r.text(); })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var body = doc.getElementById("common_body");
        if (!body) return;
        body.querySelectorAll("script").forEach(function (s) { s.remove(); });
        body.removeAttribute("id");
        body.className = "contacts-sheet-body";

        body.querySelectorAll('a[href="/"]').forEach(function (a) {
          a.addEventListener("click", function (e) {
            e.preventDefault();
            close();
          });
        });

        // копирование почты (на contacts.html это делает common.js)
        body.querySelectorAll(".copyable").forEach(function (el) {
          el.style.cursor = "pointer";
          el.addEventListener("click", function () {
            var text = el.dataset.copy;
            if (!text || !navigator.clipboard) return;
            navigator.clipboard.writeText(text).then(function () {
              var note = el.querySelector(".copy-note") || document.createElement("span");
              note.className = "copy-note";
              note.style.cssText = "margin-left:10px;font-size:16px;font-weight:400;color:#757575";
              note.textContent = "copied";
              el.appendChild(note);
              setTimeout(function () { note.remove(); }, 1500);
            });
          });
        });

        sheet.appendChild(body);
        align();
      })
      .catch(function () {
        sheet.innerHTML = '<p style="padding:120px 60px">Could not load contacts.</p>';
      });
  }

  // «‹ Projects» в панели — на той же высоте, что «Contacts ›» в шапке главной
  // (позиция ссылки при прокрутке в самый верх; на любой высоте экрана)
  function align() {
    if (!sheet) return;
    var body = sheet.querySelector(".contacts-sheet-body");
    var back = body && body.querySelector('a[href="/"]');
    var link = page.querySelector('.page-header-nav a[href="/contacts.html"]');
    if (!back || !link) return;
    var target = link.getBoundingClientRect().top + window.scrollY;
    body.style.paddingTop = "0px";
    var offset = back.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.style.paddingTop = Math.max(0, target - offset) + "px";
  }

  window.addEventListener("resize", function () {
    if (isOpen()) align();
  });

  function isOpen() { return root.classList.contains("contacts-open"); }

  function open(instant) {
    if (!wide.matches || isOpen()) return;
    if (!sheet) build();
    if (instant) {
      root.classList.add("contacts-instant");
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { root.classList.remove("contacts-instant"); });
      });
    }
    root.classList.add("contacts-open");
    align();
    // шаг истории помечаем, чтобы при закрытии вернуться на него назад
    if (location.hash !== "#contacts") history.pushState({ contactsPushed: true }, "", "#contacts");
  }

  function close() {
    if (!isOpen()) return;
    root.classList.remove("contacts-open");
    // убираем #contacts из адреса: если пришли кнопкой — шаг назад, иначе просто заменяем
    if (location.hash === "#contacts") {
      if (history.state && history.state.contactsPushed) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
  }

  page.querySelectorAll('a[href="/contacts.html"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (!wide.matches) return;            // на телефоне свою работу делает mobile-pager.js
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;  // открыть в новой вкладке — как обычно
      e.preventDefault();
      open(false);
    });
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") close();
  });

  window.addEventListener("popstate", function () {
    if (location.hash === "#contacts") open(false);
    else root.classList.remove("contacts-open");
  });

  // окно сузилось до мобильного — панель закрываем
  wide.addEventListener("change", function () {
    if (!wide.matches) root.classList.remove("contacts-open");
  });

  if (wide.matches && location.hash === "#contacts") open(true);
})();
