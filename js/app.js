"use strict";

const STORAGE_KEY = "language-town-v3-2";
const SHOP_ORDER = ["daily", "restaurant", "hotel", "outdoor"];
const AVATARS = { daily: "👩🏻‍🌾", restaurant: "🧑🏻‍🍳", hotel: "👩🏻‍💼", outdoor: "🧑🏻‍🎨" };
let data = null;
let questionsByShop = {};
let archiveTab = "words";
let audioContext = null;

function defaultProgress() {
  return { index: 0, done: false, rewarded: false, correctIds: [], answers: {}, hint: null, lastWrong: false };
}

function defaultState() {
  return {
    version: "3.2",
    coins: 100,
    xp: 0,
    level: 1,
    hearts: 0,
    prosperity: 0,
    supplies: 100,
    learnedWords: [],
    learnedSentences: [],
    tasks: [],
    writings: [],
    badges: [],
    attempts: [],
    currentShop: null,
    progress: Object.fromEntries(SHOP_ORDER.map(id => [id, defaultProgress()]))
  };
}

function loadState() {
  const base = defaultState();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return base;
    const merged = { ...base, ...saved, progress: { ...base.progress } };
    SHOP_ORDER.forEach(id => {
      merged.progress[id] = { ...defaultProgress(), ...(saved.progress && saved.progress[id] ? saved.progress[id] : {}) };
    });
    return merged;
  } catch {
    return base;
  }
}

let state = loadState();

function $(id) { return document.getElementById(id); }
function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}
function normalize(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function wordCount(value) {
  return String(value || "").trim().split(/\s+/).filter(Boolean).length;
}
function includesAny(text, words) {
  const normalized = normalize(text);
  return words.some(word => normalized.includes(normalize(word)));
}
function sameSet(a, b) {
  return Array.isArray(a) && Array.isArray(b) && [...a].sort().join("|") === [...b].sort().join("|");
}
function currentShop() {
  return data.shops.find(shop => shop.id === state.currentShop) || data.shops[0];
}
function currentProgress() {
  return state.progress[currentShop().id];
}
function currentQuestion() {
  const shop = currentShop();
  return questionsByShop[shop.id][Math.min(currentProgress().index, questionsByShop[shop.id].length - 1)];
}
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2300);
}
function chime(success = true) {
  try {
    audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
    const now = audioContext.currentTime;
    const notes = success ? [523.25, 659.25, 783.99] : [220, 196];
    notes.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + index * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.1, now + index * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.09 + 0.25);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(now + index * 0.09);
      oscillator.stop(now + index * 0.09 + 0.28);
    });
  } catch {}
}
function speak(text) {
  if (!("speechSynthesis" in window)) return toast("当前浏览器不支持语音朗读。");
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 0.86;
  utterance.pitch = 1.05;
  speechSynthesis.speak(utterance);
}
function confetti() {
  const box = document.createElement("div");
  box.className = "confetti";
  const colors = ["#e8ad45", "#6f9c7c", "#c66b55", "#6d9caa", "#f3d27a"];
  for (let i = 0; i < 46; i++) {
    const piece = document.createElement("i");
    piece.style.left = Math.random() * 100 + "%";
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = Math.random() * 0.7 + "s";
    piece.style.transform = `rotate(${Math.random() * 180}deg)`;
    box.appendChild(piece);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3600);
}

function renderStats() {
  $("coinStat").textContent = state.coins;
  $("levelStat").textContent = "Lv." + state.level;
  $("heartStat").textContent = state.hearts;
  $("prosperityStat").textContent = state.prosperity;
  const shop = currentShop();
  $("shopLevel").textContent = `${shop.name} · 小镇 Lv.${state.level}`;
  $("shopDesc").textContent = `补货储备 ${state.supplies}/100 · 已完成 ${state.tasks.length}/4 个委托`;
  $("restockBtn").disabled = state.coins < 20 || state.supplies >= 100;
  $("upgradeBtn").disabled = state.coins < state.level * 150 || state.level >= 5;
  $("upgradeBtn").textContent = `⬆️ 升级 · ${state.level * 150} 金币`;
}

