// Start the prototype --no-open, then run node tests/relay.mjs [port] with Node 24.
import assert from "node:assert/strict";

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

  const host = await enter("Ася");
  const ownerId = (await host.expect("self")).id;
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

  players.pop().close();
  for (const peer of players) assert.equal((await peer.expect("room")).players.length, 7);
  const late = await enter("Опоздавший", code);
  await late.expect("error");
  late.close();
  host.send({type: "start"});
  for (const peer of players) await peer.expect("start");
  host.send({type: "leave"});
  for (const peer of players.slice(1)) await peer.expect("closed");
  const stale = await enter("Гость", code);
  await stale.expect("error");
  console.log("OK · Origin, восемь игроков, отказ девятому, 25 героев, ввод, снимок 64 КиБ, реванш и выход.");
} finally {
  clearTimeout(timeout);
  for (const socket of sockets) socket.close();
}
