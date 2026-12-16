// What a dialog on a panel shows: decided here, drawn by the page.
//
// Two kinds of question reach a panel. A CALL STOP is a session stopped on a tool the instance has
// not settled: the request as the session made it, parked by permissions.mjs, and answered Allow,
// Always or Deny. A RULE REQUEST is the Leader asking the User to settle one rule for the whole
// instance, raised by the `permission` tool, and answered Allow, Deny or Ask — or to allow one
// rule for one Worker's task alone, with the seat's task on the card, answered Allow or Deny. Both are rendered
// from the words the session wrote and nothing else: the tool, the command or the path, the reason
// the session gave beside the call — or the rule and why it was asked. Nothing is paraphrased and
// no line is shown for a field the request did not carry, because the person pressing the button
// is deciding on what was asked, and a word the server added is a word nobody asked for.
//
// A DEFAULT is the one exception, because no session asked it: ovai's own card for a rule a fresh
// instance is born with that the settings hold nowhere, raised by the server at its start. Its words
// are ovai's, fixed beside the rule (lib/desks.mjs, `DEFAULT_RULES`), answered by the recommended
// list or Ignore.
//
// A REMOVAL is the Leader asking for a held rule to be taken out, raised by the `remove_rule` tool
// and answered Remove or Keep. Beside the Leader's words it shows what the instance's own files say
// about the rule — the list that holds it and the ledger's line — because the person deciding to
// take a rule back needs to know what it was put there for.
//
// A pure module with its own suite, so that what a dialog shows is a thing a test can assert on
// rather than markup nothing here can run.

// The Bash tool's own field for what a command is for. `Write` and `Edit` carry no such field:
// their dialog is the tool and the path.
const REASON_FIELD = "description";

// `dialogOf(request, who)` -> { kind, heading, lines, buttons }.
//
// `lines` is a list of { kind, text } in the order they are shown, `kind` one of `command`,
// `agent`, `path`, `reason`, `input`, `saves`, `rules`, `rule`, `held`, `ledger`, `why`; `buttons` a list of { decision, label } in the order
// they are offered. The page sets every `text` with textContent.
//
// A QUESTION is AskUserQuestion: the session asking the User, which reaches the server as a call
// stop like any other. Its dialog is the questions and their options, answered Send or Cancel;
// `questions` carries them as { question, header, multiSelect, options: [{ label, description }] }.
export function dialogOf(request, who) {
  if (request?.kind === "rule") {
    return ruleDialog(request, who);
  }
  if (request?.kind === "default") {
    return defaultDialog(request);
  }
  if (request?.kind === "remove") {
    return removeDialog(request, who);
  }
  if (request?.kind === "peer-pair") {
    return pairDialog(request);
  }
  if (request?.kind === "peer-dial") {
    return dialDialog(request);
  }
  if (request?.kind === "peer-listen") {
    return listenDialog(request, who);
  }
  if (request?.kind === "peer-unblock") {
    return unblockDialog(request, who);
  }
  if (request?.kind === "peer-change") {
    return changeDialog(request, who);
  }
  return isQuestion(request) ? questionDialog(request, who) : callDialog(request, who);
}

function isQuestion(request) {
  return request?.tool === QUESTION_TOOL && Array.isArray(request.input?.questions) && request.input.questions.length > 0;
}

const QUESTION_TOOL = "AskUserQuestion";

function questionDialog(request, who) {
  return {
    kind: "questions",
    heading: `${who} asks you`,
    lines: [],
    questions: request.input.questions.map((one) => ({
      question: String(one?.question ?? ""),
      header: String(one?.header ?? ""),
      multiSelect: one?.multiSelect === true,
      options: (Array.isArray(one?.options) ? one.options : []).map((option) => ({ label: String(option?.label ?? ""), description: String(option?.description ?? "") })),
    })),
    buttons: [
      { decision: "answer", label: "Send" },
      { decision: "deny", label: "Cancel" },
    ],
  };
}

