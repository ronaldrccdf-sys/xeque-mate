import { useState, useRef, useCallback, useEffect } from 'react';
import { transcribeAudioFrontend } from '../services/gemini';

interface UseAudioCaptureProps {
  meetingId?: string;
  lastSpeakerId?: string;
  currentSpeakerId?: string;
  externalStream?: MediaStream | null;
}

export function useAudioCapture({ meetingId, lastSpeakerId, currentSpeakerId, externalStream }: UseAudioCaptureProps = {}) {
  const isCapturingRef = useRef(false);
  const [isCapturing, setIsCapturingState] = useState(false);
  const [isSilent, setIsSilent] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const lastTranscriptionTimeRef = useRef<number>(0);
  const transcriptionErrorCountRef = useRef<number>(0);

  const setIsCapturing = (val: boolean) => {
    isCapturingRef.current = val;
    setIsCapturingState(val);
  };

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const sendTranscript = useCallback(async (text: string) => {
    console.log("sendTranscript called with text:", text, "meetingId:", meetingId, "currentSpeakerId:", currentSpeakerId);
    if (!meetingId || !text.trim()) {
      if (!meetingId) console.warn("sendTranscript: meetingId is missing!");
      return;
    }

    try {
      await fetch('/api/audio/transcript', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          meetingId,
          lastSpeakerId: currentSpeakerId || lastSpeakerId || '',
          timestampMs: Date.now(),
          text
        }),
      });
    } catch (error) {
      console.error('Erro ao enviar transcrição:', error);
    }
  }, [meetingId, lastSpeakerId, currentSpeakerId]);

  const startCapture = useCallback(async () => {
    // Clear previous errors
    setError(null);

    // Check for browser support
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    
    if (!SpeechRecognition) {
      setError("Seu navegador não suporta reconhecimento de voz. Por favor, use o Chrome ou Edge.");
      return;
    }

    // Check for mediaDevices support
    if (!navigator.mediaDevices || (!navigator.mediaDevices.getUserMedia && !externalStream)) {
      setError("Seu navegador não suporta acesso ao áudio.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'pt-BR';

    recognition.onstart = () => {
      console.log("Speech recognition started.");
      setIsSilent(false);
      setIsCapturing(true);
    };

    recognition.onresult = (event: any) => {
      console.log("Speech recognition result received.");
      setIsSilent(false);
      let currentInterim = "";
      let finalTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcriptPart = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcriptPart + " ";
        } else {
          currentInterim += transcriptPart;
        }
      }

      setInterimTranscript(currentInterim);

      if (finalTranscript) {
        console.log("Final transcript from SpeechRecognition:", finalTranscript);
        setTranscript(finalTranscript);
        sendTranscript(finalTranscript);
      }
    };

    recognition.onerror = (event: any) => {
      if (event.error === 'no-speech') {
        setIsSilent(true);
        return;
      }
      
      console.error("Speech recognition error", event.error);
      if (event.error === 'not-allowed') {
        setError("Permissão de microfone negada. Por favor, habilite o acesso ao microfone nas configurações do seu navegador (ícone de cadeado na barra de endereços).");
      } else if (event.error === 'network') {
        setError("Erro de rede no reconhecimento de voz. Verifique sua conexão.");
      } else {
        setError(`Erro no reconhecimento de voz: ${event.error}`);
      }
      setIsCapturing(false);
    };

    recognition.onend = () => {
      console.log("Speech recognition ended. isCapturing:", isCapturingRef.current);
      // Only restart if we are still supposed to be capturing and there's no fatal error
      if (isCapturingRef.current) {
        try {
          recognition.start();
        } catch (e) {
          console.error("Erro ao reiniciar reconhecimento:", e);
        }
      }
    };

    recognitionRef.current = recognition;
    
    try {
      recognition.start();
    } catch (e: any) {
      console.error("Falha ao iniciar reconhecimento:", e);
      setError(`Falha ao iniciar reconhecimento: ${e.message}`);
      return;
    }

    // MediaRecorder for chunking and Gemini transcription
    // We prioritize externalStream (meeting audio) if available, otherwise use mic
    const getStream = async () => {
      if (externalStream && externalStream.getAudioTracks().length > 0) {
        console.log("Usando áudio da reunião (compartilhamento de tela) para transcrição Gemini.");
        return externalStream;
      }
      console.log("Usando microfone para transcrição Gemini.");
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    };

    const setupMediaRecorder = (stream: MediaStream) => {
      // Determine supported MIME type
      const mimeTypes = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac'];
      const supportedType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || '';
      
      console.log("MIME type suportado para Gemini:", supportedType);
      
      const mediaRecorder = new MediaRecorder(stream, { mimeType: supportedType });
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size > 0 && isCapturingRef.current) {
          // If we have too many errors, wait longer between requests
          const now = Date.now();
          // Initial wait time of 60s if there's an error, increasing by 60s each time
          const waitTime = Math.min(transcriptionErrorCountRef.current * 60000, 600000); // Max 10 mins wait
          
          if (now - lastTranscriptionTimeRef.current < waitTime) {
            console.log(`Skipping Gemini transcription. Waiting for backoff: ${Math.round((waitTime - (now - lastTranscriptionTimeRef.current)) / 1000)}s remaining.`);
            return;
          }

          // Small chunks (less than 5KB) are likely just noise or silence, skip them to save quota
          if (event.data.size < 5000) {
            console.log("Audio chunk too small, skipping transcription to save quota.");
            return;
          }

          console.log("Chunk de áudio recebido, tamanho:", event.data.size);
          try {
            const base64 = await blobToBase64(event.data);
            console.log("Enviando chunk para o Gemini com mimeType:", mediaRecorder.mimeType);
            const text = await transcribeAudioFrontend(base64, mediaRecorder.mimeType);
            
            lastTranscriptionTimeRef.current = Date.now();
            transcriptionErrorCountRef.current = 0; // Reset errors on success

            if (text && text.trim()) {
              console.log("Transcrição Gemini:", text);
              sendTranscript(text);
            }
          } catch (e: any) {
            console.error("Erro na transcrição via Gemini frontend:", e);
            lastTranscriptionTimeRef.current = Date.now();
            
            // Check for rate limit errors (429 or RESOURCE_EXHAUSTED)
            const isRateLimit = e?.message?.includes("quota") || 
                               e?.status === "RESOURCE_EXHAUSTED" || 
                               e?.code === 429 ||
                               (e?.error?.code === 429);

            if (isRateLimit) {
              transcriptionErrorCountRef.current += 1;
              console.warn(`Gemini Rate Limit hit. Backoff level: ${transcriptionErrorCountRef.current}`);
            }
          }
        }
      };

      // Increased interval to 45 seconds to save quota (approx 1.3 requests per minute)
      mediaRecorder.start(45000); 
    };

    getStream().then(setupMediaRecorder).catch(err => {
      console.error("Erro ao acessar áudio para gravação Gemini:", err);
      // We don't set a fatal error here because SpeechRecognition might still be working on the mic
    });

  }, [isCapturing, meetingId, sendTranscript, externalStream, currentSpeakerId]);

  // Effect to handle dynamic stream switching when externalStream changes
  useEffect(() => {
    if (isCapturing && isCapturingRef.current) {
      console.log("Stream externo alterado ou speaker alterado, reiniciando captura para garantir fonte correta...");
      // We don't need to stop everything, just the MediaRecorder part if we want to be surgical,
      // but restarting the whole capture is safer to ensure all refs are updated.
      stopCapture();
      startCapture();
    }
  }, [externalStream]); // Only restart when the stream source changes

  const stopCapture = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsCapturing(false);
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
    }
  }, []);

  return {
    isCapturing,
    isSilent,
    transcript,
    interimTranscript,
    error,
    startCapture,
    stopCapture,
    setTranscript
  };
}
