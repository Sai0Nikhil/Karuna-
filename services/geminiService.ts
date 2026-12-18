import type { AnalysisResultData, Language } from '../types';

export const analyzeImage = async (
  imageDataUrl: string,
  description: string,
  language: Language,
  location: { lat: number; lon: number } | string | null,
): Promise<AnalysisResultData> => {
  const response = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl,
      description,
      language,
      location,
    }),
  });

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new Error(
      payload?.error ||
        'Failed to analyze the image. The model may be unable to process this request. Please try a different image or try again later.',
    );
  }

  return payload as AnalysisResultData;
};

export const generateFirstAidVisual = async (step: string, animal: string): Promise<string> => {
  const response = await fetch('/api/visual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ step, animal }),
  });

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.imageUrl) {
    throw new Error(payload?.error || 'Could not generate visual aid.');
  }

  return payload.imageUrl as string;
};