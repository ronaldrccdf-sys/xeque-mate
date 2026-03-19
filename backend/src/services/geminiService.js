const { GoogleGenAI } = require('@google/genai');
const logger = require('../utils/logger');

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  logger.error('GEMINI_API_KEY is missing in environment variables');
}

const ai = new GoogleGenAI({ apiKey });

async function chat(systemInstruction, userMessage, maxRetries = 3) {
  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || 'gemini-3.1-pro-preview',
        contents: userMessage,
        config: {
          systemInstruction: systemInstruction
        }
      });
      return response.text;
    } catch (error) {
      attempt++;
      logger.warn(`Gemini chat attempt ${attempt} failed: ${error.message}`);
      if (attempt === maxRetries) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
}

async function chatJSON(systemInstruction, userMessage, maxRetries = 3) {
  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || 'gemini-3.1-pro-preview',
        contents: userMessage,
        config: {
          systemInstruction: systemInstruction,
          responseMimeType: 'application/json'
        }
      });
      return JSON.parse(response.text);
    } catch (error) {
      attempt++;
      logger.warn(`Gemini chatJSON attempt ${attempt} failed: ${error.message}`);
      if (attempt === maxRetries) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
}

async function chatStream(systemInstruction, userMessage, onToken, maxRetries = 3) {
  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      const response = await ai.models.generateContentStream({
        model: process.env.GEMINI_MODEL || 'gemini-3.1-pro-preview',
        contents: userMessage,
        config: {
          systemInstruction: systemInstruction
        }
      });
      let fullText = '';
      for await (const chunk of response) {
        const chunkText = chunk.text;
        fullText += chunkText;
        onToken(chunkText);
      }
      return fullText;
    } catch (error) {
      attempt++;
      logger.warn(`Gemini chatStream attempt ${attempt} failed: ${error.message}`);
      if (attempt === maxRetries) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
}

async function transcribeAudio(filePath, language = 'pt') {
  try {
    const fs = require('fs');
    const audioData = fs.readFileSync(filePath);
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [
        {
          inlineData: {
            data: audioData.toString('base64'),
            mimeType: 'audio/webm'
          }
        },
        {
          text: `Transcreva este áudio em ${language}. Retorne apenas a transcrição, sem comentários adicionais.`
        }
      ]
    });
    return response.text;
  } catch (error) {
    logger.error(`Gemini transcription failed: ${error.message}`);
    throw error;
  }
}

module.exports = {
  chat,
  chatJSON,
  chatStream,
  transcribeAudio
};
