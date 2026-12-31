// Multi-mode Invoice OCR / Parser:
// 1. Gemini Vision (when GEMINI_API_KEY / GOOGLE_API_KEY is configured) for images & PDFs
// 2. pdf-parse v2 (`PDFParse`) text extraction + deterministic Indian GST parser
// 3. Raw pasted bill text deterministic parser (works 100% offline / zero API key!)

import { parseIndianGstInvoiceText } from './vendorPhase234.js';
import { round2 } from './vendorManagement.js';

async function tryGeminiVisionOcr({ base64Data, mimeType }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  if (!apiKey || !base64Data || !mimeType) return null;

  const model = process.env.VENDOR_OCR_GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = [
    'Extract Indian GST vendor invoice details and return ONLY valid JSON with these exact keys:',
    '{"invoice_number":"","invoice_date":"YYYY-MM-DD","vendor_gstin":"","hsn_sac":"","taxable_amount":0,"cgst_amount":0,"sgst_amount":0,"igst_amount":0,"tax_amount":0,"total_amount":0}',
    'Use 0 for unknown numbers and "" for unknown strings. Do not include markdown fences.',
  ].join('\n');

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64Data } },
          ],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  });

  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!raw) return null;
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  const taxable = round2(parsed.taxable_amount || 0);
  const cgst = round2(parsed.cgst_amount || 0);
  const sgst = round2(parsed.sgst_amount || 0);
  const igst = round2(parsed.igst_amount || 0);
  const tax = round2(parsed.tax_amount || cgst + sgst + igst);
  const total = round2(parsed.total_amount || taxable + tax);
  return {
    invoice_number: String(parsed.invoice_number || '').trim().toUpperCase(),
    invoice_date: String(parsed.invoice_date || '').trim(),
    vendor_gstin: String(parsed.vendor_gstin || '').trim().toUpperCase(),
    hsn_sac: String(parsed.hsn_sac || '').trim(),
    taxable_amount: taxable,
    cgst_amount: cgst,
    sgst_amount: sgst,
    igst_amount: igst,
    tax_amount: tax,
    total_amount: total,
    confidence: 'HIGH',
    engine: `GEMINI_VISION (${model})`,
  };
}

export async function extractVendorInvoiceData({ base64Data = '', mimeType = '', rawText = '' }) {
  // 1. Direct pasted text
  if (rawText && !base64Data) {
    const parsed = parseIndianGstInvoiceText(rawText);
    return { success: true, data: { ...parsed, engine: 'TEXT_REGEX_PARSER' } };
  }

  // 2. Try Gemini Vision OCR if API key present
  if (base64Data && mimeType) {
    try {
      const gem = await tryGeminiVisionOcr({ base64Data, mimeType });
      if (gem && (gem.invoice_number || gem.total_amount > 0)) {
        return { success: true, data: gem };
      }
    } catch (err) {
      console.warn('Gemini invoice OCR fallback:', err?.message);
    }
  }

  // 3. For PDFs, fallback to pdf-parse v2 text extraction + GST regex parser
  if (base64Data && mimeType === 'application/pdf') {
    try {
      const { PDFParse } = await import('pdf-parse');
      const buf = Buffer.from(base64Data, 'base64');
      const parser = new PDFParse({ data: buf });
      const textRes = await parser.getText();
      if (typeof parser.destroy === 'function') await parser.destroy().catch(() => {});
      const extractedText = String(textRes?.text || '').trim();
      if (extractedText) {
        const parsed = parseIndianGstInvoiceText(extractedText);
        return { success: true, data: { ...parsed, engine: 'PDF_PARSE_REGEX', raw_preview: extractedText.slice(0, 400) } };
      }
    } catch (err) {
      return { success: false, error: `Could not extract text from PDF: ${err?.message || 'Unsupported PDF'}` };
    }
  }

  // 4. Image without Gemini key
  if (base64Data && mimeType.startsWith('image/')) {
    return {
      success: false,
      error: 'Image OCR requires GEMINI_API_KEY in server env. Upload a text-based PDF or paste invoice text instead.',
    };
  }

  return { success: false, error: 'Please upload a PDF/image or paste invoice text.' };
}
