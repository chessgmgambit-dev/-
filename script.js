(() => {
  const $ = s => document.querySelector(s);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
  };

  const SEED = [
    { question: "Как зарегистрироваться?", keywords: "регистрация аккаунт создать",
      answer: "Откройте вкладку «Регистрация», придумайте имя и пароль не короче 8 символов." },
    { question: "Как сменить пароль?", keywords: "пароль сброс изменить",
      answer: "Смена пароля пока не реализована." },
    { question: "Что ты умеешь?", keywords: "помощь возможности функции",
      answer: "Я отвечаю на вопросы по базе знаний. Если ответа в ней нет, дам ссылку на поиск в Google." }
  ];
  let users = store.get("ma_users", []);
  let kb = store.get("ma_kb", null);
  if (!kb) { kb = SEED.map((e, i) => ({ id: i + 1, ...e })); store.set("ma_kb", kb); }
  let me = store.get("ma_session", null); // имя вошедшего
  let mode = "login";

  // ---------- пароли ----------
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  async function hashPw(pw, salt) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100000, hash: "SHA-256" }, key, 256);
    return hex(bits);
  }
  const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));

  // ---------- поиск по базе знаний ----------
  const STOP = new Set(`как что где когда почему зачем какой какая какие это для или при про над под мне вас нас вам нам
меня мой ваш ваша ваши есть можно быть был было the and for you are what how`.split(/\s+/));
  const PREFIXES = ["пере", "при", "раз", "за", "по", "на", "вы", "с"];
  function stem(w) {
    for (const p of PREFIXES) if (w.startsWith(p) && w.length - p.length > 5) { w = w.slice(p.length); break; }
    return w.slice(0, 5);
  }
  const stems = text => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter(w => w.length > 2 && !STOP.has(w)).map(stem));
  const THRESHOLD = 0.6;
  function findAnswer(question) {
    const qs = stems(question);
    if (!kb.length || !qs.size) return null;
    const ent = kb.map(e => ({ e, st: stems(e.question + " " + e.keywords) }));
    const df = new Map();
    ent.forEach(({ st }) => st.forEach(s => df.set(s, (df.get(s) || 0) + 1)));
    const idf = s => Math.log((ent.length + 1) / ((df.get(s) || 0) + 1)) + 1;
    let total = 0; qs.forEach(s => total += idf(s));
    let best = null, bestScore = 0;
    for (const { e, st } of ent) {
      let sc = 0; qs.forEach(s => { if (st.has(s)) sc += idf(s); });
      sc /= total;
      if (sc > bestScore) { best = e; bestScore = sc; }
    }
    return best && bestScore >= THRESHOLD ? best.answer : null;
  }

  // ---------- интерфейс ----------
  const isAdmin = () => !!users.find(u => u.name === me && u.admin);
  function show(view) {
    for (const id of ["auth", "ask", "kbv"]) $("#" + id).hidden = id !== view;
    $("#nav").hidden = !me;
    $("#n-kb").hidden = !isAdmin();
    $("#who").textContent = me || "";
    $("#n-ask").classList.toggle("on", view === "ask");
    $("#n-kb").classList.toggle("on", view === "kbv");
  }
  function route() {
    if (!me || !users.find(u => u.name === me)) { me = null; setMode(mode); show("auth"); return; }
    if (location.hash === "#kb" && isAdmin()) { renderKb(); show("kbv"); } else show("ask");
  }
  function setMode(m) {
    mode = m;
    const reg = m === "reg";
    $("#a-title").textContent = reg ? "Регистрация" : "Вход";
    $("#a-lead").textContent = reg ? "Создайте аккаунт, чтобы задавать вопросы." : "Войдите, чтобы задать вопрос.";
    $("#a-go").textContent = reg ? "Зарегистрироваться" : "Войти";
    $("#a-pw").autocomplete = reg ? "new-password" : "current-password";
    $("#t-login").setAttribute("aria-pressed", String(!reg));
    $("#t-reg").setAttribute("aria-pressed", String(reg));
    $("#a-err").hidden = true;
  }
  const authErr = t => { const p = $("#a-err"); p.textContent = t; p.hidden = false; };

  $("#t-login").onclick = () => setMode("login");
  $("#t-reg").onclick = () => setMode("reg");

  $("#auth-form").addEventListener("submit", async e => {
    e.preventDefault();
    const name = $("#a-name").value.trim(), pw = $("#a-pw").value;
    $("#a-go").disabled = true;
    try {
      if (mode === "reg") {
        if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(name)) return authErr("Имя: 3–32 символа, буквы, цифры, точка, дефис или подчёркивание.");
        if (pw.length < 8) return authErr("Пароль должен быть не короче 8 символов.");
        if (users.some(u => u.name.toLowerCase() === name.toLowerCase())) return authErr("Это имя уже занято.");
        const salt = newSalt();
        users.push({ name, salt, hash: await hashPw(pw, salt), admin: users.length === 0 });
        if (!store.set("ma_users", users)) { users.pop(); return authErr("Не удалось сохранить: браузер блокирует хранилище."); }
      } else {
        const u = users.find(x => x.name.toLowerCase() === name.toLowerCase());
        if (!u || (await hashPw(pw, u.salt)) !== u.hash) return authErr("Неверное имя или пароль.");
        me = u.name;
      }
      if (mode === "reg") me = name;
      store.set("ma_session", me);
      $("#auth-form").reset(); location.hash = "";
      route();
    } finally { $("#a-go").disabled = false; }
  });

  $("#logout").onclick = () => { me = null; store.set("ma_session", null); location.hash = ""; $("#out").replaceChildren(); route(); };
  $("#n-ask").onclick = () => { location.hash = ""; route(); };
  $("#n-kb").onclick = () => { location.hash = "kb"; route(); };
  window.addEventListener("hashchange", route);

  $("#ask-form").addEventListener("submit", e => {
    e.preventDefault();
    const q = $("#q").value.trim(); if (!q) return;
    const answer = findAnswer(q);
    const p = document.createElement("div"); p.className = "panel";
    const t = document.createElement("p");
    if (answer) { t.textContent = answer; p.append(t); }
    else {
      t.textContent = "В базе знаний ответа на этот вопрос нет."; p.append(t);
      const g = document.createElement("p"); g.className = "g";
      const a = document.createElement("a");
      a.href = "https://www.google.com/search?q=" + encodeURIComponent(q);
      a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Искать в Google";
      g.append(a); p.append(g);
    }
    $("#out").replaceChildren(p);
  });

  function renderKb() {
    const box = $("#kb-list"); box.replaceChildren();
    if (!kb.length) { const p = document.createElement("p"); p.textContent = "Пока пусто."; box.append(p); return; }
    [...kb].reverse().forEach(en => {
      const row = document.createElement("div"); row.className = "item";
      const left = document.createElement("div");
      const s = document.createElement("strong"); s.textContent = en.question;
      const sm = document.createElement("small"); sm.textContent = en.answer;
      left.append(s, sm);
      const d = document.createElement("button"); d.type = "button"; d.className = "del"; d.textContent = "Удалить";
      d.setAttribute("aria-label", "Удалить: " + en.question);
      d.onclick = () => { if (!confirm("Удалить запись?")) return; kb = kb.filter(x => x.id !== en.id); store.set("ma_kb", kb); renderKb(); };
      row.append(left, d); box.append(row);
    });
  }
  $("#kb-form").addEventListener("submit", e => {
    e.preventDefault();
    if (!isAdmin()) return;
    const id = kb.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    kb.push({ id, question: $("#k-q").value.trim(), keywords: $("#k-k").value.trim(), answer: $("#k-a").value.trim() });
    store.set("ma_kb", kb); e.target.reset(); renderKb();
  });

  route();
})();
