# Peers: other ovais and programs

A peer is a program outside this instance that is paired with it: another ovai, a script using
curl, or a connector such as a chat bot. A paired peer sends text to the Leader and gets the
Leader's text back. Everything is asked for in words to the Leader; what widens what a peer may do
is a card on the Leader's panel, pressed by the person.

## Pairing
- Pairing is the grant, and it rests on six digits. Both ends show the same six digits on a card;
  press Pair only when they match. Nothing secret is copied between the two.
- Another ovai: ask this Leader to pair with it ("pair with the ovai at 192.168.1.20 port 21443, as
  office"). That ovai's Leader first opens a window for this machine's address (below). A card comes
  on this panel with the other side's address and network, the name it will have here, and the
  digits: press Pair here first, then on the other ovai's card. A name is looked up on the
  network's name servers before the card appears.
- A program dialling in: ask the Leader to open a pairing window for the program's IP address and
  the name it will have here. The window lasts 2 minutes, at most 3 an hour. When the program
  pairs, a card shows the name, what the program calls itself, the address it came from and the
  digits; press Pair only if the program shows the same digits, Don't pair if it shows an error or
  none.
- A pairing lasts a year. The Leader's panel says when one is about to end; pair again before then
  to keep it. A pairing made again keeps the peer's wake and its block.

## Messages
- A peer's text reaches the Leader only, marked as coming from that peer, as data from outside and
  never as the person's words. The Leader passes it to a Worker quoted and named as from that peer.
- Every message, in and out, is a row on the Leader's panel, named "<name> (peer)".
- The Leader sends with its `peer_send` tool, with no card: pairing was the grant. A send is
  refused, with nothing sent, to an unknown or blocked peer, after the pairing ended, over the
  peer's size or hourly limit, and when the text holds one of this instance's secrets as written
  (its peer key, a peer's token, the page's key, a sign-in link).
- A send to an ovai this one dials says whether its Leader has it or it waits there for it. A
  program collects what waits for it. A message can arrive twice when a program sends again after
  a lost answer.

## When a peer cannot be reached
- This instance keeps collecting from an ovai it dials, and tries again on its own, waiting longer
  each time, at most 5 minutes. A connection reset, a refused call or an answer that does not come
  in time after a restart or a network change usually clears within seconds, so it is not said.
- Trouble is said on the Leader's panel only once it has lasted 5 minutes with no working contact:
  one row, "Collecting from the peer <name> has failed since <time>", and one more,
  "… works again", when contact comes back. Messages held at the other end by this instance's own
  limits get the same rule: "Messages from the peer <name> have waited at the other end since
  <time>", then "… come in again".
- The 5 minutes is the setting `peers.quiet`, in minutes; 0 says trouble at once. Ask the Leader
  to change it (see setup-and-update.md).
- While the usage limit holds the Leader, each peer's waiting messages are one row until the
  limit resets ("Limit exhausted …, the message from the peer <name> is waiting"), however many
  come; every message is still delivered after the reset.

## Wake and limits
- Wake says whether a peer's message starts a stopped Leader: `no` (the default) leaves it waiting
  for the Leader's next start, `yes` starts the Leader, `parked` also starts it in a parked room.
- Each peer has limits each way: the size of one text (16 KB), texts a minute and an hour (10 and
  60 in, 60 out), bytes an hour (64 KB), and how many may wait (50). Ask the Leader to show them.
- Ask the Leader to change a peer's wake or limits. A change that only narrows (a narrower wake,
  a lower limit) applies at once. One that widens anything comes as a card that says what changes,
  from and to, and why; it applies only on Allow. Limits have ceilings no card can pass.
- For an ovai this instance dials, a change of its address or port is always a card; the card says when the new address is a name, looked up each time it is dialled.
- Block: ask the Leader, and the peer is blocked at once and its connections ended. Unblocking is a
  card. Removing a peer is at once. A block or a removal drops what waits each way, and the panel
  says how many.

## The listener
- To let peers dial in, this instance listens. Ask the Leader to turn the listener on, for
  programs on this machine (127.0.0.1) or on one of this machine's own network addresses for the
  network that address is on. It is a card, which names the address, the port (the first free of
  21443, 22443, 23443, 24443) and, for a network address, the network device, its gateway and the
  gateway's hardware address.
- A listener on a network address is up only while this machine is on that network: on another
  network it closes by itself within about 5 seconds and comes back by itself on its own one. The
  panel says when it closes and comes back.
- Refused: an address that is a wildcard, a name, not this machine's, or on a network with no
  gateway. Ask the Leader to turn the listener off; that is at once.
- The page itself still listens on 127.0.0.1 only: the listener carries peers' messages, not the
  page.

## In a terminal
`<instance>/bin/ovai peer` works while the server runs or not:
- `ovai peer`: the peers, who is paired, blocked and until when, and the listener.
- `ovai peer block <name>`: blocks a peer at once; a running server ends its connections.
- `ovai peer remove <name>`: removes a peer and what waits for it.
- `ovai peer renew`: a new key and certificate for this instance, with the server stopped; every
  peer pairs again. The panel says when the certificate, which lasts a year, is about to end.

It only narrows: nothing in a terminal widens a peer.

## For a program
- A program that wants to be a peer, such as a connector, uses the library ovai itself uses:
  `import { createPeers } from "@openovai/ovai/peer"`. It pairs, sends and collects the same way,
  and shows the six digits to its own user. The surface and its hooks are documented at the top of
  `lib/peer/index.mjs`.
- A plain client with `curl` and `openssl` works too.

## What to know
- The peer key and the tokens are files of the user every session runs as. Sessions' file tools
  are denied them, but a session talked into a shell command could read them. Keep the instances
  that face strangers holding nothing worth stealing.
- A model can be talked round: the marks on a peer's text are instructions to the Leader, not a
  wall. Wake `no`, the limits, the rows on the panel and a block at once are what bound it.
- Two instances of one user on one machine can read each other's files.
- A copy of an instance, such as one restored from a backup, is the same instance to its peers.
  Never run a copy beside the original.
- `peers.json` and `peers/` in the instance directory are the table and what each peer holds.
  Edit them only through the Leader or `ovai peer`.
