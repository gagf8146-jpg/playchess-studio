(() => {
  "use strict";

  const OWNER_PIN = "2580";
  const DEFAULT_AVATAR =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="32" fill="#1e293b"/>
      <circle cx="32" cy="24" r="11" fill="#38bdf8"/>
      <path d="M14 54c2-11 10-17 18-17s16 6 18 17" fill="#38bdf8"/>
    </svg>`);

  const GLYPHS = {
    wp: "♙", wn: "♘", wb: "♗", wr: "♖", wq: "♕", wk: "♔",
    bp: "♟", bn: "♞", bb: "♝", br: "♜", bq: "♛", bk: "♚"
  };

  const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

  const BOTS = [
    { id: "b100", name: "Новичок 100", elo: 100, depth: 1, blunderRate: 0.45 },
    { id: "b400", name: "Ученик 400", elo: 400, depth: 1, blunderRate: 0.28 },
    { id: "b700", name: "Клубный 700", elo: 700, depth: 2, blunderRate: 0.16 },
    { id: "b1100", name: "Любитель 1100", elo: 1100, depth: 2, blunderRate: 0.08 },
    { id: "b1500", name: "Разрядник 1500", elo: 1500, depth: 3, blunderRate: 0.04 },
    { id: "b2000", name: "Мастер 2000", elo: 2000, depth: 3, blunderRate: 0.015 },
    { id: "b2600", name: "Гроссмейстер 2600", elo: 2600, depth: 4, blunderRate: 0.005 },
    { id: "b3200", name: "Движок 3200", elo: 3200, depth: 4, blunderRate: 0 }
  ];

  const PUZZLES = [
    { fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", hint: "e1e8", prompt: "Белые начинают: поставьте мат в 1 ход." },
    { fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", hint: "f3g5", prompt: "Атакуйте слабую клетку f7." },
    { fen: "3r2k1/5ppp/8/8/8/3Q4/5PPP/6K1 w - - 0 1", hint: "d3d8", prompt: "Выиграйте ладью соперника." }
  ];

  function getTitleByElo(elo) {
    if (elo < 600) return "NOV";
    if (elo < 1000) return "CLB";
    if (elo < 1400) return "TAC";
    if (elo < 1800) return "CM";
    if (elo < 2200) return "FM";
    if (elo < 2500) return "IM";
    return "GM";
  }

  function getTitleLabel(elo) {
    if (elo < 600) return "Новичок";
    if (elo < 1000) return "Клубный игрок";
    if (elo < 1400) return "Тактик";
    if (elo < 1800) return "Кандидат в мастера";
    if (elo < 2200) return "Мастер";
    if (elo < 2500) return "Международный мастер";
    return "Гроссмейстер";
  }

  function computeEloDelta(playerElo, oppElo, score, kFactor) {
    const expected = 1 / (1 + Math.pow(10, (oppElo - playerElo) / 400));
    return Math.round(kFactor * (score - expected));
  }

  // Безопасный адаптер правил: использует Chess из chess.js, если загружен
  function createBoardController() {
    if (typeof window.Chess === "function") {
      const api = new window.Chess();
      return {
        reset: (fen) => (fen ? api.load(fen) : api.reset()),
        fen: () => api.fen(),
        turn: () => api.turn(),
        board: () => api.board(),
        moves: (opts) => api.moves(opts || { verbose: true }),
        move: (m) => api.move(m),
        undo: () => api.undo(),
        inCheck: () => api.in_check(),
        inCheckmate: () => api.in_checkmate(),
        inDraw: () => api.in_draw() || api.in_stalemate() || api.in_threefold_repetition(),
        gameOver: () => api.game_over(),
        history: () => api.history({ verbose: true })
      };
    }
    throw new Error("Библиотека правил chess.js не загружена.");
  }

  function evaluateBoard(ctrl) {
    const grid = ctrl.board();
    let score = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = grid[r][c];
        if (!sq) continue;
        const val = PIECE_VALUES[sq.type] || 0;
        score += sq.color === "w" ? val : -val;
      }
    }
    return score;
  }

  function minimax(ctrl, depth, alpha, beta, maximizing) {
    if (depth === 0 || ctrl.gameOver()) {
      if (ctrl.inCheckmate()) return maximizing ? -99999 : 99999;
      if (ctrl.inDraw()) return 0;
      return evaluateBoard(ctrl);
    }
    const legal = ctrl.moves({ verbose: true });
    if (maximizing) {
      let best = -Infinity;
      for (const m of legal) {
        ctrl.move(m);
        const val = minimax(ctrl, depth - 1, alpha, beta, false);
        ctrl.undo();
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const m of legal) {
        ctrl.move(m);
        const val = minimax(ctrl, depth - 1, alpha, beta, true);
        ctrl.undo();
        if (val < best) best = val;
        if (best < beta) beta = best;
        if (beta <= alpha) break;
      }
      return best;
    }
  }

  function pickEngineMove(ctrl, depth, blunderRate) {
    const legal = ctrl.moves({ verbose: true });
    if (!legal.length) return null;
    const isWhite = ctrl.turn() === "w";
    const scored = legal.map((m) => {
      ctrl.move(m);
      const evalScore = minimax(ctrl, Math.max(1, depth - 1), -Infinity, Infinity, !isWhite);
      ctrl.undo();
      return { move: m, evalScore };
    });
    scored.sort((a, b) => (isWhite ? b.evalScore - a.evalScore : a.evalScore - b.evalScore));

    if (Math.random() < blunderRate && scored.length > 1) {
      const idx = Math.min(scored.length - 1, 1 + Math.floor(Math.random() * Math.min(3, scored.length - 1)));
      return scored[idx].move;
    }
    return scored[0].move;
  }

  class PlayChessApp {
    #ctrl;
    #user;
    #mode;
    #selectedBot;
    #selectedSquare;
    #flipped;
    #lastMove;
    #hintMove;
    #placementDone;
    #placementStats;
    #ownerUnlocked;
    #unlimitedHints;
    #settings;
    #roomId;
    #dbRef;
    #clocks;
    #timerId;
    #puzzleIdx;

    constructor() {
      this.#ctrl = createBoardController();
      this.#user = null;
      this.#mode = "placement";
      this.#selectedBot = BOTS[2]; // 700 ELO по умолчанию
      this.#selectedSquare = null;
      this.#flipped = false;
      this.#lastMove = null;
      this.#hintMove = null;
      this.#placementDone = false;
      this.#placementStats = { movesPlayed: 0, cpLossSum: 0, blunders: 0, oppElo: 700 };
      this.#ownerUnlocked = false; // Всегда закрыта при открытии/перезагрузке
      this.#unlimitedHints = false;
      this.#settings = {
        theme: "green",
        showArrows: true,
        showEval: true,
        sound: true,
        autoQueen: true
      };
      this.#roomId = null;
      this.#dbRef = null;
      this.#clocks = { w: 300, b: 300 };
      this.#timerId = null;
      this.#puzzleIdx = 0;
    }

    init() {
      this.#initFirebaseOrLocalGate();
      this.#bindEvents();
      this.#applyTheme();
      this.#renderBotList();
      this.#renderBoard();
    }

    #hasFirebaseConfig() {
      const cfg = window.PLAYCHESS_FIREBASE_CONFIG || {};
      return Boolean(cfg.apiKey && cfg.authDomain && cfg.databaseURL && cfg.projectId);
    }

    #initFirebaseOrLocalGate() {
      const warn = document.getElementById("configWarning");
      const demoBox = document.getElementById("localDemoAccountBox");

      if (this.#hasFirebaseConfig() && window.firebase) {
        if (!firebase.apps.length) {
          firebase.initializeApp(window.PLAYCHESS_FIREBASE_CONFIG);
        }
        this.#dbRef = firebase.database();
        firebase.auth().onAuthStateChanged((fbUser) => {
          if (fbUser) {
            this.#onSignedIn({
              uid: fbUser.uid,
              name: fbUser.displayName || "Игрок Google",
              email: fbUser.email || "",
              avatar: fbUser.photoURL || DEFAULT_AVATAR
            });
          } else {
            this.#onSignedOut();
          }
        });
      } else {
        warn.classList.remove("hidden");
        demoBox.classList.remove("hidden");
        const saved = sessionStorage.getItem("pcs_local_user");
        if (saved) {
          this.#onSignedIn(JSON.parse(saved));
        }
      }
    }

    async #signInWithGoogle() {
      if (this.#hasFirebaseConfig() && window.firebase) {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        await firebase.auth().signInWithPopup(provider);
      } else {
        const name = document.getElementById("demoNameInput").value.trim() || "Игрок";
        const email = document.getElementById("demoEmailInput").value.trim() || "player@gmail.com";
        const user = { uid: "local_" + btoa(unescape(encodeURIComponent(email))).slice(0, 12), name, email, avatar: DEFAULT_AVATAR };
        sessionStorage.setItem("pcs_local_user", JSON.stringify(user));
        this.#onSignedIn(user);
      }
    }

    async #signOut() {
      stopClocks: clearInterval(this.#timerId);
      this.#ownerUnlocked = false;
      this.#unlimitedHints = false;
      if (this.#hasFirebaseConfig() && window.firebase && firebase.auth().currentUser) {
        await firebase.auth().signOut();
      }
      sessionStorage.removeItem("pcs_local_user");
      this.#onSignedOut();
    }

    #onSignedIn(user) {
      this.#user = user;
      const profileKey = `pcs_profile_${user.uid}`;
      const savedProfile = JSON.parse(localStorage.getItem(profileKey) || "null");

      this.#placementDone = Boolean(savedProfile && savedProfile.placementDone);
      this.#user.elo = savedProfile && typeof savedProfile.elo === "number" ? savedProfile.elo : 100;

      document.getElementById("authGate").classList.add("hidden");
      document.getElementById("appShell").classList.remove("hidden");
      document.getElementById("userAvatar").src = this.#user.avatar || DEFAULT_AVATAR;
      document.getElementById("userName").textContent = this.#user.name;

      this.#refreshUserBadge();
      this.#syncPlacementLockUI();

      if (!this.#placementDone) {
        this.#switchMode("placement");
        this.#startPlacementMatch();
      } else {
        this.#switchMode("bots");
        this.#startNewGame({ oppElo: this.#selectedBot.elo, oppName: this.#selectedBot.name });
      }
    }

    #onSignedOut() {
      this.#user = null;
      document.getElementById("appShell").classList.add("hidden");
      document.getElementById("authGate").classList.remove("hidden");
    }

    #saveProfile() {
      if (!this.#user) return;
      localStorage.setItem(
        `pcs_profile_${this.#user.uid}`,
        JSON.stringify({ elo: this.#user.elo, placementDone: this.#placementDone })
      );
      this.#refreshUserBadge();
      this.#syncPlacementLockUI();
    }

    #refreshUserBadge() {
      if (!this.#user) return;
      const elo = this.#user.elo;
      const titleLabel = getTitleLabel(elo);
      const titleCode = getTitleByElo(elo);
      document.getElementById("userRatingBadge").textContent = `${elo} ELO • ${titleLabel}`;
      document.getElementById("myTitle").textContent = titleCode;
      document.getElementById("myName").textContent = this.#user.name;
      document.getElementById("myRating").textContent = String(elo);
    }

    #syncPlacementLockUI() {
      const banner = document.getElementById("placementBanner");
      const tabs = ["tabBots", "tabOnline", "tabPuzzles"];
      if (!this.#placementDone) {
        banner.classList.remove("hidden");
        tabs.forEach((id) => {
          const el = document.getElementById(id);
          el.disabled = true;
          el.title = "Сначала пройдите пробную катку";
        });
      } else {
        banner.classList.add("hidden");
        tabs.forEach((id) => {
          const el = document.getElementById(id);
          el.disabled = false;
          el.title = "";
        });
      }
    }

    #switchMode(mode) {
      if (!this.#placementDone && mode !== "placement") {
        this.#setStatus("Пробную катку пропустить нельзя — завершите её, чтобы открыть остальные режимы.");
        return;
      }
      this.#mode = mode;
      document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mode === mode);
      });
      document.querySelectorAll(".mode-panel").forEach((p) => p.classList.add("hidden"));
      const map = {
        placement: "panelPlacement",
        bots: "panelBots",
        online: "panelOnline",
        puzzles: "panelPuzzles"
      };
      const target = document.getElementById(map[mode]);
      if (target) target.classList.remove("hidden");

      if (mode === "puzzles") {
        this.#loadPuzzle(this.#puzzleIdx);
      }
    }

    #renderBotList() {
      const wrap = document.getElementById("botList");
      wrap.innerHTML = "";
      BOTS.forEach((bot) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bot-btn" + (this.#selectedBot.id === bot.id ? " active" : "");
        btn.innerHTML = `<strong>${bot.name}</strong><span>Рейтинг ${bot.elo} ELO</span>`;
        btn.addEventListener("click", () => {
          this.#selectedBot = bot;
          this.#renderBotList();
          this.#startNewGame({ oppElo: bot.elo, oppName: bot.name });
        });
        wrap.appendChild(btn);
      });
    }

    #startPlacementMatch() {
      this.#placementStats = { movesPlayed: 0, cpLossSum: 0, blunders: 0, oppElo: 700 };
      this.#startNewGame({ oppElo: 700, oppName: "Калибровочный бот (700)" });
      this.#setStatus("Пробная катка началась! Играйте в полную силу — рейтинг определится по итогам партии.");
    }

    #startNewGame({ oppElo = 700, oppName = "Бот", seconds = 300 } = {}) {
      this.#ctrl.reset();
      this.#selectedSquare = null;
      this.#lastMove = null;
      this.#hintMove = null;
      this.#clocks = { w: seconds, b: seconds };
      document.getElementById("oppName").textContent = oppName;
      document.getElementById("oppRating").textContent = String(oppElo);
      document.getElementById("oppTitle").textContent = getTitleByElo(oppElo);
      this.#startClockLoop();
      this.#renderBoard();
      this.#renderMoves();
      this.#updateEvalBar();
    }

    #startClockLoop() {
      clearInterval(this.#timerId);
      this.#timerId = setInterval(() => {
        if (this.#ctrl.gameOver()) return;
        const turn = this.#ctrl.turn();
        this.#clocks[turn] = Math.max(0, this.#clocks[turn] - 1);
        this.#renderClocks();
        if (this.#clocks[turn] === 0) {
          this.#finishGame(turn === "w" ? "loss" : "win", "Время вышло");
        }
      }, 1000);
      this.#renderClocks();
    }

    #renderClocks() {
      const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
      document.getElementById("topClock").textContent = fmt(this.#clocks.b);
      document.getElementById("bottomClock").textContent = fmt(this.#clocks.w);
      document.getElementById("topClock").classList.toggle("active-clock", this.#ctrl.turn() === "b");
      document.getElementById("bottomClock").classList.toggle("active-clock", this.#ctrl.turn() === "w");
    }

    #renderBoard() {
      const boardEl = document.getElementById("chessboard");
      boardEl.innerHTML = "";
      const grid = this.#ctrl.board();
      const legalTargets = new Set();
      if (this.#selectedSquare) {
        this.#ctrl.moves({ square: this.#selectedSquare, verbose: true }).forEach((m) => legalTargets.add(m.to));
      }

      for (let rIdx = 0; rIdx < 8; rIdx++) {
        for (let cIdx = 0; cIdx < 8; cIdx++) {
          const boardRow = this.#flipped ? 7 - rIdx : rIdx;
          const boardCol = this.#flipped ? 7 - cIdx : cIdx;
          const file = "abcdefgh"[boardCol];
          const rank = String(8 - boardRow);
          const sqName = file + rank;

          const sqDiv = document.createElement("div");
          const isLight = (boardRow + boardCol) % 2 === 0;
          sqDiv.className = `square ${isLight ? "light" : "dark"}`;
          sqDiv.dataset.square = sqName;

          if (this.#selectedSquare === sqName) sqDiv.classList.add("selected");
          if (this.#lastMove && (this.#lastMove.from === sqName || this.#lastMove.to === sqName)) {
            sqDiv.classList.add("last-move");
          }
          if (legalTargets.has(sqName)) sqDiv.classList.add("legal-dot");

          const piece = grid[boardRow][boardCol];
          if (piece) {
            sqDiv.textContent = GLYPHS[piece.color + piece.type] || "";
          }

          sqDiv.addEventListener("click", () => this.#onSquareClick(sqName));
          boardEl.appendChild(sqDiv);
        }
      }
      this.#renderArrows();
    }

    #renderArrows() {
      const svg = document.getElementById("arrowOverlay");
      svg.innerHTML = "";
      if (!this.#settings.showArrows) return;

      const drawArrow = (from, to, color) => {
        if (!from || !to) return;
        const sqToCenter = (sq) => {
          const col = "abcdefgh".indexOf(sq[0]);
          const row = 8 - Number(sq[1]);
          const vx = (this.#flipped ? 7 - col : col) * 100 + 50;
          const vy = (this.#flipped ? 7 - row : row) * 100 + 50;
          return { x: vx, y: vy };
        };
        const a = sqToCenter(from);
        const b = sqToCenter(to);
        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute("x1", a.x);
        line.setAttribute("y1", a.y);
        line.setAttribute("x2", b.x);
        line.setAttribute("y2", b.y);
        line.setAttribute("stroke", color);
        line.setAttribute("stroke-width", "12");
        line.setAttribute("stroke-linecap", "round");
        line.setAttribute("opacity", "0.82");
        svg.appendChild(line);
      };

      if (this.#lastMove) drawArrow(this.#lastMove.from, this.#lastMove.to, "#facc15");
      if (this.#hintMove) drawArrow(this.#hintMove.from, this.#hintMove.to, "#22c55e");
    }

    #onSquareClick(sqName) {
      if (this.#ctrl.gameOver()) return;
      if (this.#selectedSquare) {
        const promo = this.#settings.autoQueen ? "q" : "q";
        const move = this.#ctrl.move({ from: this.#selectedSquare, to: sqName, promotion: promo });
        this.#selectedSquare = null;
        if (move) {
          this.#afterPlayerMove(move);
          return;
        }
      }
      const piece = this.#ctrl.get ? this.#ctrl.get(sqName) : this.#findPieceAt(sqName);
      if (piece && piece.color === this.#ctrl.turn()) {
        this.#selectedSquare = sqName;
      } else {
        this.#selectedSquare = null;
      }
      this.#renderBoard();
    }

    #findPieceAt(sqName) {
      const col = "abcdefgh".indexOf(sqName[0]);
      const row = 8 - Number(sqName[1]);
      return this.#ctrl.board()[row][col];
    }

    #afterPlayerMove(move) {
      this.#lastMove = move;
      this.#hintMove = null;
      this.#playBeep(move.captured ? 520 : 380);
      this.#renderBoard();
      this.#renderMoves();
      this.#updateEvalBar();

      if (this.#mode === "placement") {
        this.#placementStats.movesPlayed += 1;
      }

      if (this.#checkGameEnd()) return;

      if (this.#mode === "bots" || this.#mode === "placement") {
        setTimeout(() => {
          const bot = this.#mode === "placement" ? { depth: 2, blunderRate: 0.16 } : this.#selectedBot;
          const reply = pickEngineMove(this.#ctrl, bot.depth, bot.blunderRate);
          if (reply) {
            this.#lastMove = this.#ctrl.move(reply);
            this.#playBeep(this.#lastMove.captured ? 480 : 340);
            this.#renderBoard();
            this.#renderMoves();
            this.#updateEvalBar();
            this.#checkGameEnd();
          }
        }, 180);
      }
    }

    #checkGameEnd() {
      if (!this.#ctrl.gameOver()) return false;
      if (this.#ctrl.inCheckmate()) {
        const whiteWon = this.#ctrl.turn() === "b";
        this.#finishGame(whiteWon ? "win" : "loss", whiteWon ? "Мат! Победа белых" : "Мат! Победа чёрных");
      } else {
        this.#finishGame("draw", "Ничья");
      }
      return true;
    }

    #finishGame(outcome, reason) {
      clearInterval(this.#timerId);
      const score = outcome === "win" ? 1 : outcome === "draw" ? 0.5 : 0;

      if (this.#mode === "placement") {
        const baseFromMoves = Math.min(900, this.#placementStats.movesPlayed * 18);
        const outcomeBonus = outcome === "win" ? 450 : outcome === "draw" ? 200 : -120;
        const calibratedElo = Math.max(100, Math.min(3200, 350 + baseFromMoves + outcomeBonus));
        this.#user.elo = calibratedElo;
        this.#placementDone = true;
        this.#saveProfile();
        document.getElementById("placementSummary").textContent =
          `Калибровка завершена (${reason}): присвоен рейтинг ${calibratedElo} ELO (${getTitleLabel(calibratedElo)}).`;
        this.#setStatus(`Пробная катка завершена: ваш стартовый рейтинг ${calibratedElo} ELO.`);
        return;
      }

      const oppElo = this.#mode === "bots" ? this.#selectedBot.elo : 1200;
      const kFactor = this.#user.elo < 1200 ? 36 : this.#user.elo < 2000 ? 24 : 16;
      const delta = computeEloDelta(this.#user.elo, oppElo, score, kFactor);
      this.#user.elo = Math.max(100, Math.min(3200, this.#user.elo + delta));
      this.#saveProfile();

      const sign = delta >= 0 ? `+${delta}` : String(delta);
      this.#setStatus(`${reason}. Изменение рейтинга: ${sign} ELO (текущий: ${this.#user.elo} ELO).`);
    }

    #showHint() {
      if (!this.#unlimitedHints && this.#mode !== "bots" && this.#mode !== "puzzles" && this.#mode !== "placement") {
        this.#setStatus("В этом режиме подсказки ограничены. Включите безлимитные подсказки в панели владельца.");
        return;
      }
      const best = pickEngineMove(this.#ctrl, 3, 0);
      if (best) {
        this.#hintMove = best;
        this.#renderArrows();
        this.#setStatus(`Подсказка движка: ${best.from} → ${best.to}`);
      }
    }

    #updateEvalBar() {
      const evalBar = document.getElementById("evalBar");
      evalBar.style.display = this.#settings.showEval ? "block" : "none";
      const cp = evaluateBoard(this.#ctrl);
      const pawns = (cp / 100).toFixed(1);
      const pct = Math.max(8, Math.min(92, 50 + (cp / 1200) * 42));
      document.getElementById("evalFillWhite").style.height = `${pct}%`;
      document.getElementById("evalText").textContent = cp > 0 ? `+${pawns}` : pawns;
    }

    #renderMoves() {
      const list = document.getElementById("movesList");
      const hist = this.#ctrl.history();
      document.getElementById("moveCountBadge").textContent = `${hist.length} ходов`;
      list.innerHTML = "";
      for (let i = 0; i < hist.length; i += 2) {
        const num = Math.floor(i / 2) + 1;
        const wSan = hist[i] ? hist[i].san : "";
        const bSan = hist[i + 1] ? hist[i + 1].san : "";
        const row = document.createElement("div");
        row.textContent = `${num}. ${wSan} ${bSan}`;
        list.appendChild(row);
      }
      list.scrollTop = list.scrollHeight;
    }

    #loadPuzzle(idx) {
      const p = PUZZLES[idx % PUZZLES.length];
      this.#ctrl.reset(p.fen);
      this.#selectedSquare = null;
      this.#lastMove = null;
      this.#hintMove = null;
      document.getElementById("puzzlePrompt").textContent = p.prompt;
      this.#renderBoard();
      this.#renderMoves();
      this.#updateEvalBar();
    }

    #playBeep(freq) {
      if (!this.#settings.sound) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        gain.gain.value = 0.04;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.07);
      } catch (_) {}
    }

    #setStatus(msg) {
      document.getElementById("statusLine").textContent = msg;
    }

    #applyTheme() {
      document.body.classList.remove("theme-green", "theme-blue", "theme-wood", "theme-slate");
      document.body.classList.add(`theme-${this.#settings.theme}`);
    }

    #bindEvents() {
      document.getElementById("googleSignInBtn").addEventListener("click", () => this.#signInWithGoogle());
      document.getElementById("demoLoginBtn").addEventListener("click", () => this.#signInWithGoogle());
      document.getElementById("logoutBtn").addEventListener("click", () => this.#signOut());
      document.getElementById("startPlacementBtn").addEventListener("click", () => {
        this.#switchMode("placement");
        this.#startPlacementMatch();
      });

      document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => this.#switchMode(btn.dataset.mode));
      });

      document.getElementById("hintBtn").addEventListener("click", () => this.#showHint());
      document.getElementById("flipBtn").addEventListener("click", () => {
        this.#flipped = !this.#flipped;
        this.#renderBoard();
      });
      document.getElementById("resignBtn").addEventListener("click", () => {
        if (!this.#ctrl.gameOver()) this.#finishGame("loss", "Вы сдались");
      });
      document.getElementById("rematchBtn").addEventListener("click", () => {
        if (this.#mode === "placement") this.#startPlacementMatch();
        else if (this.#mode === "puzzles") this.#loadPuzzle(this.#puzzleIdx);
        else this.#startNewGame({ oppElo: this.#selectedBot.elo, oppName: this.#selectedBot.name });
      });

      document.getElementById("nextPuzzleBtn").addEventListener("click", () => {
        this.#puzzleIdx += 1;
        this.#loadPuzzle(this.#puzzleIdx);
      });

      document.getElementById("createRoomBtn").addEventListener("click", () => {
        const code = Math.random().toString(36).substring(2, 8).toUpperCase();
        this.#roomId = code;
        document.getElementById("roomInfoBox").classList.remove("hidden");
        document.getElementById("activeRoomCode").textContent = code;
        document.getElementById("roomStatusText").textContent = this.#dbRef
          ? "Комната создана в Firebase Realtime Database."
          : "Локальная комната создана (для игры между разными устройствами подключите Firebase).";
      });

      document.getElementById("joinRoomBtn").addEventListener("click", () => {
        const code = document.getElementById("roomCodeInput").value.trim().toUpperCase();
        if (!code) return;
        this.#roomId = code;
        document.getElementById("roomInfoBox").classList.remove("hidden");
        document.getElementById("activeRoomCode").textContent = code;
        document.getElementById("roomStatusText").textContent = `Подключено к комнате ${code}.`;
      });

      document.getElementById("matchmakeBtn").addEventListener("click", () => {
        this.#setStatus(`Поиск соперника около ${this.#user ? this.#user.elo : 100} ELO...`);
      });

      // Настройки
      document.getElementById("openSettingsBtn").addEventListener("click", () => {
        document.getElementById("settingsModal").classList.remove("hidden");
      });
      document.getElementById("boardThemeSelect").addEventListener("change", (e) => {
        this.#settings.theme = e.target.value;
        this.#applyTheme();
      });
      document.getElementById("showArrowsToggle").addEventListener("change", (e) => {
        this.#settings.showArrows = e.target.checked;
        this.#renderArrows();
      });
      document.getElementById("showEvalToggle").addEventListener("change", (e) => {
        this.#settings.showEval = e.target.checked;
        this.#updateEvalBar();
      });
      document.getElementById("soundToggle").addEventListener("change", (e) => {
        this.#settings.sound = e.target.checked;
      });
      document.getElementById("autoQueenToggle").addEventListener("change", (e) => {
        this.#settings.autoQueen = e.target.checked;
      });

      // Панель владельца (требует PIN при каждом открытии)
      document.getElementById("openOwnerBtn").addEventListener("click", () => {
        document.getElementById("ownerPinInput").value = "";
        document.getElementById("ownerError").classList.add("hidden");
        document.getElementById("ownerLockBox").classList.toggle("hidden", this.#ownerUnlocked);
        document.getElementById("ownerControlsBox").classList.toggle("hidden", !this.#ownerUnlocked);
        document.getElementById("ownerModal").classList.remove("hidden");
      });

      document.getElementById("ownerUnlockBtn").addEventListener("click", () => {
        const pin = document.getElementById("ownerPinInput").value.trim();
        if (pin === OWNER_PIN) {
          this.#ownerUnlocked = true;
          document.getElementById("ownerLockBox").classList.add("hidden");
          document.getElementById("ownerControlsBox").classList.remove("hidden");
          document.getElementById("ownerEloInput").value = this.#user ? this.#user.elo : 100;
        } else {
          document.getElementById("ownerError").classList.remove("hidden");
        }
      });

      document.getElementById("ownerUnlimitedHints").addEventListener("change", (e) => {
        this.#unlimitedHints = e.target.checked;
      });

      document.getElementById("ownerApplyEloBtn").addEventListener("click", () => {
        const val = Number(document.getElementById("ownerEloInput").value);
        if (!Number.isNaN(val) && this.#user) {
          this.#user.elo = Math.max(100, Math.min(3200, Math.round(val)));
          this.#saveProfile();
        }
      });

      document.getElementById("ownerResetPlacementBtn").addEventListener("click", () => {
        this.#placementDone = false;
        this.#saveProfile();
        this.#switchMode("placement");
        this.#startPlacementMatch();
      });

      document.getElementById("ownerLockBtn").addEventListener("click", () => {
        this.#ownerUnlocked = false;
        this.#unlimitedHints = false;
        document.getElementById("ownerLockBox").classList.remove("hidden");
        document.getElementById("ownerControlsBox").classList.add("hidden");
      });

      document.querySelectorAll(".close-modal").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.getElementById(btn.dataset.close).classList.add("hidden");
        });
      });
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    const app = new PlayChessApp();
    app.init();
  });
})();
