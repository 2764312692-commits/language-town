import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(fs.readFileSync(path.join(root, "data/questions.json"), "utf8"));
const source = fs.readFileSync(path.join(root, "js/app.js"), "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(data.shops.length === 4, "应有 4 家店铺");
assert(data.questions.length === 16, "应有 16 道题");
for (const shop of data.shops) {
  const questions = data.questions.filter(question => question.shop === shop.id);
  assert(questions.length === 4, `${shop.id} 应有 4 道题`);
  for (const question of questions) {
    assert(["A2", "A2+", "B1"].includes(question.difficulty), `${question.id} 难度缺失`);
    assert(["选择", "改错", "口头产出", "书面产出"].includes(question.outputType), `${question.id} 产出类型不合法`);
    assert(question.hints.S1 && question.hints.S2 && question.hints.S3, `${question.id} 提示不完整`);
    assert(Array.isArray(question.errorPaths) && question.errorPaths.length > 0, `${question.id} 缺少错误路径`);
  }
}

const element = () => ({
  textContent: "",
  innerHTML: "",
  disabled: false,
  style: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  addEventListener() {},
  appendChild() {},
  remove() {},
  click() {}
});
const elements = new Map();
const documentMock = {
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement() { return element(); },
  body: { appendChild() {} }
};
const context = vm.createContext({
  console,
  document: documentMock,
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  window: { scrollTo() {}, print() {} },
  fetch: () => new Promise(() => {}),
  speechSynthesis: {},
  Blob,
  URL,
  setTimeout,
  clearTimeout,
  confirm: () => true,
  structuredClone,
  Date,
  Math,
  Object,
  Array,
  JSON,
  Set,
  Number,
  String,
  RegExp
});
vm.runInContext(source, context, { filename: "app.js" });
vm.runInContext(`
  data = ${JSON.stringify(data)};
  questionsByShop = Object.fromEntries(data.shops.map(shop => [shop.id, data.questions.filter(question => question.shop === shop.id).sort((a,b) => a.order - b.order)]));
  state = defaultState();
`, context);

function check(id, answer, expected, label) {
  const result = vm.runInContext(`(() => {
    const q = data.questions.find(item => item.id === ${JSON.stringify(id)});
    state.currentShop = q.shop;
    state.progress[q.shop] = defaultProgress();
    state.progress[q.shop].answers[q.id] = ${JSON.stringify(answer)};
    return evaluate(q, state.progress[q.shop]);
  })()`, context);
  assert(result.ok === expected, `${id} ${label}: 期望 ${expected}，实际 ${result.ok}；${result.feedback || ""}`);
}

const correct = {
  DAY1: "B",
  DAY2: { ids: ["umbrella", "map"], total: "11" },
  DAY3: { quantity: "1", total: "14" },
  DAY4: { word1: "towel", word2: "umbrella", word3: "map", message: "Remember to bring your towel." },
  RES1: "B",
  RES2: "C",
  RES3: "You charged us for an extra glass of water.",
  RES4: "No nuts, please. Make sure the soup is hot.",
  HOT1: "D",
  HOT2: { luggage: "Yes, of course.", breakfast: "Breakfast is served from 7 to 9 a.m." },
  HOT3: "B",
  HOT4: "Dear Ms. Green, Welcome to Language Town. We hope you enjoy your stay. Breakfast is served in the courtyard from 7 to 9 a.m. The Hotel Team.",
  OUT1: "The original plan is not feasible. We should take the easier route because the path is wet and it may rain.",
  OUT2: ["raincoat", "map", "water"],
  OUT3: "You should take a raincoat because it may rain this afternoon.",
  OUT4: "It may rain this afternoon, so please take an umbrella. We should also take the easier route because the mountain path is wet and slippery."
};
for (const [id, answer] of Object.entries(correct)) check(id, answer, true, "正确答案");

check("DAY1", "A", false, "生硬拒绝");
check("DAY2", { ids: ["umbrella", "sunscreen"], total: "12" }, false, "缺少导航");
check("DAY2", { ids: ["umbrella", "map", "towel"], total: "17" }, false, "超预算");
check("DAY2", { ids: ["umbrella", "map"], total: "12" }, false, "总价算错");
check("DAY3", { quantity: "1", total: "20" }, false, "只改数量");
check("DAY4", { word1: "towel", word2: "umbrella", word3: "map", message: "Bring towel." }, false, "词数不足");
check("RES3", "We were charged yesterday.", false, "时态语域错误");
check("HOT2", { luggage: "Yes, of course.", breakfast: "" }, false, "漏答早餐");
check("HOT4", "Dear Ms. Green, Welcome. Breakfast is at seven. Language Town", false, "欢迎卡缺项");
check("OUT1", "因为下雨，所以改路线。", false, "中文产出");
check("OUT2", ["raincoat", "map", "water", "camera"], false, "超容量");
check("OUT4", "It may rain, please take an umbrella and choose the easier route.", false, "词数不足");

console.log("PASS: 4 shops, 16 questions, all correct paths and representative error paths validated.");
