    // ======================= СНАРЯЖЕНИЕ И ХАРАКТЕРИСТИКИ (не знает про экран) =======================
    // Из набора ключей предметов делает полное снаряжение: каждый слот — экземпляр или null.
    function fullEquipment(partial) {
      const eq = {};
      SLOTS.forEach(s => { eq[s.key] = partial[s.key] ? makeItem(partial[s.key]) : null; });
      return eq;
    }

    // Из надетого считаем удары каждой руки, броню, щит и названия. Всё остальное опирается на этот результат.
    function gearFromEquipment(eq, label) {
      const main = itemOf(eq.mainHand);
      const off = itemOf(eq.offHand);
      const offIsWeapon = off !== null && off.type === "weapon1h";
      const offIsShield = off !== null && off.type === "shield";

      // Первый удар делается основной рукой, второй (если есть) — второй рукой.
      const asHit = w => ({ min: w.dmg[0], max: w.dmg[1], crit: w.crit, strMult: w.type === "weapon2h" ? BALANCE.twoHandStrength : 1 });
      const hits = [asHit(main ?? FISTS)];
      if (offIsWeapon) hits.push(asHit(off));

      const names = [main?.name, off?.name].filter(Boolean);
      const armor = ARMOR_SLOTS.map(slot => (eq[slot] ? itemOf(eq[slot]).armor + instBonus(eq[slot], "armor") : 0));
      const armorPieces = [];
      ARMOR_SLOTS.forEach((slot, zone) => { if (eq[slot]) armorPieces.push({ zone, color: itemOf(eq[slot]).color }); });
      return {
        name: label ?? (names.length ? names.join(" + ") : "Без снаряжения"),
        hits, armor, armorPieces,
        shield: offIsShield ? off.guard : 0, // очки защиты щита: каждое срезает долю входящего урона (INTENT_TUNING.shieldGuard)
        mainShape: main ? main.shape : null,
        offShape: off ? off.shape : null
      };
    }

    // Всё, что считается из характеристик и надетого, пересчитывается здесь одним местом.
    function refreshDerived(p) {
      p.gear = gearFromEquipment(p.equipment, p.gearLabel);
      const direction = DIRECTIONS[p.direction];
      // Урон каждого удара: Сила (с учётом бонусов снаряжения) и плоская прибавка направления и снаряжения.
      const strength = statOf(p, "strength");
      const flatDamage = (direction ? direction.damageBonus : 0) + bonusOf(p, "damage");
      p.critMult = CRIT_MULTIPLIER + bonusOf(p, "critPower") / 100; // «+20% Сила крита» значит ×2.2 вместо ×2
      p.critRating = critRatingOf(p);
      p.critResist = critResistOf(p);
      const critVs = base => Math.round(chanceOf(base, p.critRating, CRIT_K) * 10) / 10; // для показа: шанс против цели без защиты от крита
      p.strikeDamages = p.gear.hits.map(h => ({ min: Math.round(strength * h.strMult) + flatDamage + h.min, max: Math.round(strength * h.strMult) + flatDamage + h.max, crit: critVs(h.crit), critBase: h.crit, critMult: p.critMult }));
      p.dodgeRating = dodgeRatingOf(p);
      p.accuracy = accuracyOf(p);
      p.penetration = penetrationOf(p);
      p.dodge = Math.round(chanceOf(DODGE_BASE, p.dodgeRating, DODGE_K) * 10) / 10; // для показа: шанс против врага без меткости
      if (direction && direction.armorBonus) p.gear.armor = p.gear.armor.map(a => a + direction.armorBonus);
      p.maxHealth = maxHealthOf(p);
      p.maxMana = maxManaOf(p);
      p.magicResist = magicResistOf(p);
      // Если сняли предмет с бонусом к здоровью, текущее здоровье не должно оставаться выше нового максимума.
      if (p.health > p.maxHealth) p.health = p.maxHealth;
      const spellBonus = (itemOf(p.equipment.mainHand)?.spellBonus ?? 0) + bonusOf(p, "spellPower");
      const intelligence = statOf(p, "intelligence");
      p.spellDamage = p.classKey === "mage"
        ? { min: SPELL.min + Math.round(intelligence * SPELL.intMult) + spellBonus, max: SPELL.max + Math.round(intelligence * SPELL.intMult) + spellBonus, crit: critVs(SPELL.crit), critBase: SPELL.crit, critMult: p.critMult }
        : null;
    }

    function createHero(name, stats, equipment, label) {
      const p = {
        name, level: stats.level, strength: stats.strength, endurance: stats.endurance, agility: stats.agility ?? BASE_STAT,
        attention: stats.attention ?? BASE_STAT,
        intelligence: stats.intelligence ?? BASE_STAT, classKey: CLASSES[stats.classKey] ? stats.classKey : "warrior",
        classChosen: false, spells: stats.classKey === "mage" ? ["arrow"] : [],
        equipment: fullEquipment(equipment), gearLabel: label ?? null,
        xp: 0, pendingPoints: 0, inventory: {}, items: [], stats: newStats(), direction: null, copper: 0, arena: newArenaState()
      };
      refreshDerived(p);
      p.health = p.maxHealth;
      return p;
    }

    function createEnemy(def) {
      const preset = PRESETS[def.gear];
      const gear = gearFromEquipment(fullEquipment(preset.equipment), preset.label);
      if (def.armor) {
        // Броню противника задаём числами, поэтому и рисунок строим по числам: тёмный цвет отличает её от кожаной брони героя.
        gear.armor = def.armor;
        gear.armorPieces = [];
        def.armor.forEach((a, zone) => { if (a > 0) gear.armorPieces.push({ zone, color: "#4a4f5c" }); });
      }
      return {
        // kind — вид врага для боя по намерениям (приёмы, знание)
        name: def.name, kind: def.kind ?? null, art: def.art ?? null, gear, dodgeRating: def.dodge ?? 0, accuracy: def.accuracy ?? 0, critRating: def.critRating ?? 0, critResist: def.critResist ?? 0, penetration: def.penetration ?? 0, magicResist: def.magicResist ?? 0,
        health: def.health, maxHealth: def.health,
        strikeDamages: gear.hits.map(() => ({ min: def.dmg[0], max: def.dmg[1], crit: def.crit ?? ENEMY_CRIT, critBase: def.crit ?? ENEMY_CRIT }))
      };
    }

    const rangeText = d => (d.min === d.max ? `${d.min}` : `${d.min}–${d.max}`);

    function damageText(p) {
      return p.strikeDamages.map(rangeText).join(" и ");
    }

    function critText(p) {
      return p.strikeDamages.map(d => `${d.crit}%`).join(" и ");
    }

    function armorCutPercent(armor) {
      return Math.round(armor / (armor + ARMOR_K) * 100);
    }

    // Броня одной цифрой: сумма брони всех вещей. В бою она гасит урон по средней (см. meanArmor в intent-combat.js).
    const armorTotal = gear => gear.armor.reduce((a, b) => a + b, 0);
    const armorCutOf = gear => armorCutPercent(armorTotal(gear) / gear.armor.length);
    // Доля урона, которую срезает щит (в процентах).
    const shieldCutOf = gear => Math.round(INTENT_TUNING.shieldGuard * (gear.shield ?? 0) * 100);

    // ----- смена снаряжения -----
    // Добавить в рюкзак по ключу шаблона: еда и трофеи — в стопки, снаряжение — отдельными экземплярами (обычной редкости).
    function addToInventory(p, key, count) {
      if (isStackable(key)) {
        p.inventory[key] = (p.inventory[key] ?? 0) + count;
        return;
      }
      for (let i = 0; i < count; i++) p.items.push(makeItem(key));
    }

    // Снять предмет из слота в рюкзак. Тот же самый экземпляр, со своей редкостью и бонусами, возвращается без изменений.
    function unequipSlot(p, slot) {
      const inst = p.equipment[slot];
      if (!inst) return;
      p.equipment[slot] = null;
      p.items.push(inst);
    }

    // Снять предмет. Если снимаем основную руку, а во второй лежит оружие, то оно переходит в основную:
    // иначе получилось бы оружие во второй руке при пустой основной.
    function unequipFromUi(p, slot) {
      const off = itemOf(p.equipment.offHand);
      unequipSlot(p, slot);
      if (slot === "mainHand" && off && off.type === "weapon1h") {
        p.equipment.mainHand = p.equipment.offHand;
        p.equipment.offHand = null;
      }
      refreshDerived(p);
    }

    // Маг не пользуется оружием и щитами (его сила в заклинаниях); броню носить может.
    // Посох только для мага; оружие и щиты только не для мага.
    const canUseItem = (p, item) => {
      const isMage = p.classKey === "mage";
      if (item.type === "staff") return isMage;
      if (item.type === "weapon1h" || item.type === "weapon2h" || item.type === "shield") return !isMage;
      return true;
    };

    // Убираем в рюкзак то, что классу не подходит (при смене класса и в старых сохранениях).
    function enforceClassGear(p) {
      ["mainHand", "offHand"].forEach(slot => { // оружие/щит мага и посох воина уходят в рюкзак
        const inst = p.equipment[slot];
        if (inst && !canUseItem(p, itemOf(inst))) unequipSlot(p, slot);
      });
    }

    // Надеть конкретный экземпляр из рюкзака. Экземпляр ищем по ссылке: два одинаковых меча — это два разных объекта.
    function equipItem(p, inst, slot) {
      const index = p.items.indexOf(inst);
      const item = itemOf(inst);
      if (index === -1 || !canUseItem(p, item)) return;
      p.items.splice(index, 1);

      if (item.type === "armor") {
        // Броня всегда идёт в своё место и не трогает руки.
        unequipSlot(p, item.slot);
        p.equipment[item.slot] = inst;
      } else if (item.type === "weapon2h") {
        unequipSlot(p, "mainHand");
        unequipSlot(p, "offHand");
        p.equipment.mainHand = inst;
      } else {
        // Двуручное оружие занимает обе руки, поэтому при надевании щита или нового оружия сначала убираем его.
        const main = itemOf(p.equipment.mainHand);
        if (main && main.type === "weapon2h") unequipSlot(p, "mainHand");
        unequipSlot(p, slot);
        p.equipment[slot] = inst;
      }
      refreshDerived(p);
    }
