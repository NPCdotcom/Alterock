import { useSyncExternalStore } from 'react'
import { inquiryStore, type InquiryEntry } from './inquiryStore.ts'

export function useInquiryEntry(inquiryId: string): InquiryEntry {
  return useSyncExternalStore(inquiryStore.subscribe, () =>
    inquiryStore.get(inquiryId),
  )
}
