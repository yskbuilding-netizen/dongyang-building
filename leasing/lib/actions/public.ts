'use server';
import { submitInquiryForm, type InquiryState } from '@/lib/inquiry';

export async function submitInquiry(_prev: InquiryState, fd: FormData): Promise<InquiryState> {
  return submitInquiryForm(fd);
}
