    // ======================= УМЕНИЯ БОЯ ПО НАМЕРЕНИЯМ: таблица, наборы путей, ранги =======================
    // Дизайн и принципы: docs/skills-design.md. Новое умение = одна запись в INTENT_SKILLS; бой и экраны берут всё отсюда.

    // Паспорт умения:
    //   role — роль слота (attack, defense, control; fallback — запасное, когда больше ничего нельзя);
    //   source — чем бьёт: spell (урон заклинания, гасит сопротивление магии) или weapon (урон оружия, гасит броня);
    //   cost — мана (у воина 0), cooldown — сколько ходов ждать после применения;
    //   vs — что происходит против каждого типа приёма врага: take — доля входящего урона, deal — доля своего удара;
    //   goodVs — против каких типов это хороший ответ (за него больше очков ранга);
    //   effect — воздействие, срабатывает с проверкой (см. resolveHeroAction): weaken (враг слабее бьёт), bleed (урон по ходам),
    //            stun (враг пропускает следующий ход), taunt (враг следующим ходом бьёт тяжело). stat — от какой характеристики шанс.
    // Универсальные умения (наборы путей) не должны проваливаться ни против одного типа: у атаки нет deal 0 (принцип автора).
    // Все числа черновые, настраиваются симуляцией.
    const INTENT_SKILLS = {
      // ----- Маг -----
      arrow:     { name: "Магическая стрела", role: "attack", source: "spell", cost: 4, cooldown: 0,
        hint: "Бьёт в полную силу. По увёртливому врагу вполсилы: стрела доводится до цели.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 1 }, heavy: { take: 1.0, deal: 1 }, evasive: { take: 1.0, deal: 0.5 } } },
      barrier:   { name: "Барьер", role: "defense", source: "spell", cost: 3, cooldown: 0,
        hint: "Почти гасит один тяжёлый удар и контрудар, серию слабо. Бьёт слабо.",
        goodVs: ["heavy", "evasive"],
        vs: { fast: { take: 0.8, deal: 0.4 }, heavy: { take: 0.1, deal: 0.4 }, evasive: { take: 0.2, deal: 0 } } },
      timidity:  { name: "Робость", role: "control", source: "spell", cost: 8, cooldown: 4,
        hint: "Враг слабее бьёт 3 хода. Сам ход ты не бьёшь.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 0 }, heavy: { take: 1.0, deal: 0 }, evasive: { take: 1.0, deal: 0 } },
        effect: { weaken: 0.7, turns: 3, stat: "intelligence" } },
      // Особое умение (стихия лёд): пока не входит в набор, ждёт дополнительного слота перед подземельем.
      frostBolt: { name: "Ледяная стрела", role: "attack", source: "spell", cost: 4, cooldown: 0, special: true,
        hint: "Бьёт в полную силу. Мимо, если враг уходит от удара.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 1 }, heavy: { take: 1.0, deal: 1 }, evasive: { take: 1.0, deal: 0 } } },
      // Запасное умение мага: доступно только когда ни на одно заклинание не хватает маны (иначе бой с пустой маной встал бы).
      staffHit:  { name: "Удар посохом", role: "fallback", source: "spell", cost: 0, cooldown: 0,
        hint: "Слабый удар без маны. Доступен, только когда маны не хватает.",
        vs: { fast: { take: 1.0, deal: 0.25 }, heavy: { take: 1.0, deal: 0.25 }, evasive: { take: 1.0, deal: 0.1 } } },

      // ----- Воин без пути (дорога в столицу) -----
      strike:    { name: "Удар", role: "attack", source: "weapon", cost: 0, cooldown: 0,
        hint: "Обычный удар оружием. По увёртливому врагу вполсилы.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 1 }, heavy: { take: 1.0, deal: 1 }, evasive: { take: 1.0, deal: 0.5 } } },
      block:     { name: "Блок", role: "defense", source: "weapon", cost: 0, cooldown: 0,
        hint: "Принимает тяжёлый удар на защиту, серию держит хуже. Бьёт слабо.",
        goodVs: ["heavy", "evasive"],
        vs: { fast: { take: 0.6, deal: 0.3 }, heavy: { take: 0.2, deal: 0.3 }, evasive: { take: 0.3, deal: 0.1 } } },
      shove:     { name: "Толчок", role: "control", source: "weapon", cost: 0, cooldown: 3,
        hint: "Сбивает врагу ритм: он слабее бьёт 2 хода. Бьёт слабо.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 0.3 }, heavy: { take: 1.0, deal: 0.3 }, evasive: { take: 1.0, deal: 0.2 } },
        effect: { weaken: 0.75, turns: 2, stat: "strength" } },

      // ----- Воин-танк -----
      shieldBash: { name: "Удар щитом", role: "attack", source: "weapon", cost: 0, cooldown: 0,
        hint: "Чуть слабее обычного удара, но задевает и увёртливого врага.",
        goodVs: ["evasive"],
        vs: { fast: { take: 1.0, deal: 0.9 }, heavy: { take: 1.0, deal: 0.9 }, evasive: { take: 1.0, deal: 0.9 } } },
      wall:      { name: "Глухая защита", role: "defense", source: "weapon", cost: 0, cooldown: 0,
        hint: "Неплохо держит любой приём, даже серию. Сам не бьёшь.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 0.3, deal: 0 }, heavy: { take: 0.2, deal: 0 }, evasive: { take: 0.25, deal: 0 } } },
      taunt:     { name: "Вызов", role: "control", source: "weapon", cost: 0, cooldown: 3,
        hint: "Злит врага: следующим ходом он бьёт тяжело, а это легко принять на защиту.",
        goodVs: ["fast", "evasive"],
        vs: { fast: { take: 1.0, deal: 0.3 }, heavy: { take: 1.0, deal: 0.3 }, evasive: { take: 1.0, deal: 0.3 } },
        effect: { taunt: true, stat: "strength" } },

      // ----- Воин-дамагер -----
      doubleStrike: { name: "Двойной удар", role: "attack", source: "weapon", cost: 0, cooldown: 0,
        hint: "Удар обеими руками в полную силу. По увёртливому врагу слабо.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 1.0 }, heavy: { take: 1.0, deal: 1.0 }, evasive: { take: 1.0, deal: 0.4 } } },
      counter:   { name: "Встречный удар", role: "defense", source: "weapon", cost: 0, cooldown: 0,
        hint: "Принимает часть удара и бьёт в ответ. Лучше всего против тяжёлого удара.",
        goodVs: ["heavy"],
        vs: { fast: { take: 0.8, deal: 0.5 }, heavy: { take: 0.5, deal: 0.9 }, evasive: { take: 0.6, deal: 0.3 } } },
      rend:      { name: "Рассечь", role: "control", source: "weapon", cost: 0, cooldown: 4,
        hint: "Удар вполсилы, рана кровоточит ещё 3 хода.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 0.5 }, heavy: { take: 1.0, deal: 0.5 }, evasive: { take: 1.0, deal: 0.3 } },
        effect: { bleed: 0.4, turns: 3, stat: "strength" } },

      // ----- Воин-уворот -----
      lunge:     { name: "Выпад", role: "attack", source: "weapon", cost: 0, cooldown: 0,
        hint: "Быстрый укол: чуть слабее обычного удара, зато достаёт увёртливого врага в полную силу.",
        goodVs: ["evasive"],
        vs: { fast: { take: 1.0, deal: 0.9 }, heavy: { take: 1.0, deal: 0.9 }, evasive: { take: 1.0, deal: 1.0 } } },
      sidestep:  { name: "Уход", role: "defense", source: "weapon", cost: 0, cooldown: 0,
        hint: "Уходишь с линии: тяжёлый удар почти мимо, серию наполовину. Бьёшь слабо.",
        goodVs: ["heavy"],
        vs: { fast: { take: 0.5, deal: 0.3 }, heavy: { take: 0.05, deal: 0.3 }, evasive: { take: 0.4, deal: 0.3 } } },
      trip:      { name: "Подножка", role: "control", source: "weapon", cost: 0, cooldown: 4,
        hint: "Враг падает и пропускает следующий ход. Бьёшь слабо.",
        goodVs: ["fast", "heavy"],
        vs: { fast: { take: 1.0, deal: 0.3 }, heavy: { take: 1.0, deal: 0.3 }, evasive: { take: 1.0, deal: 0.3 } },
        effect: { stun: true, stat: "agility" } }
    };

    // Универсальные наборы: три слота-роли (атака, защита, контроль). Ключ — класс мага или направление воина;
    // warrior — воин, пока не выбрал направление.
    const SKILL_SETS = {
      mage:    ["arrow", "barrier", "timidity"],
      warrior: ["strike", "block", "shove"],
      tank:    ["shieldBash", "wall", "taunt"],
      damager: ["doubleStrike", "counter", "rend"],
      evader:  ["lunge", "sidestep", "trip"]
    };
    // Запасное умение набора, когда ни одно из трёх нельзя применить (у воина такого не бывает: у него нет маны).
    const SKILL_FALLBACK = { mage: "staffHit" };

    const skillSetKey = p => (p.classKey === "mage" ? "mage" : (SKILL_SETS[p.direction] ? p.direction : "warrior"));
    const heroSkillSet = p => SKILL_SETS[skillSetKey(p)];

    // ======================= РАНГИ =======================
    // Ранг умения считается из накопленных очков; хранятся только очки, чтобы ранг и очки не могли разойтись.
    const SKILL_WALL = 7; // до этого ранга умение растёт само, дальше нужен учитель (стена одна для всех, решение автора)

    // Очки за одно применение умения в бою: обычное и «хороший ответ» на приём врага (решение автора: чтение намерений ценнее спама).
    const SKILL_POINTS = { use: 1, good: 2 };

    // Сколько очков нужно накопить, чтобы получить этот ранг: первый бесплатный, дальше растёт квадратично (числа черновые).
    const skillCost = rank => 10 * (rank - 1) ** 2;

    // Ранг и прогресс к следующему в процентах. cap — потолок ранга: пока стена, позже учитель передаст сюда больше.
    function skillRank(points, cap = SKILL_WALL) {
      let rank = 1;
      while (rank < cap && points >= skillCost(rank + 1)) rank += 1;
      if (rank === cap) return { rank, percent: 100 };
      const from = skillCost(rank);
      const percent = Math.floor((points - from) / (skillCost(rank + 1) - from) * 100);
      return { rank, percent };
    }

    // Сила ранга: каждый ранг выше первого усиливает умение на эту долю (числа черновые, настраиваются симуляцией).
    // Атака бьёт сильнее, защита сильнее гасит урон, воздействие чаще срабатывает.
    const SKILL_RANK_STEP = 0.05;
    const rankPower = rank => SKILL_RANK_STEP * (rank - 1);

    // Умения с рангами: все, кроме запасных.
    const RANKED_SKILLS = Object.keys(INTENT_SKILLS).filter(key => INTENT_SKILLS[key].role !== "fallback");

    // Очки умений из сохранения: только известные умения, целые неотрицательные числа. Старые сохранения без поля дают нули (ранг 1).
    // Назван skillPoints, потому что раньше поле skills занимали старые умения арены (в старых сохранениях оно ещё встречается).
    // Перенос: раньше универсальной атакой мага была ледяная стрела; её очки переходят магической стреле, если той ещё нет в сохранении.
    function cleanSkillPoints(raw) {
      const num = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
      const out = {};
      for (const key of RANKED_SKILLS) out[key] = num(raw?.[key]);
      if (raw && raw.arrow === undefined && num(raw.frostBolt) > 0) {
        out.arrow = num(raw.frostBolt);
        out.frostBolt = 0;
      }
      return out;
    }
