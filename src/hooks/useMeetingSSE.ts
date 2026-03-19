import { useEffect } from 'react';
import { useMeetingStore } from '../store/meetingStore';

export function useMeetingSSE(meetingId: string | null) {
  const { addUtterance, updateParticipant } = useMeetingStore();

  useEffect(() => {
    if (!meetingId) return;

    const eventSource = new EventSource(`/api/events/${meetingId}`);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        
        switch (data.type) {
          case 'utterance':
            addUtterance(data.payload);
            break;
          case 'participant':
            updateParticipant(data.payload);
            break;
          case 'status':
            // Handle status change if needed
            break;
          case 'connected':
            console.log('SSE: Connected to meeting', data.meetingId);
            break;
        }
      } catch (error) {
        console.error('SSE: Failed to parse event data', error);
      }
    };

    eventSource.onerror = (error) => {
      console.error('SSE: EventSource error', error);
      eventSource.close();
    };

    return () => {
      eventSource.close();
    };
  }, [meetingId, addUtterance, updateParticipant]);
}
