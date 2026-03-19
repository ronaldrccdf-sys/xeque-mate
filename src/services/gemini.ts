import { GoogleGenAI, GenerateContentResponse } from "@google/genai";

export interface MeetingMessage {
  role: 'user' | 'model' | 'system';
  content: string;
  timestamp: number;
}

const getAI = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is missing from environment variables!");
  }
  return new GoogleGenAI({ apiKey: apiKey || "" });
};

// Helper for exponential backoff
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: any;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      
      // Check for rate limit errors in various formats
      const isQuotaError = error?.message?.includes("quota") || 
                          error?.status === "RESOURCE_EXHAUSTED" ||
                          (typeof error?.code === 'number' && error.code === 429) ||
                          (error?.error?.code === 429) ||
                          (error?.error?.status === "RESOURCE_EXHAUSTED");
      
      if (isQuotaError && i < maxRetries - 1) {
        // Longer delay for quota errors: 5s, 10s, 20s...
        const delay = Math.pow(2, i) * 5000 + Math.random() * 2000;
        console.warn(`Gemini Quota exceeded. Retrying in ${Math.round(delay)}ms... (Attempt ${i + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      
      // For other errors, shorter delay
      if (i < maxRetries - 1) {
        const delay = Math.pow(2, i) * 1000 + Math.random() * 500;
        console.warn(`Gemini API error. Retrying in ${Math.round(delay)}ms... (Attempt ${i + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      
      throw error;
    }
  }
  throw lastError;
}

export async function* getMeetingInsightsStream(transcript: string, participants: string, role: string, rolePrompt: string) {
  try {
    const ai = getAI();
    const response = await withRetry(() => ai.models.generateContentStream({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [{
            text: `Você é um assistente de insights em tempo real para reuniões corporativas (MeetIQ v2).
            Sua persona é focada no papel: ${role}. ${rolePrompt}
            
            CONTEXTO DA REUNIÃO (Transcrição):
            ${transcript || "Nenhuma transcrição disponível ainda."}
            
            PARTICIPANTES E SEUS PERFIS DISC:
            ${participants}
            
            INSTRUÇÕES:
            Forneça insights estratégicos IMEDIATOS e CIRÚRGICOS.
            Para cada insight, você deve dizer:
            1. O QUE FALAR: A frase ou ponto exato.
            2. COMO FALAR: O tom, a postura e a técnica de comunicação (ex: espelhamento, validação, assertividade) baseada no perfil DISC de quem está falando agora ou de quem você quer influenciar.
            
            Foque em intervenções de alto impacto que resolvam impasses ou direcionem a reunião para o objetivo.
            Responda em formato Markdown amigável com tópicos claros.`
          }]
        }
      ],
      config: {
        systemInstruction: "Você é um estrategista de comunicação em tempo real. Seu objetivo é fornecer intervenções cirúrgicas e táticas de alto impacto baseadas na análise comportamental DISC.",
      }
    }));

    for await (const chunk of response) {
      yield chunk.text;
    }
  } catch (error) {
    console.error("Erro ao obter insights:", error);
    yield "Não foi possível gerar insights no momento devido ao limite de cota da API. Por favor, aguarde um momento ou tente novamente mais tarde.";
  }
}

export async function estimateDISCStyle(participantName: string, recentUtterances: string[]) {
  try {
    if (recentUtterances.length < 2) return null;

    const ai = getAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [{
            text: `Analise as falas recentes de "${participantName}" e classifique-o nos critérios DISC (Dominância, Influência, Estabilidade e Conformidade).
            
            FALAS RECENTES:
            ${recentUtterances.join('\n')}
            
            FORMATO DE RESPOSTA (JSON):
            {
              "primary": "D" | "I" | "S" | "C",
              "scores": { "D": 0-100, "I": 0-100, "S": 0-100, "C": 0-100 },
              "tip": "Dica cirúrgica de como lidar com este perfil nesta reunião."
            }
            
            Responda APENAS o JSON.`
          }]
        }
      ],
      config: {
        responseMimeType: "application/json",
      }
    }));

    return JSON.parse(response.text);
  } catch (error) {
    console.error("Erro na análise DISC:", error);
    return null;
  }
}

