// The server describes steps for its log. These turn that into words for everyone else.
// They only change what is displayed.

const SELECTOR = String.raw`(?:[#.][^"\s:]+|[^"\s]*\[[^\]]*\][^"\s:]*)`;
const TAG = "(?:a|button|input|select|textarea|form|label|div|span|li|ul|td|tr|img|svg|nav|section)";
// Quotes may appear inside brackets, as in #list a[href="/x"].
const REST = String.raw`(?:\[[^\]]*\]|[^"[])*`;
const QUOTED_SELECTOR = new RegExp(`"(?:[#.]${REST}|${TAG}(?:[.#:]${REST}| > ${REST})?|[^"\\s[]*\\[[^\\]]*\\]${REST})"`, "g");

const WORDING: [RegExp, string][] = [
  [/^Navigated to (?:https?:\/\/)?/, "Opened "],
  [/^Navigate to (?:https?:\/\/)?/, "Open "],
  [/^(Wait(?:ed)?) (?:\d+ms|for network idle)/, "$1 for the page"],
  [/^(Scrolled \w+) by \d+px/, "$1"],
  [/^(Clicked) on /, "$1 "],
  [/^(Extracted|Extract) data from /, "Read the details on "],
  [/^Hover(ed)? on /, "Point$1 at "],
  [/^(?:Viewport set to|Set viewport to) \d+x\d+/, "Changed the page size"],
  [/^Check form validation/, "Check the form for errors"],
  [/^No validation errors/, "The form has no errors"],
  [/^Validation errors found/, "The form has errors"],
  [/^Dismiss overlay/, "Close a pop-up"],
  [/^Typed slowly for suggestions/, "Typed and waited for suggestions"],
  [new RegExp(`\\b(into|from) ${SELECTOR}`), "$1 a field"],
];

export function plainStep(detail: string): string {
  const [, prefix, rest] = detail.match(/^(Skipped: |Stopped during: )?([\s\S]*)$/)!;
  const text = WORDING.reduce((result, [pattern, words]) => result.replace(pattern, words), rest);
  return (prefix ?? "") + text.replace(QUOTED_SELECTOR, "an item on the page");
}

// The approval request adds the real control's name after the agent's own target. When that target
// is a code selector, only the name is worth reading. Anything else is shown exactly as sent, so
// text from a page can't replace what is being approved.
export function plainApproval(description: string): string {
  const named = description.match(/^(\w+) "[#.[][^"—]*" — "([^"—]+)"$/);
  return named ? `${named[1]} "${named[2]}"` : description;
}

// Later events repeat the step without the control's name, so it is carried over from the request.
export function nameStep(text: string, asked: { description: string } | null): string {
  const parts = asked && asked.description.match(/^\w+ ("[#.[][^"—]*") — ("[^"—]+")$/);
  return parts ? text.replace(parts[1], () => parts[2]) : text;
}
