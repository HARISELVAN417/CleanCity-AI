import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface GarbageDetectionResult {
  garbageDetected: boolean;
  confidence: 'High' | 'Medium' | 'Low';
  wasteType: string;
  summary: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable live CCTV garbage detection.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function analyzeCctvFrameForGarbage(
  imageBuffer: Buffer,
  mimeType: string
): Promise<GarbageDetectionResult> {
  const ai = getGeminiClient();
  const base64Data = imageBuffer.toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: base64Data,
          },
        },
        {
          text: [
            'Analyze this municipal CCTV camera frame for visible garbage, litter, trash piles, overflowing bins, plastic waste, or sanitation debris on streets, walkways, or public grounds.',
            'Respond strictly using the JSON schema.',
            'Set garbageDetected to true only when actual garbage, litter, or waste needing sanitation cleaning is visibly present.',
            'Keep wasteType short (2-5 words) and summary concise (1 short sentence).',
          ].join(' '),
        },
      ],
    },
    config: {
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.LOW,
      },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          garbageDetected: {
            type: Type.BOOLEAN,
            description: 'Whether visible garbage, trash, litter, or waste pile is present in the camera frame.',
          },
          confidence: {
            type: Type.STRING,
            description: 'Confidence level: High, Medium, or Low.',
          },
          wasteType: {
            type: Type.STRING,
            description: 'Short label describing detected waste or Clean area.',
          },
          summary: {
            type: Type.STRING,
            description: 'One-sentence municipal sanitation observation of this frame.',
          },
        },
        required: ['garbageDetected', 'confidence', 'wasteType', 'summary'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response for the camera frame.');
  }

  const parsed = JSON.parse(rawText) as {
    garbageDetected?: unknown;
    confidence?: unknown;
    wasteType?: unknown;
    summary?: unknown;
  };

  const confidenceRaw = String(parsed.confidence || 'Medium');
  const confidence: 'High' | 'Medium' | 'Low' =
    confidenceRaw === 'High' || confidenceRaw === 'Low' ? confidenceRaw : 'Medium';

  return {
    garbageDetected: Boolean(parsed.garbageDetected),
    confidence,
    wasteType: String(parsed.wasteType || (parsed.garbageDetected ? 'Street garbage' : 'Clean area')).trim(),
    summary: String(
      parsed.summary ||
        (parsed.garbageDetected
          ? 'Visible garbage detected on camera requiring urgent cleanup.'
          : 'No garbage detected in camera view.')
    ).trim(),
  };
}