function renderMap() {
  $("hotspots").innerHTML = data.shops.map(shop => {
    const progress = state.progress[shop.id];
    return `<button class="hotspot ${progress.done ? "done" : ""}" data-shop="${shop.id}" style="left:${shop.mapPosition.left};top:${shop.mapPosition.top};"><b>${shop.icon} ${shop.name}</b><small>${progress.done ? "已完成 · 可再次练习" : `${progress.correctIds.length} / 4 题已完成`}</small></button>`;
  }).join("") + [
    ["clothing", "👗 服装店", "38%", "43%"],
    ["cafe", "☕ 咖啡馆", "34%", "21%"],
    ["game", "🎮 游戏店", "61%", "49%"],
    ["home", "🛋️ 家居店", "62%", "19%"]
  ].map(([id, label, left, top]) => `<button class="hotspot" data-soon="${id}" style="left:${left};top:${top};opacity:.62;"><b>${label}</b><small>后续开放</small></button>`).join("");
  document.querySelectorAll("[data-shop]").forEach(button => {
    button.addEventListener("click", () => enterShop(button.dataset.shop));
  });
  document.querySelectorAll("[data-soon]").forEach(button => {
    button.addEventListener("click", () => toast("这家店铺将在后续版本中开放。"));
  });
}

function enterShop(id) {
  state.currentShop = id;
  saveState();
  $("townScreen").classList.add("hidden");
  if (window.history && window.history.replaceState) window.history.replaceState(null, "", `#${id}`);
  renderAll();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showMap() {
  $("townScreen").classList.remove("hidden");
  if (window.history && window.history.replaceState) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  renderMap();
}

function renderAll() {
  renderStats();
  renderShopContext();
  renderQuestion();
}

function renderShopContext() {
  const shop = currentShop();
  const progress = currentProgress();
  $("residentAvatar").textContent = AVATARS[shop.id];
  $("residentName").textContent = shop.resident;
  $("residentRole").textContent = shop.role;
  $("commissionTitle").textContent = `居民委托：${shop.commission}`;
  $("storyText").textContent = shop.story;
  $("scene").style.backgroundImage = `url("${shop.image}")`;
  $("sceneIcon").textContent = shop.icon;
  $("sceneName").textContent = shop.name;
  $("sceneStatus").textContent = progress.done ? "委托已完成" : `任务 ${Math.min(progress.index + 1, 4)} / 4`;
  $("sceneCaption").textContent = progress.done
    ? `${shop.resident} 的委托已经完成。你可以返回地图，也可以再次练习。`
    : shop.story;
  $("stepList").innerHTML = questionsByShop[shop.id].map((question, index) => {
    const done = progress.correctIds.includes(question.id);
    const active = !progress.done && index === progress.index;
    return `<li class="step ${done ? "done" : ""} ${active ? "active" : ""}"><span class="dot">${done ? "✓" : index + 1}</span><span>${question.title}</span></li>`;
  }).join("");
  $("progressText").textContent = `${progress.done ? 4 : progress.correctIds.length} / 4`;
}

function renderMaterial(material) {
  if (!material) return "";
  if (material.type === "receipt") {
    return `<div class="material"><h4>${material.title}</h4>${material.rows.map(row => `<div class="material-row"><span>${row.label}</span><span>${row.value}</span></div>`).join("")}</div>`;
  }
  if (material.type === "draft") {
    return `<div class="material draft"><h4>${material.title}</h4>${material.lines.map(line => `<div>${line}</div>`).join("")}</div>`;
  }
  return `<div class="material ${material.type === "travelInfo" ? "travelInfo" : ""}"><h4>${material.title}</h4>${material.lines.map(line => `<div>${line}</div>`).join("")}</div>`;
}

function renderInputs(question, answer, locked) {
  const disabled = locked ? "disabled" : "";
  if (question.type === "single") {
    return `<div class="choices">${question.options.map(option => {
      const selected = answer === option.id;
      const correct = locked && option.id === question.correctAnswer;
      const wrong = locked && selected && option.id !== question.correctAnswer;
      return `<button class="choice ${selected ? "selected" : ""} ${correct ? "correct" : ""} ${wrong ? "wrong" : ""}" data-option="${option.id}" ${disabled}><b>${option.id}.</b> ${option.text}${correct ? '<span class="check">✓</span>' : ""}</button>`;
    }).join("")}</div>`;
  }
  if (question.type === "multi") {
    const selected = Array.isArray(answer) ? answer : (answer && Array.isArray(answer.ids) ? answer.ids : []);
    let html = `<div class="choices">${question.options.map(option => `<button class="choice ${selected.includes(option.id) ? "selected" : ""}" data-multi="${option.id}" ${disabled}><b>${selected.includes(option.id) ? "☑" : "☐"}</b> ${option.text}</button>`).join("")}</div>`;
    if (question.totalAnswer !== undefined) {
      html += `<label class="field-label" style="margin-top:12px;">总价 Total</label><input class="text-input" id="totalInput" value="${answer && answer.total !== undefined ? answer.total : ""}" placeholder="e.g. 11" ${disabled} />`;
    }
    return html;
  }
  if (question.type === "receiptFix") {
    return question.fields.map(field => `<label class="write-line"><label>${field.label}</label><input data-field="${field.id}" value="${answer && answer[field.id] !== undefined ? answer[field.id] : ""}" placeholder="${field.placeholder}" ${disabled} /></label>`).join("");
  }
  if (question.type === "listWriting") {
    return question.wordFields.map((field, index) => `<label class="write-line"><label>${index + 1}. ${field.initial}_____</label><input data-field="${field.id}" value="${answer && answer[field.id] ? answer[field.id] : ""}" placeholder="type the word" ${disabled} /></label>`).join("")
      + `<label class="field-label" style="margin-top:12px;">${question.messageLabel} · ${question.messageMinWords}—${question.messageMaxWords} words</label><textarea class="small" id="messageInput" placeholder="Remember to bring..." ${disabled}>${answer && answer.message ? answer.message : ""}</textarea>`;
  }
  if (question.type === "multiText") {
    return question.fields.map(field => `<label class="field-label">${field.label}</label><input class="text-input" data-field="${field.id}" value="${answer && answer[field.id] ? answer[field.id] : ""}" placeholder="Write your answer..." ${disabled} />`).join("");
  }
  const isLong = question.type === "longWriting";
  return `${question.starter ? `<div class="starter"><b>句型支架</b><span>${question.starter}</span></div>` : ""}<textarea class="${isLong ? "" : "small"}" id="writingInput" placeholder="Write your answer in English..." ${disabled}>${answer || ""}</textarea>${question.minWords ? `<div class="hint">词数要求：${question.minWords}—${question.maxWords} 词 · 当前 <b id="wordCount">${wordCount(answer)}</b> 词</div>` : ""}`;
}

function renderHints(question, progress) {
  return `<div class="hint-tabs">${["S1", "S2", "S3"].map(level => `<button class="hint-tab ${progress.hint === level ? "active" : ""}" data-hint="${level}" ${progress.correctIds.includes(question.id) ? "disabled" : ""}>${level} ${level === "S1" ? "基础" : level === "S2" ? "进阶" : "挑战"}</button>`).join("")}</div>${progress.hint ? `<div class="hint-box"><b>${progress.hint}</b> · ${question.hints[progress.hint]}</div>` : `<div class="hint">点击一级提示查看。每题只能选择一级，不叠加。</div>`}`;
}

function renderQuestion() {
  const shop = currentShop();
  const progress = currentProgress();
  if (progress.done) return renderComplete();
  const question = currentQuestion();
  const locked = progress.correctIds.includes(question.id);
  const answer = progress.answers[question.id] !== undefined ? progress.answers[question.id] : (question.type === "multi" ? [] : question.type === "receiptFix" || question.type === "listWriting" || question.type === "multiText" ? {} : "");
  $("taskTag").textContent = `${question.id} · ${question.difficulty} · ${question.outputType}`;
  $("taskTitle").textContent = question.title;
  $("taskSubtitle").textContent = `${question.cognitiveAction} · ${shop.commission}`;
  $("taskBody").innerHTML = `
    <h3>${question.prompt}</h3>
    ${question.quote ? `<div class="quote">“${question.quote}”</div>` : ""}
    ${renderMaterial(question.material)}
    <div id="inputArea">${renderInputs(question, answer, locked)}</div>
    ${renderHints(question, progress)}`;
  $("speechBubble").classList.toggle("hidden", !question.quote);
  if (question.quote) {
    $("speechText").textContent = question.quote;
    $("speechTranslation").textContent = "点击按钮听英文，也可以直接阅读。";
  }
  $("feedback").textContent = locked ? "回答正确！点击“下一题”继续。" : progress.lastWrong ? "再检查一次，你可以修改答案后重新提交。" : "";
  $("feedback").className = "feedback " + (locked ? "good" : progress.lastWrong ? "bad" : "");
  $("mainAction").textContent = locked ? "下一题 →" : "提交答案";
  $("mainAction").disabled = false;
  bindQuestionEvents(question, progress);
}

function bindQuestionEvents(question, progress) {
  const locked = progress.correctIds.includes(question.id);
  if (!locked) {
    document.querySelectorAll("[data-option]").forEach(button => button.addEventListener("click", () => {
      progress.answers[question.id] = button.dataset.option;
      progress.lastWrong = false;
      saveState();
      renderQuestion();
    }));
    document.querySelectorAll("[data-multi]").forEach(button => button.addEventListener("click", () => {
      const current = selectedIds(question, progress);
      const id = button.dataset.multi;
      const next = current.includes(id) ? current.filter(item => item !== id) : [...current, id];
      const previous = progress.answers[question.id];
      progress.answers[question.id] = question.totalAnswer !== undefined ? { ids: next, total: previous && previous.total !== undefined ? previous.total : "" } : next;
      progress.lastWrong = false;
      saveState();
      renderQuestion();
    }));
    document.querySelectorAll("[data-field]").forEach(input => input.addEventListener("input", () => {
      const answer = progress.answers[question.id] && typeof progress.answers[question.id] === "object" && !Array.isArray(progress.answers[question.id]) ? progress.answers[question.id] : {};
      answer[input.dataset.field] = input.value;
      progress.answers[question.id] = answer;
      progress.lastWrong = false;
      saveState();
    }));
    const totalInput = $("totalInput");
    if (totalInput) totalInput.addEventListener("input", () => {
      const selected = selectedIds(question, progress);
      progress.answers[question.id] = { ids: selected, total: totalInput.value };
      progress.lastWrong = false;
      saveState();
    });
    const messageInput = $("messageInput");
    if (messageInput) messageInput.addEventListener("input", () => {
      const answer = progress.answers[question.id] && typeof progress.answers[question.id] === "object" && !Array.isArray(progress.answers[question.id]) ? progress.answers[question.id] : {};
      answer.message = messageInput.value;
      progress.answers[question.id] = answer;
      progress.lastWrong = false;
      saveState();
    });
    const writingInput = $("writingInput");
    if (writingInput) writingInput.addEventListener("input", () => {
      progress.answers[question.id] = writingInput.value;
      progress.lastWrong = false;
      saveState();
      const count = $("wordCount");
      if (count) count.textContent = wordCount(writingInput.value);
    });
    document.querySelectorAll("[data-hint]").forEach(button => button.addEventListener("click", () => {
      progress.hint = button.dataset.hint;
      saveState();
      renderQuestion();
    }));
  }
}

function selectedIds(question, progress) {
  const answer = progress.answers[question.id];
  if (Array.isArray(answer)) return answer;
  if (answer && Array.isArray(answer.ids)) return answer.ids;
  return [];
}

function evaluate(question, progress) {
  const raw = progress.answers[question.id];
  const text = typeof raw === "string" ? raw : "";
  if (question.acceptedAnswers) {
    if (question.type === "single" && question.acceptedAnswers.includes(raw)) return { ok: true };
    if (question.type === "multi" && question.acceptedAnswers.some(answer => sameSet(answer, selectedIds(question, progress)))) {
      if (question.totalAnswer === undefined || Number(raw && raw.total) === question.totalAnswer) return { ok: true };
      return { ok: false, feedback: question.totalErrorFeedback };
    }
    if ((question.type === "receiptFix" || question.type === "multiText") && question.acceptedAnswers.some(answer => Object.keys(answer).every(key => normalize(raw && raw[key]) === normalize(answer[key])))) return { ok: true };
    if (typeof text === "string" && question.acceptedAnswers.some(answer => normalize(answer) === normalize(text))) return { ok: true };
  }
  if (question.type === "single") {
    const path = question.errorPaths.find(item => item.match === raw);
    return { ok: false, feedback: path ? path.feedback : "这个选项不合适，请根据情境重新判断。" };
  }
  if (question.type === "multi") {
    const ids = selectedIds(question, progress);
    const path = question.errorPaths.find(item => Array.isArray(item.match) && sameSet(item.match, ids));
    if (question.totalAnswer !== undefined && sameSet(ids, question.correctAnswer) && Number(raw && raw.total) !== question.totalAnswer) return { ok: false, feedback: question.totalErrorFeedback };
    return { ok: false, feedback: path ? path.feedback : "请同时检查物品必要性、数量与预算。" };
  }
  if (question.type === "receiptFix") {
    const quantityCorrect = Number(raw && raw.quantity) === 1;
    const totalCorrect = Number(raw && raw.total) === 14;
    if (quantityCorrect && !totalCorrect) return { ok: false, feedback: "数量改对了，但总价仍需要改为 $14。" };
    if (!quantityCorrect && totalCorrect) return { ok: false, feedback: "总价改对了，但雨伞数量仍应为 1。" };
    return { ok: false, feedback: "请同时修改雨伞数量和总价。" };
  }
  if (question.type === "listWriting") {
    const words = question.wordFields.map(field => normalize(raw && raw[field.id]));
    const message = String(raw && raw.message || "");
    const count = wordCount(message);
    if (!words.every((word, index) => word === question.wordFields[index].answer)) return { ok: false, feedback: "三个物品词需要拼写正确，并分别以 t、u、m 开头。" };
    if (!message.trim()) return { ok: false, feedback: "请再写一句完整的英文提醒。" };
    if (count < question.messageMinWords || count > question.messageMaxWords) return { ok: false, feedback: `提醒句需要 ${question.messageMinWords}—${question.messageMaxWords} 个英文词。` };
    if (!includesAny(message, ["pack", "bring", "remember", "take"]) || !includesAny(message, ["towel", "umbrella", "map"])) return { ok: false, feedback: "提醒句需要说明携带或打包哪件物品。" };
    return { ok: true };
  }
  if (question.type === "multiText") {
    const luggage = normalize(raw && raw.luggage);
    const breakfast = normalize(raw && raw.breakfast);
    if (!luggage) return { ok: false, feedback: "请回答能否寄存行李。" };
    if (!breakfast) return { ok: false, feedback: "请回答早餐时间。" };
    if (!question.fields[0].keywords.some(keyword => luggage.includes(keyword))) return { ok: false, feedback: "行李问题需要给出肯定答复。" };
    if (!question.fields[1].keywords.every(keyword => breakfast.includes(keyword))) return { ok: false, feedback: "早餐时间是 7:00—9:00，请检查须知。" };
    return { ok: true };
  }
  if (question.id === "RES3") {
    if (!includesAny(text, ["extra", "one more", "additional"])) return { ok: false, feedback: "要说明是多收的一杯水，加上 extra。" };
    if (!includesAny(text, ["water"])) return { ok: false, feedback: "请指出具体错误：多收了一杯水。" };
    if (!includesAny(text, ["charge", "charged"])) return { ok: false, feedback: "请使用 charge / charged 说明收费问题。" };
    if (/\b(yesterday|last night)\b/i.test(text)) return { ok: false, feedback: "场景是当场核对，请使用现在时或 there seems to be。" };
    return { ok: true };
  }
  if (question.id === "RES4") {
    const noNuts = includesAny(text, ["no nuts", "don't add nuts", "without nuts", "do not add nuts"]);
    const hot = includesAny(text, ["hot", "serve the soup hot"]);
    if (!noNuts && !hot) return { ok: false, feedback: "请同时包含不要坚果和汤要是热的两个要点。" };
    if (!noNuts) return { ok: false, feedback: "请补充不要坚果的要求。" };
    if (!hot) return { ok: false, feedback: "请补充汤要是热的。" };
    return { ok: true };
  }
  if (question.id === "OUT1") {
    const conclusion = includesAny(text, ["not feasible", "not safe", "not a good idea", "change the plan", "should change", "easier route", "easier path"]);
    const reason = includesAny(text, ["rain", "slippery", "wet", "sunset", "fitness", "dark"]);
    if (!conclusion) return { ok: false, feedback: "请写出明确结论：原计划不可行或需要改路线。" };
    if (!reason) return { ok: false, feedback: "请说明至少一个具体原因，如天气、路线或日落时间。" };
    if (!includesAny(text, ["because", "so", "as", "since"])) return { ok: false, feedback: "请用 because 或 so 连接结论和原因。" };
    return { ok: true };
  }
  if (question.id === "OUT3") {
    const advice = includesAny(text, ["should take", "should bring", "should wear"]);
    const reason = includesAny(text, ["because", "since", "as"]);
    const weather = includesAny(text, ["rain", "rainy", "wet"]);
    if (!advice) return { ok: false, feedback: "请给出明确建议，如 You should take a raincoat." };
    if (!reason || !weather) return { ok: false, feedback: "because 后面需要接完整原因，并提到下雨。" };
    return { ok: true };
  }
  if (question.id === "HOT4") {
    if (!includesAny(text, ["welcome"])) return { ok: false, feedback: "请补充欢迎语 Welcome to Language Town。" };
    if (!includesAny(text, ["courtyard"])) return { ok: false, feedback: "请补充早餐地点 courtyard。" };
    const hasSeven = includesAny(text, ["7", "seven"]);
    const hasNine = includesAny(text, ["9", "nine"]);
    if (!hasSeven || !hasNine) return { ok: false, feedback: "请补充早餐时间 7—9 a.m.。" };
    return { ok: true };
  }
  if (question.id === "OUT4") {
    const count = wordCount(text);
    if (count < question.minWords || count > question.maxWords) return { ok: false, feedback: `词数需要为 ${question.minWords}—${question.maxWords}，当前 ${count} 词。` };
    if (!includesAny(text, ["rain", "rainy", "wet weather"])) return { ok: false, feedback: "请提到下午可能下雨。" };
    if (!includesAny(text, ["umbrella", "raincoat"])) return { ok: false, feedback: "请提醒携带 umbrella 或 raincoat。" };
    if (!includesAny(text, ["easier route", "easier path", "lower route"])) return { ok: false, feedback: "请建议改走简单路线。" };
    if (!includesAny(text, ["so", "because", "therefore", "as a result"])) return { ok: false, feedback: "请用 so 或 because 连接天气与路线建议。" };
    return { ok: true };
  }
  return { ok: false, feedback: "答案还不完整，请根据提示重新检查。" };
}

function submitAnswer() {
  const progress = currentProgress();
  const question = currentQuestion();
  if (progress.correctIds.includes(question.id)) return nextQuestion();
  const result = evaluate(question, progress);
  state.attempts.push({ questionId: question.id, shop: currentShop().id, correct: result.ok, answer: progress.answers[question.id] || "", at: new Date().toISOString() });
  if (!result.ok) {
    progress.lastWrong = true;
    saveState();
    $("feedback").textContent = result.feedback;
    $("feedback").className = "feedback bad";
    chime(false);
    return;
  }
  progress.lastWrong = false;
  if (!progress.correctIds.includes(question.id)) progress.correctIds.push(question.id);
  state.learnedWords = [...new Set([...state.learnedWords, ...(question.learning.words || [])])];
  state.learnedSentences = [...new Set([...state.learnedSentences, ...(question.learning.sentences || [])])];
  if (["shortWriting", "longWriting", "listWriting", "multiText", "receiptFix"].includes(question.outputType) || ["shortWriting", "longWriting", "listWriting", "multiText"].includes(question.type)) {
    const answer = progress.answers[question.id];
    state.writings.push({ questionId: question.id, title: question.title, answer: typeof answer === "string" ? answer : JSON.stringify(answer, null, 2), at: new Date().toISOString() });
  }
  saveState();
  chime();
  renderAll();
}

function nextQuestion() {
  const progress = currentProgress();
  const questions = questionsByShop[currentShop().id];
  if (progress.index < questions.length - 1) {
    progress.index += 1;
    progress.lastWrong = false;
    saveState();
    renderAll();
  } else {
    completeCommission();
  }
}

function completeCommission() {
  const shop = currentShop();
  const progress = currentProgress();
  if (!progress.rewarded) {
    state.coins += shop.reward.coins;
    state.xp += shop.reward.xp;
    state.hearts += shop.reward.hearts;
    state.prosperity += shop.reward.prosperity;
    state.supplies = Math.max(0, state.supplies - 10);
    state.tasks = [...new Set([...state.tasks, shop.commission])];
    state.badges = [...new Set([...state.badges, shop.badge])];
    while (state.xp >= state.level * 50 && state.level < 5) {
      state.xp -= state.level * 50;
      state.level += 1;
    }
    progress.rewarded = true;
    confetti();
  }
  progress.done = true;
  saveState();
  renderAll();
}

function renderComplete() {
  const shop = currentShop();
  $("taskTag").textContent = "✅ 委托完成";
  $("taskTitle").textContent = `${shop.commission} · 完成`;
  $("taskSubtitle").textContent = "语言任务、经营奖励和学习记录已全部保存。";
  $("taskBody").innerHTML = `<h3>感谢你的帮助！</h3><p class="lead">${shop.resident} 的委托已经完成。你学到的词汇、句型和表达已经收录到学习档案。</p><div class="reward-grid"><div class="reward"><b>+${shop.reward.coins}</b><span>金币</span></div><div class="reward"><b>+${shop.reward.xp}</b><span>经验</span></div><div class="reward"><b>+${shop.reward.hearts}</b><span>居民好感</span></div></div><div class="badge-card"><div class="badge-medal">🏅</div><div><b>${shop.badge}</b><small>完成“${shop.commission}”后获得</small></div></div><p class="lead">你可以返回小镇地图继续其他店铺，或再次练习本店题目。再次练习不会重复发放奖励。</p><button class="secondary-btn" id="replayShopBtn">↻ 再次练习本店</button>`;
  $("replayShopBtn").addEventListener("click", replayShop);
  $("speechBubble").classList.add("hidden");
  $("feedback").textContent = "委托已完成，学习档案已更新。";
  $("feedback").className = "feedback good";
  $("mainAction").textContent = "查看学习档案";
}

function restock() {
  if (state.coins < 20) return toast("金币不足，先完成居民委托吧。");
  if (state.supplies >= 100) return toast("补货储备已经满了。");
  state.coins -= 20;
  state.supplies = 100;
  saveState();
  renderStats();
  chime();
  toast("补货完成，储备已恢复至 100。");
}

function upgrade() {
  const cost = state.level * 150;
  if (state.level >= 5) return toast("小镇已经达到最高等级。");
  if (state.coins < cost) return toast(`还需要 ${cost - state.coins} 金币才能升级。`);
  state.coins -= cost;
  state.level += 1;
  state.prosperity += 20;
  saveState();
  renderStats();
  chime();
  toast(`小镇升级到 Lv.${state.level}！`);
}

function openArchive() {
  renderArchive();
  $("archiveModal").classList.remove("hidden");
}

function renderArchive() {
  document.querySelectorAll(".archive-tab").forEach(button => button.classList.toggle("active", button.dataset.tab === archiveTab));
  let html = "";
  if (archiveTab === "words") {
    html = state.learnedWords.length ? state.learnedWords.map(word => `<div class="archive-item"><b>${word}</b><small>已在居民委托中学习</small></div>`).join("") : `<div class="empty">完成题目后，单词会出现在这里。</div>`;
  } else if (archiveTab === "sentences") {
    html = state.learnedSentences.length ? state.learnedSentences.map(sentence => `<div class="archive-item"><b>${sentence}</b><small>实用英语句型</small></div>`).join("") : `<div class="empty">还没有句型记录。</div>`;
  } else if (archiveTab === "tasks") {
    html = state.tasks.length ? state.tasks.map(task => `<div class="archive-item"><b>${task}</b><small>已完成 · 语言小镇</small></div>`).join("") : `<div class="empty">还没有完成的委托。</div>`;
  } else if (archiveTab === "writings") {
    html = state.writings.length ? state.writings.slice().reverse().map(item => `<div class="archive-item"><b>${item.questionId} · ${item.title}</b><small>${item.answer}</small></div>`).join("") : `<div class="empty">完成写作或改错题后，答案会保存在这里。</div>`;
  } else {
    html = state.badges.length ? state.badges.map(badge => `<div class="archive-item"><b>🏅 ${badge}</b><small>语言小镇纪念徽章</small></div>`).join("") : `<div class="empty">完成居民委托可以获得徽章。</div>`;
  }
  $("archiveList").innerHTML = html;
}

function exportRecord() {
  const report = {
    project: "语言小镇 · Language Town",
    version: data.version,
    exportedAt: new Date().toISOString(),
    stats: { coins: state.coins, level: state.level, hearts: state.hearts, prosperity: state.prosperity, completedTasks: state.tasks.length },
    learnedWords: state.learnedWords,
    learnedSentences: state.learnedSentences,
    tasks: state.tasks,
    writings: state.writings,
    badges: state.badges,
    attempts: state.attempts
  };
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "language-town-learning-record.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function resetGame() {
  if (!confirm("确定要重新开始吗？金币、等级、题目进度和学习记录都会清空。")) return;
  localStorage.removeItem(STORAGE_KEY);
  state = defaultState();
  $("archiveModal").classList.add("hidden");
  showMap();
  renderAll();
  toast("新的小镇生活开始了。");
}

function replayShop() {
  const progress = currentProgress();
  if (!confirm("再次练习会清空本店题目进度，但不会扣除已获得的奖励。继续吗？")) return;
  state.progress[currentShop().id] = defaultProgress();
  saveState();
  renderAll();
}

function bindGlobalEvents() {
  $("homeBtn").addEventListener("click", showMap);
  $("mapBtn").addEventListener("click", showMap);
  $("archiveBtn").addEventListener("click", openArchive);
  $("resetBtn").addEventListener("click", resetGame);
  $("restockBtn").addEventListener("click", restock);
  $("upgradeBtn").addEventListener("click", upgrade);
  $("exportBtn").addEventListener("click", exportRecord);
  $("printBtn").addEventListener("click", () => window.print());
  $("listenBtn").addEventListener("click", () => speak($("speechText").textContent));
  $("mainAction").addEventListener("click", () => {
    if (currentProgress().done) return openArchive();
    submitAnswer();
  });
  document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => $(button.dataset.close).classList.add("hidden")));
  document.querySelectorAll(".archive-tab").forEach(button => button.addEventListener("click", () => {
    archiveTab = button.dataset.tab;
    renderArchive();
  }));
  document.querySelectorAll(".modal-backdrop").forEach(modal => modal.addEventListener("click", event => {
    if (event.target === modal) modal.classList.add("hidden");
  }));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") $("archiveModal").classList.add("hidden");
  });
}

async function init() {
  try {
    const response = await fetch("data/questions.json");
    if (!response.ok) throw new Error(`题库加载失败：${response.status}`);
    data = await response.json();
    questionsByShop = Object.fromEntries(data.shops.map(shop => [shop.id, data.questions.filter(question => question.shop === shop.id).sort((a, b) => a.order - b.order)]));
    const hashShop = window.location.hash.replace("#", "");
    if (data.shops.some(shop => shop.id === hashShop)) state.currentShop = hashShop;
    if (!state.currentShop) state.currentShop = "daily";
    bindGlobalEvents();
    renderMap();
    renderAll();
    $("loading").classList.add("hidden");
    if (!localStorage.getItem(STORAGE_KEY) && !hashShop) showMap();
  } catch (error) {
    $("loading").innerHTML = `<div class="loading-card"><b>页面加载失败</b><span>${error.message}</span><p style="max-width:420px;">请通过本地服务器打开项目，例如在项目目录运行 <code>python -m http.server 5173</code>，然后访问 <code>http://localhost:5173</code>。</p></div>`;
  }
}

init();