// What one question reads back as on the card: the labels picked and, while Other is picked, the
// User's own words — words typed there and then left for another option are not the answer. Several
// are joined by ", "; "" while there is nothing.
export function answerOf({ picked, other, own }) {
  const words = other ? own.trim() : "";
  return [...picked, words].filter((said) => said !== "").join(", ");
}

// What an answered question goes back to the run as: its input, with `answers` naming, for every
// question asked, the words the User gave — an option's label, several joined by ", ", or their
// own. Null when the call is not a question or any question is left without an answer, since
// the tool reads a missing answer as the User not answering at all.
export function answeredInput(request, answers) {
  if (!isQuestion(request) || answers === null || typeof answers !== "object") {
    return null;
  }
  const given = {};
  for (const { question } of request.input.questions) {
    const said = answers[question];
    if (typeof said !== "string" || said.trim() === "") {
      return null;
    }
    given[question] = said.trim();
  }
  return { ...request.input, answers: given };
}

function callDialog(request, who) {
  const input = request.input ?? {};
  const lines = [];
  // A call one of the session's subagents made: said first, in the words the session started it
  // with — its type and its description — and, where its start was not seen, that it was one.
  const agent = request.agent;
  if (agent !== null && typeof agent === "object") {
    const type = typeof agent.type === "string" && agent.type !== "" ? agent.type : null;
    const description = typeof agent.description === "string" && agent.description !== "" ? agent.description : null;
    const whose = type === null ? "from a subagent" : `from its subagent ${type}`;
    lines.push({ kind: "agent", text: description === null ? whose : `${whose} — “${description}”` });
  }
  const said = lines.length;
  if (typeof input.command === "string") {
    lines.push({ kind: "command", text: input.command });
  }
  if (typeof input.file_path === "string") {
    lines.push({ kind: "path", text: input.file_path });
  }
  const reason = input[REASON_FIELD];
  if (typeof reason === "string" && reason.trim() !== "") {
    lines.push({ kind: "reason", text: reason });
  }
  // Any other tool: the input whole, as the request made it. A dialog that showed a paraphrase
  // of an input nobody here has read would be a press into the dark.
  if (lines.length === said) {
    lines.push({ kind: "input", text: JSON.stringify(input) });
  }

  // No Ask on a call stop: "ask" is a rule decision, and a call that stopped is already being
  // asked. Always is offered only where the server composed the rules that would let a call like
  // this one through — one, or one per side of a compound command, every one of them on the
  // card, one to a line right above the buttons, since the press writes them all. They are a
  // line and not the button's label: a rule is as long as the path in it, and a button that long
  // runs out of a narrow panel.
  const buttons = [{ decision: "allow", label: "Allow" }];
  if (Array.isArray(request.shape) && request.shape.length > 0) {
    lines.push({ kind: "saves", text: "Always allow saves:" }, { kind: "rules", text: request.shape.join("\n") });
    buttons.push({ decision: "always", label: "Always allow" });
  }
  buttons.push({ decision: "deny", label: "Deny" });

  return { kind: "call", heading: `${who} wants to use ${request.tool}`, lines, buttons };
}

// How a list holding a rule is said on a card, in the words of the rule dialog's buttons.
const HELD_AS = { allow: "allowed", deny: "denied", ask: "asked every time" };

// Where the rule stands now, for a rule the settings already hold; none for one they do not.
function heldLine(request) {
  return Array.isArray(request.now) && request.now.length > 0 ? [{ kind: "held", text: `Now: ${request.now.map((list) => HELD_AS[list] ?? list).join(" and ")}` }] : [];
}

