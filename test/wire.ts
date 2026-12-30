// A player's end of a game, as the browser has it: messages wrapped in the hub connection's "g".
// hub: their Colyseus connection to the hub; game: the id from startMatch.
export function openGame(hub: any, game: string) {
  const any: ((type: string, m: any) => void)[] = [];
  const g: any = {
    gameId: game,
    sessionId: hub.sessionId,
    players: new Map<string, any>(),
    send: (type: string, m?: unknown) => hub.send("g", [type, m]),
    onMessage: (_: "*", fn: (type: string, m: any) => void) => any.push(fn),
  };
  hub.onMessage("g", ([type, m]: [string, any]) => {
    if (type === "players") {
      for (const id in m.set) g.players.set(id, m.set[id]);
      for (const id of m.gone) g.players.delete(id);
    }
    for (const fn of any) fn(type, m);
  });
  return g;
}
