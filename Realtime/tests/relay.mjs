// Start the prototype --no-open, then run node tests/relay.mjs [port] with Node 24.
import assert from "node:assert/strict";
import {createCampaign} from "../web/campaign.mjs";
import {pack,unpack} from "../web/siege-wire.mjs";

const port = Number(process.argv[2] ?? 47831);
assert(Number.isInteger(port) && port > 0 && port <= 65535);
const origin = new URL("http://127.0.0.1:" + port).origin;
const endpoint = origin.replace("http:", "ws:") + "/ws";
const sockets = [];
const timeout = setTimeout(() => { throw Error("Нет ответа от сервера за 12 секунд."); }, 12000);

async function connect(headers = {Origin: origin}) {
  const socket = new WebSocket(endpoint, {headers});
  sockets.push(socket);
  const queue = [], waiting = [];
  socket.onmessage = ({data}) => {
    const message = JSON.parse(data);
    if (waiting.length) waiting.shift()(message);
    else queue.push(message);
  };
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = event => reject(event.error ?? Error("Ошибка подключения"));
  });
  return {
    send(data) { socket.send(JSON.stringify(data)); },
    close() { socket.close(); },
    async expect(type) {
      const message = queue.shift() ?? await new Promise(resolve => waiting.push(resolve));
      assert.equal(message.type, type, JSON.stringify(message));
      return message;
    }
  };
}

async function enter(name, code) {
  const peer = await connect();
  peer.send({type: code ? "join" : "create", name, code, kind: "Hpal"});
  return peer;
}

