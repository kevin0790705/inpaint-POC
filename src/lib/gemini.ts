import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

export async function recognizeHighlightedPart(base64Image: string): Promise<string> {
  if (!ai) {
    throw new Error("Gemini API key is missing. Please configure it in the environment.");
  }

  // Remove the data:image/png;base64, prefix
  const base64Data = base64Image.split(',')[1];

  const response = await ai.models.generateContent({
    model: "gemini-3.1-pro-preview",
    contents: [
      "這是一張圖片（可能是線稿）。其中一個特定部位被標記為半透明紅色。請問這個被標記的部位名稱是什麼？請只回答該部位的專有名詞（繁體中文），不要有其他說明。例如：'鞋舌', '中底', '鞋領' 等。",
      {
        inlineData: {
          data: base64Data,
          mimeType: "image/png"
        }
      }
    ]
  });

  return response.text?.trim() || "未知部位";
}
