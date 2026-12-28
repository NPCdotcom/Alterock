export type InquiryLabelsView = {
  inquiryId: string;
  tenantId: string;
  issueKey: string;
  title: string;
  body: string;
  classificationStatus: "pending" | "classified" | "failed";
  labelConfirmationStatus: "none" | "proposed" | "confirmed";
  state: string;
  labels: Array<{
    labelId: string;
    labelKey: string;
    displayName: string;
    confidence: number;
  }>;
  /** Labels that can be added. Absent once confirmed. */
  otherLabels?: Array<{ labelId: string; labelKey: string; displayName: string }>;
};

export type ConfirmLabelsResponse = {
  status: "confirmed" | "already_confirmed";
  revised?: boolean;
  inquiry: InquiryLabelsView;
};

export function inquiryLabelsPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}`;
}

export function confirmLabelsPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}/labels/confirm`;
}

export async function fetchInquiryLabels(
  inquiryId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: InquiryLabelsView } | { ok: false; status: number; message: string }> {
  const response = await fetchImpl(inquiryLabelsPath(inquiryId));
  const body = (await response.json()) as InquiryLabelsView & {
    message?: string;
  };
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `GET failed (${response.status})`,
    };
  }
  return { ok: true, body };
}

export async function postConfirmLabels(
  input: {
    inquiryId: string;
    actor: string;
    labels?: InquiryLabelsView["labels"];
  },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: ConfirmLabelsResponse }
  | { ok: false; status: number; message: string }
> {
  const response = await fetchImpl(confirmLabelsPath(input.inquiryId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor: input.actor,
      labels: input.labels,
    }),
  });
  const body = (await response.json()) as ConfirmLabelsResponse & {
    message?: string;
  };
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST failed (${response.status})`,
    };
  }
  return { ok: true, body };
}
