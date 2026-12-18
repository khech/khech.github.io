// ============================
// Script - Gallery Filters
// ============================
// Выбран всегда ровно один фильтр (жирный). По умолчанию — All.
(function () {
  const filterButtons = document.querySelectorAll(".works-filters .filter-btn");
  const projects = document.querySelectorAll(".gallery .titles");

  function select(button) {
    const filter = button.dataset.filter.toLowerCase();

    filterButtons.forEach((btn) => {
      const on = btn === button;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });

    projects.forEach((project) => {
      const tags = (project.dataset.tags || "")
        .split(",")
        .map((t) => t.trim().toLowerCase());
      const show = filter === "all" || tags.includes(filter);
      project.style.display = show ? "" : "none";
    });
  }

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      select(button);
      schedule(); // высота блока плиток изменилась
    });
  });

  // Закреплённое меню фильтров (широкие экраны) стоит по середине той части
  // блока плиток, что сейчас видна на экране:
  //   1) виден верх плиток  — середина между верхом плиток и низом окна;
  //   2) не виден ни верх, ни низ — середина окна;
  //   3) виден низ плиток   — середина между верхом окна и низом плиток.
  const works = document.querySelector(".works");
  const list = document.querySelector(".works-filters-list");
  let frame = 0;

  function placeFilters() {
    frame = 0;
    if (!works || !list) return;
    const vh = window.innerHeight;
    const r = works.getBoundingClientRect();
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, vh);
    let center = (top + bottom) / 2;

    // меню не уходит за край окна, когда видна лишь узкая полоска плиток
    const half = list.offsetHeight / 2;
    const gap = 30;
    center = Math.min(Math.max(center, half + gap), vh - half - gap);

    document.documentElement.style.setProperty("--filters-center", center + "px");
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(placeFilters);
  }

  placeFilters();
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  window.addEventListener("load", schedule); // после загрузки шрифтов и картинок
})();

// ===========================
// Script - Touch Tiles
// ============================

(function () {
  if (!("ontouchstart" in window || navigator.maxTouchPoints > 0)) return;

  var tiles = document.querySelectorAll(".titles, .titles_sq, .titles_sq_2");

  tiles.forEach(function (tile) {
    var startX = 0;
    var startY = 0;
    var moved = false;

    tile.addEventListener(
      "touchstart",
      function (e) {
        var t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;
        moved = false;

        // Включаем hover МГНОВЕННО
        tile.classList.add("touch-hover");
      },
      { passive: true }
    );

    tile.addEventListener(
      "touchmove",
      function (e) {
        var t = e.touches[0];
        var dx = t.clientX - startX;
        var dy = t.clientY - startY;

        // Движение — только запрет клика
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          // Порог = 1px = почти ноль
          moved = true;
        }
      },
      { passive: true }
    );

    tile.addEventListener("touchend", function (e) {
      var link = tile.querySelector("a");

      if (!moved && link && link.href) {
        // Настоящий тап — переход
        window.location.href = link.href;
      } else {
        // Был скролл — блокируем переход
        e.preventDefault();
        e.stopPropagation();
      }

      // Убираем hover сразу после отпускания пальца
      tile.classList.remove("touch-hover");
    });
  });
})();

// ============================
// Script - Gallery Appearing
// ============================

document.addEventListener("DOMContentLoaded", function () {
  const imgs = Array.from(document.querySelectorAll(".gallery img.tiles"));
  if (!imgs.length) return;

  // На всякий случай: убеждаемся, что пути лежат в data-src, а src очищен
  imgs.forEach((img) => {
    if (!img.dataset.src && img.src) {
      img.dataset.src = img.src;
    }
    img.removeAttribute("src");
  });

  // Разбиваем на пары: [0,1], [2,3], [4,5]...
  const pairs = [];
  for (let i = 0; i < imgs.length; i += 2) {
    pairs.push(imgs.slice(i, i + 2));
  }

  const pairLoaded = new Array(pairs.length).fill(false);
  let nextToShow = 0;

  function tryShowPairs() {
    // Показываем только подряд идущие пары сверху вниз
    while (nextToShow < pairs.length && pairLoaded[nextToShow]) {
      const pair = pairs[nextToShow];
      const delay = nextToShow * 80; // лёгкая ступенька, можно поставить 0

      setTimeout(() => {
        pair.forEach((img) => img.classList.add("tiles-visible"));
      }, delay);

      nextToShow++;
    }
  }

  // Функция: стартуем загрузку конкретной пары (назначаем src)
  function startPairLoading(pairIndex) {
    const pair = pairs[pairIndex];
    if (!pair) return;
    pair.forEach((img) => {
      if (!img.src && img.dataset.src) {
        img.src = img.dataset.src;
      }
    });
  }

  // Навешиваем обработчики на все пары сразу
  pairs.forEach((pair, pairIndex) => {
    let loadedCount = 0;

    pair.forEach((img) => {
      const onDone = () => {
        img.removeEventListener("load", onDone);
        img.removeEventListener("error", onDone);

        loadedCount++;
        if (loadedCount === pair.length) {
          // Вся пара загружена
          pairLoaded[pairIndex] = true;
          tryShowPairs();

          // Как только вторая пара (индекс 1) догрузилась —
          // запускаем загрузку всех остальных пар
          if (pairIndex === 1) {
            for (let i = 2; i < pairs.length; i++) {
              startPairLoading(i);
            }
          }
        }
      };

      img.addEventListener("load", onDone);
      img.addEventListener("error", onDone);
    });
  });

  // 1) Сразу запускаем загрузку первой пары
  startPairLoading(0);
  // 2) И сразу же — второй пары
  startPairLoading(1);
  // Остальные начнут грузиться, только когда вторая пара полностью загрузится
});