function ruleDialog(request, who) {
  // A rule for one Worker's task: the card says whose and what the task is, since the press allows
  // it for that seat alone. Allow or Deny: a seat's own rule is only ever an allow.
  if (typeof request.for === "string") {
    return {
      kind: "rule",
      heading: `${who} asks you to allow a rule for ${request.for} alone`,
      lines: [
        { kind: "rule", text: request.rule },
        ...(typeof request.task === "string" && request.task !== "" ? [{ kind: "held", text: `${request.for}'s task: ${request.task}` }] : []),
        { kind: "why", text: request.why },
      ],
      buttons: [
        { decision: "allow", label: "Allow" },
        { decision: "deny", label: "Deny" },
      ],
    };
  }
  return {
    kind: "rule",
    heading: `${who} asks you to settle a rule`,
    // A rule already held is moved by the press: the card says where it stands before it is.
    lines: [
      { kind: "rule", text: request.rule },
      ...heldLine(request),
      { kind: "why", text: request.why },
    ],
    // Three, always: the rule and the why are the session's words, and the User's press is the
    // last word on that rule. No Always — a rule request IS the instance-wide question — and no
    // reason input: the reason is the Leader's why, already there.
    buttons: [
      { decision: "allow", label: "Allow" },
      { decision: "deny", label: "Deny" },
      { decision: "ask", label: "Ask every time" },
    ],
  };
}

// The Leader asking for one held rule to be taken out of the settings. Beside the rule and the
// Leader's why, what the server read when it was asked: the lists that hold it, the ledger's line
// for it in each — who asked for it, when, and what for — or that the ledger has none, and for one of
// ovai's own defaults, what it is for and that a removal is remembered as an Ignore. Two buttons.
function removeDialog(request, who) {
  return {
    kind: "remove",
    heading: `${who} asks you to remove a rule`,
    lines: [
      { kind: "rule", text: request.rule },
      ...heldLine(request),
      { kind: "why", text: request.why },
      ...(Array.isArray(request.ledger) && request.ledger.length > 0
        ? request.ledger.map((text) => ({ kind: "ledger", text }))
        : [{ kind: "held", text: "Not in .claude/allowed.md: written by hand, or when the instance was made." }]),
      ...(typeof request.default === "string"
        ? [{ kind: "held", text: `One of ovai's default rules: ${request.default} Removing it also means ovai does not offer it again after an update.` }]
        : []),
    ],
    buttons: [
      { decision: "remove", label: "Remove" },
      { decision: "keep", label: "Keep" },
    ],
  };
}

// A PAIRING is a client asking to be paired through the window the Leader opened: ovai's own words,
// since no session asked them, with what the User compares — the six digits — and what the client
// claims. The digits are drawn here and nowhere else: never a row, never a session's context.
function pairDialog(request) {
  const renewal = request.renewal;
  return {
    kind: "peer-pair",
    heading: "Pair with a client?",
    lines: [
      { kind: "held", text: `Its name here: ${request.as}. It calls itself ${request.claimed}. It connected from ${request.address}.` },
      { kind: "rule", text: request.digits },
      { kind: "why", text: "Press Pair only if the client shows the same six digits. If the client shows an error or no digits, press Don't pair." },
      ...(renewal !== null && typeof renewal === "object"
        ? [
            { kind: "held", text: `Replaces the certificate of ${request.as}, paired ${renewal.paired}.` },
            ...(renewal.wake !== "no" ? [{ kind: "held", text: `It keeps wake ${renewal.wake}.` }] : []),
            ...(renewal.blocked === true ? [{ kind: "held", text: "It stays blocked." }] : []),
          ]
        : []),
    ],
    buttons: [
      { decision: "pair", label: "Pair" },
      { decision: "dont-pair", label: "Don't pair" },
    ],
  };
}

// The dialling side's own card: where it dials, whether that is one of this machine's networks,
// and that the other ovai will be able to send the Leader messages.
function dialDialog(request) {
  return {
    kind: "peer-dial",
    heading: "Connect this instance to another ovai?",
    lines: [
      { kind: "held", text: `${request.address}:${request.port}, ${request.network}. Its name here: ${request.as}. It calls itself ${request.claimed}.` },
      { kind: "rule", text: request.digits },
      { kind: "why", text: "It will be able to send messages to the Leader. Press Pair only if the other ovai's card shows the same six digits, and press it here first." },
    ],
    buttons: [
      { decision: "pair", label: "Pair" },
      { decision: "dont-pair", label: "Don't pair" },
    ],
  };
}