try {
  assert.equal((await fetch(origin + "/server/Program.cs")).status, 404);
  await assert.rejects(connect({Origin: "http://untrusted.invalid"}));
  const {selectable} = await (await fetch(origin + "/roster.json")).json();
  assert.equal(new Set(selectable).size, 25);
  const campaign = await fetch(origin + "/campaign.json");
  const departures = campaign.ok && (await campaign.json()).departures === true;

  const host = await enter("Ася");
  const ownerId = (await host.expect("self")).id;
  host.id = ownerId;
  const {code, host: leader} = await host.expect("room");
  assert.equal(leader, ownerId);
  assert.match(code, /^[A-Z0-9]{6}$/);

  const players = [host];
  for (let n = 1; n <= 7; n++) {
    const guest = await enter("Гость " + n, code.toLowerCase());
    guest.id = (await guest.expect("self")).id;
    players.push(guest);
    for (const peer of players) {
      const room = await peer.expect("room");
      assert.equal(room.players.length, players.length);
      assert.equal(room.players.at(-1).id, guest.id);
    }
  }
  const ninth = await enter("Девятый", code);
  assert.match((await ninth.expect("error")).message, /восемь/);
  ninth.close();

  const guest = players[1];
  const rejectDismissal = async (peer, id) => {
    peer.send({type: "dismiss", id});
    const error = await peer.expect("error");
    if (departures) assert.equal(error.action, "dismiss");
  };
  await rejectDismissal(host, guest.id);
  guest.send({type: "pick", kind: "hpal"});
  await guest.expect("error");
  for (const kind of selectable) {
    guest.send({type: "pick", kind});
    for (const peer of players) assert.equal((await peer.expect("room")).players[1].kind, kind);
  }
  guest.send({type: "start"});
  await guest.expect("error");
  host.send({type: "start"});
  for (const peer of players) await peer.expect("start");

  // Exercise an actual combat snapshot when the map enables weapon rolls.
  const roster = await (await fetch(origin + "/roster.json")).json();
  if (roster.rules?.rollWeaponDice) {
    const [map, goods] = await Promise.all(["campaign", "goods"].map(async key =>
      (await fetch(origin + "/" + key + ".json")).json()));
    const team = players.map(({id}, i) => ({id, kind: i === 1 ? selectable.at(-1) : "Hpal", name: String(i)}));
    const {state} = createCampaign(map, roster, goods, team, "normal");
    const ranges = s => s.heroes.map(h => [h.damageMin, h.damageMax]);
    if (map.combat?.projectiles) state.projectiles.push({
      key:"guardShot",id:2,x:0,y:-8704,tx:350,ty:-8704,arc:.15,distance:700,progress:.5
    });
    const towers = s => s.towers?.map(t => [t.id, t.kind, t.hp]);
    if (map.fortifications) {
      assert.equal(state.towers.length, map.fortifications.placements.length);
      if (state.towers.length) state.towers[0].hp = 0;
      if (state.towers.length > 1) state.towers[1].hp /= 2;
    }
    assert(state.heroes.every(h => h.damageMax > h.damageMin));
    host.send({type: "state", state: pack(state)});
    for (const peer of players.slice(1)) {
      const received = unpack((await peer.expect("state")).state, team, map, roster, goods);
      assert.deepEqual(ranges(received), ranges(state));
      assert.deepEqual(towers(received), towers(state));
      if (map.combat?.projectiles) assert.deepEqual(received.projectiles,state.projectiles);
    }
  }

  await rejectDismissal(guest, players[2].id);
  await rejectDismissal(host, ownerId);
  await rejectDismissal(host, null);
  const outsider = await enter("Вторая комната");
  await rejectDismissal(host, (await outsider.expect("self")).id);
  outsider.close();

  guest.send({type: "state", state: {wave: 100}});
  await guest.expect("error");
  guest.send({type: "input", input: {x: 1}});
  await guest.expect("error");
  guest.send({type: "input", input: {type: "go", x: 1, data: "я".repeat(256)}});
  await guest.expect("error");
  const senders = new Set(players.slice(1).map(peer => peer.id));
  const input = {type: "go", x: -1400, y: -8000};
  for (const peer of players.slice(1)) peer.send({type: "input", id: ownerId, input});
  for (let n = 1; n < players.length; n++) {
    const msg = await host.expect("input");
    assert(senders.delete(msg.id));
    assert.deepEqual(msg.input, input);
  }
  const snapshot = {type: "state", state: {data: ""}};
  const available = 65536 - Buffer.byteLength(JSON.stringify(snapshot));
  snapshot.state.data = "я".repeat(Math.floor(available / 2)) + "a".repeat(available % 2);
  assert.equal(Buffer.byteLength(JSON.stringify(snapshot)), 65536);
  host.send(snapshot);
  for (const peer of players.slice(1)) assert.deepEqual(await peer.expect("state"), snapshot);
  snapshot.state.data += "!";
  host.send(snapshot);
  await host.expect("error");
  host.send({type: "state", state: {wave: 2}});
  for (const peer of players.slice(1)) assert.deepEqual((await peer.expect("state")).state, {wave: 2});

  const checkRoster = async () => {
    for (const peer of players) {
      const room = await peer.expect("room");
      assert.equal(room.host, ownerId);
      assert.deepEqual(room.players.map(p => p.id), players.map(p => p.id));
    }
  };
  const leaver = players.pop();
  leaver.close();
  await checkRoster();
  await rejectDismissal(host, leaver.id);
  if (departures) {
    const [target] = players.splice(3, 1);
    host.send({type: "dismiss", id: target.id});
    await target.expect("dismissed");
    await checkRoster();
    await rejectDismissal(host, target.id);
  } else await rejectDismissal(host, players[3].id);
  const last = players.at(-1);
  last.send({type: "input", input});
  assert.deepEqual(await host.expect("input"), {type: "input", id: last.id, input});
  host.send({type: "state", state: {wave: 3}});
  for (const peer of players.slice(1)) assert.deepEqual((await peer.expect("state")).state, {wave: 3});
  const late = await enter("Опоздавший", code);
  await late.expect("error");
  late.close();
  host.send({type: "start"});
  for (const peer of players) await peer.expect("start");
  host.send({type: "leave"});
  for (const peer of players.slice(1)) await peer.expect("closed");
  const stale = await enter("Гость", code);
  await stale.expect("error");
  console.log("OK · Origin, восемь игроков, отказ девятому, 25 героев, ввод, снимок 64 КиБ, реванш, выход,",
    departures ? "исключение по команде ведущего." : "запрет исключения на архивной карте.");
} finally {
  clearTimeout(timeout);
  for (const socket of sockets) socket.close();
}
