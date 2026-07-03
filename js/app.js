/* =========================================================
   CINELOG — 애플리케이션 로직
   순수 JavaScript / LocalStorage 기반 / 의존성 없음
   ========================================================= */
(() => {
  "use strict";

  /* ---------------- 상수 ---------------- */
  const STORAGE_KEY = "cinelog.movies.v1";
  const THEME_KEY = "cinelog.theme";
  const GENRES = [
    "드라마", "액션", "코미디", "로맨스", "스릴러", "공포",
    "SF", "판타지", "애니메이션", "다큐멘터리", "범죄", "기타",
  ];
  const MAX_POSTER_PX = 600; // 포스터 리사이즈 최대 가로 길이(px)

  /* ---------------- 상태 ---------------- */
  let movies = loadMovies();
  let filter = { keyword: "", genre: "전체", rating: 0, sort: "recent" };
  let pendingPoster = null; // 폼에서 선택 중인 포스터(dataURL 또는 null)
  let deleteTargetId = null;
  let view = "list"; // "list" | "calendar"
  const calCursor = { year: 0, month: 0 }; // 캘린더가 보고 있는 연/월(0-based month)

  /* ---------------- DOM 캐시 ---------------- */
  const $ = (sel) => document.querySelector(sel);
  const grid = $("#movieGrid");
  const emptyState = $("#emptyState");
  const resultMeta = $("#resultMeta");
  const searchInput = $("#searchInput");
  const ratingFilter = $("#ratingFilter");
  const sortSelect = $("#sortSelect");
  const genreFilterEl = $("#genreFilter");

  const formModal = $("#formModal");
  const detailModal = $("#detailModal");
  const confirmModal = $("#confirmModal");
  const movieForm = $("#movieForm");

  /* =========================================================
     초기화
     ========================================================= */
  function init() {
    applyTheme(localStorage.getItem(THEME_KEY) || "dark");
    const now = new Date();
    calCursor.year = now.getFullYear();
    calCursor.month = now.getMonth();
    buildGenreFilter();
    buildGenreOptions();
    buildStarInput();
    bindEvents();
    render();
  }

  /* ---------------- 데이터 저장/로드 ---------------- */
  function loadMovies() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const data = raw ? JSON.parse(raw) : [];
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn("저장된 데이터를 불러오지 못했습니다.", e);
      return [];
    }
  }

  function saveMovies() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(movies));
    } catch (e) {
      // 용량 초과(QuotaExceeded) 등
      console.error(e);
      showToast("저장 공간이 부족합니다. 포스터 이미지를 줄여보세요.");
    }
  }

  /* ---------------- 테마 ---------------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
  }
  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "light" ? "dark" : "light");
  }

  /* ---------------- 필터/정렬 UI 생성 ---------------- */
  function buildGenreFilter() {
    const all = ["전체", ...GENRES];
    genreFilterEl.innerHTML = "";
    all.forEach((g) => {
      const chip = document.createElement("button");
      chip.className = "chip";
      chip.type = "button";
      chip.textContent = g;
      chip.setAttribute("role", "tab");
      chip.setAttribute("aria-selected", g === filter.genre ? "true" : "false");
      chip.addEventListener("click", () => {
        filter.genre = g;
        genreFilterEl.querySelectorAll(".chip").forEach((c) =>
          c.setAttribute("aria-selected", c === chip ? "true" : "false")
        );
        render();
      });
      genreFilterEl.appendChild(chip);
    });
  }

  function buildGenreOptions() {
    const sel = $("#genreInput");
    sel.innerHTML = "";
    GENRES.forEach((g) => {
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = g;
      sel.appendChild(opt);
    });
  }

  /* ---------------- 별점 입력 위젯 ---------------- */
  function buildStarInput() {
    const wrap = $("#starInput");
    wrap.innerHTML = "";
    for (let i = 1; i <= 5; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.value = String(i);
      b.textContent = "★";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", `${i}점`);
      b.addEventListener("click", () => setStarValue(i));
      b.addEventListener("mouseenter", () => paintStars(i));
      wrap.appendChild(b);
    }
    wrap.addEventListener("mouseleave", () =>
      paintStars(Number(wrap.dataset.value || 0))
    );
    setStarValue(0);
  }
  function setStarValue(v) {
    const wrap = $("#starInput");
    wrap.dataset.value = String(v);
    wrap.querySelectorAll("button").forEach((b) =>
      b.setAttribute("aria-checked", b.dataset.value === String(v) ? "true" : "false")
    );
    paintStars(v);
  }
  function paintStars(v) {
    $("#starInput").querySelectorAll("button").forEach((b) => {
      b.classList.toggle("on", Number(b.dataset.value) <= v);
    });
  }

  /* =========================================================
     렌더링
     ========================================================= */
  function render() {
    const calView = $("#calendarView");

    // 기록이 아예 없는 경우: 빈 상태만 표시
    if (movies.length === 0) {
      emptyState.hidden = false;
      resultMeta.textContent = "";
      grid.hidden = true;
      calView.hidden = true;
      return;
    }
    emptyState.hidden = true;

    if (view === "calendar") {
      grid.hidden = true;
      calView.hidden = false;
      renderCalendar();
    } else {
      calView.hidden = true;
      grid.hidden = false;
      renderList();
    }
  }

  function renderList() {
    const list = getFilteredMovies();
    grid.innerHTML = "";

    if (list.length === 0) {
      resultMeta.textContent = "조건에 맞는 영화가 없어요.";
      return;
    }
    resultMeta.textContent = `${list.length}편의 영화`;
    const frag = document.createDocumentFragment();
    list.forEach((m, i) => frag.appendChild(createCard(m, i)));
    grid.appendChild(frag);
  }

  /* ---------------- 캘린더 렌더 ---------------- */
  function renderCalendar() {
    const { year, month } = calCursor;
    $("#calTitle").textContent = `${year}년 ${month + 1}월`;

    // 현재 필터(검색·장르·별점)를 적용한 영화 중 관람일 있는 것만 날짜별로 그룹화
    const byDate = {};
    getFilteredMovies().forEach((m) => {
      if (!m.watchedAt) return;
      (byDate[m.watchedAt] = byDate[m.watchedAt] || []).push(m);
    });

    const firstDay = new Date(year, month, 1).getDay(); // 0(일)~6(토)
    const daysInMonth = new Date(year, month + 1, 0).getDate(); // 다음 달 0일 = 이번 달 마지막 날
    const todayKey = todayStr();

    const grid = $("#calGrid");
    grid.innerHTML = "";
    const frag = document.createDocumentFragment();

    // 1일 앞의 빈 칸
    for (let i = 0; i < firstDay; i++) {
      const cell = document.createElement("div");
      cell.className = "cal-cell is-empty";
      frag.appendChild(cell);
    }

    // 날짜 칸
    let watchedCount = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dow = new Date(year, month, d).getDay();
      const cell = document.createElement("div");
      cell.className = "cal-cell";
      if (dateKey === todayKey) cell.classList.add("is-today");

      const items = byDate[dateKey] || [];

      // 포스터 콜라주가 셀을 꽉 채움 (최대 4장, 초과분은 +N)
      if (items.length) {
        watchedCount += items.length;
        cell.classList.add("has-films");
        const SHOWN = 4;
        const shownItems = items.slice(0, SHOWN);
        const fill = document.createElement("div");
        fill.className = "cal-fill";
        fill.dataset.count = String(shownItems.length);

        shownItems.forEach((m, idx) => {
          const tile = document.createElement("button");
          tile.type = "button";
          tile.className = "cal-tile";
          tile.title = `${m.title} (${starString(m.rating)})`;
          tile.setAttribute("aria-label", `${formatDate(dateKey)} 관람: ${m.title} 상세보기`);
          tile.innerHTML = m.poster
            ? `<img src="${m.poster}" alt="${escapeHtml(m.title)} 포스터" loading="lazy" />`
            : `<span class="cal-noimg">🎞️</span>`;
          // 마지막 타일이고 더 있으면 +N 오버레이
          if (idx === SHOWN - 1 && items.length > SHOWN) {
            const plus = document.createElement("span");
            plus.className = "cal-plus";
            plus.textContent = `+${items.length - SHOWN + 1}`;
            tile.appendChild(plus);
          }
          tile.addEventListener("click", (e) => {
            e.stopPropagation();
            openDetail(m.id);
          });
          fill.appendChild(tile);
        });
        cell.appendChild(fill);
      }

      // 날짜 숫자 (항상 위에 오버레이)
      const dateLabel = document.createElement("div");
      dateLabel.className = "cal-date";
      if (dow === 0) dateLabel.classList.add("sun");
      if (dow === 6) dateLabel.classList.add("sat");
      dateLabel.textContent = d;
      cell.appendChild(dateLabel);

      frag.appendChild(cell);
    }

    grid.appendChild(frag);
    resultMeta.textContent = watchedCount
      ? `이 달에 ${watchedCount}편 관람`
      : "이 달에 관람 기록이 없어요.";
  }

  /* ---------------- 보기 전환 / 월 이동 ---------------- */
  function setView(next) {
    if (view === next) return;
    view = next;
    $("#viewListBtn").setAttribute("aria-selected", String(next === "list"));
    $("#viewCalBtn").setAttribute("aria-selected", String(next === "calendar"));
    // 정렬 옵션은 목록 보기에서만 의미가 있으므로 숨김 처리
    document.querySelectorAll("[data-list-only]").forEach((el) => {
      el.style.display = next === "list" ? "" : "none";
    });
    render();
  }

  function shiftMonth(delta) {
    let m = calCursor.month + delta;
    let y = calCursor.year;
    if (m < 0) { m = 11; y--; }
    else if (m > 11) { m = 0; y++; }
    calCursor.month = m;
    calCursor.year = y;
    renderCalendar();
  }

  function getFilteredMovies() {
    const kw = filter.keyword.trim().toLowerCase();
    let list = movies.filter((m) => {
      if (kw && !m.title.toLowerCase().includes(kw)) return false;
      if (filter.genre !== "전체" && m.genre !== filter.genre) return false;
      if (filter.rating && (m.rating || 0) < filter.rating) return false;
      return true;
    });

    list.sort((a, b) => {
      switch (filter.sort) {
        case "rating":
          return (b.rating || 0) - (a.rating || 0) || b.createdAt - a.createdAt;
        case "title":
          return a.title.localeCompare(b.title, "ko");
        case "watched":
          return (b.watchedAt || "").localeCompare(a.watchedAt || "");
        case "recent":
        default:
          return b.createdAt - a.createdAt;
      }
    });
    return list;
  }

  function createCard(m, index) {
    const card = document.createElement("article");
    card.className = "card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `${m.title} 상세보기`);
    card.style.animationDelay = `${Math.min(index * 0.03, 0.3)}s`;

    const posterHTML = m.poster
      ? `<img src="${m.poster}" alt="${escapeHtml(m.title)} 포스터" loading="lazy" />`
      : `<div class="poster-empty"><span>🎞️</span><small>NO POSTER</small></div>`;
    const year = m.watchedAt ? m.watchedAt.slice(0, 4) : "";

    card.innerHTML = `
      <div class="card-poster">
        ${posterHTML}
        <div class="card-corner">
          <span class="card-tag">${m.genre ? escapeHtml(m.genre) : "FILM"}</span>
          <svg class="card-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v10M7 17L17 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div class="card-info">
          <h3 class="card-title">${escapeHtml(m.title)}</h3>
          <div class="card-meta">
            <span class="card-stars" aria-label="별점 ${m.rating}점">${starString(m.rating)}</span>
            ${year ? `<span class="card-year">${year}</span>` : ""}
          </div>
        </div>
      </div>`;

    card.addEventListener("click", () => openDetail(m.id));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openDetail(m.id);
      }
    });
    return card;
  }

  /* =========================================================
     상세보기 모달
     ========================================================= */
  function openDetail(id) {
    const m = movies.find((x) => x.id === id);
    if (!m) return;

    const posterHTML = m.poster
      ? `<img src="${m.poster}" alt="${escapeHtml(m.title)} 포스터" />`
      : `<div class="poster-empty"><span>🎞️</span><small>NO POSTER</small></div>`;

    $("#detailBody").innerHTML = `
      <div class="detail-poster">${posterHTML}</div>
      <div class="detail-content">
        ${m.genre ? `<span class="detail-genre-tag">${escapeHtml(m.genre)}</span>` : ""}
        <h2 class="detail-title" id="detailTitle">${escapeHtml(m.title)}</h2>
        <div class="detail-sub">
          <span class="stars" aria-label="별점 ${m.rating}점">${starString(m.rating)}</span>
          ${m.watchedAt ? `<span>👁 ${formatDate(m.watchedAt)} 관람</span>` : ""}
        </div>
        ${m.oneLiner ? `<p class="detail-oneliner">“${escapeHtml(m.oneLiner)}”</p>` : ""}
        ${
          m.review
            ? `<p class="detail-review-label">감상평</p><p class="detail-review">${escapeHtml(m.review)}</p>`
            : ""
        }
        <div class="detail-actions">
          <button type="button" class="btn-ghost" id="editFromDetail">수정</button>
          <button type="button" class="btn-danger" id="deleteFromDetail">삭제</button>
        </div>
      </div>`;

    $("#editFromDetail").addEventListener("click", () => {
      closeModal(detailModal);
      openForm(m.id);
    });
    $("#deleteFromDetail").addEventListener("click", () => {
      deleteTargetId = m.id;
      openModal(confirmModal);
    });

    openModal(detailModal);
  }

  /* =========================================================
     등록 / 수정 폼
     ========================================================= */
  function openForm(id = null) {
    movieForm.reset();
    clearError();
    pendingPoster = null;
    updatePosterPreview(null);

    if (id) {
      // 수정 모드
      const m = movies.find((x) => x.id === id);
      if (!m) return;
      $("#formTitle").textContent = "기록 수정";
      $("#movieId").value = m.id;
      $("#titleInput").value = m.title;
      $("#genreInput").value = m.genre || GENRES[0];
      $("#dateInput").value = m.watchedAt || "";
      $("#oneLinerInput").value = m.oneLiner || "";
      $("#reviewInput").value = m.review || "";
      setStarValue(m.rating || 0);
      pendingPoster = m.poster || null;
      updatePosterPreview(pendingPoster);
    } else {
      // 신규 등록 모드
      $("#formTitle").textContent = "영화 기록";
      $("#movieId").value = "";
      $("#dateInput").value = todayStr();
      $("#genreInput").value = GENRES[0];
      setStarValue(0);
    }
    openModal(formModal);
    setTimeout(() => $("#titleInput").focus(), 60);
  }

  function handleSubmit(e) {
    e.preventDefault();
    const title = $("#titleInput").value.trim();
    if (!title) {
      showError("제목을 입력해 주세요.");
      return;
    }

    const id = $("#movieId").value;
    const data = {
      title,
      genre: $("#genreInput").value,
      watchedAt: $("#dateInput").value || "",
      rating: Number($("#starInput").dataset.value || 0),
      oneLiner: $("#oneLinerInput").value.trim(),
      review: $("#reviewInput").value.trim(),
      poster: pendingPoster || null,
    };

    if (id) {
      // 기존 항목 업데이트
      const idx = movies.findIndex((x) => x.id === id);
      if (idx !== -1) {
        movies[idx] = { ...movies[idx], ...data, updatedAt: Date.now() };
      }
      showToast("기록을 수정했어요.");
    } else {
      // 신규 추가
      movies.push({
        id: genId(),
        ...data,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      showToast("영화를 기록했어요.");
    }

    saveMovies();
    closeModal(formModal);
    render();
  }

  /* ---------------- 포스터 이미지 처리 ---------------- */
  function handlePosterFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("이미지 파일만 업로드할 수 있어요.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => resizeImage(e.target.result, (dataURL) => {
      pendingPoster = dataURL;
      updatePosterPreview(dataURL);
    });
    reader.readAsDataURL(file);
  }

  // 캔버스로 이미지를 리사이즈/압축해 LocalStorage 용량 절약
  function resizeImage(src, cb) {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_POSTER_PX / img.width);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      cb(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => cb(src); // 실패 시 원본 사용
    img.src = src;
  }

  function updatePosterPreview(dataURL) {
    const preview = $("#posterPreview");
    const placeholder = $("#posterPlaceholder");
    const removeBtn = $("#removePosterBtn");
    if (dataURL) {
      preview.src = dataURL;
      preview.hidden = false;
      placeholder.hidden = true;
      removeBtn.hidden = false;
    } else {
      preview.removeAttribute("src");
      preview.hidden = true;
      placeholder.hidden = false;
      removeBtn.hidden = true;
    }
  }

  /* ---------------- 삭제 ---------------- */
  function confirmDelete() {
    if (!deleteTargetId) return;
    movies = movies.filter((m) => m.id !== deleteTargetId);
    saveMovies();
    deleteTargetId = null;
    closeModal(confirmModal);
    closeModal(detailModal);
    render();
    showToast("기록을 삭제했어요.");
  }

  /* =========================================================
     모달 헬퍼
     ========================================================= */
  function openModal(modal) {
    modal.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeModal(modal) {
    if (modal.hidden) return;
    modal.classList.add("closing");
    setTimeout(() => {
      modal.hidden = true;
      modal.classList.remove("closing");
      // 열려 있는 다른 모달이 없으면 스크롤 복원
      if (!document.querySelector(".modal-overlay:not([hidden])")) {
        document.body.style.overflow = "";
      }
    }, 170);
  }
  function closeAllModals() {
    [formModal, detailModal, confirmModal].forEach((m) => {
      if (!m.hidden) closeModal(m);
    });
  }

  /* =========================================================
     이벤트 바인딩
     ========================================================= */
  function bindEvents() {
    $("#themeToggle").addEventListener("click", toggleTheme);
    $("#openAddBtn").addEventListener("click", () => openForm());
    $("#emptyAddBtn").addEventListener("click", () => openForm());

    // 검색 (디바운스)
    searchInput.addEventListener("input", debounce((e) => {
      filter.keyword = e.target.value;
      render();
    }, 180));

    ratingFilter.addEventListener("change", (e) => {
      filter.rating = Number(e.target.value);
      render();
    });
    sortSelect.addEventListener("change", (e) => {
      filter.sort = e.target.value;
      render();
    });

    // 보기 전환 (목록 / 캘린더)
    $("#viewListBtn").addEventListener("click", () => setView("list"));
    $("#viewCalBtn").addEventListener("click", () => setView("calendar"));

    // 캘린더 월 이동
    $("#calPrev").addEventListener("click", () => shiftMonth(-1));
    $("#calNext").addEventListener("click", () => shiftMonth(1));
    $("#calToday").addEventListener("click", () => {
      const now = new Date();
      calCursor.year = now.getFullYear();
      calCursor.month = now.getMonth();
      renderCalendar();
    });

    // 폼 제출 & 포스터
    movieForm.addEventListener("submit", handleSubmit);
    $("#posterInput").addEventListener("change", (e) =>
      handlePosterFile(e.target.files[0])
    );
    $("#removePosterBtn").addEventListener("click", () => {
      pendingPoster = null;
      $("#posterInput").value = "";
      updatePosterPreview(null);
    });

    // 포스터 드래그&드롭
    const drop = $("#posterDrop");
    ["dragenter", "dragover"].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.add("dragover");
      })
    );
    ["dragleave", "drop"].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.remove("dragover");
      })
    );
    drop.addEventListener("drop", (e) => {
      if (e.dataTransfer.files.length) handlePosterFile(e.dataTransfer.files[0]);
    });
    // 키보드로 포스터 영역에서 Enter 시 파일 선택
    drop.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        $("#posterInput").click();
      }
    });

    $("#confirmDeleteBtn").addEventListener("click", confirmDelete);

    // 닫기 버튼 (data-close-modal 속성)
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () =>
        closeModal(btn.closest(".modal-overlay"))
      );
    });

    // 오버레이 바깥 클릭 시 닫기
    [formModal, detailModal, confirmModal].forEach((overlay) => {
      overlay.addEventListener("mousedown", (e) => {
        if (e.target === overlay) closeModal(overlay);
      });
    });

    // ESC로 모달 닫기
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllModals();
    });
  }

  /* ---------------- 폼 유효성 메시지 ---------------- */
  function showError(msg) {
    const err = $("#titleError");
    err.textContent = msg;
    err.hidden = false;
    $("#titleInput").classList.add("invalid");
    $("#titleInput").focus();
  }
  function clearError() {
    $("#titleError").hidden = true;
    $("#titleInput").classList.remove("invalid");
  }

  /* =========================================================
     유틸리티
     ========================================================= */
  function genId() {
    return "m_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function starString(n) {
    n = Math.round(n || 0);
    return "★".repeat(n) + "☆".repeat(5 - n);
  }
  function todayStr() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${m}-${day}`;
  }
  function formatDate(str) {
    if (!str) return "";
    const [y, m, d] = str.split("-");
    return `${y}년 ${Number(m)}월 ${Number(d)}일`;
  }
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function debounce(fn, wait) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), wait);
    };
  }

  let toastTimer;
  function showToast(msg) {
    const toast = $("#toast");
    toast.textContent = msg;
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => (toast.hidden = true), 280);
    }, 2200);
  }

  /* ---------------- 시작 ---------------- */
  document.addEventListener("DOMContentLoaded", init);
})();
