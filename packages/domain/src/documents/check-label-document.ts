import type {
  LabelDocumentDraft,
  LabelDocumentMaterial,
  LabelDocumentQuestion,
  LabelDocumentSection,
  LabelDocumentStatement,
} from "./types.js";

/** Drafts for inquiries read only the first 1200 characters of a document. */
export const MAX_SECTION_CHARS = 1000;
/** Shorter quotes match by chance and prove nothing. */
const MIN_QUOTE_CHARS = 8;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";
/**
 * Line breaks, indentation and Markdown marks may differ; the rest must match.
 * Japanese has no spaces between words, so a line break there leaves nothing.
 */
const flat = (value: string): string =>
  value
    .replace(/`|\*\*/g, "")
    .replace(/\s+/g, " ")
    .replace(/ ?([\u3000-\u9fff\uff00-\uffef]) ?/g, "$1")
    .trim();

export function sectionBody(section: Pick<LabelDocumentSection, "statements">): string {
  return section.statements.map((statement) => statement.text).join("\n");
}

function checkStatement(
  statement: LabelDocumentStatement,
  materials: ReadonlyMap<string, LabelDocumentMaterial>,
): string[] {
  const start = `「${statement.text.slice(0, 30)}」`;
  if (statement.citations.length === 0) {
    return [`${start} に根拠がありません`];
  }
  const problems: string[] = [];
  const cited: string[] = [];
  for (const { ref, quote } of statement.citations) {
    const material = materials.get(ref);
    if (!material) {
      problems.push(`${start} の根拠 ${ref || "（番号なし）"} は材料にありません`);
      continue;
    }
    cited.push(material.text);
    if (flat(quote).length < MIN_QUOTE_CHARS) {
      problems.push(`${start} の引用が短すぎます（${ref}）`);
    } else if (!flat(material.text).includes(flat(quote))) {
      problems.push(`${start} の引用が ${ref} の本文と一致しません`);
    }
  }
  for (const [, code] of statement.text.matchAll(/`([^`]+)`/g)) {
    if (!cited.some((source) => flat(source).includes(flat(code!)))) {
      problems.push(`${start} の \`${code}\` が、挙げた根拠にありません`);
    }
  }
  return problems;
}

/**
 * Turns raw AI output into a draft people can review. This proves that the
 * quoted text exists, not that it was understood correctly.
 */
export function checkLabelDocument(input: {
  raw: unknown;
  label: { key: string; displayName: string };
  questions: LabelDocumentQuestion[];
  materials: LabelDocumentMaterial[];
}): LabelDocumentDraft {
  const raw = record(input.raw);
  const materials = new Map(input.materials.map((item) => [item.ref, item]));
  const questionRefs = new Set(input.questions.map((question) => question.ref));

  const unanswered = new Map<string, string>();
  for (const item of list(raw.unanswered).map(record)) {
    const ref = text(item.questionRef);
    if (questionRefs.has(ref)) {
      unanswered.set(ref, text(item.missing) || "必要な情報が書かれていません");
    }
  }

  const sections: LabelDocumentSection[] = [];
  for (const item of list(raw.sections).map(record)) {
    const statements = list(item.statements)
      .map(record)
      .map((statement) => ({
        text: text(statement.text),
        citations: list(statement.citations)
          .map(record)
          .map((citation) => ({ ref: text(citation.ref), quote: text(citation.quote) })),
      }))
      .filter((statement) => statement.text);
    const heading = text(item.heading);
    if (!heading || statements.length === 0) continue;
    const refs = [...new Set(list(item.questionRefs).map(text))].filter((ref) =>
      questionRefs.has(ref),
    );
    // Only says that nothing was found, which the unanswered list already tells.
    if (
      refs.length > 0 &&
      refs.every((ref) => unanswered.has(ref)) &&
      statements.every((statement) => statement.citations.length === 0)
    ) {
      continue;
    }
    const problems = statements.flatMap((statement) =>
      checkStatement(statement, materials),
    );
    if (sectionBody({ statements }).length > MAX_SECTION_CHARS) {
      problems.push(`本文が${MAX_SECTION_CHARS}文字を超えています`);
    }
    if (sections.some((section) => section.heading === heading)) {
      problems.push("同じ見出しがほかにもあります");
    }
    sections.push({
      heading,
      statements,
      questionRefs: refs,
      conflicts: list(item.conflicts).map(text).filter(Boolean),
      problems,
    });
  }
  if (sections.length === 0 && unanswered.size === 0) {
    throw new Error("the AI returned no document");
  }

  const handled = new Set(sections.flatMap((section) => section.questionRefs));
  for (const ref of questionRefs) {
    if (!handled.has(ref) && !unanswered.has(ref)) {
      unanswered.set(ref, "下書きで扱われていません");
    }
  }
  return {
    labelKey: input.label.key,
    title: text(raw.title) || input.label.displayName,
    sections,
    unanswered: [...unanswered].map(([questionRef, missing]) => ({
      questionRef,
      missing,
    })),
  };
}
