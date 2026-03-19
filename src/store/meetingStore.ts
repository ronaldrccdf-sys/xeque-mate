import { create } from 'zustand';
import axios from 'axios';

interface Participant {
  id: string;
  name: string;
  role_hint: string;
  comm_style?: string;
  disc_profile?: {
    primary: 'D' | 'I' | 'S' | 'C';
    scores: { D: number; I: number; S: number; C: number };
    tip: string;
  };
}

interface Utterance {
  id: string;
  participant_id: string;
  speaker_label: string;
  text: string;
  sentiment: string;
  timestamp_ms: number;
}

interface MeetingState {
  currentMeeting: any | null;
  participants: Participant[];
  utterances: Utterance[];
  insights: any[];
  isRecording: boolean;
  isSilent: boolean;
  
  setMeeting: (meeting: any) => void;
  addUtterance: (utterance: Utterance) => void;
  updateParticipant: (participant: Participant) => void;
  setRecording: (isRecording: boolean) => void;
  setSilent: (isSilent: boolean) => void;
  
  fetchMeeting: (id: string) => Promise<void>;
  startMeeting: (id: string) => Promise<void>;
  endMeeting: (id: string) => Promise<any>;
}

export const useMeetingStore = create<MeetingState>((set, get) => ({
  currentMeeting: null,
  participants: [],
  utterances: [],
  insights: [],
  isRecording: false,
  isSilent: false,

  setMeeting: (meeting) => {
    const participants = (meeting.participants || []).map((p: any) => ({
      ...p,
      comm_style: typeof p.comm_style === 'string' ? JSON.parse(p.comm_style) : p.comm_style,
      disc_profile: typeof p.disc_profile === 'string' ? JSON.parse(p.disc_profile) : p.disc_profile
    }));
    set({ currentMeeting: meeting, participants, utterances: meeting.utterances || [] });
  },
  addUtterance: (utterance) => set((state) => ({ utterances: [...state.utterances, utterance] })),
  updateParticipant: (participant) => set((state) => {
    const parsedParticipant = {
      ...participant,
      comm_style: typeof participant.comm_style === 'string' ? JSON.parse(participant.comm_style) : participant.comm_style,
      disc_profile: typeof participant.disc_profile === 'string' ? JSON.parse(participant.disc_profile) : participant.disc_profile
    };
    return {
      participants: state.participants.map(p => p.id === parsedParticipant.id ? parsedParticipant : p)
    };
  }),
  setRecording: (isRecording) => set({ isRecording }),
  setSilent: (isSilent) => set({ isSilent }),

  fetchMeeting: async (id) => {
    const res = await axios.get(`/api/meetings/${id}`);
    get().setMeeting(res.data);
  },

  startMeeting: async (id) => {
    await axios.put(`/api/meetings/${id}/start`);
    set((state) => ({ currentMeeting: { ...state.currentMeeting, status: 'active' } }));
  },

  endMeeting: async (id) => {
    const res = await axios.post(`/api/summary/${id}`);
    set((state) => ({ currentMeeting: { ...state.currentMeeting, status: 'completed' } }));
    return res.data;
  }
}));
