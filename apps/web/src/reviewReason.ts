/** Why an answer had to change. The order is the order on screen. */
export const REVIEW_REASONS = [
  { value: 'unsupported', label: 'reasonUnsupported' },
  { value: 'off_question', label: 'reasonOffQuestion' },
  { value: 'amount', label: 'reasonAmount' },
  { value: 'should_ask', label: 'reasonShouldAsk' },
  { value: 'wording', label: 'reasonWording' },
  { value: 'lacking_material', label: 'reasonLackingMaterial' },
] as const

export type ReviewReason = (typeof REVIEW_REASONS)[number]['value']

export const reasonLabel = (reason: ReviewReason) =>
  REVIEW_REASONS.find((item) => item.value === reason)!.label
