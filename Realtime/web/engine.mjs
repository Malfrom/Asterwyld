// A map supplies inert JSON. Every session has its own rules and no executable hooks.
export function createEngine(scenario) {
  const {heroes:HEROES,shop:SHOP,lanes:LANES,home,monsters,core,waves,rules} = structuredClone(scenario);
  const {x:X,y:Y} = core;
  const positive = n => Number.isFinite(n) && n > 0;
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (scenario.api !== 1 || !positive(core.hp) || !point([X,Y]) ||
      home.length !== 4 || !home.every(point) || !LANES.length ||
      !LANES.every(path => path.length >= 2 && path.every(point) &&
        path.at(-1)[0] === X && path.at(-1)[1] === Y) ||
      !waves.length || !waves.every(w => Number.isInteger(w.count) && w.count > 0 &&
        positive(w.interval) && positive(w.health) && positive(w.damage) &&
        w.paths.length && w.paths.every(i => Number.isInteger(i) && i >= 0 && i < LANES.length) &&
        w.pattern.length && w.pattern.every(k => Object.hasOwn(monsters,k)) &&
        w.cadence.length && w.cadence.every(positive)) ||
      !['knight','mage','ranger'].every(k => Object.hasOwn(HEROES,k)) ||
      !Object.values(HEROES).every(h => ['nova','volley','freeze'].includes(h.spell) &&
        ['cleave','shot','splash'].includes(h.attackType) &&
        [h.hp,h.damage,h.interval,h.move,h.range,h.cd,h.reach].every(positive))) {
    throw new TypeError("Неверный формат арены, волн или героев (Realtime API 1).");
  }

  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const dist = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const toCore = a => Math.hypot(a.x-X, a.y-Y);

  // Absent progression keeps API 1's level-per-wave behaviour, including its wire format.
  const progression = rules.progression === undefined ? {} : rules.progression;
  const reward = n => Number.isSafeInteger(n) && n >= 0 && n <= 1e8;
  const policy = value => ["team","killer","nearby"].includes(value);
  if (!progression || typeof progression !== "object" || Array.isArray(progression) ||
      Object.keys(progression).some(k => !["thresholds","experience","gold","waveXp","radius"].includes(k)))
    throw new TypeError("Неверные параметры развития героя.");
  const {thresholds,experience="team",gold="team",radius,waveXp=0} = progression;
  if (!policy(experience) || !policy(gold) || !reward(waveXp) ||
      ([experience,gold].includes("nearby") && !positive(radius)) ||
      (thresholds === undefined && ("experience" in progression || "waveXp" in progression)) ||
      (thresholds !== undefined && (!Array.isArray(thresholds) || !thresholds.length || thresholds.length > 99 ||
        !thresholds.every((t,i) => reward(t) && t > (thresholds[i-1] ?? 0)))) ||
      !Object.values(monsters).every(m => reward(m.xp ?? 0) && reward(m.gold ?? 1)))
    throw new TypeError("Проверьте пороги опыта и награды за противников.");

  function grantXp(s,h,amount) {
    if (!thresholds || !amount) return;
    const before = h.level, hp = h.maxHp;
    h.xp = Math.min(thresholds.at(-1), h.xp + amount);
    while (h.level <= thresholds.length && h.xp >= thresholds[h.level-1]) h.level++;
    if (before === h.level) return;
    stats(h);
    if (h.hp > 0) {
      h.hp = Math.max(1, h.hp + h.maxHp - hp);
      fx(s,"heal",h,"#ffe2a5",44,0.6);
    }
  }

  function giveLoot(s,killer,enemy) {
    const loot = monsters[enemy.kind];
    for (const p of s.heroes) {
      const receives = mode => mode === "team" || p === killer ||
        (mode === "nearby" && p.hp > 0 && dist(p,enemy) <= radius);
      if (receives(gold)) p.gold += loot.gold ?? 1;
      if (receives(experience)) grantXp(s,p,loot.xp ?? 0);
    }
  }

  function place(h, index) {
    [h.x, h.y] = home[index];
    h.tx = h.x;
    h.ty = h.y;
    h.dx = h.dy = h.respawn = h.attack = 0;
    h.hp = h.maxHp;
    h.moving = false;
    h.facing = index % 2 ? 1 : -1;
  }

  function stats(h) {
    const hero = HEROES[h.kind];
    h.damage = Math.round(hero.damage * (1 + rules.levelDamage*(h.level-1)) * (1 + SHOP.power.bonus*h.power));
    h.maxHp = Math.round(hero.hp * (1 + rules.levelHealth*(h.level-1)));
  }

  function createGame(players) {
    if (!Array.isArray(players) || players.length < 1 || players.length > 4)
      throw new RangeError("В отряде должно быть от одного до четырёх игроков.");
    const ids = new Set();
    const heroes = players.map((p,i) => {
      if (!p || typeof p.id !== "string" || !p.id.trim() || p.id.length > 96 || ids.has(p.id)
          || typeof p.kind !== "string" || !Object.hasOwn(HEROES,p.kind) || typeof p.name !== "string")
        throw new TypeError("Неверные данные защитника.");
      ids.add(p.id);
      const h = {id:p.id, name:p.name.trim().slice(0,32) || "Странник", kind:p.kind,
        level:1, gold:rules.gold, power:0, speed:0, cooldown:0, range:HEROES[p.kind].range};
      if (thresholds) h.xp = 0;
      stats(h);
      place(h,i);
      return h;
    });
    return {time:0, phase:"prep", wave:1, waves:waves.length, timer:rules.prepare, core:core.hp, maxCore:core.hp,
      kills:0, heroes, enemies:[], fx:[], remaining:0, spawn:0, serial:0};
  }

  function fx(s, kind, a, color, radius, ttl, target=a, sound, text="") {
    if (s.fx.length >= 52) s.fx.shift();
    s.effectSerial=(s.effectSerial??0)+1;
    s.fx.push({seq:s.effectSerial,kind,x:a.x,y:a.y,tx:target.x,ty:target.y,life:ttl,ttl,radius,color,text,...(sound?{sound}:{})});
  }

  function buy(s,h,item) {
    if (s.phase === "fight" || typeof item !== "string" || !Object.hasOwn(SHOP,item)
        || h.gold < SHOP[item].cost) return false;
    if (item === "repair") {
      if (s.core >= s.maxCore) return false;
      s.core = Math.min(s.maxCore, s.core+SHOP.repair.amount);
      fx(s,"heal",{x:X,y:Y},"#a1ff9d",88,0.65);
    } else {
      h[item]++;
      stats(h);
      fx(s,"heal",h,HEROES[h.kind].color,40,0.45);
    }
    h.gold -= SHOP[item].cost;
    return true;
  }

  function start(s) {
    s.phase = "fight";
    s.timer = s.spawn = 0;
    s.remaining = Math.round(waves[s.wave-1].count * (1 + (s.heroes.length-1)*rules.extraCount));
    s.total = s.remaining;
  }

  function input(s, id, cmd) {
    const h = s.heroes.find(p => p.id === id);
    if (!h || !cmd || typeof cmd !== "object" || s.phase === "won" || s.phase === "lost") return false;
    if (cmd.type === "next" && s.phase !== "fight") {
      start(s);
      return true;
    }
    if (cmd.type === "buy") return buy(s,h,cmd.item);
    if (h.respawn > 0) return false;
    if (cmd.type === "skill") return cast(s,h);
    const {x,y} = cmd;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (cmd.type === "go") {
      h.dx = h.dy = 0;
      h.tx = clamp(x,44,1236);
      h.ty = clamp(y,85,645);
      return true;
    }
    if (cmd.type === "dir" && Math.abs(x) <= 1 && Math.abs(y) <= 1) {
      const length = Math.max(1,Math.hypot(x,y));
      h.dx = x/length;
      h.dy = y/length;
      h.tx = h.x;
      h.ty = h.y;
      return true;
    }
    return false;
  }

  function moveHero(h,dt) {
    const x = h.x, y = h.y;
    const stride = HEROES[h.kind].move * dt;
    const directed = h.dx || h.dy;
    const d = Math.hypot(h.tx-x,h.ty-y);
    const scale = d > stride ? stride / d : 1;
    h.x = clamp(x + (directed ? h.dx*stride : (h.tx-x)*scale),44,1236);
    h.y = clamp(y + (directed ? h.dy*stride : (h.ty-y)*scale),85,645);
    // Slide past the plinth instead of stopping at its edge on a click across the arena.
    if (toCore(h) < 44) {
      let a = Math.atan2(y-Y,x-X);
      const cross = (x-X)*(h.y-y) - (y-Y)*(h.x-x);
      a += (cross >= 0 ? 1 : -1) * stride/44;
      h.x = X + 44*Math.cos(a);
      h.y = Y + 44*Math.sin(a);
      if (!directed && Math.hypot(h.tx-X,h.ty-Y) <= 44) {
        h.tx = h.x;
        h.ty = h.y;
      }
    }
    if (directed) { h.tx = h.x; h.ty = h.y; }
    h.moving = Math.hypot(x-h.x,y-h.y) > 0.01;
    if (Math.abs(h.x-x) > 0.01) h.facing = Math.sign(h.x-x);
  }

  function hit(s,h,e,factor=1) {
    if (e.hp <= 0) return;
    const amount = Math.round(h.damage*factor);
    e.hp = Math.max(0,e.hp-amount);
    fx(s,"damage",e,HEROES[h.kind].color,14,0.52,e,"hit",String(amount));
    if (e.hp === 0) {
      s.kills++;
      giveLoot(s,h,e);
      fx(s,"hit",e,"#ffc175",26,0.26,e,e.kind==="boss"?"shatter":"death");
    }
  }

  // Prioritise enemies closest to the core within the hero's reach.
  function targets(s,h,range) {
    return s.enemies.filter(e => e.hp > 0 && dist(e,h) <= range)
      .sort((a,b) => toCore(a)-toCore(b));
  }

  function cast(s,h) {
    if (h.cooldown > 0 || s.phase !== "fight") return false;
    const {cd,color,reach,spell,multiplier,heal,secondary,targets:count,radius,slow} = HEROES[h.kind];
    const list = targets(s,h,reach);
    if (!list.length) return false;
    h.cooldown = cd;
    h.facing = list[0].x < h.x ? -1 : 1;
    if (spell === "nova") {
      fx(s,"nova",h,color,reach,0.5);
      for (const e of list) hit(s,h,e,multiplier);
      h.hp = Math.min(h.maxHp,h.hp+Math.round(h.maxHp*heal));
      fx(s,"heal",h,"#a1ff9d",42,0.45,h,"heal");
    } else if (spell === "volley") {
      fx(s,"burst",h,color,70,0.4);
      list.slice(0,count).forEach((e,i) => {
        fx(s,"arrow",h,color,7,0.18,e);
        hit(s,h,e,i === 0 ? multiplier : secondary);
      });
    } else {
      const center = list[0];
      fx(s,"bolt",h,color,10,0.16,center);
      fx(s,"nova",center,color,radius,0.65);
      for (const e of s.enemies) if (dist(e,center) <= radius) {
        e.slow = slow;
        hit(s,h,e,multiplier);
      }
    }
    return true;
  }

  function attack(s,h) {
    const list = targets(s,h,h.range);
    if (!list.length) return;
    const e = list[0], hero = HEROES[h.kind];
    h.attack += hero.interval/(1+SHOP.speed.bonus*h.speed);
    h.facing = e.x < h.x ? -1 : 1;
    if (hero.attackType === "cleave") {
      fx(s,"slash",h,hero.color,58,0.21,e,"sword");
      for (const enemy of list.slice(0,hero.targets)) hit(s,h,enemy);
    } else {
      fx(s,hero.attackType === "shot" ? "arrow" : "bolt",h,hero.color,6,0.14,e,
        hero.attackType==="shot"?"bow":"bolt");
      hit(s,h,e);
      if (hero.attackType === "splash") {
        fx(s,"burst",e,hero.color,hero.splash,0.28,e,"blast");
        for (const other of s.enemies) if (other !== e && dist(other,e) <= hero.splash) hit(s,h,other,hero.secondary);
      }
    }
  }

  function spawn(s) {
    const wave = waves[s.wave-1], i = s.total-s.remaining, extra = s.heroes.length-1;
    const lane = wave.paths[i % wave.paths.length];
    const kind = s.remaining === wave.bossAtRemaining ? "boss" : wave.pattern[i % wave.pattern.length];
    const [x,y] = LANES[lane][0];
    const maxHp = Math.round(monsters[kind].hp*wave.health*(1+extra*(kind==="boss"?rules.extraBoss:rules.extraHealth)));
    s.enemies.push({id:++s.serial, kind,x,y,lane,node:1,hp:maxHp,maxHp,
      facing:x<X?1:-1,attack:0.38,slow:0,pulse:monsters[kind].pulse?.delay ?? 0});
    s.remaining--;
    const cadence = wave.cadence[i % wave.cadence.length];
    s.spawn += cadence*wave.interval/(1 + extra*rules.extraCount);
  }

  function hurt(h,damage) {
    h.hp = Math.max(0,h.hp-damage);
    if (h.hp === 0) { h.respawn = rules.respawn; h.moving = false; }
  }

  function advance(s,e,dt) {
    const type = monsters[e.kind], boss = e.kind === "boss";
    const slowed = e.slow > 0 ? 0.45 : 1;
    e.slow = Math.max(0,e.slow-dt);
    if (type.pulse) {
      // The amber ring warns players to step out before the second pulse hits.
      const before = e.pulse;
      e.pulse -= dt;
      if (before > 1 && e.pulse <= 1) fx(s,"nova",e,"#ffaf55",type.pulse.radius,1,e,"warn");
      if (e.pulse <= 0) {
        fx(s,"burst",e,"#ff6953",type.pulse.radius,0.42,e,"quake");
        for (const h of s.heroes) if (h.hp > 0 && dist(h,e) <= type.pulse.radius) {
          hurt(h,type.pulse.damage);
          fx(s,"hit",h,"#ff6953",32,0.22);
        }
        e.pulse = type.pulse.interval;
      }
      if (e.pulse <= 1) return;
    }
    const hero = s.heroes.find(h => h.hp > 0 && dist(e,h) <= (boss?78:45));
    if (!hero && toCore(e) > (boss ? 74 : 58)) {
      const [x,y] = LANES[e.lane][e.node];
      const d = Math.hypot(x-e.x,y-e.y);
      const stride = type.move*dt*slowed;
      e.facing = x < e.x ? -1 : 1;
      if (d <= stride) { e.x=x; e.y=y; e.node++; }
      else { e.x += stride*(x-e.x)/d; e.y += stride*(y-e.y)/d; }
      return;
    }
    e.attack -= dt*slowed;
    if (e.attack > 0) return;
    e.attack += type.interval;
    const damage = Math.round(type.damage*waves[s.wave-1].damage);
    const target = hero || {x:X,y:Y};
    e.facing = target.x < e.x ? -1 : 1;
    fx(s,"slash",e,"#ff786b",boss?74:36,0.21,target,boss?"heavy":"enemy");
    fx(s,"hit",target,"#ff786b",25,0.22);
    if (hero) hurt(hero,damage);
    else s.core = Math.max(0,s.core-damage);
  }

  function finishWave(s) {
    if (waveXp) for (const hero of s.heroes) grantXp(s,hero,waveXp);
    if (s.wave === s.waves) { s.phase = "won"; return; }
    s.wave++;
    s.phase = "break";
    s.timer = rules.rest;
    s.heroes.forEach((h,i) => {
      if (!thresholds) h.level++;
      h.gold += rules.bonus;
      h.cooldown = 0;
      stats(h);
      place(h,i);
      fx(s,"heal",h,"#ffe2a5",44,0.8);
    });
  }

  function step(s,dt) {
    if (s.phase === "won" || s.phase === "lost" || !Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(0.1,dt);
    s.time += dt;
    s.fx = s.fx.filter(f => (f.life -= dt) > 0);
    if (s.phase !== "fight" && (s.timer -= dt) <= 0) start(s);
    if (s.phase === "fight" && s.remaining && (s.spawn -= dt) <= 0) spawn(s);
    s.heroes.forEach((h,i) => {
      h.cooldown = Math.max(0,h.cooldown-dt);
      if (h.respawn > 0) {
        if ((h.respawn -= dt) <= 0) { place(h,i); fx(s,"heal",h,"#abffde",52,0.65); }
        return;
      }
      moveHero(h,dt);
      if (s.phase === "fight") {
        h.attack = Math.max(-dt,h.attack-dt);
        if (h.attack <= 0) attack(s,h);
      }
    });
    if (s.phase !== "fight") return;
    s.enemies = s.enemies.filter(e => e.hp > 0);
    for (const e of s.enemies) {
      advance(s,e,dt);
      if (s.core <= 0) { s.phase = "lost"; return; }
    }
    if (!s.enemies.length && !s.remaining) finishWave(s);
  }

  return {createGame, input, step, HEROES, SHOP, LANES};
}