// The listener, which the Leader asks for and the User allows: where it will listen, and what
// that means.
function listenDialog(request, who) {
  return {
    kind: "peer-listen",
    heading: `${who} asks you to turn the peer listener on`,
    lines: [
      { kind: "rule", text: `${request.address}:${request.port ?? "the first free of 21443, 22443, 23443, 24443"}` },
      { kind: "why", text: request.why },
      ...(typeof request.device === "string"
        ? [
            {
              kind: "held",
              text: `On ${request.device}, the network whose gateway is ${request.gateway} (${request.mac}). Other machines on that network can reach the port. It is up only while this machine is on that network, and closes by itself on any other.`,
            },
          ]
        : []),
      { kind: "held", text: "Programs you pair with will be able to send messages to the Leader. Pairing needs a window the Leader opens and your press on a card with six digits." },
    ],
    buttons: [
      { decision: "allow", label: "Allow" },
      { decision: "deny", label: "Deny" },
    ],
  };
}

function unblockDialog(request, who) {
  return {
    kind: "peer-unblock",
    heading: `${who} asks you to unblock a peer`,
    lines: [
      { kind: "rule", text: request.name },
      { kind: "why", text: request.why },
      { kind: "held", text: "Unblocked, it can send messages to the Leader again, and collect what the Leader sends it." },
    ],
    buttons: [
      { decision: "allow", label: "Allow" },
      { decision: "deny", label: "Deny" },
    ],
  };
}

// A CHANGE of one peer that widens something: each field, from and to; for a new address, where it
// is; for a wider wake, what that means.
function changeDialog(request, who) {
  const changes = Array.isArray(request.changes) ? request.changes : [];
  const wake = changes.find((one) => one.field === "wake" && one.to !== "no");
  return {
    kind: "peer-change",
    heading: `${who} asks you to change the peer ${request.name}`,
    lines: [
      ...changes.map((one) => ({ kind: "rule", text: `${one.field}: ${one.from} → ${one.to}` })),
      { kind: "why", text: request.why },
      ...(typeof request.network === "string" ? [{ kind: "held", text: `The new address is ${request.network}. This instance connects there from now on; only the ovai paired as ${request.name} can answer it.` }] : []),
      ...(wake === undefined
        ? []
        : [
            {
              kind: "held",
              text: `With wake ${wake.to}, a message from ${request.name} starts the Leader when it is stopped${wake.to === "parked" ? ", even in a parked room" : ""}: text comes in and goes out with nobody watching.`,
            },
          ]),
    ],
    buttons: [
      { decision: "allow", label: "Allow" },
      { decision: "deny", label: "Deny" },
    ],
  };
}

// What the recommended button on a default's card says: what the press does, in the words of the
// rule dialog's own buttons.
const RECOMMENDED = { allow: "Allow", deny: "Deny", ask: "Ask every time" };

// ovai's own card for a rule a fresh instance is born with and these settings hold nowhere. It
// explains itself, since nobody else on the panel will: where the rule came from, what it does and
// why. Two buttons: the list ovai recommends, labelled as what it does, and Ignore, which is
// remembered and never asked again.
function defaultDialog(request) {
  return {
    kind: "default",
    heading: "A new ovai default rule came with the update",
    lines: [
      { kind: "rule", text: request.rule },
      { kind: "why", text: request.why },
      { kind: "why", text: "Ignore, and ovai never asks about this rule again." },
    ],
    buttons: [
      { decision: request.list, label: RECOMMENDED[request.list] },
      { decision: "ignore", label: "Ignore" },
    ],
  };
}
