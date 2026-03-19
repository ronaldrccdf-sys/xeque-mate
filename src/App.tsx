import { useState, useEffect, useRef } from 'react';
import { 
  Mic, MicOff, MessageSquare, Lightbulb, 
  Settings, Users, Clock, ChevronRight,
  Sparkles, MessageCircle, LayoutDashboard,
  Play, Plus, Info, Maximize2, PictureInPicture,
  FileText, Send
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { useAudioCapture } from './hooks/useAudioCapture';
import { useMeetingStore } from './store/meetingStore';
import { useMeetingSSE } from './hooks/useMeetingSSE';
import axios from 'axios';
import { getMeetingInsightsStream, chatWithMeetingContextStream, generateExecutiveSummaryFrontend, estimateDISCStyle } from './services/gemini';

const ROLE_PROMPTS: Record<string, string> = {
  consultoria: "Foco em aconselhamento jurídico, prevenção de riscos, conformidade e estruturação de negócios.",
  contencioso: "Foco em estratégia processual, provas, argumentos de defesa/ataque e riscos de sucumbência.",
  teses: "Foco em doutrina, jurisprudência, teses jurídicas inovadoras e argumentação acadêmica/técnica."
};

export default function App() {
  const { 
    currentMeeting, 
    participants: storeParticipants, 
    utterances, 
    isRecording, 
    isSilent: storeIsSilent,
    setMeeting,
    setRecording,
    setSilent,
    addUtterance,
    updateParticipant,
    fetchMeeting,
    startMeeting,
    endMeeting
  } = useMeetingStore();

  const lastUtterance = utterances[utterances.length - 1];
  const [currentSpeakerId, setCurrentSpeakerId] = useState<string>("");
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null);
  const [screenShareError, setScreenShareError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const { 
    isCapturing, 
    isSilent, 
    transcript, 
    interimTranscript,
    error: captureError,
    startCapture, 
    stopCapture, 
    setTranscript 
  } = useAudioCapture({
    meetingId: currentMeeting?.id,
    lastSpeakerId: lastUtterance?.participant_id,
    currentSpeakerId,
    externalStream: videoStream
  });

  useMeetingSSE(currentMeeting?.id);

  const [insights, setInsights] = useState<string>("Inicie uma reunião para obter insights da IA...");
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [useSearch, setUseSearch] = useState(true);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Setup state
  const [isSetup, setIsSetup] = useState(true);
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingPlatform, setMeetingPlatform] = useState("Google Meet");
  const [userRole, setUserRole] = useState("consultoria");
  const [participantsInput, setParticipantsInput] = useState("");

  // Sync silent state
  useEffect(() => {
    setSilent(isSilent);
  }, [isSilent, setSilent]);

  // Sync recording state
  useEffect(() => {
    setRecording(isCapturing);
  }, [isCapturing, setRecording]);

  const startScreenShare = async () => {
    setScreenShareError(null);
    setIsVideoReady(false);
    try {
      // Use CaptureController to prevent switching focus to the shared tab (Chrome 109+)
      let controller: any = null;
      if ('CaptureController' in window) {
        controller = new (window as any).CaptureController();
        if (controller.setFocusBehavior) {
          controller.setFocusBehavior('no-focus-change');
        }
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        // @ts-ignore
        controller,
        video: {
          displaySurface: 'browser',
          selfBrowserSurface: 'exclude',
          preferCurrentTab: false,
          surfaceSwitching: 'include',
        } as any,
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }
      });
      
      const hasAudio = stream.getAudioTracks().length > 0;
      if (!hasAudio) {
        setScreenShareError("Aviso: Você compartilhou a tela mas NÃO marcou a opção 'Compartilhar áudio'. A transcrição continuará usando seu microfone.");
      } else {
        setScreenShareError(null);
      }
      
      setVideoStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      
      // Handle stream stop
      stream.getVideoTracks()[0].onended = () => {
        setVideoStream(null);
      };
    } catch (err: any) {
      console.error("Erro ao compartilhar tela:", err);
      if (err.name === 'NotAllowedError' || err.message?.includes('denied')) {
        setScreenShareError("Acesso Negado: Você cancelou o compartilhamento ou não selecionou uma tela. Clique no botão abaixo para tentar novamente.");
      } else if (err.name === 'SecurityError') {
        setScreenShareError("Erro de Segurança: O navegador bloqueou o compartilhamento. Verifique as permissões do site.");
      } else {
        setScreenShareError(`Erro: ${err.message || "Falha ao iniciar compartilhamento"}. Tente novamente.`);
      }
    }
  };

  const togglePiP = async () => {
    if (videoRef.current && document.pictureInPictureEnabled && isVideoReady) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await videoRef.current.requestPictureInPicture();
        }
      } catch (e) {
        console.error("Erro PiP:", e);
      }
    }
  };

  const stopScreenShare = () => {
    if (videoStream) {
      videoStream.getTracks().forEach(track => track.stop());
      setVideoStream(null);
    }
  };

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const [isDiarizing, setIsDiarizing] = useState(false);

  const [isGeneratingInsights, setIsGeneratingInsights] = useState(false);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);

  const handleGenerateManualSummary = async () => {
    if (!currentMeeting || (utterances.length === 0 && !transcript)) return;
    
    setIsGeneratingSummary(true);
    setInsights("### Gerando Resumo Executivo...\n\nPor favor, aguarde enquanto a IA analisa toda a transcrição e os insights gerados até agora.");
    
    try {
      const transcriptText = utterances.map(u => `${u.speaker_label}: ${u.text}`).join('\n');
      const localFinal = transcript.trim();
      const fullTranscript = (transcriptText + (localFinal ? `\n${localFinal}` : '')).trim();
      
      const summaryJson = await generateExecutiveSummaryFrontend(currentMeeting.title, fullTranscript);
      
      const summaryMarkdown = `## Resumo Executivo (Parcial)
      
${summaryJson.summary}

### Decisões Tomadas
${summaryJson.decisions.map((d: string) => `- ${d}`).join('\n')}

### Próximos Passos
${summaryJson.next_steps.map((s: string) => `- ${s}`).join('\n')}

### Itens de Ação
${summaryJson.action_items.map((a: any) => `- **${a.who}**: ${a.what} (Prazo: ${a.due_when})`).join('\n')}

### Riscos Identificados
${summaryJson.risks.map((r: string) => `- ${r}`).join('\n')}`;

      setInsights(summaryMarkdown);
    } catch (error) {
      console.error("Erro ao gerar resumo manual:", error);
      setInsights(prev => prev + "\n\n❌ **Erro ao gerar resumo.** Pode ser o limite de cota da API. Tente novamente em alguns segundos.");
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const [lastInsightsTranscriptLength, setLastInsightsTranscriptLength] = useState(0);
  const lastRefreshTimeRef = useRef<number>(0);
  const lastDISCAnalysisRef = useRef<Record<string, number>>({});
  const lastInsightsErrorTimeRef = useRef<number>(0);
  const insightsErrorCountRef = useRef<number>(0);

  const refreshInsights = async () => {
    if (!currentMeeting) return;
    
    // Throttle manual/auto refreshes to at least 30 seconds apart
    const now = Date.now();
    
    // If we have too many errors, wait longer between requests
    const waitTime = Math.max(30000, Math.min(insightsErrorCountRef.current * 60000, 600000)); // Max 10 mins wait
    if (now - lastRefreshTimeRef.current < waitTime && lastRefreshTimeRef.current !== 0) {
      console.log(`Skipping insights refresh: too soon since last refresh (waiting ${waitTime/1000}s).`);
      return;
    }
    lastRefreshTimeRef.current = now;
    
    const transcriptText = utterances.map(u => `${u.speaker_label}: ${u.text}`).join('\n');
    const localFinal = transcript.trim();
    const localInterim = interimTranscript.trim();
    const fullTranscript = (transcriptText + (localFinal ? `\n${localFinal}` : '') + (localInterim ? `\n${localInterim}` : '')).trim();

    // Only refresh if transcript has grown significantly (at least 100 characters) or it's the first time
    if (fullTranscript.length > 0 && Math.abs(fullTranscript.length - lastInsightsTranscriptLength) < 100 && lastInsightsTranscriptLength > 0) {
      console.log("Skipping insights refresh: transcript hasn't grown enough.");
      return;
    }

    setIsGeneratingInsights(true);
    try {
      let currentText = transcriptText;
      if (localFinal) {
        currentText += (currentText ? '\n' : '') + `\n(Finalizado): ${localFinal}`;
      }
      if (localInterim) {
        currentText += (currentText ? '\n' : '') + `\n(Em andamento): ${localInterim}`;
      }

      console.log("Refreshing insights with transcript length:", currentText.length);
      
      const participantsContext = storeParticipants.map(p => 
        `${p.name} (${p.disc_profile ? `Perfil DISC: ${p.disc_profile.primary}` : 'Perfil ainda não identificado'})`
      ).join(', ');
      const rolePrompt = ROLE_PROMPTS[userRole] || ROLE_PROMPTS.consultoria;

      const stream = getMeetingInsightsStream(currentText, participantsContext, userRole, rolePrompt);
      
      setInsights(""); // Clear previous
      for await (const chunk of stream) {
        if (chunk) {
          setInsights(prev => prev + chunk);
        }
      }
      setLastInsightsTranscriptLength(currentText.length);
      insightsErrorCountRef.current = 0; // Reset on success
    } catch (error) {
      console.error("Falha ao atualizar insights:", error);
      lastInsightsErrorTimeRef.current = Date.now();
      if (error instanceof Error && error.message.includes("quota")) {
        insightsErrorCountRef.current += 1;
        setInsights(prev => prev + "\n\n⚠️ **Limite de cota atingido.** O sistema pausou as atualizações automáticas por alguns minutos para economizar recursos.");
      }
    } finally {
      setIsGeneratingInsights(false);
    }
  };

  // Real-time DISC classification
  useEffect(() => {
    if (!currentMeeting || utterances.length === 0) return;

    const lastUtterance = utterances[utterances.length - 1];
    const participantId = lastUtterance.participant_id;
    const participant = storeParticipants.find(p => p.id === participantId);

    if (!participant) return;

    // Only analyze if we have enough utterances for this participant and haven't analyzed recently (at least 5 mins apart)
    const now = Date.now();
    const lastAnalysis = lastDISCAnalysisRef.current[participantId] || 0;
    
    const participantUtterances = utterances
      .filter(u => u.participant_id === participantId)
      .map(u => u.text);

    if (participantUtterances.length >= 10 && participantUtterances.length % 20 === 0 && (now - lastAnalysis > 300000)) {
      const analyze = async () => {
        lastDISCAnalysisRef.current[participantId] = now;
        try {
          const disc = await estimateDISCStyle(participant.name, participantUtterances.slice(-10));
          if (disc) {
            updateParticipant({ ...participant, disc_profile: disc });
          }
        } catch (err) {
          console.error("Erro na análise DISC periódica:", err);
        }
      };
      analyze();
    }
  }, [utterances.length, currentMeeting, storeParticipants, updateParticipant]);

  // Periodic insights generation
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isCapturing && currentMeeting) {
      // Initial refresh
      refreshInsights();
      
      interval = setInterval(() => {
        refreshInsights();
      }, 120000); // Every 120 seconds to save quota
      return () => clearInterval(interval);
    }
  }, [isCapturing, currentMeeting]);

  const handleSendMessage = async () => {
    if (!inputMessage.trim() || !currentMeeting) return;

    const userMsg = {
      role: 'user',
      content: inputMessage,
      timestamp: Date.now()
    };

    setChatMessages(prev => [...prev, userMsg]);
    const currentInput = inputMessage;
    setInputMessage("");
    setIsTyping(true);

    try {
      const transcriptText = utterances.map(u => `${u.speaker_label}: ${u.text}`).join('\n');
      const participantsNames = storeParticipants.map(p => p.name).join(', ');
      
      const stream = chatWithMeetingContextStream(transcriptText, currentInput, participantsNames, useSearch);
      
      let aiResponse = "";
      const modelMsg = { role: 'model', content: "", timestamp: Date.now() };
      setChatMessages(prev => [...prev, modelMsg]);

      for await (const chunk of stream) {
        if (chunk) {
          aiResponse += chunk;
          setChatMessages(prev => {
            const last = prev[prev.length - 1];
            return [...prev.slice(0, -1), { ...last, content: aiResponse }];
          });
        }
      }
    } catch (error) {
      console.error("Erro no chat:", error);
    } finally {
      setIsTyping(false);
    }
  };

  const [isStarting, setIsStarting] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [isConfirmingEnd, setIsConfirmingEnd] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);

  const handleStartMeeting = async () => {
    setSetupError(null);
    if (!participantsInput.trim() || !meetingTitle.trim()) {
      setSetupError("Por favor, preencha o título e os participantes.");
      return;
    }

    setIsStarting(true);
    try {
      // 1. Create meeting
      const meetingRes = await axios.post('/api/meetings', {
        title: meetingTitle,
        platform: meetingPlatform,
        role: userRole
      });
      const meeting = meetingRes.data;

      // 2. Add participants
      const names = participantsInput.split(',').map(n => n.trim()).filter(n => n);
      for (const name of names) {
        await axios.post('/api/participants', {
          meeting_id: meeting.id,
          name: name,
          role_hint: ''
        });
      }

      // 3. Start meeting on backend
      await axios.put(`/api/meetings/${meeting.id}/start`);
      
      // 4. Update store
      await fetchMeeting(meeting.id);
      
      setIsSetup(false);
      startCapture();
    } catch (error) {
      console.error("Erro ao iniciar reunião:", error);
      setSetupError("Erro ao iniciar reunião no servidor. Tente novamente.");
    } finally {
      setIsStarting(false);
    }
  };

  const handleEndMeeting = async () => {
    if (!currentMeeting) return;
    setIsConfirmingEnd(true);
  };

  const confirmEndMeeting = async () => {
    if (!currentMeeting) return;
    setIsConfirmingEnd(false);
    stopCapture();
    
    try {
      const transcriptText = utterances.map(u => `${u.speaker_label}: ${u.text}`).join('\n');
      const summaryJson = await generateExecutiveSummaryFrontend(currentMeeting.title, transcriptText);
      
      // Save to backend
      const res = await axios.post(`/api/summary/${currentMeeting.id}`, summaryJson);
      const summary = res.data;
      
      setInsights(`## Resumo Executivo\n\n${summary.summary}\n\n### Decisões\n${summary.decisions.map((d: string) => `- ${d}`).join('\n')}`);
      setMeeting({ ...currentMeeting, status: 'completed' });
    } catch (error) {
      console.error("Erro ao encerrar reunião e gerar resumo:", error);
    }
  };

  if (isSetup) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] text-white font-sans flex items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full bg-[#141414] border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-4 sm:space-y-6"
        >
          <div className="text-center space-y-2">
            <div className="w-16 h-16 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-500/20 mx-auto mb-4">
              <Sparkles className="w-8 h-8 text-black" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight">MeetIQ v2</h1>
            <p className="text-white/40 text-sm">Seu copiloto de IA em tempo real</p>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-white/40">Título da Reunião</label>
              <input 
                type="text"
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="Ex: Reunião com a empresa para debater teses jurídicas."
                className="w-full bg-[#0A0A0A] border border-white/10 rounded-xl p-3 text-sm focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-widest text-white/40">Plataforma</label>
                <select 
                  value={meetingPlatform}
                  onChange={(e) => setMeetingPlatform(e.target.value)}
                  className="w-full bg-[#0A0A0A] border border-white/10 rounded-xl p-3 text-sm focus:outline-none"
                >
                  <option>Google Meet</option>
                  <option>Zoom</option>
                  <option>Microsoft Teams</option>
                  <option>Outro</option>
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-widest text-white/40">Seu Papel</label>
                <select 
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value)}
                  className="w-full bg-[#0A0A0A] border border-white/10 rounded-xl p-3 text-sm focus:outline-none"
                >
                  <option value="consultoria">Consultoria</option>
                  <option value="contencioso">Contencioso</option>
                  <option value="teses">Exposição de Teses</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-white/40 flex items-center gap-2">
                <Users className="w-3 h-3" /> Participantes (separados por vírgula)
              </label>
              <textarea 
                value={participantsInput}
                onChange={(e) => setParticipantsInput(e.target.value)}
                placeholder="João, Maria, Carlos..."
                className="w-full bg-[#0A0A0A] border border-white/10 rounded-xl p-4 text-sm focus:outline-none focus:border-emerald-500/50 transition-colors h-24 resize-none"
              />
            </div>

            {setupError && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-500 text-[10px] text-center font-bold uppercase tracking-wider"
              >
                {setupError}
              </motion.div>
            )}
          </div>

          <button 
            onClick={handleStartMeeting}
            disabled={isStarting}
            className="w-full py-4 bg-emerald-500 text-black rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg shadow-emerald-500/20 group"
          >
            {isStarting ? (
              <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
            ) : (
              <Play className="w-5 h-5 group-hover:scale-110 transition-transform" />
            )}
            {isStarting ? 'Iniciando...' : 'Iniciar Co-piloto'}
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white font-sans selection:bg-emerald-500/30">
      {/* Modal de Confirmação de Encerramento */}
      <AnimatePresence>
        {isConfirmingEnd && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="max-w-sm w-full bg-[#141414] border border-white/10 rounded-3xl p-6 shadow-2xl space-y-6"
            >
              <div className="text-center space-y-2">
                <div className="w-12 h-12 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Info className="w-6 h-6 text-red-500" />
                </div>
                <h3 className="text-lg font-bold">Encerrar Reunião?</h3>
                <p className="text-sm text-white/40">
                  Isso irá parar a gravação e gerar o resumo executivo final.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => setIsConfirmingEnd(false)}
                  className="py-3 bg-white/5 hover:bg-white/10 rounded-xl text-sm font-bold transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={confirmEndMeeting}
                  className="py-3 bg-red-500 text-white rounded-xl text-sm font-bold hover:bg-red-600 transition-colors"
                >
                  Encerrar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="h-16 border-b border-white/10 flex items-center justify-between px-6 bg-[#0A0A0A]/80 backdrop-blur-md sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Sparkles className="w-5 h-5 text-black" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">MeetIQ v2</h1>
          {isCapturing && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-full"
            >
              <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
              <span className="text-xs font-medium text-emerald-500 uppercase tracking-wider">Sessão Ativa</span>
            </motion.div>
          )}
        </div>
        
        <div className="flex items-center gap-4">
          {captureError && (
            <motion.div 
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="hidden lg:flex items-center gap-2 px-3 py-1.5 bg-red-500/10 border border-red-500/20 rounded-lg text-red-500 text-[10px] font-bold uppercase tracking-wider"
            >
              <Info className="w-3 h-3" />
              {captureError}
            </motion.div>
          )}
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-white/5 rounded-lg border border-white/5">
            <Users className="w-3.5 h-3.5 text-white/40" />
            <select 
              value={currentSpeakerId}
              onChange={(e) => setCurrentSpeakerId(e.target.value)}
              className="bg-transparent text-[10px] text-white/60 font-bold uppercase tracking-wider focus:outline-none cursor-pointer"
            >
              <option value="" className="bg-[#141414]">Identificar Orador...</option>
              {storeParticipants.map(p => (
                <option key={p.id} value={p.id} className="bg-[#141414]">{p.name}</option>
              ))}
            </select>
          </div>
          <button 
            onClick={isCapturing ? stopCapture : startCapture}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-all ${
              isCapturing 
                ? 'bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20' 
                : 'bg-emerald-500 text-black hover:bg-emerald-400'
            }`}
          >
            {isCapturing ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {isCapturing ? 'Parar Sessão' : 'Retomar Co-pilot'}
          </button>
          <button 
            onClick={handleEndMeeting}
            className="px-4 py-2 bg-white/5 border border-white/10 rounded-xl text-xs font-bold hover:bg-white/10 transition-colors"
          >
            Encerrar Reunião
          </button>
          <button 
            onClick={() => setIsSetup(true)}
            className="p-2 hover:bg-white/5 rounded-lg transition-colors text-white/60"
            title="Nova Reunião"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </header>
      
      {captureError && (
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-red-500 text-white text-[10px] font-bold uppercase tracking-widest py-2 px-6 flex items-center justify-center gap-2 z-50"
        >
          <Info className="w-3 h-3" />
          {captureError}
        </motion.div>
      )}

      <main className="max-w-[1920px] mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 h-[calc(100vh-6rem)] overflow-hidden">
        {/* Coluna Esquerda: Transcrição */}
        <div className="lg:col-span-3 flex flex-col gap-4 overflow-hidden">
          <div className="flex-1 bg-[#141414] border border-white/5 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="p-3 border-b border-white/5 flex items-center justify-between bg-[#1A1A1A]">
              <div className="flex items-center gap-2">
                <LayoutDashboard className="w-4 h-4 text-emerald-500" />
                <h2 className="text-[10px] font-bold uppercase tracking-widest text-white/40">Transcrição em Tempo Real</h2>
              </div>
            </div>
            
            <div className="flex-1 p-4 overflow-y-auto space-y-4 font-mono text-xs leading-relaxed scrollbar-thin scrollbar-thumb-white/10">
              {utterances.length === 0 && !transcript && (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2 opacity-20">
                  <Mic className="w-6 h-6" />
                  <p className="text-[10px]">Aguardando áudio...</p>
                </div>
              )}
              
              {utterances.map((u) => {
                const participant = storeParticipants.find(p => p.id === u.participant_id);
                const disc = participant?.disc_profile;
                
                return (
                  <div key={u.id} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-emerald-500 font-bold text-[9px] uppercase tracking-tighter">{u.speaker_label}</span>
                        {disc && (
                          <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold text-black ${
                            disc.primary === 'D' ? 'bg-red-400' :
                            disc.primary === 'I' ? 'bg-yellow-400' :
                            disc.primary === 'S' ? 'bg-green-400' :
                            'bg-blue-400'
                          }`}>
                            {disc.primary}
                          </span>
                        )}
                      </div>
                      <span className="text-[8px] text-white/20">{new Date(u.timestamp_ms).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-white/80">{u.text}</p>
                  </div>
                );
              })}

              {(transcript || interimTranscript) && (
                <div className="text-white/70 border-t border-white/5 pt-2">
                  <span className="text-emerald-500 font-bold mr-1">{isSilent ? 'SILENCIOSO:' : 'PROCESSANDO:'}</span>
                  {transcript}
                  <span className="opacity-40">{interimTranscript}</span>
                  <motion.span 
                    animate={{ opacity: isSilent ? 0.2 : [0, 1, 0] }}
                    transition={{ repeat: Infinity, duration: 1 }}
                    className="inline-block w-1 h-3 bg-emerald-500 ml-0.5 translate-y-0.5"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 bg-[#141414] border border-white/5 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="p-3 border-b border-white/5 flex items-center justify-between bg-[#1A1A1A]">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-500" />
                <h2 className="text-[10px] font-bold uppercase tracking-widest text-white/40">Perfis DISC dos Participantes</h2>
              </div>
            </div>
            <div className="flex-1 p-4 overflow-y-auto space-y-3 scrollbar-thin scrollbar-thumb-white/10">
              {storeParticipants.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center opacity-20">
                  <p className="text-[10px]">Nenhum participante identificado.</p>
                </div>
              )}
              {storeParticipants.map((p) => (
                <div key={p.id} className="p-2 bg-white/5 rounded-xl border border-white/5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-white/80">{p.name}</span>
                    {p.disc_profile ? (
                      <div className="flex items-center gap-1">
                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold text-black ${
                          p.disc_profile.primary === 'D' ? 'bg-red-400' :
                          p.disc_profile.primary === 'I' ? 'bg-yellow-400' :
                          p.disc_profile.primary === 'S' ? 'bg-green-400' :
                          'bg-blue-400'
                        }`}>
                          {p.disc_profile.primary}
                        </span>
                        <span className="text-[8px] text-white/40 uppercase tracking-tighter">
                          {p.disc_profile.primary === 'D' ? 'Dominância' :
                           p.disc_profile.primary === 'I' ? 'Influência' :
                           p.disc_profile.primary === 'S' ? 'Estabilidade' :
                           'Conformidade'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[8px] text-white/20 italic">Analisando...</span>
                    )}
                  </div>
                  {p.disc_profile?.tip && (
                    <div className="p-2 bg-emerald-500/5 rounded-lg border border-emerald-500/10">
                      <p className="text-[9px] text-emerald-500/80 leading-tight italic">
                        💡 {p.disc_profile.tip}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Coluna Central: Vídeo da Reunião */}
        <div className="lg:col-span-5 flex flex-col gap-4 overflow-hidden">
          <div className="flex-1 bg-black border border-white/5 rounded-2xl overflow-hidden flex flex-col shadow-2xl relative group">
            <div className="p-3 border-b border-white/5 flex items-center justify-between bg-[#1A1A1A] z-20">
              <div className="flex items-center gap-2">
                <LayoutDashboard className="w-4 h-4 text-emerald-500" />
                <h2 className="text-[10px] font-bold uppercase tracking-widest text-white/40">Monitor da Reunião</h2>
              </div>
              {videoStream && (
                <div className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 bg-red-500 rounded-full animate-pulse" />
                  <span className="text-[8px] font-bold text-red-500 uppercase tracking-tighter">Ao Vivo</span>
                </div>
              )}
            </div>
            
            {!videoStream ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-6 bg-gradient-to-b from-[#1A1A1A] to-[#141414]">
                <div className="w-20 h-20 rounded-full bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20">
                  <Users className="w-10 h-10 text-emerald-500" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">Conectar Vídeo</h3>
                  <p className="text-sm text-white/40 max-w-sm">
                    Compartilhe a <b>aba da sua reunião</b> (Meet, Zoom, Teams) para visualização centralizada.
                  </p>
                  <p className="text-[10px] text-emerald-500/60 font-medium">
                    Dica: Selecione a opção "Aba do Chrome" para evitar o efeito de espelho.
                  </p>
                  {screenShareError && (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg"
                    >
                      <p className="text-[10px] text-red-500 font-medium">
                        ⚠️ {screenShareError}
                      </p>
                    </motion.div>
                  )}
                </div>
                <button 
                  onClick={startScreenShare}
                  className="px-6 py-3 bg-emerald-500 text-black rounded-xl font-bold flex items-center gap-2 hover:bg-emerald-400 transition-all shadow-lg shadow-emerald-500/20"
                >
                  <LayoutDashboard className="w-5 h-5" />
                  Selecionar Aba da Reunião
                </button>
              </div>
            ) : (
              <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden">
                <video 
                  ref={videoRef} 
                  autoPlay 
                  playsInline 
                  muted
                  onLoadedMetadata={() => setIsVideoReady(true)}
                  className="w-full h-full object-contain pointer-events-none"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-center p-6 gap-3">
                  <button 
                    onClick={togglePiP}
                    disabled={!isVideoReady}
                    className={`p-3 bg-white/10 text-white rounded-xl transition-all shadow-2xl backdrop-blur-md ${!isVideoReady ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white/20'}`}
                    title={isVideoReady ? "Miniatura (PiP)" : "Aguardando carregamento do vídeo..."}
                  >
                    <PictureInPicture className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={stopScreenShare}
                    className="px-6 py-3 bg-red-500 text-white rounded-xl text-sm font-bold hover:bg-red-600 transition-all shadow-2xl"
                  >
                    Desconectar Vídeo
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Coluna Direita: Insights & Chat */}
        <div className="lg:col-span-4 flex flex-col gap-4 overflow-hidden">
          {/* Seção de Insights */}
          <div className="flex-1 min-h-0 bg-[#141414] border border-white/5 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="p-4 border-b border-white/5 flex items-center justify-between bg-[#1A1A1A]">
              <div className="flex items-center gap-2 text-emerald-500">
                <Lightbulb className="w-4 h-4" />
                <h2 className="text-sm font-semibold uppercase tracking-widest">Insights Estratégicos ({userRole})</h2>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={handleGenerateManualSummary}
                  disabled={isGeneratingSummary || isGeneratingInsights || (!isCapturing && utterances.length === 0)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${
                    isGeneratingSummary 
                      ? 'bg-emerald-500/20 text-emerald-500 animate-pulse' 
                      : 'bg-white/5 text-white/40 hover:text-white/80 hover:bg-white/10'
                  }`}
                  title="Gerar Resumo Executivo Parcial"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Resumo
                </button>
                <button 
                  onClick={refreshInsights}
                  disabled={isGeneratingInsights || isGeneratingSummary || (!isCapturing && utterances.length === 0)}
                  className={`p-1.5 rounded-lg transition-all ${
                    isGeneratingInsights ? 'animate-spin text-emerald-500' : 'text-white/30 hover:text-white/60 hover:bg-white/5'
                  }`}
                  title="Atualizar Insights DISC"
                >
                  <Sparkles className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 p-6 overflow-y-auto prose prose-invert prose-sm max-w-none scrollbar-thin scrollbar-thumb-white/10">
              <ReactMarkdown>{insights}</ReactMarkdown>
            </div>
          </div>

          {/* Seção de Chat */}
          <div className="flex-1 min-h-0 bg-[#141414] border border-white/5 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="p-4 border-b border-white/5 flex items-center justify-between bg-[#1A1A1A]">
              <div className="flex items-center gap-2 text-emerald-500">
                <MessageSquare className="w-4 h-4" />
                <h2 className="text-sm font-semibold uppercase tracking-widest">Chat Contextual</h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-white/40 font-bold uppercase tracking-wider">Pesquisa Web</span>
                <button 
                  onClick={() => setUseSearch(!useSearch)}
                  className={`w-8 h-4 rounded-full relative transition-colors ${useSearch ? 'bg-emerald-500' : 'bg-white/10'}`}
                  title={useSearch ? "Pesquisa Web Ativada" : "Pesquisa Web Desativada"}
                >
                  <motion.div 
                    animate={{ x: useSearch ? 16 : 2 }}
                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all"
                  />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-thin scrollbar-thumb-white/10">
              {chatMessages.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center opacity-40 space-y-2">
                  <MessageCircle className="w-8 h-8" />
                  <p className="text-sm">Pergunte sobre a reunião.</p>
                </div>
              )}
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[90%] p-3 rounded-2xl text-sm ${
                    msg.role === 'user' 
                      ? 'bg-emerald-500 text-black font-medium rounded-tr-none shadow-lg shadow-emerald-500/10' 
                      : 'bg-white/5 border border-white/10 text-white/90 rounded-tl-none'
                  }`}>
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex justify-start">
                  <div className="bg-white/5 border border-white/10 p-3 rounded-2xl rounded-tl-none flex gap-1">
                    <div className="w-1.5 h-1.5 bg-white/40 rounded-full animate-bounce" />
                    <div className="w-1.5 h-1.5 bg-white/40 rounded-full animate-bounce [animation-delay:0.2s]" />
                    <div className="w-1.5 h-1.5 bg-white/40 rounded-full animate-bounce [animation-delay:0.4s]" />
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
            
            <div className="p-4 border-t border-white/5 bg-[#1A1A1A]">
              <div className="relative">
                <input 
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  placeholder="Pergunte sobre a discussão..."
                  className="w-full bg-[#0A0A0A] border border-white/10 rounded-xl py-3 pl-4 pr-12 text-sm focus:outline-none focus:border-emerald-500/50 transition-colors placeholder:text-white/20"
                />
                <button 
                  onClick={handleSendMessage}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-emerald-500 hover:text-emerald-400 transition-colors"
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Rodapé de Status */}
      <footer className="h-8 border-t border-white/5 bg-[#0A0A0A] px-6 flex items-center justify-between text-[10px] text-white/30 uppercase tracking-[0.2em] font-bold">
        <div className="flex items-center gap-4">
          <span>IA: Gemini 3 Flash</span>
          <span className="w-1 h-1 bg-white/20 rounded-full" />
          <span>Status: {isCapturing ? (isSilent ? 'Silencioso (Aguardando)' : 'Ativo (Ouvindo)') : 'Inativo'}</span>
        </div>
        <div className="flex items-center gap-2">
          <span>MeetIQ v2 Backend</span>
          <div className="w-2 h-2 bg-emerald-500 rounded-full shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
        </div>
      </footer>
    </div>
  );
}