export async function transcribeAudio(base64Audio: string, mimeType: string) {
  try {
    const ai = getAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                data: base64Audio,
                mimeType: mimeType
              }
            },
            {
              text: "Transcreva o áudio acima. Retorne APENAS o texto transcrito, sem comentários. Se não houver fala clara, retorne uma string vazia."
            }
          ]
        }
      ]
    }));

    return response.text || "";
  } catch (error) {
    console.error("Erro na transcrição Gemini:", error);
    return "";
  }
}

export async function* chatWithMeetingContextStream(transcript: string, userMessage: string, participants: string, useSearch: boolean = true) {
  try {
    const ai = getAI();
    const response = await withRetry(() => ai.models.generateContentStream({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [{
            text: `Você é o MeetIQ v2, um copiloto de IA para reuniões corporativas.
            Sua missão é ajudar o usuário com perguntas contextuais sobre a reunião atual.
            
            PARTICIPANTES: ${participants}
            
            CONTEXTO DA REUNIÃO (Transcrição):
            ${transcript || "Nenhuma transcrição disponível ainda."}
            
            PERGUNTA DO USUÁRIO:
            ${userMessage}
            
            INSTRUÇÕES:
            1. Responda de forma concisa, profissional e útil.
            2. Máximo 250 palavras.
            3. Responda sempre em Português do Brasil.
            4. Se não souber algo, admita com base no contexto disponível.
            ${useSearch ? '5. Use a ferramenta de pesquisa do Google se precisar de informações externas atualizadas para responder melhor ao usuário.' : '5. Não use pesquisa externa a menos que seja estritamente necessário.'}`
          }]
        }
      ],
      config: {
        systemInstruction: "Você é um Co-piloto de Reunião altamente inteligente. Seu objetivo é auxiliar o usuário durante uma reunião ao vivo.",
        tools: useSearch ? [{ googleSearch: {} }] : []
      }
    }));

    for await (const chunk of response) {
      // Check for grounding metadata if needed, but for streaming we usually just yield text
      yield chunk.text;
    }
  } catch (error) {
    console.error("Erro no chat da reunião:", error);
    yield "Encontrei um erro ao processar sua pergunta. Pode ser o limite de cota da API. Tente novamente em alguns segundos.";
  }
}

export async function transcribeAudioFrontend(audioBase64: string, mimeType: string = 'audio/webm', language: string = 'pt') {
  try {
    const ai = getAI();
    console.log("Gemini: Transcribing audio with mimeType:", mimeType);
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [
        {
          parts: [
            {
              inlineData: {
                data: audioBase64,
                mimeType: mimeType
              }
            },
            {
              text: `Transcreva este áudio em ${language}. Retorne apenas a transcrição, sem comentários adicionais.`
            }
          ]
        }
      ]
    }));
    return response.text;
  } catch (error) {
    console.error("Gemini transcription failed:", error);
    throw error;
  }
}

export async function generateExecutiveSummaryFrontend(meetingTitle: string, transcript: string) {
  try {
    const ai = getAI();
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [{
            text: `Você é um assistente executivo sênior.
            Gere um resumo executivo estruturado para a reunião: "${meetingTitle}".
            
            TRANSCRICAO COMPLETA:
            ${transcript}
            
            FORMATO DE RESPOSTA (JSON):
            {
              "summary": "Resumo geral em 3-4 parágrafos.",
              "decisions": ["Decisão 1", "Decisão 2"],
              "action_items": [
                { "who": "Nome", "what": "O que fazer", "due_when": "Prazo estimado" }
              ],
              "risks": ["Risco 1", "Risco 2"],
              "next_steps": ["Próximo passo 1", "Próximo passo 2"],
              "tone": "Profissional/Colaborativo/Tensionado/etc."
            }
            
            Responda APENAS o JSON.`
          }]
        }
      ],
      config: {
        responseMimeType: "application/json",
      }
    });

    return JSON.parse(response.text);
  } catch (error) {
    console.error("Erro ao gerar resumo executivo:", error);
    throw error;
  }
}
