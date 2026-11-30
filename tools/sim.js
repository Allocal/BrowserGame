// Симуляция баланса боёв: node tools/sim.js [бои на пару, по умолчанию 300]
// Загружает настоящие файлы игры (без экрана) и прогоняет бои героев разных путей и уровней против всех видов врагов.
// Для сравнения считает и старый бой с зонами (combat.js), пока он есть в коде: его числа подбирались замерами.
// Печатает процент побед героя; в скобках — среднее число ходов.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const FILES = ["data", "catalog", "items", "bonuses", "arena", "story-data", "hero", "stats", "combat", "skills", "intent-combat", "wild"];
const stub = { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] };
const ctx = vm.createContext({ console, Math, Date, document: stub, window: {}, localStorage: { getItem: () => null, setItem() {} } });
FILES.forEach(f => {
  const file = fs.existsSync(path.join(ROOT, "js", f + ".js")) ? path.join(ROOT, "js", f + ".js") : null;
  if (file) vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: file });
});

const N = Number(process.argv[2]) || 300;

// Пробные числа без правки игры: TUNE='{"heroDamage":0.6}' меняет INTENT_TUNING,
// SKILLS='{"counter":{"heavy":{"deal":1}}}' меняет строки таблицы vs умений (только указанные поля).
if (process.env.TUNE) vm.runInContext(`Object.assign(INTENT_TUNING, ${process.env.TUNE})`, ctx);
// WILD='{"leader":{"dmg":1.4}}' меняет множители лесных врагов (WILD_ENEMIES в wild.js).
if (process.env.WILD) vm.runInContext(`(() => { const t = ${process.env.WILD}; for (const k in t) Object.assign(WILD_ENEMIES[k], t[k]); })()`, ctx);
if (process.env.SKILLS) vm.runInContext(`(() => { const t = ${process.env.SKILLS};
  for (const k in t) for (const kind in t[k]) Object.assign(INTENT_SKILLS[k].vs[kind], t[k][kind]); })()`, ctx);

