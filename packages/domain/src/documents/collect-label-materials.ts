import { createHash } from "node:crypto";
import { isPathCovered } from "../catalog/product-source-access.js";
import type { InquiryRecord } from "../intake/types.js";
import type { ReceivedMaterial } from "./store-types.js";
import type {
  LabelDocumentMaterial,
  LabelDocumentQuestion,
  LabelDocumentWriter,
  ProductSourceConfig,
  ProductSourceReader,
} from "./types.js";

/** These two gather unrelated topics, so a document would have no subject. */
const LABELS_WITHOUT_DOCUMENT = new Set(["topic.general", "topic.defect"]);
const MAX_FILES = 12;
export const MAX_FILE_CHARS = 24_000;
const MAX_TOTAL_CHARS = 90_000;

export function canHaveLabelDocument(labelKey: string): boolean {
  return !LABELS_WITHOUT_DOCUMENT.has(labelKey);
}

/** The label with the highest confidence, so a question lands in one document only. */
export function primaryLabelKey(labels: InquiryRecord["labels"]): string | null {
  let best: InquiryRecord["labels"][number] | null = null;
  for (const label of labels) {
    if (!best || label.confidence > best.confidence) best = label;
  }
  return best?.labelKey ?? null;
}

/** Tests repeat the code, and real env files may hold secrets. */
function isReadable(path: string): boolean {
  const name = path.split("/").at(-1)!;
  if (/\.(env|vars)(\.|$)|^\.env/.test(name)) return name.endsWith(".example");
  return !/\.(test|spec)\.|(^|[-./])lock(\.|$)|\.(png|jpe?g|gif|svg|ico|pdf|woff2?)$/i.test(
    path,
  );
}

export function filterSourcePaths(paths: string[], include: string[]): string[] {
  return paths.filter((path) => isReadable(path) && isPathCovered(path, include));
}

export type LabeledInquiry = Pick<
  InquiryRecord,
  "inquiryId" | "title" | "body" | "labels"
>;

export function questionsOfLabel(
  labelKey: string,
  inquiries: LabeledInquiry[],
  excludedInquiryIds: readonly string[] = [],
): LabelDocumentQuestion[] {
  return inquiries
    .filter(
      (inquiry) =>
        !excludedInquiryIds.includes(inquiry.inquiryId) &&
        primaryLabelKey(inquiry.labels) === labelKey,
    )
    .map(({ inquiryId, title, body }, index) => ({
      ref: `Q${index + 1}`,
      inquiryId,
      title,
      body,
    }));
}

/** Does not depend on the order in which the inquiries were read. */
export function questionsHash(
  questions: LabelDocumentQuestion[],
  answers: ReadonlyMap<string, string>,
): string {
  const rows = questions
    .map(({ inquiryId, title, body }) => [
      inquiryId,
      title,
      body,
      answers.get(inquiryId) ?? "",
    ])
    .sort((a, b) => a[0]!.localeCompare(b[0]!));
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

export type LabelMaterials = {
  questions: LabelDocumentQuestion[];
  materials: LabelDocumentMaterial[];
  /** Files left out or cut, with the reason. */
  notes: string[];
};

export async function collectLabelMaterials(input: {
  label: { key: string; displayName: string };
  inquiries: LabeledInquiry[];
  /** Answers people checked, by inquiry id. */
  answers: ReadonlyMap<string, string>;
  excludedInquiryIds?: readonly string[];
  received?: readonly ReceivedMaterial[];
  source?: { config: ProductSourceConfig; reader: ProductSourceReader };
  writer: LabelDocumentWriter;
}): Promise<LabelMaterials> {
  const questions = questionsOfLabel(
    input.label.key,
    input.inquiries,
    input.excludedInquiryIds,
  );
  const materials: LabelDocumentMaterial[] = [];
  for (const question of questions) {
    const answer = input.answers.get(question.inquiryId)?.trim();
    if (answer) {
      materials.push({
        ref: `A${question.ref.slice(1)}`,
        kind: "answer",
        title: question.title,
        text: answer,
      });
    }
  }
  const notes: string[] = [];
  let total = 0;
  for (const { materialId, title, body } of input.received ?? []) {
    if (total + body.length > MAX_TOTAL_CHARS) {
      notes.push(`${title}: left out, too much text`);
      continue;
    }
    total += body.length;
    materials.push({
      ref: `R${materials.filter((item) => item.kind === "received").length + 1}`,
      kind: "received",
      title,
      text: body,
      materialId,
    });
  }
  if (!input.source || questions.length === 0) {
    return { questions, materials, notes };
  }

  const { config, reader } = input.source;
  const { repository, commit } = config;
  const files = await reader.listFiles({ repository, commit });
  const paths = filterSourcePaths(
    files.map((file) => file.path),
    config.include,
  );
  const picked = await input.writer.selectFiles({
    label: input.label,
    questions,
    paths,
    limit: MAX_FILES,
  });
  const known = new Set(paths);
  const chosen = [
    ...new Set(Array.isArray(picked) ? picked.map(String) : []),
  ].filter((path) => {
    if (known.has(path)) return true;
    notes.push(`${path}: not in the registered files`);
    return false;
  });
  const texts = await Promise.all(
    chosen.slice(0, MAX_FILES).map(async (path) => ({
      path,
      ...(await reader.readFile({ repository, commit, path })),
    })),
  );
  for (const { path, text, url } of texts) {
    const cut = text.slice(0, MAX_FILE_CHARS);
    if (total + cut.length > MAX_TOTAL_CHARS) {
      notes.push(`${path}: left out, too much text`);
      continue;
    }
    if (cut.length < text.length) notes.push(`${path}: only the first part was read`);
    total += cut.length;
    materials.push({
      ref: `F${materials.filter((item) => item.kind === "file").length + 1}`,
      kind: "file",
      title: path,
      text: cut,
      url,
    });
  }
  return { questions, materials, notes };
}
