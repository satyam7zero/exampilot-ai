/** Reads JSON from a model reply, repairing the common ways it goes wrong. */

function stripWrapping(text: string): string {
  const unfenced = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const start = unfenced.search(/[[{]/);
  return start < 0 ? unfenced : unfenced.slice(start);
}

/**
 * Walks the text once. Fixes bad escapes, raw newlines inside strings and
 * trailing commas, and cuts a truncated reply back to the last complete item.
 */
function repair(text: string): string | null {
  let out = "";
  const stack: string[] = [];
  let inString = false;
  let checkpoint: { length: number; stack: string[] } | null = null;

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inString) {
      if (c === "\\") {
        const next = text[i + 1] ?? "";
        const validUnicode = next === "u" && /^[0-9a-fA-F]{4}/.test(text.slice(i + 2, i + 6));
        if ('"\\/bfnrt'.includes(next) && next) {
          out += c + next;
          i++;
        } else if (validUnicode) {
          out += c;
        } else out += "\\\\";
      } else if (c === '"') {
        inString = false;
        out += c;
      } else if (c === "\n") out += "\\n";
      else if (c === "\r") out += "\\r";
      else if (c === "\t") out += "\\t";
      else out += c;
      continue;
    }
    if (c === '"') inString = true;
    if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    if (c === "}" || c === "]") {
      out = out.replace(/,\s*$/, "");
      stack.pop();
      out += c;
      if (stack.length === 0) return out; // ignore anything after the JSON value
      if (stack[stack.length - 1] === "]") checkpoint = { length: out.length, stack: [...stack] };
      continue;
    }
    out += c;
  }
  if (!checkpoint) return null;
  return out.slice(0, checkpoint.length) + checkpoint.stack.reverse().join("");
}

export function parseModelJson(text: string): unknown {
  const body = stripWrapping(text);
  try {
    return JSON.parse(body);
  } catch {
    const fixed = repair(body);
    if (fixed !== null) {
      try {
        return JSON.parse(fixed);
      } catch {
        // fall through
      }
    }
    return undefined;
  }
}