// Сам расчёт идёт внутри контекста игры: там видны её const-объявления.
const result = vm.runInContext(`(() => {
  const N = ${N};
  const LEVELS = [1, 3, 5, 8, 12];
  const KINDS = ["fighter", "wolf", "boar", "bandit", "leader", "boss"];

  // Типичный герой пути на уровне: очки характеристик (2 за уровень) делятся по пути, снаряжение из магазина своего уровня.
  const SPLITS = {
    warrior: { strength: 0.5, endurance: 0.5 },
    tank:    { strength: 0.4, endurance: 0.6 },
    damager: { strength: 0.6, endurance: 0.4 },
    evader:  { agility: 0.5, strength: 0.3, endurance: 0.2 },
    mage:    { intelligence: 0.6, endurance: 0.4 }
  };
  function hands(set, L) {
    const hi = L >= 5;
    if (set === "mage") return { mainHand: hi ? "greatStaff" : "staff" };
    if (set === "tank") return { mainHand: hi ? "steelSword" : "sword", offHand: "woodenShield" };
    if (set === "damager") return { mainHand: hi ? "steelSword" : "sword", offHand: hi ? "steelSword" : "sword" };
    if (set === "evader") return { mainHand: hi ? "steelKnife" : "knife", offHand: hi ? "steelKnife" : "knife" };
    return { mainHand: hi ? "steelSword" : "sword", offHand: "buckler" };
  }
  const armorFor = L => (L >= 5 ? { head: "ironHelm", chest: "chainmail", legs: "ironGreaves", boots: "ironBoots" }
                                : { head: "leatherCap", chest: "leatherJerkin", legs: "leatherPants", boots: "leatherBoots" });
  function makeHero(set, L) {
    const pts = 2 * (L - 1);
    const stats = { level: L, strength: BASE_STAT, endurance: BASE_STAT, agility: BASE_STAT, intelligence: BASE_STAT, classKey: set === "mage" ? "mage" : undefined };
    for (const s in SPLITS[set]) stats[s] += Math.round(pts * SPLITS[set][s]);
    const p = createHero("Герой", stats, { ...hands(set, L), ...armorFor(L) }, null);
    if (["tank", "damager", "evader"].includes(set)) p.direction = set;
    refreshDerived(p);
    p.health = p.maxHealth;
    return p;
  }

  // Враги: лесные — как в подземелье (уровень героя, сила 1), боец арены — равный по уровню, дорожные — как в истории.
  function makeFoe(kind, L) {
    if (kind === "boss") return createEnemy(makeWildEnemy("leader", L, 1, 0.85)); // вожак как босс леса (сила 0,85)
    if (["wolf", "boar", "bandit", "leader"].includes(kind)) return createEnemy(makeWildEnemy(kind, L));
    if (kind === "fighter") return createEnemy(arenaEnemyDef(generateFighter(L)));
    return createEnemy(JOURNEY.find(s => s.enemy?.kind === kind).enemy);
  }

  function intentFight(hero, foe, step) {
    const g = createIntentGame(hero, foe, foe.kind, {});
    let out = null;
    for (let i = 0; i < 300 && !out; i++) out = playIntentTurn(g, autoPickSkill(g, step)).outcome;
    return { win: out === "win", turns: g.turn };
  }
  function oldFight(hero, foe) {
    const g = createGame(hero, foe, []);
    let out = null;
    for (let i = 0; i < 300 && !out; i++) { const pick = autoPick(g); playTurn(g, pick.strikes, pick.blocks, false); out = getOutcome(g); }
    return { win: out === "win", turns: g.turn };
  }
  function rate(fight) {
    let wins = 0, turns = 0;
    for (let i = 0; i < N; i++) { const r = fight(); wins += r.win; turns += r.turns; }
    return Math.round(wins / N * 100) + "% (" + Math.round(turns / N) + ")";
  }

  const out = {};
  // Дорога: герой 1-го уровня без пути с тем снаряжением, что у него есть к этому бою.
  const ROAD = [
    ["dog", {}], ["wolf", { mainHand: "sword" }],
    ["bandit", { mainHand: "sword", offHand: "woodenShield", head: "leatherCap", chest: "leatherJerkin" }],
    ["banditChief", { mainHand: "sword", offHand: "woodenShield", head: "leatherCap", chest: "leatherJerkin", legs: "leatherPants", boots: "leatherBoots" }]
  ];
  out.road = {};
  for (const [kind, eq] of ROAD) {
    const mk = () => createHero("Герой", { level: 1, strength: BASE_STAT, endurance: BASE_STAT }, eq, null);
    out.road[kind] = { old: rate(() => oldFight(mk(), makeFoe(kind, 1))), new0: rate(() => intentFight(mk(), makeFoe(kind, 1), 0)), new2: rate(() => intentFight(mk(), makeFoe(kind, 1), 2)) };
  }
  // Арена и лес: каждый путь на каждом уровне.
  for (const kind of KINDS) {
    out[kind] = {};
    for (const set of Object.keys(SPLITS)) {
      out[kind][set] = LEVELS.map(L => "L" + L + " " + rate(() => oldFight(makeHero(set, L), makeFoe(kind, L))) + " → " + rate(() => intentFight(makeHero(set, L), makeFoe(kind, L), 1))).join("  ");
    }
  }
  return out;
})()`, ctx);

console.log("Дорога (герой ур. 1): старый бой | новый без знания | новый со знанием");
for (const k in result.road) console.log("  " + k.padEnd(12), result.road[k].old.padEnd(10), result.road[k].new0.padEnd(10), result.road[k].new2);
for (const kind of Object.keys(result).filter(k => k !== "road")) {
  console.log("");
  console.log(kind + ": старый → новый (знание 1)");
  for (const set in result[kind]) console.log("  " + set.padEnd(8), result[kind][set]);
}
