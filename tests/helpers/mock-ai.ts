/**
 * A stand-in AI service for automated tests. It speaks both the Gemini and the
 * OpenAI-compatible formats, so the real provider code is exercised.
 * It is test equipment only and is never used by the application.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface MockControl {
  /** HTTP failures or raw text to return before behaving normally. */
  queue: ({ status: number; body?: string } | { raw: string })[];
  calls: { kind: string; system: string; prompt: string }[];
  unsupported: string[];
  maxQuestions: number;
  rejectSlots: Set<number>;
  fakeQuotes: boolean;
  failReport: boolean;
  /** Replaces what the stand-in "understands" from a description. */
  parsed?: object;
}

export function fresh(): MockControl {
  return { queue: [], calls: [], unsupported: [], maxQuestions: 100, rejectSlots: new Set(), fakeQuotes: false, failReport: false };
}

let counter = 0;

function reply(kind: string, system: string, prompt: string, control: MockControl): unknown {
  if (kind === "interpret") return control.parsed ?? understand(/<student_request>\n([\s\S]*?)\n<\/student_request>/.exec(prompt)![1]!);
  if (kind === "outline") {
    const pages = [...prompt.matchAll(/<source_page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/source_page>/g)];
    return {
      examinableTopics: pages.slice(0, 4).map(([, , text]) => {
        const words = text!.replace(/\s+/g, " ").trim().split(" ");
        return {
          name: words.slice(0, 3).join(" "),
          unit: "",
          quote: control.fakeQuotes ? "this sentence was invented and is absent from every page of the book" : words.slice(0, 12).join(" "),
        };
      }),
    };
  }
  if (kind === "coverage") {
    const topics = [...prompt.matchAll(/^- (\S+): (.+) \(/gm)];
    return {
      topics: topics.map(([, topicId, name]) => ({
        topicId,
        supported: !control.unsupported.includes(name!),
        pages: [1],
        reason: control.unsupported.includes(name!) ? "Not discussed in the document." : "Covered.",
      })),
      maxMeaningfulQuestions: control.maxQuestions,
    };
  }
  if (kind === "generate") {
    const slots = [...prompt.matchAll(/^- slot (\d+): topic "(.+?)" \(.*difficulty: (\w+)/gm)];
    const pages = [...system.matchAll(/<source_page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/source_page>/g)];
    return {
      questions: slots.map(([, slot, topic, difficulty]) => {
        const page = pages[Number(slot) % Math.max(pages.length, 1)];
        const quote = page ? page[2]!.replace(/\s+/g, " ").split(" ").slice(0, 12).join(" ") : "";
        counter += 1;
        return {
          slot: Number(slot),
          type: "descriptive",
          text: `Explain idea number ${counter} about ${topic} and give one example (${difficulty}).`,
          marks: difficulty === "easy" ? 3 : difficulty === "medium" ? 5 : 8,
          referenceAnswer: `SECRET-REFERENCE for ${topic}`,
          rubric: [
            { point: `SECRET-RUBRIC definition of ${topic}`, marks: 2 },
            { point: "SECRET-RUBRIC example", marks: 1 },
          ],
          sourceReferences: page
            ? [{ page: Number(page[1]), quote: control.fakeQuotes ? "this sentence was invented and is absent from every page of the book" : quote }]
            : [],
          estimatedMinutes: 4,
        };
      }),
      unfillable: [],
    };
  }
  if (kind === "audit") {
    const drafts = JSON.parse(prompt.slice(prompt.indexOf("Drafts:\n") + 8, prompt.lastIndexOf("]") + 1)) as { slot: number }[];
    return {
      results: drafts.map((d) => ({
        slot: d.slot,
        independentSolution: "checked",
        approved: !control.rejectSlots.has(d.slot),
        issues: control.rejectSlots.has(d.slot) ? "Reference answer is wrong." : "",
      })),
    };
  }
  if (kind === "evaluate") {
    const blocks = prompt.split("### questionId: ").slice(1);
    return {
      evaluations: blocks.map((block) => {
        const questionId = block.split("\n")[0]!.trim();
        const answer = /<student_answer>\n([\s\S]*?)\n<\/student_answer>/.exec(block)?.[1] ?? "";
        const share = /excellent/i.test(answer) ? 1 : /partial/i.test(answer) ? 0.5 : 0;
        const rubric = [...block.matchAll(/^ {2}\[(\d+)\] \(([\d.]+) marks\)/gm)];
        return {
          questionId,
          rubricAwards: rubric.map(([, index, marks]) => ({ index: Number(index), reason: "test", awarded: Number(marks) * share })),
          feedback: share === 1 ? "Complete and accurate." : share ? "Definition given, example weak." : "The answer does not address the question.",
          didWell: share ? "Stated the main idea." : "Nothing creditable.",
          missing: share === 1 ? "" : "A worked example.",
          suggestion: "Practise with one more example.",
          gaps: share === 1 ? [] : ["Worked example"],
        };
      }),
    };
  }
  const record = JSON.parse(prompt.slice(prompt.indexOf("{"), prompt.indexOf("\n\nWrite:"))) as {
    topics: { topicId: string; percentage: number; questions: number[] }[];
    questions: { number: number; topic: string; awarded: number; marks: number }[];
  };
  const good = record.questions.filter((q) => q.awarded === q.marks);
  const bad = record.questions.filter((q) => q.awarded < q.marks);
  return {
    summary: "Mock summary of the attempt.",
    masterySummary: "Mock mastery summary.",
    strengths: [
      ...good.map((q) => ({ concept: q.topic, detail: "Answered fully.", questionNumbers: [q.number] })),
      // An unsupported claim that the application must discard.
      { concept: "Invented strength", detail: "Not in the record.", questionNumbers: [999] },
    ],
    weaknesses: bad.map((q) => ({ concept: q.topic, detail: "Incomplete.", questionNumbers: [q.number] })),
    knowledgeGaps: bad.map((q) => ({ concept: "Worked example", detail: "Missing.", questionNumbers: [q.number] })),
    recommendations: record.topics
      .filter((t) => t.percentage < 75)
      .map((t) => ({ topicId: t.topicId, reason: "Marks lost.", concept: "Examples", practice: "Write two worked examples." })),
  };
}

/** A crude reader of the example requests, standing in for the model. */
function understand(request: string) {
  const find = (pattern: RegExp) => pattern.exec(request)?.[0] ?? "";
  const known = (names: string[]) => names.filter((n) => request.toLowerCase().includes(n.toLowerCase()));
  const subject = known(["Applied Chemistry", "Financial Accounting", "Python programming", "Marine Biology"])[0] ?? "";
  const unit = find(/Unit \d+/i);
  const chapter = find(/Chapter \d+/i);
  return {
    university: find(/(AKTU|Delhi) University/i),
    course: find(/B\.Tech|B\.Com|Computer Science/i),
    year: find(/\d(st|nd|rd|th) year/i),
    semester: find(/\d(st|nd|rd|th) semester/i),
    subject,
    level: find(/beginner level/i),
    units: unit ? [unit] : [],
    chapters: chapter ? [chapter] : [],
    topics: known(["Green Chemistry", "Depreciation", "loops", "functions", "Coral reefs"]).map((name) => ({ name, unit: unit || chapter })),
    questionCount: Number(/(\d+)[ -]questions?/i.exec(request)?.[1] ?? 0),
    difficulty: /medium/i.test(request) ? "medium" : /beginner/i.test(request) ? "easy" : "unspecified",
    durationMinutes: Number(/(\d+)[ -]minutes?/i.exec(request)?.[1] ?? 0),
    untimed: false,
    usesAttachedMaterial: /notes|attached|uploaded/i.test(request),
    mcq: "default",
    pageRange: "",
    instructions: "",
    institution: "",
  };
}

export async function startMockAi(control: MockControl, port = 0) {
  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const send = (status: number, value: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(typeof value === "string" ? value : JSON.stringify(value));
      };
      const body = JSON.parse(raw);
      const gemini = request.url!.includes(":generateContent");
      const system: string = gemini ? body.systemInstruction.parts[0].text : body.messages[0].content;
      const prompt: string = gemini ? body.contents[0].parts[0].text : body.messages[1].content.split("\n\nReply with only a JSON object")[0];
      const schema = gemini
        ? JSON.stringify(body.generationConfig)
        : body.messages[1].content.split("follows this JSON Schema:\n")[1];
      const kind = schema.includes("usesAttachedMaterial") ? "interpret"
        : schema.includes("examinableTopics") ? "outline"
        : schema.includes("maxMeaningfulQuestions") ? "coverage"
        : schema.includes("unfillable") ? "generate"
        : schema.includes("independentSolution") ? "audit"
        : schema.includes("evaluations") ? "evaluate" : "report";
      control.calls.push({ kind, system, prompt });

      const forced = control.queue.shift();
      if (forced && "status" in forced) return send(forced.status, forced.body ?? '{"error":{"message":"forced failure"}}');
      if (kind === "report" && control.failReport) return send(503, "{}");
      const text = forced ? forced.raw : JSON.stringify(reply(kind, system, prompt, control));
      send(200, gemini
        ? { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }
        : { choices: [{ finish_reason: "stop", message: { content: text } }] });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
