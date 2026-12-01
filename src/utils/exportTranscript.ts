import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import type { TranscriptWindow } from '../types/transcription';
import { formatTimestamp } from './audio';

export function assembleFullTranscriptText(windows: TranscriptWindow[]): string {
  return windows
    .flatMap((win) => win.paragraphs)
    .filter((p) => p.trim().length > 0)
    .join('\n\n');
}

export function downloadTranscriptAsTxt(
  windows: TranscriptWindow[],
  sourceFileName: string
): void {
  const body = assembleFullTranscriptText(windows);
  // Prepend UTF-8 BOM so Urdu/Arabic renders cleanly across desktop editors
  const blob = new Blob(['\uFEFF' + body], { type: 'text/plain;charset=utf-8' });
  const baseName = stripExtension(sourceFileName);
  triggerBlobDownload(blob, `${baseName}-transcript.txt`);
}

export async function downloadTranscriptAsDocx(
  windows: TranscriptWindow[],
  sourceFileName: string,
  totalDurationSeconds: number
): Promise<void> {
  const baseName = stripExtension(sourceFileName);
  const durationLabel = formatTimestamp(totalDurationSeconds, totalDurationSeconds >= 3600);

  const docParagraphs: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `${baseName} — Verbatim Transcript`,
          bold: true,
          size: 26,
          font: 'Plus Jakarta Sans',
          color: '18181B',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 320 },
      children: [
        new TextRun({
          text: `Source: ${sourceFileName} · Duration: ${durationLabel}`,
          size: 19,
          font: 'Plus Jakarta Sans',
          color: '57534E',
        }),
      ],
    }),
  ];

  for (const win of windows) {
    if (win.paragraphs.length === 0) continue;

    for (const para of win.paragraphs) {
      docParagraphs.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: {
            line: 528, // ~2.2x line height so Arabic harakaat & Nastaliq glyphs never clip
            after: 240,
          },
          children: [
            new TextRun({
              text: para,
              rightToLeft: true,
              font: 'Noto Nastaliq Urdu',
              size: 26,
              color: '18181B',
            }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: docParagraphs,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, `${baseName}-transcript.docx`);
}

function stripExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  const raw = idx > 0 ? fileName.slice(0, idx) : fileName;
  return raw.replace(/[\\/:*?"<>|]/g, '_').trim() || 'transcript';
}

function triggerBlobDownload(blob: Blob, downloadName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = downloadName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
