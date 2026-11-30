    // ======================= ЭКРАН: бой =======================
    let game = null;
    const el = id => document.getElementById(id);

    function showScreen(id) {
      ["menu", "story", "capital", "trade", "arena", "arenashop", "tavern", "shop", "teacher", "hero", "levelup", "battle", "dungeon", "gates", "shopscene"].forEach(s => { el(s).hidden = (s !== id); });
      currentScreen = id;
      if (id === "menu") refreshMenu();
      updateHud();
    }

    // Постоянная панель здоровья: видна на всех экранах города, кроме героя (у него свои шкалы).
    let currentScreen = "menu";
    const HUD_SCREENS = ["capital", "trade", "arena", "arenashop", "tavern", "shop", "teacher", "levelup", "dungeon", "gates", "shopscene"];

    // Мана в панели: во время вылазки или подземелья это остаток, иначе полная.
    const hudMana = p => journey.dungeon ? journey.dungeon.mana : p.maxMana;

    function regenClock(p) {
      if (p.health >= p.maxHealth) return "";
      const seconds = regenSecondsHere();
      if (seconds === null) return "";
      const perHpMs = seconds * 1000 / p.maxHealth;
      const doneMs = Number.isFinite(p.regenAt) ? Math.max(0, Math.min(perHpMs, Date.now() - p.regenAt)) : 0; // уже накопленная часть текущего очка здоровья
      const sec = Math.max(1, Math.ceil(((p.maxHealth - p.health) * perHpMs - doneMs) / 1000));
      return `полное через ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    }

    function updateHud() {
      const hud = el("hud");
      const p = journey?.player;
      if (!p || !HUD_SCREENS.includes(currentScreen)) { hud.hidden = true; return; }
      hud.hidden = false;
      hud.replaceChildren();
      const hp = document.createElement("div");
      hp.className = "hud-hp";
      const top = document.createElement("div");
      top.className = "hud-hp-top";
      top.append(icon("heart", 16), document.createTextNode(`${p.health} / ${p.maxHealth}`));
      const clock = regenClock(p);
      if (clock) { const r = document.createElement("span"); r.className = "hud-regen"; r.textContent = clock; top.appendChild(r); }
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.innerHTML = `<div class="fill" style="width:${barPercent(p.health, p.maxHealth)}"></div>`;
      hp.append(top, bar);
      if (p.maxMana > 0) {
        const mtop = document.createElement("div");
        mtop.className = "hud-hp-top hud-mana-top";
        mtop.append(icon("flask", 16), document.createTextNode(`${hudMana(p)} / ${p.maxMana}`));
        const mbar = document.createElement("div");
        mbar.className = "bar";
        mbar.innerHTML = `<div class="fill manafill" style="width:${barPercent(hudMana(p), p.maxMana)}"></div>`;
        hp.append(mtop, mbar);
      }
      hud.append(hp, chip(`ур. ${p.level}`, "gold", "level"), chip(formatMoney(p.copper), "gold", "coin"));
      const path = pathNameOf(p);
      if (path) hud.append(chip(path, "dim", p.classKey === "mage" ? "flask" : "shield"));
    }

    // Раз в секунду: здоровье подрастает само, панель и экран героя показывают это без перехода между экранами.
    setInterval(() => {
      const p = journey?.player;
      if (!p || journey.phase !== "capital" || !(HUD_SCREENS.includes(currentScreen) || currentScreen === "hero")) return; // в бою здоровье не восстанавливается
      const before = p.health;
      syncRegen(p);
      if (p.health !== before) saveGame("capital");
      if (currentScreen === "hero") {
        el("hero-hp").textContent = `${p.health} / ${p.maxHealth}${regenClock(p) ? " · " + regenClock(p) : ""}`;
        el("hero-hp-liquid").style.setProperty("--fill", barPercent(p.health, p.maxHealth));
      } else updateHud();
    }, 1000);

    function refreshHealth() {
      el("player-health").textContent = game.player.health;
      el("bot-health").textContent = game.bot.health;
      el("player-bar").style.width = (game.player.health / game.player.maxHealth * 100) + "%";
      el("bot-bar").style.width = (game.bot.health / game.bot.maxHealth * 100) + "%";
      const hasMana = game.player.maxMana > 0;
      el("player-mana-row").hidden = !hasMana;
      if (hasMana) {
        el("player-mana").textContent = game.player.mana;
        el("player-mana-max").textContent = game.player.maxMana;
        el("player-mana-bar").style.width = (game.player.mana / game.player.maxMana * 100) + "%";
      }
      el("player-figure").classList.toggle("dead", game.player.health === 0);
      el("bot-figure").classList.toggle("dead", game.bot.health === 0);
    }

    function addLogLine(text, cssClass) {
      const line = document.createElement("div");
      line.textContent = text;
      if (cssClass) line.className = cssClass;
      el("log").prepend(line);
    }

    // onFinish(outcome) решает, что показать после боя: на дороге, на арене и в подземелье это разные кнопки.
    let onBattleFinish = null;

    const armorLine = g => (armorTotal(g) > 0 ? ` · броня: ${armorTotal(g)}` : "");
    const dodgeLine = c => (c.dodge > 0 ? ` · уклонение: ${c.dodge}%` : "");
    // Шансы врага против этого героя: те же функции, что считает бой, поэтому число на экране не расходится с боем.
    const foeLine = (bot, player) => {
      const dodge = Math.round(dodgeChance(bot, player) * 10) / 10;
      const crit = Math.round(critChance(bot.strikeDamages[0], bot, player) * 10) / 10;
      const pen = bot.penetration ? ` · пробивание: ${Math.round(bot.penetration * 10) / 10}` : "";
      return ` · уворот: ${dodge}% · крит: ${crit}%${pen}`;
    };

    // Рисует врага целиком; вызывается в начале боя и когда на смену упавшему выходит следующий.
    function showBot(bot) {
      el("bot-name").textContent = bot.name;
      el("bot-max").textContent = bot.maxHealth;
      el("bot-gear-name").textContent = `${bot.gear.name} · урон за удар: ${damageText(bot)}${armorLine(bot.gear)}${foeLine(bot, game.player)}`;
      el("bot-figure").innerHTML = (CREATURES[bot.art] || PAINTED[bot.art]) ? creatureSvg(bot.art, true) : figureSvg(bot.gear, true);
    }

    function showAfterButton(label, handler) {
      const btn = el("after-btn");
      btn.textContent = label;
      btn.onclick = handler;
      btn.hidden = false;
    }
