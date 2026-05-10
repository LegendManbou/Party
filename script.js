(() => {
  "use strict";

  const firebaseConfig = {
    apiKey: "AIzaSyCC4F6otBB85P2EXvMPgcWb6CbMmAVFl1s",
    authDomain: "party-8893d.firebaseapp.com",
    databaseURL: "https://party-8893d-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "party-8893d",
    storageBucket: "party-8893d.firebasestorage.app",
    messagingSenderId: "615171100654",
    appId: "1:615171100654:web:83a04b01f972c7950b48ff",
  };

  const STORAGE_KEYS = {
    users: "partyGamePrototype.users.v1",
    persistentSession: "partyGamePrototype.currentUser.v1",
    legacyTabSession: "partyGamePrototype.tabUser.v1",
  };

  const PASSWORD_ITERATIONS = 120000;
  const PASSWORD_MIN_LENGTH = 6;
  const ROOM_CODE_LENGTH = 4;
  const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const ROOM_MAX_PLAYERS = 7;

  let currentUser = null;
  let activeRoomCode = null;
  let activeRoom = null;
  let activeRoomUnsubscribe = null;
  let activeReady = false;

  const elements = {
    authScreen: document.querySelector("#auth-screen"),
    homeScreen: document.querySelector("#home-screen"),
    roomScreen: document.querySelector("#room-screen"),
    showRegister: document.querySelector("#show-register"),
    showLogin: document.querySelector("#show-login"),
    registerForm: document.querySelector("#register-form"),
    loginForm: document.querySelector("#login-form"),
    registerUsername: document.querySelector("#register-username"),
    registerPassword: document.querySelector("#register-password"),
    registerPasswordConfirm: document.querySelector("#register-password-confirm"),
    registerMessage: document.querySelector("#register-message"),
    registerSubmit: document.querySelector("#register-submit"),
    loginUsername: document.querySelector("#login-username"),
    loginPassword: document.querySelector("#login-password"),
    rememberMe: document.querySelector("#remember-me"),
    loginMessage: document.querySelector("#login-message"),
    loginSubmit: document.querySelector("#login-submit"),
    welcomeName: document.querySelector("#welcome-name"),
    createRoom: document.querySelector("#create-room"),
    joinRoom: document.querySelector("#join-room"),
    joinRoomForm: document.querySelector("#join-room-form"),
    roomCodeInput: document.querySelector("#room-code-input"),
    joinRoomSubmit: document.querySelector("#join-room-submit"),
    homeMessage: document.querySelector("#home-message"),
    logoutButton: document.querySelector("#logout-button"),
    roomCodeLabel: document.querySelector("#room-code-label"),
    roomHostLabel: document.querySelector("#room-host-label"),
    gameStartedPanel: document.querySelector("#game-started-panel"),
    playerCountLabel: document.querySelector("#player-count-label"),
    playersList: document.querySelector("#players-list"),
    readyButton: document.querySelector("#ready-button"),
    startGameButton: document.querySelector("#start-game-button"),
    leaveRoomButton: document.querySelector("#leave-room-button"),
    roomMessage: document.querySelector("#room-message"),
  };

  const userRepository = {
    getAll() {
      const rawUsers = localStorage.getItem(STORAGE_KEYS.users);

      if (!rawUsers) {
        return [];
      }

      try {
        const parsed = JSON.parse(rawUsers);
        return Array.isArray(parsed.users) ? parsed.users : [];
      } catch {
        return [];
      }
    },
    saveAll(users) {
      localStorage.setItem(
        STORAGE_KEYS.users,
        JSON.stringify({
          version: 1,
          users,
        }),
      );
    },
    findByUsername(username) {
      const normalizedUsername = normalizeUsername(username);
      return this.getAll().find((user) => user.normalizedUsername === normalizedUsername) || null;
    },
    add(user) {
      const users = this.getAll();
      users.push(user);
      this.saveAll(users);
    },
  };

  const sessionRepository = {
    set(username, remember) {
      this.clear();

      if (remember) {
        localStorage.setItem(STORAGE_KEYS.persistentSession, username);
      }
    },
    get() {
      return localStorage.getItem(STORAGE_KEYS.persistentSession);
    },
    clear() {
      localStorage.removeItem(STORAGE_KEYS.persistentSession);
      sessionStorage.removeItem(STORAGE_KEYS.legacyTabSession);
    },
  };

  const passwordHasher = {
    async create(password) {
      ensureWebCrypto();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      return derivePasswordHash(password, salt, PASSWORD_ITERATIONS);
    },
    async verify(password, passwordRecord) {
      ensureWebCrypto();

      if (!passwordRecord?.hash || !passwordRecord?.salt) {
        return false;
      }

      const hashRecord = await derivePasswordHash(
        password,
        base64ToBytes(passwordRecord.salt),
        passwordRecord.iterations || PASSWORD_ITERATIONS,
      );

      return constantTimeEqual(hashRecord.hash, passwordRecord.hash);
    },
  };

  const authService = {
    async register({ username, password, passwordConfirm }) {
      const cleanUsername = username.trim();
      validateRegistration(cleanUsername, password, passwordConfirm);

      if (userRepository.findByUsername(cleanUsername)) {
        throw new Error("このユーザー名はすでに登録されています。");
      }

      const passwordRecord = await passwordHasher.create(password);
      const user = {
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${cleanUsername}`,
        username: cleanUsername,
        normalizedUsername: normalizeUsername(cleanUsername),
        password: passwordRecord,
        createdAt: new Date().toISOString(),
      };

      userRepository.add(user);
      sessionRepository.set(user.username, false);
      return toPublicUser(user);
    },
    async login({ username, password, remember }) {
      const cleanUsername = username.trim();
      validateLogin(cleanUsername, password);

      const user = userRepository.findByUsername(cleanUsername);

      if (!user || !(await passwordHasher.verify(password, user.password))) {
        throw new Error("ユーザー名またはパスワードが違います。");
      }

      sessionRepository.set(user.username, remember);
      return toPublicUser(user);
    },
    restoreSession() {
      const sessionUsername = sessionRepository.get();

      if (!sessionUsername) {
        return null;
      }

      const user = userRepository.findByUsername(sessionUsername);

      if (!user) {
        sessionRepository.clear();
        return null;
      }

      return toPublicUser(user);
    },
    logout() {
      sessionRepository.clear();
    },
  };

  const firebaseService = {
    app: null,
    database: null,
    init() {
      if (this.database) {
        return this.database;
      }

      if (!window.firebase?.initializeApp || !window.firebase?.database) {
        throw new Error("Firebase SDKを読み込めませんでした。通信環境を確認してください。");
      }

      this.app = window.firebase.apps.length
        ? window.firebase.app()
        : window.firebase.initializeApp(firebaseConfig);
      this.database = window.firebase.database(this.app);
      return this.database;
    },
    ref(path) {
      return this.init().ref(path);
    },
    timestamp() {
      return window.firebase.database.ServerValue.TIMESTAMP;
    },
  };

  const roomService = {
    async createRoom(user) {
      for (let attempt = 0; attempt < 25; attempt += 1) {
        const roomCode = generateRoomCode();
        const roomRef = firebaseService.ref(`rooms/${roomCode}`);
        const createdRoom = buildRoomPayload(roomCode, user);
        const result = await roomRef.transaction((currentRoom) => {
          if (currentRoom !== null) {
            return undefined;
          }

          return createdRoom;
        });

        if (result.committed) {
          await setPlayerDisconnect(roomCode, user.id);
          return roomCode;
        }
      }

      throw new Error("ルームコードを作成できませんでした。もう一度試してください。");
    },
    async joinRoom(roomCode, user) {
      const cleanRoomCode = normalizeRoomCode(roomCode);
      validateRoomCode(cleanRoomCode);

      const roomRef = firebaseService.ref(`rooms/${cleanRoomCode}`);
      const snapshot = await roomRef.once("value");

      if (!snapshot.exists()) {
        throw new Error("ルームが見つかりません。コードを確認してください。");
      }

      const room = snapshot.val();
      const players = room.players || {};
      const isAlreadyJoined = Boolean(players[user.id]);

      if (room.status === "playing" && !isAlreadyJoined) {
        throw new Error("このルームはすでにゲーム開始済みです。");
      }

      if (!isAlreadyJoined && Object.keys(players).length >= ROOM_MAX_PLAYERS) {
        throw new Error(`このルームは満員です。最大${ROOM_MAX_PLAYERS}人まで参加できます。`);
      }

      if (!isAlreadyJoined) {
        await roomRef.child(`players/${user.id}`).set(buildPlayerPayload(user));
      }

      await setPlayerDisconnect(cleanRoomCode, user.id);
      return cleanRoomCode;
    },
    listen(roomCode, onRoomChange, onRoomMissing) {
      const roomRef = firebaseService.ref(`rooms/${roomCode}`);
      const handler = (snapshot) => {
        if (!snapshot.exists()) {
          onRoomMissing();
          return;
        }

        onRoomChange(snapshot.val());
      };

      roomRef.on("value", handler);
      return () => roomRef.off("value", handler);
    },
    async setReady(roomCode, userId, ready) {
      await firebaseService.ref(`rooms/${roomCode}/players/${userId}/ready`).set(ready);
    },
    async startGame(roomCode) {
      await firebaseService.ref(`rooms/${roomCode}/status`).set("playing");
    },
    async leaveRoom(roomCode, userId) {
      await firebaseService.ref(`rooms/${roomCode}/players/${userId}`).remove();
    },
  };

  function buildRoomPayload(roomCode, user) {
    return {
      code: roomCode,
      hostUserId: user.id,
      hostName: user.username,
      status: "waiting",
      maxPlayers: ROOM_MAX_PLAYERS,
      createdAt: firebaseService.timestamp(),
      players: {
        [user.id]: buildPlayerPayload(user),
      },
    };
  }

  function buildPlayerPayload(user) {
    return {
      name: user.username,
      ready: false,
      joinedAt: firebaseService.timestamp(),
    };
  }

  async function setPlayerDisconnect(roomCode, userId) {
    await firebaseService.ref(`rooms/${roomCode}/players/${userId}`).onDisconnect().remove();
  }

  function generateRoomCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
    let code = "";

    bytes.forEach((byte) => {
      code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
    });

    return code;
  }

  function normalizeUsername(username) {
    return username.trim().toLocaleLowerCase("ja-JP");
  }

  function normalizeRoomCode(roomCode) {
    return roomCode.trim().toUpperCase();
  }

  function validateRoomCode(roomCode) {
    if (!roomCode) {
      throw new Error("ルームコードを入力してください。");
    }

    if (!/^[A-Z0-9]{4,6}$/.test(roomCode)) {
      throw new Error("ルームコードは4〜6文字の英数字で入力してください。");
    }
  }

  function validateRegistration(username, password, passwordConfirm) {
    validateUsername(username);
    validatePassword(password);

    if (password !== passwordConfirm) {
      throw new Error("パスワードが一致していません。");
    }
  }

  function validateLogin(username, password) {
    validateUsername(username);

    if (!password) {
      throw new Error("パスワードを入力してください。");
    }
  }

  function validateUsername(username) {
    if (!username) {
      throw new Error("ユーザー名を入力してください。");
    }

    if (username.length > 24) {
      throw new Error("ユーザー名は24文字以内にしてください。");
    }
  }

  function validatePassword(password) {
    if (!password) {
      throw new Error("パスワードを入力してください。");
    }

    if (password.length < PASSWORD_MIN_LENGTH) {
      throw new Error(`パスワードは${PASSWORD_MIN_LENGTH}文字以上にしてください。`);
    }
  }

  function ensureWebCrypto() {
    if (!window.crypto?.subtle) {
      throw new Error(
        "Web Crypto APIが使えません。HTTPSまたはlocalhostで開いてください。",
      );
    }
  }

  async function derivePasswordHash(password, salt, iterations) {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt,
        iterations,
        hash: "SHA-256",
      },
      keyMaterial,
      256,
    );

    return {
      algorithm: "PBKDF2-SHA-256",
      iterations,
      salt: bytesToBase64(salt),
      hash: bytesToBase64(new Uint8Array(bits)),
    };
  }

  function bytesToBase64(bytes) {
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  }

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    return bytes;
  }

  function constantTimeEqual(valueA, valueB) {
    if (valueA.length !== valueB.length) {
      return false;
    }

    let mismatch = 0;

    for (let index = 0; index < valueA.length; index += 1) {
      mismatch |= valueA.charCodeAt(index) ^ valueB.charCodeAt(index);
    }

    return mismatch === 0;
  }

  function toPublicUser(user) {
    return {
      id: user.id || normalizeUsername(user.username),
      username: user.username,
    };
  }

  function showAuthPanel(panelName) {
    const isRegister = panelName === "register";
    const isLogin = panelName === "login";

    elements.registerForm.classList.toggle("is-hidden", !isRegister);
    elements.loginForm.classList.toggle("is-hidden", !isLogin);
    elements.showRegister.classList.toggle("is-active", isRegister);
    elements.showLogin.classList.toggle("is-active", isLogin);
    elements.showRegister.setAttribute("aria-expanded", String(isRegister));
    elements.showLogin.setAttribute("aria-expanded", String(isLogin));
    clearMessage(elements.registerMessage);
    clearMessage(elements.loginMessage);

    if (isRegister) {
      elements.registerUsername.focus();
      return;
    }

    if (isLogin) {
      elements.loginUsername.focus();
    }
  }

  function showScreen(screenName, user = null) {
    const isAuth = screenName === "auth";
    const isHome = screenName === "home";
    const isRoom = screenName === "room";

    elements.authScreen.classList.toggle("is-active", isAuth);
    elements.homeScreen.classList.toggle("is-active", isHome);
    elements.roomScreen.classList.toggle("is-active", isRoom);

    if (isHome && user) {
      elements.welcomeName.textContent = user.username;
      elements.joinRoomForm.classList.add("is-hidden");
      clearMessage(elements.homeMessage);
      elements.createRoom.focus();
      return;
    }

    if (isRoom) {
      clearMessage(elements.roomMessage);
      elements.readyButton.focus();
      return;
    }

    showAuthPanel(null);
  }

  function setMessage(element, message, tone = "error") {
    element.textContent = message;
    element.dataset.tone = tone;
  }

  function clearMessage(element) {
    element.textContent = "";
    delete element.dataset.tone;
  }

  async function withBusy(button, busyLabel, action) {
    const defaultLabel = button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;

    try {
      return await action();
    } finally {
      button.textContent = defaultLabel;
      button.disabled = false;
    }
  }

  async function handleRegister() {
    clearMessage(elements.registerMessage);

    await withBusy(elements.registerSubmit, "登録中...", async () => {
      try {
        const user = await authService.register({
          username: elements.registerUsername.value,
          password: elements.registerPassword.value,
          passwordConfirm: elements.registerPasswordConfirm.value,
        });

        currentUser = user;
        elements.registerForm.reset();
        elements.loginForm.reset();
        showScreen("home", user);
      } catch (error) {
        setMessage(elements.registerMessage, error.message);
      }
    });
  }

  async function handleLogin() {
    clearMessage(elements.loginMessage);

    await withBusy(elements.loginSubmit, "確認中...", async () => {
      try {
        const user = await authService.login({
          username: elements.loginUsername.value,
          password: elements.loginPassword.value,
          remember: elements.rememberMe.checked,
        });

        currentUser = user;
        elements.loginForm.reset();
        showScreen("home", user);
      } catch (error) {
        setMessage(elements.loginMessage, error.message);
      }
    });
  }

  async function handleLogout() {
    await leaveActiveRoom(false);
    authService.logout();
    currentUser = null;
    elements.loginPassword.value = "";
    elements.rememberMe.checked = false;
    showScreen("auth");
  }

  async function handleCreateRoom() {
    clearMessage(elements.homeMessage);

    if (!currentUser) {
      setMessage(elements.homeMessage, "ログインしてからルームを作成してください。");
      return;
    }

    await withBusy(elements.createRoom, "作成中...", async () => {
      try {
        const roomCode = await roomService.createRoom(currentUser);
        enterRoom(roomCode);
      } catch (error) {
        setMessage(elements.homeMessage, getFirebaseMessage(error));
      }
    });
  }

  function handleShowJoinRoom() {
    const willShow = elements.joinRoomForm.classList.contains("is-hidden");
    elements.joinRoomForm.classList.toggle("is-hidden", !willShow);
    clearMessage(elements.homeMessage);

    if (willShow) {
      elements.roomCodeInput.focus();
    }
  }

  async function handleJoinRoom() {
    clearMessage(elements.homeMessage);

    if (!currentUser) {
      setMessage(elements.homeMessage, "ログインしてからルームに参加してください。");
      return;
    }

    await withBusy(elements.joinRoomSubmit, "参加中...", async () => {
      try {
        const roomCode = await roomService.joinRoom(elements.roomCodeInput.value, currentUser);
        elements.joinRoomForm.reset();
        enterRoom(roomCode);
      } catch (error) {
        setMessage(elements.homeMessage, getFirebaseMessage(error));
      }
    });
  }

  function enterRoom(roomCode) {
    detachRoomListener();
    activeRoomCode = roomCode;
    activeRoom = null;
    activeReady = false;
    elements.roomCodeLabel.textContent = roomCode;
    elements.playersList.textContent = "";
    elements.playerCountLabel.textContent = `0 / ${ROOM_MAX_PLAYERS}`;
    elements.gameStartedPanel.classList.add("is-hidden");
    clearMessage(elements.roomMessage);
    showScreen("room");

    activeRoomUnsubscribe = roomService.listen(
      roomCode,
      (room) => {
        activeRoom = room;
        renderRoom(roomCode, room);
      },
      () => {
        detachRoomListener();
        setMessage(elements.homeMessage, "ルームが見つからなくなりました。");
        showScreen("home", currentUser);
      },
    );
  }

  function detachRoomListener() {
    if (activeRoomUnsubscribe) {
      activeRoomUnsubscribe();
      activeRoomUnsubscribe = null;
    }
  }

  async function leaveActiveRoom(showHome) {
    const roomCode = activeRoomCode;
    const userId = currentUser?.id;
    detachRoomListener();
    activeRoomCode = null;
    activeRoom = null;
    activeReady = false;

    if (roomCode && userId) {
      try {
        await roomService.leaveRoom(roomCode, userId);
      } catch {
        // Leaving should not block logout or navigation.
      }
    }

    if (showHome && currentUser) {
      showScreen("home", currentUser);
    }
  }

  function renderRoom(roomCode, room) {
    const players = getPlayers(room);
    const currentPlayer = currentUser ? room.players?.[currentUser.id] : null;
    const isHost = currentUser?.id === room.hostUserId;
    const isPlaying = room.status === "playing";
    const allReady = players.length > 0 && players.every((player) => player.ready);

    activeReady = Boolean(currentPlayer?.ready);
    elements.roomCodeLabel.textContent = roomCode;
    elements.roomHostLabel.textContent = `ホスト: ${room.hostName || "不明"}`;
    elements.playerCountLabel.textContent = `${players.length} / ${room.maxPlayers || ROOM_MAX_PLAYERS}`;
    elements.readyButton.textContent = activeReady ? "準備を取り消す" : "準備OK";
    elements.readyButton.disabled = isPlaying || !currentPlayer;
    elements.startGameButton.classList.toggle("is-hidden", !isHost);
    elements.startGameButton.disabled = !isHost || !allReady || isPlaying;
    elements.gameStartedPanel.classList.toggle("is-hidden", !isPlaying);
    renderPlayers(players, room.hostUserId);

    if (isPlaying) {
      setMessage(elements.roomMessage, "ゲーム開始しました。", "success");
      return;
    }

    if (isHost && !allReady) {
      setMessage(elements.roomMessage, "全員が準備OKになるとゲーム開始できます。", "success");
      return;
    }

    clearMessage(elements.roomMessage);
  }

  function getPlayers(room) {
    return Object.entries(room.players || {})
      .map(([id, player]) => ({
        id,
        name: player.name,
        ready: Boolean(player.ready),
        joinedAt: player.joinedAt || 0,
      }))
      .sort((playerA, playerB) => playerA.joinedAt - playerB.joinedAt);
  }

  function renderPlayers(players, hostUserId) {
    elements.playersList.textContent = "";

    players.forEach((player) => {
      const row = document.createElement("li");
      const name = document.createElement("span");
      const tags = document.createElement("span");
      const readyTag = document.createElement("span");

      row.className = "player-row";
      name.className = "player-name";
      tags.className = "player-tags";
      readyTag.className = player.ready ? "status-tag is-ready" : "status-tag";
      name.textContent = player.name || "名無し";
      readyTag.textContent = player.ready ? "準備OK" : "準備中";

      if (player.id === hostUserId) {
        const hostTag = document.createElement("span");
        hostTag.className = "status-tag is-host";
        hostTag.textContent = "ホスト";
        tags.append(hostTag);
      }

      tags.append(readyTag);
      row.append(name, tags);
      elements.playersList.append(row);
    });
  }

  async function handleReadyToggle() {
    if (!activeRoomCode || !currentUser) {
      return;
    }

    elements.readyButton.disabled = true;

    try {
      await roomService.setReady(activeRoomCode, currentUser.id, !activeReady);
    } catch (error) {
      setMessage(elements.roomMessage, getFirebaseMessage(error));
      elements.readyButton.disabled = false;
    }
  }

  async function handleStartGame() {
    if (!activeRoomCode || !currentUser || !activeRoom) {
      return;
    }

    const players = getPlayers(activeRoom);
    const allReady = players.length > 0 && players.every((player) => player.ready);

    if (currentUser.id !== activeRoom.hostUserId || !allReady) {
      setMessage(elements.roomMessage, "全員が準備OKになるまで開始できません。");
      return;
    }

    await withBusy(elements.startGameButton, "開始中...", async () => {
      try {
        await roomService.startGame(activeRoomCode);
      } catch (error) {
        setMessage(elements.roomMessage, getFirebaseMessage(error));
      }
    });
  }

  async function handleLeaveRoom() {
    await leaveActiveRoom(true);
  }

  function getFirebaseMessage(error) {
    if (error?.code === "PERMISSION_DENIED") {
      return "Realtime Databaseの書き込み権限がありません。Security Rulesを確認してください。";
    }

    return error?.message || "通信中にエラーが発生しました。";
  }

  function bindEvents() {
    elements.showRegister.addEventListener("click", () => showAuthPanel("register"));
    elements.showLogin.addEventListener("click", () => showAuthPanel("login"));
    elements.registerSubmit.addEventListener("click", handleRegister);
    elements.loginSubmit.addEventListener("click", handleLogin);
    elements.registerForm.addEventListener("submit", (event) => {
      event.preventDefault();
      handleRegister();
    });
    elements.loginForm.addEventListener("submit", (event) => {
      event.preventDefault();
      handleLogin();
    });
    elements.logoutButton.addEventListener("click", handleLogout);
    elements.createRoom.addEventListener("click", handleCreateRoom);
    elements.joinRoom.addEventListener("click", handleShowJoinRoom);
    elements.joinRoomSubmit.addEventListener("click", handleJoinRoom);
    elements.joinRoomForm.addEventListener("submit", (event) => {
      event.preventDefault();
      handleJoinRoom();
    });
    elements.roomCodeInput.addEventListener("input", () => {
      elements.roomCodeInput.value = normalizeRoomCode(elements.roomCodeInput.value);
    });
    elements.readyButton.addEventListener("click", handleReadyToggle);
    elements.startGameButton.addEventListener("click", handleStartGame);
    elements.leaveRoomButton.addEventListener("click", handleLeaveRoom);
  }

  function init() {
    bindEvents();

    const restoredUser = authService.restoreSession();

    if (restoredUser) {
      currentUser = restoredUser;
      showScreen("home", restoredUser);
      return;
    }

    showScreen("auth");
  }

  init();
})();
