    // ======================= БОЙ ПО НАМЕРЕНИЯМ: логика (не знает про экран) =======================
    // Умения, наборы путей и ранги лежат в skills.js. Здесь приёмы врагов и расчёт хода.

    // Приёмы врагов. kind — тип, по которому герой выбирает ответ (fast, heavy, evasive); power — сила одного удара
    // относительно обычного удара врага; hits — сколько ударов за ход. stunned — не приём, а состояние после подножки: враг не бьёт.
    const MOVES = {
      // Волк и вожак
      flurry:     { name: "Быстрая серия",       kind: "fast",    power: 0.5, hits: 3 },
      pounce:     { name: "Тяжёлый прыжок",      kind: "heavy",   power: 1.8, hits: 1 },
      feint:      { name: "Увёртка и контрудар", kind: "evasive", power: 0.9, hits: 1 },
      // Собака
      dogSnap:    { name: "Частые укусы",        kind: "fast",    power: 0.5, hits: 3 },
      dogLunge:   { name: "Бросок с разбега",    kind: "heavy",   power: 1.7, hits: 1 },
      dogDodge:   { name: "Отскок и хватка",     kind: "evasive", power: 0.8, hits: 1 },
      // Кабан
      boarJabs:   { name: "Тычки клыками",       kind: "fast",    power: 0.5, hits: 3 },
      boarCharge: { name: "Таран",               kind: "heavy",   power: 2.0, hits: 1 },
      boarSwerve: { name: "Разворот и удар",     kind: "evasive", power: 0.9, hits: 1 },
      // Люди: разбойники и бойцы арены
      combo:      { name: "Серия ударов",        kind: "fast",    power: 0.5, hits: 3 },
      swing:      { name: "Сильный замах",       kind: "heavy",   power: 1.8, hits: 1 },
      parry:      { name: "Финт и контрудар",    kind: "evasive", power: 0.9, hits: 1 },
      stunned:    { name: "Лежит после подножки", kind: "stunned", power: 0,  hits: 0 }
    };

    // Какие приёмы есть у вида и с какими весами враг их выбирает (чем больше вес, тем чаще). Характер вида виден по весам:
    // собака суетится сериями, кабан таранит, люди хитрят финтами. Ключ — вид врага (bot.kind).
    const MONSTER_MOVES = {
      dog:         { dogSnap: 6, dogLunge: 2, dogDodge: 2 },
      wolf:        { flurry: 5, pounce: 3, feint: 2 },
      leader:      { flurry: 4, pounce: 4, feint: 2 },
      boar:        { boarJabs: 2, boarCharge: 6, boarSwerve: 2 },
      bandit:      { combo: 3, swing: 3, parry: 4 },
      banditChief: { combo: 4, swing: 2, parry: 4 },
      fighter:     { combo: 3, swing: 3, parry: 3 }
    };

    // Ручки баланса нового боя: множители урона героя и врага. Бой по намерениям должен идти дольше старого, иначе решать нечего.
    const INTENT_TUNING = { heroDamage: 0.4, enemyDamage: 0.4 };

    // Приём врага на этот ход: рулетка по весам. Прошлые ходы не учитываются: серии одинаковых приёмов такая же случайность, как серия уворотов.
    function pickMove(monsterKind) {
      const table = MONSTER_MOVES[monsterKind];
      const keys = Object.keys(table);
      return keys[weightedIndex(keys.map(key => table[key]))];
    }

    // Тяжёлый приём вида (для «Вызова»); если у вида его нет, обычный выбор.
    const heavyMoveOf = monsterKind => Object.keys(MONSTER_MOVES[monsterKind]).find(key => MOVES[key].kind === "heavy") ?? pickMove(monsterKind);

    // Тип приёма для таблицы vs умения: сбитый с ног враг открыт, как при тяжёлом замахе.
    const vsKind = moveKey => (MOVES[moveKey].kind === "stunned" ? "heavy" : MOVES[moveKey].kind);

    // Сколько очков прогресса получит умение за применение против этого приёма: больше, если ответ хороший (goodVs в паспорте умения).
    function skillPointsFor(skillKey, moveKey) {
      return INTENT_SKILLS[skillKey].goodVs?.includes(MOVES[moveKey].kind) ? SKILL_POINTS.good : SKILL_POINTS.use;
    }

    // Усиление умения от ранга в этом бою (0 у умений без рангов, например у удара посохом).
    const rankBonus = (game, skillKey) => rankPower(game.skillRanks[skillKey] ?? 1);

    // Средняя броня по четырём зонам: в бою по намерениям зон нет, поэтому броня считается одной цифрой.
    const meanArmor = c => c.gear.armor.reduce((a, b) => a + b, 0) / c.gear.armor.length;

    // Щит: каждое очко блока щита срезает ещё эту долю урона, когда воин защищается (у мага и без щита 0).
    const SHIELD_GUARD = 0.15;

    // Что враг делает герою за ход: приём game.move, ответ героя answerKey. Возвращает удары и общий урон.
    // Урон по герою считаем сразу, но здоровье меняет вызывающий код: так проще проверять расчёт отдельно от боя.
    function resolveEnemyMove(game, answerKey) {
      const move = MOVES[game.move];
      const skill = INTENT_SKILLS[answerKey];
      const answer = skill.vs[vsKind(game.move)];
      let take = answer.take;
      if (skill.role === "defense") {
        // Ранг защиты и щит срезают ещё больше урона; у остальных умений take не трогаем (они и не защищают).
        take *= 1 - rankBonus(game, answerKey);
        take *= 1 - SHIELD_GUARD * (game.player.gear.shield ?? 0);
      }
      const weaken = game.weakenTurns > 0 ? game.weakenFactor : 1;
      const profile = game.bot.strikeDamages[0];
      const hits = Array.from({ length: move.hits }, () => {
        const crit = Math.random() * 100 < critChance(profile, game.bot, game.player);
        const dodged = Math.random() * 100 < dodgeChance(game.player, game.bot);
        // Крит пробивает защиту: срез ответа (take) к нему не применяется (решение по умолчанию, см. документ).
        const raw = randInt(profile.min, profile.max) * INTENT_TUNING.enemyDamage * move.power * weaken * (crit ? (profile.critMult ?? CRIT_MULTIPLIER) : take);
        return { crit, dodged, damage: dodged ? 0 : reduceDamage(Math.round(raw), meanArmor(game.player)) };
      });
      return { hits, total: hits.reduce((sum, h) => sum + h.damage, 0) };
    }

    // Чем бьёт герой: заклинание — один профиль урона мага; оружие — профиль каждой руки (два клинка бьют дважды).
    const heroProfiles = (game, skill) => (skill.source === "spell" ? [game.player.spellDamage] : game.player.strikeDamages);

    // Что гасит удар героя: заклинание — сопротивление магии, оружие — средняя броня врага минус пробивание (Сила).
    const heroDefense = (game, skill) => (skill.source === "spell"
      ? (game.bot.magicResist ?? 0)
      : Math.max(0, meanArmor(game.bot) - (game.player.penetration ?? 0)));

    // Шанс, что воздействие сработало: база и крутизна кривой, сдвиг даёт разница характеристики героя (stat в паспорте)
    // и сопротивления цели: магии для заклинаний, защиты от крита (Выносливость) для приёмов оружием. Числа черновые.
    const EFFECT_BASE = 70;
    const EFFECT_K = 8;
    const RANK_EFFECT_POINTS = 20; // ранг воздействия как прибавка к характеристике: 5% силы ранга = одно очко (число черновое)

    // Что делает герой за ход: умение skillKey против приёма game.move. Возвращает свой удар и то, сработало ли воздействие.
    // Здоровье, ману и перезарядку, как и в resolveEnemyMove, меняет вызывающий код.
    function resolveHeroAction(game, skillKey) {
      const skill = INTENT_SKILLS[skillKey];
      const answer = skill.vs[vsKind(game.move)];
      const result = { damage: 0, crit: false, dodged: false, effectApplied: false, unit: 0 };
      const mult = INTENT_TUNING.heroDamage * (1 + rankBonus(game, skillKey));
      const profiles = heroProfiles(game, skill);
      // Средний урон одного хода без случайностей: от него считается кровотечение.
      result.unit = profiles.reduce((sum, pr) => sum + (pr.min + pr.max) / 2, 0) * mult;
      if (answer.deal > 0) {
        const parts = profiles.map(profile => {
          const crit = Math.random() * 100 < critChance(profile, game.player, game.bot);
          const dodged = Math.random() * 100 < dodgeChance(game.bot, game.player);
          const raw = randInt(profile.min, profile.max) * mult * (crit ? (profile.critMult ?? CRIT_MULTIPLIER) : 1) * answer.deal;
          return { crit, dodged, damage: dodged ? 0 : reduceDamage(Math.round(raw), heroDefense(game, skill)) };
        });
        result.damage = parts.reduce((sum, x) => sum + x.damage, 0);
        result.crit = parts.some(x => x.crit && !x.dodged);
        result.dodged = parts.every(x => x.dodged);
      }
      if (skill.effect) {
        const power = Math.max(0, statOf(game.player, skill.effect.stat) - BASE_STAT) + rankBonus(game, skillKey) * RANK_EFFECT_POINTS;
        const resist = skill.source === "spell" ? (game.bot.magicResist ?? 0) : (game.bot.critResist ?? 0);
        result.effectApplied = Math.random() * 100 < chanceOf(EFFECT_BASE, power - resist, EFFECT_K);
      }
      return result;
    }

    // Новый бой по намерениям. move — приём врага на текущий ход (его видно игроку, насколько позволяет знание);
    // skillSet — умения героя в слотах, fallback — запасное (или null); skillRanks — ранги умений ({ arrow: 2, ... }), растут прямо в бою;
    // weakenTurns и weakenFactor — действующее ослабление; bleed — кровотечение врага; nextMove — приём, навязанный на следующий ход
    // (подножка, вызов); cooldowns — сколько ходов ещё недоступно каждое умение.
    function createIntentGame(player, bot, monsterKind, skillRanks = {}) {
      player.mana = player.startMana ?? player.maxMana ?? 0; // как в старом бое: полная мана, кроме вылазки
      const setKey = skillSetKey(player);
      return {
        player, bot, monsterKind, move: pickMove(monsterKind), turn: 0,
        skillSet: [...SKILL_SETS[setKey]], fallback: SKILL_FALLBACK[setKey] ?? null, skillRanks: { ...skillRanks },
        weakenTurns: 0, weakenFactor: 1, bleed: { turns: 0, damage: 0 }, nextMove: null, cooldowns: {}
      };
    }

    // Умения, которые герой может выбрать в этом бою: набор и запасное.
    const battleSkills = game => (game.fallback ? [...game.skillSet, game.fallback] : game.skillSet);

    // Можно ли применить умение: оно не на перезарядке и хватает маны. Запасное — только когда ни одно из набора нельзя.
    const skillReadyNow = (game, skillKey) =>
      (game.cooldowns[skillKey] ?? 0) === 0 && game.player.mana >= INTENT_SKILLS[skillKey].cost;
    const canUseSkill = (game, skillKey) => INTENT_SKILLS[skillKey].role === "fallback"
      ? !game.skillSet.some(key => skillReadyNow(game, key))
      : skillReadyNow(game, skillKey);

    // Один ход: герой применяет умение, враг делает свой приём. Оба результата считаются до применения урона,
    // поэтому упавший за ход враг всё равно успевает ударить (как в старом бое: оба ходят одновременно).
    function playIntentTurn(game, skillKey) {
      const skill = INTENT_SKILLS[skillKey];
      const movePlayed = game.move;
      const hero = resolveHeroAction(game, skillKey);
      const enemy = resolveEnemyMove(game, skillKey);

      // Кровотечение с прошлых ходов идёт вместе с ударом этого хода; новое начнёт течь со следующего.
      const bleedDamage = game.bleed.turns > 0 ? game.bleed.damage : 0;
      if (game.bleed.turns > 0) game.bleed.turns -= 1;

      game.bot.health = Math.max(0, game.bot.health - hero.damage - bleedDamage);
      game.player.health = Math.max(0, game.player.health - enemy.total);

      // Мана: цена умения, затем немного возвращается каждый ход (BALANCE_MANA из data.js). У воина маны нет.
      if (game.player.maxMana > 0) game.player.mana = Math.min(game.player.maxMana, game.player.mana - skill.cost + BALANCE_MANA.regen);

      // Перезарядки: применённое умение уходит на перезарядку, остальные приближаются к готовности.
      for (const key of battleSkills(game)) {
        game.cooldowns[key] = key === skillKey ? skill.cooldown : Math.max(0, (game.cooldowns[key] ?? 0) - 1);
      }

      // Ослабление: сначала отсчитываем ход уже действующего, затем накладываем новое (оно начнёт действовать со следующего хода).
      if (game.weakenTurns > 0) game.weakenTurns -= 1;
      if (hero.effectApplied) {
        const fx = skill.effect;
        if (fx.weaken) { game.weakenTurns = fx.turns; game.weakenFactor = fx.weaken; }
        if (fx.bleed) game.bleed = { turns: fx.turns, damage: Math.max(1, reduceDamage(Math.round(hero.unit * fx.bleed), 0)) };
        if (fx.stun) game.nextMove = "stunned";
        if (fx.taunt) game.nextMove = heavyMoveOf(game.monsterKind);
      }

      game.turn += 1;
      const outcome = getOutcome(game);
      if (!outcome) { // приём на следующий ход: навязанный (подножка, вызов) или обычный
        game.move = game.nextMove ?? pickMove(game.monsterKind);
        game.nextMove = null;
      }
      return { movePlayed, hero, enemy, bleedDamage, outcome };
    }

    // Знание о врагах: три счётчика очков. species: по виду (волки), family: по семейству (звери), general: общий навык.
    // Каждая победа добавляет по очку во все три; при чтении они складываются с весами: вид действует полностью, семейство слабее, общий навык ещё слабее.
    // ENEMY_INFO: к какому семейству относится вид и насколько он сложен для чтения (чем больше, тем выше ступень нужна, чтобы его читать).
    // Сложность: собака простая (тип приёма видно сразу), вожак и главарь хитрее своих видов.
    const ENEMY_INFO = {
      dog:         { family: "beast", difficulty: 0 },
      wolf:        { family: "beast", difficulty: 1 },
      leader:      { family: "beast", difficulty: 2 },
      boar:        { family: "beast", difficulty: 1 },
      bandit:      { family: "human", difficulty: 1 },
      banditChief: { family: "human", difficulty: 2 },
      fighter:     { family: "human", difficulty: 1 }
    };
    const KNOWLEDGE_WEIGHTS = { species: 1, family: 0.3, general: 0.1 };
    const KNOWLEDGE_MAX = 10;
    const KIND_HINTS = { fast: "Готовит быстрые удары", heavy: "Готовит тяжёлый удар", evasive: "Готовится увернуться" };

    // Сколько очков нужно для ступени n: растёт квадратично, поэтому от 9-й к 10-й путь намного длиннее, чем от 0-й к 1-й (числа черновые).
    const knowledgeCost = n => Math.round(2 * n * n);

    // Очки знания против врага этого вида: три счётчика с весами.
    function knowledgePoints(knowledge, monsterKind) {
      const family = ENEMY_INFO[monsterKind].family;
      return (knowledge.species[monsterKind] ?? 0) * KNOWLEDGE_WEIGHTS.species
        + (knowledge.family[family] ?? 0) * KNOWLEDGE_WEIGHTS.family
        + knowledge.general * KNOWLEDGE_WEIGHTS.general;
    }

    // Ступень (0–10) и прогресс к следующей в процентах.
    function knowledgeRank(knowledge, monsterKind) {
      const points = knowledgePoints(knowledge, monsterKind);
      let rank = 0;
      while (rank < KNOWLEDGE_MAX && points >= knowledgeCost(rank + 1)) rank += 1;
      if (rank === KNOWLEDGE_MAX) return { rank, percent: 100 };
      const from = knowledgeCost(rank);
      const percent = Math.floor((points - from) / (knowledgeCost(rank + 1) - from) * 100);
      return { rank, percent };
    }

    // Что игрок видит о приёмах: 0 только намёк, 1 тип приёма, 2 сам приём. Зависит от ступени знания и сложности вида.
    function knowledgeStep(knowledge, monsterKind) {
      const { rank } = knowledgeRank(knowledge, monsterKind);
      return Math.max(0, Math.min(2, rank - ENEMY_INFO[monsterKind].difficulty + 1));
    }

    // Что игрок видит о приёме врага на этой ступени: на 0 только намёк, на 1 тип приёма, на 2 сам приём.
    function intentHint(step, moveKey) {
      const move = MOVES[moveKey];
      if (step >= 2 || move.kind === "stunned") return move.name; // сбитого с ног видно и без знания
      if (step === 1) return KIND_HINTS[move.kind];
      return "Что-то задумал…";
    }

    // Победа над врагом добавляет очко во все три счётчика.
    function recordKnowledge(knowledge, monsterKind) {
      const family = ENEMY_INFO[monsterKind].family;
      knowledge.species[monsterKind] = (knowledge.species[monsterKind] ?? 0) + 1;
      knowledge.family[family] = (knowledge.family[family] ?? 0) + 1;
      knowledge.general += 1;
    }

    // Знание из сохранения: только известные виды и семейства, целые неотрицательные числа. Старый формат { wolf: 3 } (победы по виду)
    // переносится в вид, семейство и общий навык, как если бы эти победы шли по новым правилам.
    function cleanKnowledge(raw) {
      const num = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
      const out = { species: {}, family: {}, general: num(raw?.general) };
      const families = Object.values(ENEMY_INFO).map(info => info.family);
      for (const kind in ENEMY_INFO) {
        const n = num(raw?.species?.[kind]);
        if (n) out.species[kind] = n;
        const old = raw && !raw.species ? num(raw[kind]) : 0; // старый формат
        if (old) {
          out.species[kind] = old;
          out.family[ENEMY_INFO[kind].family] = (out.family[ENEMY_INFO[kind].family] ?? 0) + old;
          out.general += old;
        }
      }
      for (const family of families) {
        const n = num(raw?.family?.[family]);
        if (n) out.family[family] = n;
      }
      return out;
    }


    // Автопилот боя по намерениям. Знает о враге ровно то, что знает герой (ступень step): вслепую бьёт атакой набора,
    // а при знании типа приёма выбирает умение с лучшим ответом по таблице vs. noise — доля ошибочных ходов:
    // хороший игрок вручную немного лучше (числа черновые).
    const INTENT_AUTO = { noise: 0.1, lowHealth: 0.3, threat: { fast: 1.0, heavy: 1.2, evasive: 0.6, stunned: 0 }, controlBonus: 0.4 };

    // Насколько умение хорошо против типа приёма: свой удар плюс сбережённое здоровье (с весом опасности приёма),
    // плюс немного за воздействие, если оно ещё не действует.
    function autoScore(game, key, kind) {
      const skill = INTENT_SKILLS[key];
      const vs = skill.vs[kind === "stunned" ? "heavy" : kind];
      const effectIdle = skill.effect && !(skill.effect.weaken && game.weakenTurns > 0) && !(skill.effect.bleed && game.bleed.turns > 0);
      return vs.deal + (1 - vs.take) * INTENT_AUTO.threat[kind] + (effectIdle ? INTENT_AUTO.controlBonus : 0);
    }

    function autoPickSkill(game, step) {
      const usable = battleSkills(game).filter(key => canUseSkill(game, key));
      if (usable.length === 0) return null;
      if (Math.random() < INTENT_AUTO.noise) return usable[Math.floor(Math.random() * usable.length)];
      const byRole = role => usable.find(key => INTENT_SKILLS[key].role === role);
      if (game.player.health / game.player.maxHealth < INTENT_AUTO.lowHealth && byRole("defense")) return byRole("defense");
      if (step < 1 && MOVES[game.move].kind !== "stunned") return byRole("attack") ?? usable[0];
      const kind = MOVES[game.move].kind;
      return usable.reduce((best, key) => (autoScore(game, key, kind) > autoScore(game, best, kind) ? key : best));
    }
